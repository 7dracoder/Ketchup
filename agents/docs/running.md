# Running the agent server

Every command here is run from inside `agents/`.

## Sponsor marketplace

For local play without models or checkout calls, leave external service credentials unset and run:

```bash
SPONSOR_DEMO=1 NPC_GUEST_PROGRESS=1 ./.venv/bin/python -m server --no-adapt
```

Demo is off by default. Only `SPONSOR_DEMO=1` simulates sponsor payment, with a loopback
peer, local Host and local browser Origin. Do not expose this mode via a reverse proxy.
Its accounts and campaigns use `data/sponsors-demo.db`, separate from `data/sponsors.db`.
Player points still use normal progress files. Set a stable `SESSION_SECRET` to keep guest
identities across restarts. Sponsor tokens last 24 hours independently of player sign-in.

With demo off, `SPONSOR_PRICE` sets the one-time USD price (default `49.00`).
Use Whop sandbox first (`WHOP_ENVIRONMENT=sandbox`); configure `WHOP_API_KEY`,
`WHOP_COMPANY_ID`, `WHOP_WEBHOOK_SECRET`, and the first `APP_ORIGINS` entry as the
HTTPS frontend origin. Subscribe `/webhooks/whop` to `payment.succeeded`. The hosted
checkout returns to `/sponsor`; a redirect never publishes a campaign. Only a signed
payment with the matching checkout reference, USD amount and payment ID publishes it.
Do not change price with pending payments. The Rival Pass variant is not used.

Admin approval is local, before checkout. An operator with database access must review
the exact draft (including brand rights, copy, CTA destination and budget). From `agents/`,
run `sqlite3 data/sponsors.db` and use the following, substituting the slug. Review before
the update; use `ROLLBACK;` instead of updating if rejected. Keep this transaction short.

```sql
BEGIN IMMEDIATE;
SELECT owner,draft FROM campaigns WHERE slug='REPLACE_WITH_SLUG';
UPDATE campaigns SET approved=1 WHERE slug='REPLACE_WITH_SLUG' AND payment IS NULL AND checkout IS NULL;
COMMIT;
```

Editing clears approval. A started checkout freezes the draft and returns the same link
on retry. Reconcile any interrupted checkout with Whop before clearing an unpaid reference.
This is a local single-server integration: campaign caps are transactional in SQLite,
but the player's JSON progress write is separate. Round reports are client supplied;
caps are per player identity, not proof of unique humans. Do not use for cash payouts.

## Start it

```bash
./.venv/bin/python -m server
```

That serves on port 8000:

| Address | What it is |
| --- | --- |
| `ws://localhost:8000/ws` | The game's socket. It speaks the messages in [api.md](api.md). |
| `ws://localhost:8000/watch` | The viewer stream: every message in, every message out and every trace. |
| `http://localhost:8000/screen/` | The second screen, and `panels.js` for a game's own page. It is served when `demo/tennis-screen/index.html` exists. A page on another address may fetch from it. |
| `http://localhost:8000/health` | Which parts loaded, and where each match stands. |

The server prefers the direct Claude Messages API when `ANTHROPIC_API_KEY` is set. The shell environment takes precedence over `agents/.env` and the root `.env`. Older installations may still use `AI_GATEWAY_API_KEY` when a Claude key is absent.

At start-up it loads the watcher, the designer and the adapter. If one can't load, it prints one line that says why and runs without that part. The game still gets `ready`, and every round still gets measured.

## Ketchup settings

Set `ANTHROPIC_API_KEY` for the direct Messages API. Defaults are Claude Haiku 5.5 for the watcher and Claude Sonnet 5.5 for the designer and writers. Use `NPC_WATCHER_MODEL`, `NPC_DESIGNER_MODEL`, `NPC_ADAPTER_MODEL`, and `NPC_FAST_WRITER_MODEL` to override them. The launcher reads server settings from the root `.env`.

`NPC_GUEST_PROGRESS=1` enables guest progress independently of Whop. `NPC_FREE_PLAN_ADAPTS=1` gives free players in-match adaptation. Paid accounts keep per-game rival profiles. `BILT_DEMO=1` acknowledges sample redemptions locally even if partner credentials are present.

## Hosted arcade

Vercel runs `api/index.py` as an ASGI function at `/api`. Vercel functions cannot hold a
WebSocket, so `/api/ws` is unavailable there: games play their local rival and report each
finished round with `POST /rounds`, which keeps streaks, points, the Bilt circuit and
sponsor bonuses. Adaptive rivals need a host with long-lived WebSockets.
Connect a dedicated Neon Postgres database (`DATABASE_URL`) and set a stable private
`SESSION_SECRET` in production. The entrypoint enables `KETCHUP_POSTGRES=1` and
guest progress, and uses `/tmp` only for disposable game data. With either secret
missing, the function returns 503 instead of accepting accounts it cannot persist.
Keep OAuth, billing, model and redemption keys server-side. Never enable demo payments
on a public deployment. Set `APP_ORIGINS` to the allowed frontend origins. Register
`https://ketchup-navy.vercel.app/api/auth/google/callback` and
`https://ketchup-navy.vercel.app/api/auth/whop/callback` with the respective providers.
The two official frontends use the Vercel API; other deployments can set
`VITE_AGENT_HTTP_URL` to that HTTPS base including `/api`.
Watch streams are instance-local and subject to function timeouts. `WHOP_ENVIRONMENT`
defaults to `sandbox` there too; set `production` only for live payments.

## Publishing campaigns

The sponsor desk's **Publish** panel gives each live campaign an iframe snippet (`/embed/<game>`),
share links, and a portal build: a small HTML5 zip that runs the hosted game full screen and tags
its plays with the portal. `vercel.json` lets only `/embed/*` be framed by other sites. Set
`ITCHIO_API_KEY` to show the connected itch.io account; uploads use itch.io's `butler push`.

## Player accounts

`POST /player/register` and `/player/login` take JSON with `username` (3–30 letters,
digits, underscores or hyphens) and `password` (10–128 characters). They return a
player session and accept an optional guest bearer for transferring progress into
a new profile. Player names are case-insensitive and separate from sponsor emails.
There is no password recovery or automatic merging with an existing account.

Whop provides hosted Rival Pass checkout and optional sign-in. Rival Pass keeps game-specific profiles between matches. Sign-in requires a registered Whop OAuth application.

| Address | What it is |
| --- | --- |
| `POST /auth/google/login` | Starts Google login with PKCE for a player. Uses the same guest transfer and browser state checks as Whop. |
| `GET /auth/google/callback` | Exchanges the code server-side and returns the player to their profile. Google and Whop identities are separate. |
| `POST /auth/whop/login` | Starts Sign in with Whop (OAuth 2.1 + PKCE) from the player page. The form can carry a guest session to preserve guest progress. A browser cookie binds the callback to the sign-in attempt. |
| `GET /auth/whop/callback` | Whop sends the player back here. The server signs them in and redirects to the game page with `#whop_session=<token>`. |
| `POST /auth/guest` | A new guest account token. The client asks for one automatically on a first visit. |
| `POST /billing/checkout` | Bearer token. Creates a Whop checkout for Pro with the player's id in `metadata.user_id` and returns `purchase_url`. Whop sends them back to the game with `?upgraded=1`. |
| `POST /billing/code` | Bearer token, body `{"code"}`. When `OWNER_UNLOCK_CODE` is set and matches, unlocks Pro without paying. Wrong codes are limited to 5 per player and 30 overall per hour (429 after that). |
| `POST /webhooks/whop` | Whop's `payment.succeeded`, verified against the raw body (Standard Webhooks, `WHOP_WEBHOOK_SECRET`). Unlocks Pro for `metadata.user_id`; repeats are ignored. Pro is kept in `data/entitlements.json`. |
| `GET /me` | `Authorization: Bearer <token>`. Who is signed in, `plan` (`pro`, `free` or `open`), `adaptive`, and `checkout_url`. `?fresh=1` re-checks the plan right away. |
| `ws://…/ws?session=<token>` | The game's socket with the player's token. Without one, the player is on the free plan. |

The token is the server's own (an HMAC-signed note of the Whop user id, name and picture, valid `NPC_SESSION_DAYS`, 30 by default). Whop's access token is used once at sign-in and never stored. The plan is checked with `GET /api/v1/users/{user}/access/{WHOP_PRODUCT_ID}` and cached for `NPC_ACCESS_CACHE_SECONDS` (60).

On the free plan the match runs as with `--no-adapt`: no reads, no rewrites, the opponent keeps its default play. On the paid plan the player's read is saved at every round end and when the game leaves, under `data/profiles/<user>/<game>.json`, and the next match starts from it. Practice runs never touch a profile.

| Variable | Meaning |
| --- | --- |
| `WHOP_ENVIRONMENT` | `sandbox` (default) or `production`. Picks the API base for checkout and sign-in. |
| `WHOP_COMPANY_ID` | The `biz_…` id that owns the Pro plan. With `WHOP_API_KEY` it turns checkout on. |
| `WHOP_WEBHOOK_SECRET` | The `ws_…` secret of the `payment.succeeded` webhook. |
| `PRO_PRICE`, `PRO_TITLE` | The one-time Pro price (USD) and its name at checkout. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Create a Web application in Google Cloud → Google Auth Platform → Clients. Put both values in the server's `.env`, never in Vite, then restart the server. Add test users if the consent screen is in testing. |
| `GOOGLE_REDIRECT_URI` | Register `http://localhost:8000/auth/google/callback` for local development. Use the exact HTTPS backend callback URL in production. Set `APP_ORIGINS` to the frontend origin. |
| `WHOP_CLIENT_ID` | The Whop OAuth app id (`app_…`). Turns Sign in with Whop on. |
| `WHOP_CLIENT_SECRET` | Optional. Sent on the token exchange when set. |
| `WHOP_API_KEY` | Account API key: creates checkouts, and checks product ownership when `WHOP_PRODUCT_ID` is set. |
| `WHOP_PRODUCT_ID` | Optional: owning this Whop product also counts as Pro. |
| `WHOP_CHECKOUT_URL` | Where the client's Upgrade button goes. |
| `WHOP_REDIRECT_URI` | This server's callback, exactly as registered on the Whop app. |
| `APP_ORIGINS` | Comma-separated game origins. Sign-in only redirects back to these. |
| `SESSION_SECRET` | Signs tokens. Unset: random per process, so sign-ins end on restart. |
| `NPC_FREE_PLAN_ADAPTS` | `1` gives free and signed-out players the adaptive opponent too. |
| `NPC_STUDIO_SECONDS` | Game Studio allows one `/studio/design` call per player this often (default 3). |
| `NPC_STUDIO_FREE_DAILY` | Model builds per free or guest player per UTC day for `/studio/build` (default 3). Past it, the code-only builder makes the game. |
| `NPC_STUDIO_PRO_DAILY` | The same allowance for Pro players (default 40). |
| `NPC_STUDIO_BUILD_SECONDS` | At most one model build per player this often (default 8). |
| `OWNER_UNLOCK_CODE` | Optional owner code for `POST /billing/code` and sponsor checkout. Server-side only; keep it long and random, and never put it in Vite or logs. |

## Progress and rewards

| Address | What it is |
| --- | --- |
| `GET /me/progress?tz=<minutes>` | The lobby's data: account, streak, points, today's goal, milestones, recent points, rewards, and each game's rival notes (paid plan). Signed out: account and rewards only. |
| `POST /rounds?tz=<minutes>` | Bearer token, body `{"match_id","game","round","winner","campaign"?}`. Records one finished live round when the game could not open `/ws`. Each round counts once per match; rounds 1–200. |
| `POST /rival/line` | Bearer token, body `{"game","round","winner","player"?,"rival"?,"campaign"?}`. One short rival line from Claude (`server/claude.py`), for hosts without `/ws`. Same gate as the socket: needs `ANTHROPIC_API_KEY` and an adaptive player (Pro, or `NPC_FREE_PLAN_ADAPTS=1`); otherwise `{"line":null,"why":"off"}`. One line per player every `NPC_RIVAL_LINE_SECONDS` (6); sometimes it mentions the campaign's sponsor. |
| `POST /rival/sync` | Bearer token, body `{"match_id","start","messages"}`. The game's socket messages in batches, for hosts without `/ws`; the reply holds what the agents sent back. A reply waits up to `NPC_SYNC_WAIT_SECONDS` (12) for a look in flight, 2 for a free player. [api.md](api.md#over-http-with-no-websocket) has the details. |
| `POST /studio/design` | Bearer token, body `{"idea","draft"?,"context"?,"files"?}`. Game Studio's designer reads the idea and up to 5 uploads (images, PDF, text; 3.2 MB together) with Claude (`server/claude.py`) and returns the next draft. Nothing is stored. Same gate as `/rival/line`; one call per player every `NPC_STUDIO_SECONDS` (3). See api.md. |
| `POST /studio/build` | Bearer token, same body as `/studio/design` plus `base`?. Builds and saves a NEW game (spec, setup, cover) from the idea, with Claude inside the daily allowance above, else from the idea's words (`server/studio.py`). Games live in Postgres (`kind='made_games'`) on Vercel and under `data/made_games/` locally. |
| `GET /studio/games`, `GET` / `DELETE /studio/games/{id}`, `GET /studio/games/{id}/cover.svg` | The player's games, one game for its share link, delete (creator only, else 403), and the cover. |
| `POST /rewards/redeem?tz=<minutes>` | Body `{"id": "streak_freeze" \| "bilt_reward"}`. Spends points; the Bilt reward also sends an order through `server/bilt.py`. |

Progress is scored from `setup` and `round_end` on the game socket, for signed-in players only, and stored under `data/progress/`. The socket's `tz` parameter (minutes east of UTC; the client sends it) makes days the player's own.

| Variable | Meaning |
| --- | --- |
| `BILT_ORDER_URL`, `BILT_API_KEY` | Bilt's order endpoint and credential from the track guide. |
| `BILT_DEMO` | `1` records redemptions without calling Bilt. |
| `BILT_REWARD_POINTS`, `BILT_REWARD_TITLE`, `BILT_REWARD_CENTS` | The Bilt reward's price in points, name and value. |

## Flags

| Flag | What it does |
| --- | --- |
| `--port 8000` | The port to serve on. |
| `--host localhost` | Use `0.0.0.0` when the game runs on another machine. |
| `--record` | Write each match's viewer stream to `data/streams/<match_id>.jsonl`. If that file already exists, it is moved to `<match_id>.earlier-1.jsonl` (then `-2` and so on) and the newest keeps the plain name. |
| `--no-adapt` | The unchanged baseline for the proof run. The game gets its own `default_behaviour` back in `ready`, as version 0 (or every option equally likely if it has none), and no `strategy_update` is ever sent. No model is called. |
| `--fresh-design` | Design each game again, even if a design is stored in `data/designs/`. |
| `--screen DIR` | Serve another folder at `/screen`. |

## Stored designs

A design is stored in `data/designs/` under the game's name and its `setup`.

- **After a game changes its `setup`**, run one practice session first, then live matches. A live match can't playtest on its own.
- **A playtested design is never replaced** by one with no playtest.
- **`--fresh-design` designs again**, for when the game's mechanics change but its `setup` doesn't. Run it with a practice session. A live match keeps a stored playtested design even with `--fresh-design`.
- **A design learned from a stand-in** (`"stand_in": true` in `practice`) is kept apart from the real game's.

## Before a demo

A stored design is named after the game's `setup`. When the game's engine changes and its `setup` doesn't, the stored practice table is stale. So the last step before people play is one practice session against the final game build.

1. Stop the server, then start it again with `--fresh-design`:

   ```bash
   ./.venv/bin/python -m server --fresh-design
   ```

2. Start the final game build in practice mode, so it connects with `"mode": "practice"` and its `practice` block.
3. Wait for the server to close the practice socket. That means the new design is stored in `data/designs/`.
4. Start the live matches. A live match keeps the stored playtested design even with `--fresh-design` on, so the server can stay as it is.

A practice session against the stand-in doesn't replace this step, because a design learned from a stand-in is kept apart from the real game's.

## Settings

Pacing and thresholds are set in the environment and read when the server starts. This table has every setting in `server/config.py` and `server/session.py`, with its default.

| Variable | Default | What it sets |
| --- | --- | --- |
| `NPC_WATCHER_MODEL` | `openai/gpt-6-luna-decisions` | The model for the short loop's reads. |
| `NPC_DESIGNER_MODEL` | `anthropic/claude-opus-5` | The model that designs a game at setup. |
| `NPC_DESIGNER_THINKING` | `low` | The designer's thinking level. |
| `NPC_ADAPTER_MODEL` | `openai/gpt-6-astra` | The model for a standard rewrite in the larger loop. |
| `NPC_ADAPTER_THINKING` | `low` | Its thinking level. |
| `NPC_ADAPTER_FIRST_DELAY_SECONDS` | 6 | The first look starts after this many seconds, or after `NPC_ADAPTER_FIRST_EVENTS` player events, whichever comes first. |
| `NPC_ADAPTER_REST_SECONDS` | 4 | After a look that changed nothing, the next one waits this long. |
| `NPC_ADAPTER_TIMEOUT_SECONDS` | 25 | A standard rewrite that takes longer is dropped, and the current rules stay. |
| `NPC_DEFAULT_UPDATE_SECONDS` | 20 | The `update_seconds` for a game that leaves it out. |
| `NPC_FAST_WRITER_MODEL` | `openai/gpt-6-astra` | The model for the fast tier. |
| `NPC_START_ON_GAME_DEFAULT` | 1 | Start each match on the game's own `default_behaviour`. 0 starts on the designed behaviour. |
| `NPC_NOT_A_HABIT_FIELDS` | `result,outcome,winner,hit,success,timing,quality,confidence,reason` | Fields that say how an action turned out. They are never habits. Matched as whole names. |
| `NPC_NOT_A_HABIT_PREFIXES` | `other_,opponent_,enemy_,npc_` | Fields that start with these describe the other side, so they are never habits either. |
| `NPC_WATCH_MIN_INTERVAL_SECONDS` | 0.3 | The shortest gap between two reads. |
| `NPC_MIN_CONFIDENCE` | 0.6 | Below this confidence a value is tracked but not acted on. |
| `NPC_WATCH_IDLE_SECONDS` | 3 | With no player event for this long, fresh pictures alone start a read. |
| `NPC_WATCH_WINDOW_SECONDS` | 20 | How many seconds of events the short loop looks back over. |
| `NPC_MAX_LINE_WORDS` | 12 | The most words in a line a player reads. |
| `NPC_MAX_ABOUT_WORDS` | 8 | The most words in a value's label. |
| `NPC_OUTCOME_FIELDS` | `result,outcome,winner,hit,success` | When two events repeat the same field, the habit is counted on the event that carries one of these. |
| `NPC_GUESS_WORDS` | `guess,predicted,estimate` | A field with one of these in its name is a guess at another field, so it is never a habit. |
| `NPC_TELL_WINDOW_SECONDS` | 1.0 | An early event followed by another player event within this time is an early sign and what came after it. |
| `NPC_TELL_MIN_PAIRS` | 5 | An early sign must be seen this often before it can hold up. |
| `NPC_TELL_MIN_SHARE` | 0.7 | And be followed by the same thing at least this share of the time. |
| `NPC_TELL_MIN_LIFT` | 0.1 | And beat how often that thing follows anyway by at least this much. |
| `NPC_GENERAL_COUNTER_STEP` | 0.15 | The most a general counter's weight may rise in one update. |
| `NPC_ADAPTER_WRITERS` | 1 | 0 keeps the fairness check but switches the rule writers off. |
| `NPC_ALWAYS_ON_SHARE` | 0.8 | A rule that decides this share of a decision's picks is always on, so the next look takes it off. |
| `NPC_ALWAYS_ON_MIN_PICKS` | 5 | Over at least this many picks. |
| `NPC_FAIR_SHARE_FLOOR` | 0.42 | Before an update is sent, the player's estimated share of rounds must stay at or above this. |
| `NPC_RULE_FIRE_SHARE` | 0.5 | How often a rule with conditions is taken to fire, for that estimate. |
| `NPC_GENERAL_COUNTER_SHARE` | 0.75 | An option is general when it clearly beats the default against this share of the practice players. |
| `NPC_FAIR_TARGET_SHARE` | 0.5 | The player's share of rounds a counter is sized for when it goes in as a weight. |
| `NPC_HOLE_WIN_RATE` | 0.9 | An option that wins this often against every practice player is a hole in the game. It is never raised. |
| `NPC_DOSE_STEP` | 0.1 | How much more of its picks the best counter gets in one step, when the player keeps winning and nothing else was added. |
| `NPC_FAIR_BLEND_ROUNDS` | 8 | How many rounds the practice table's estimate counts as, in the blended share. |
| `NPC_FAIR_SHARE_CEILING` | 0.58 | The top of the band for the blended share. |
| `NPC_FAIR_BRAKE_LOSSES` | 5 | After this many losses in a row, the NPCs ease whatever the share says. |
| `NPC_FAIR_NO_FLAP_ROUNDS` | 3 | After any change in strength, nothing moves the other way for this many rounds. |
| `NPC_SEND_HOLDING_UPDATES` | 1 | Every look that completes sends an update, with empty `changes` when nothing changed. 0 sends only real changes. |
| `NPC_ADD_ONLY_AFTER_WIN` | 1 | Strength is added only when the player won the most recent round. |
| `NPC_DOSE_MAX_STEP` | 0.15 | The most of a decision's picks one option may gain in one update, near the band. 1 means no cap. |
| `NPC_MIN_UPDATE_GAP_SECONDS` | 1.0 | Never two updates for one match inside this many seconds. |
| `NPC_DOSE_MAX_STEP_FAR` | 0.35 | The step cap far above the band. |
| `NPC_FAIR_FAR_SHARE` | 0.70 | At or above this share the step cap reaches `NPC_DOSE_MAX_STEP_FAR`. |
| `NPC_FAIR_FAR_ROUNDS` | 6 | Far above the band, after at least this many rounds, a fairness setting may move beside what the writer added. |
| `NPC_FAIR_EASE_GAP_ROUNDS` | 2 | After an ease, the next ease waits this many played rounds. 0 means no wait. |
| `NPC_PENDING_STEP_SECONDS` | 25 | A step held back only because the player just lost is kept this long, or for 3 more played rounds. |
| `NPC_WATCH_FRAME_INTERVAL_SECONDS` | 0.6 | In a rally, fresh pictures start a read once the last one is this old. |
| `NPC_WATCH_RALLY_SECONDS` | 2 | The player is in a rally while their last event is younger than this. |
| `NPC_WATCH_REPORT_SECONDS` | 10 | How often a `server` trace reports the reads. |
| `NPC_ADAPTER_FIRST_EVENTS` | 3 | The first look starts after this many player events, or `NPC_ADAPTER_FIRST_DELAY_SECONDS`, whichever comes first. |
| `NPC_ADAPTER_PARALLEL` | 1 | How many looks may be in flight for one match. |
| `NPC_ADAPTER_STAGGER_SECONDS` | 8 | A second look starts only when the one in flight is at least this old. |
| `NPC_ADAPTER_UPDATE_GAP_SECONDS` | 1 | Two updates never go to the game closer together than this. |
| `NPC_WRITER_COMPACT` | 1 | The quick writers ask a shorter question. 0 asks the long way. |
| `NPC_WATCH_AWAY_SECONDS` | 20 | With no player event for this long, pictures stop starting reads. |
| `NPC_DOSE_SECONDS` | 10 | The step a landing may take grows with the seconds since the last one that added strength, reaching the cap at this many. 0 turns this off. |
| `NPC_DOSE_MIN_STEP` | 0.05 | The smallest such step. |
| `NPC_FAIR_DIAL_JOINS` | 1 | 0 keeps a fairness setting from ever joining a change of play. |
| `NPC_PLAY_GAP_SECONDS` | 3.0 | The play clock adds the time between two events when it is under this. A longer gap is a pause. |
| `NPC_ADAPTER_RESUME_PLAY_SECONDS` | 0 | After a real update, the next look waits for a player event and this much play. |
| `NPC_UPDATE_MIN_PLAY_SECONDS` | 10 | Two real updates are never sent with less play than this between them. |
| `NPC_UPDATES_STOP_PLAY` | 1 | The game stops to show every real update. Set to 0 for a game that doesn't. |
| `NPC_PAUSE_LISTS` | 1 | On a real update, `observations` are built in code with their counts and `plan` is cut short. |
| `NPC_MIN_VISIBLE_STEP` | 0.03 | A step smaller than this share of every decision's picks goes out as a holding update. |
| `NPC_ADAPTER_LOOK_AFTER_RESUME` | 1 | After a real update, the next look waits for a player event in a later round, so no look runs while the game is stopped. 0 starts it at the first player event after the update, so a slow look can work through the stop. |
| `NPC_FAIR_WINDOW_ROUNDS` | 8 | The fair band reads the player's share of this many finished rounds. 0 goes back to the blended share. |
| `NPC_FAIR_LOW` | 0.40 | Under this share the very next look eases. |
| `NPC_FAIR_HIGH` | 0.60 | Above this share the next look adds strength. |
| `NPC_FAIR_HIGH_FAR` | 0.80 | Far above the band. |
| `NPC_FAIR_EASE_ALL_UNDER` | 0.25 | An ease takes back half of the latest step, or all of it under this share. |
| `NPC_FAIR_LAST_STEP_ROUNDS` | 4 | The latest step is also judged alone over at least this many rounds. |
| `NPC_FAIR_LAST_STEP_WINS` | 1 | This few wins in that time means it was too much. |
| `NPC_FAIR_PROOF_ROUNDS` | 2 | More strength waits until this many rounds that started after the last real update have finished. |
| `NPC_PENDING_STEP_ROUNDS` | 4 | A kept step is dropped once this many such rounds have finished. |
| `NPC_FAIR_FIRST_HIGH` | 0.50 | The first real update of a match must not wait for luck: it may go out once the window reads this share or more and the player has sent at least 3 events. |
| `NPC_SEND_WHILE_PLAYING_SECONDS` | 1.5 | An update is only sent on the heels of a game message: an `event` or `round_end` within this many seconds. |
| `NPC_READY_WAIT_SECONDS` | 3 | How long a live game waits for `ready` when its design isn't stored yet. Then it gets its default behaviour, and the design follows as a `strategy_update`. |
| `NPC_PRACTICE_TIMEOUT_SECONDS` | 120 | How long the game has to answer one `practice_run`. |
| `NPC_SHORT_LOOP` | 1 | 0 turns the short loop off. |
| `NPC_LARGER_LOOP` | 1 | 0 turns the larger loop off. |

These live in other files:

| Variable | Default | What it sets |
| --- | --- | --- |
| `NPC_FAIR_ROUNDS` | 4 | How many recent rounds a check of an earlier change looks at. |
| `NPC_FAIR_REST_ROUNDS` | 2 | The rounds between two fairness steps. |
| `NPC_FAIR_FAILED_REST_ROUNDS` | 1 | The rest after a step that didn't pay off. |
| `NPC_FAIR_DIAL_STEP` | 0.15 | One step of a fairness setting, as a share of its range. |
| `NPC_FAIR_NO_RETURN_ROUNDS` | 4 | Nothing of a counter fairness took off comes back for this many rounds. As a rule it never comes back. |
| `NPC_FAIR_SNAP` | 0.05 | A weight this close to the default becomes the default. |
| `NPC_CHECK_MIN_USES` | 2 | An expectation is judged once the habit has shown up this often since. |
| `NPC_CLEAR_SHIFT` | 0.1 | A weight has to move at least this much for a player to see the difference. |
| `NPC_COUNTER_MARGIN` | 0.25 | How much better than the baseline an option must win, as a share of the baseline rate, to count as a counter. |
| `NPC_COUNTER_MIN_GAP` | 0.1 | And by at least this many points of win rate. |
| `NPC_COUNTER_SURENESS` | 2 | And by at least this many standard errors. |
| `NPC_WATCHER_BLEND` | 0.5 | How far each read moves a value toward the new reading, at full confidence. |
| `NPC_WATCHER_FEED_BACK` | 0 | 1 also writes the previous values into each read's input. |
| `NPC_WATCHER_READ_TIMEOUT` | 1.2 | A read that takes longer is tried once more. |
| `NPC_FAIRNESS_DIALS` | none | Settings the fairness check may turn, written `setting:up` or `setting:down` (the direction that makes the game harder), with commas between. Used only when the design didn't mark any. It is in `server/designer.py`. |

The playtest's sizes (`NPC_PLAYTEST_*`, `NPC_DESIGN_BUDGET_SECONDS`, `NPC_DESIGNER_*_SECONDS`, `NPC_DESIGNER_FILL_TIMEOUT_SECONDS`, `NPC_DESIGNER_FLAT_SPREAD`) are in `server/designer.py`. `NPC_SCREEN_DIR` does what `--screen` does.

## Point a game at it

1. Open one WebSocket to `ws://localhost:8000/ws`.
2. Send `setup`, then wait for `ready`.
3. Send `event`, `frames` and `round_end` as the match goes on.
4. Keep the newest `player_read` and the newest `strategy_update`. Swap the new behaviour in at the next gap between rounds.

A message that doesn't fit what `setup` declared gets an `error` back that names the field, and the match carries on. Up to 500 messages that arrive before `ready` are held, with only the newest pictures kept, and taken in once `ready` is sent. A game should still wait for `ready`.

Give every match its own `match_id`. A `setup` with a `match_id` the server already knows is treated as the same game reconnecting: it gets `ready` with the latest behaviour and picks up where it was. The same id starts a new match in two cases: the old match has played every round in its `plan` (when the plan sets `rounds`), or the game comes back and reports round 1 again.

To set a game up before anyone plays, connect once with `"mode": "practice"` and a `practice` block. The server sends `practice_run` messages, the game answers each with a `practice_result`, and the design is stored in `data/designs/`. A later live match of the same game gets `ready` straight away. When the design is stored, the server closes the practice socket with code 1000. A game that doesn't know a player in a `practice_run` can answer with `error` and `where: "practice_run.player"`, and the playtest carries on without that player.

## The stand-in game

The stand-in plays a game with no screen, from the game's `setup` and a `sim.json` that holds its scripted players and outcome table:

```bash
./.venv/bin/python -m sim --setup examples/tennis/setup.json --model examples/tennis/sim.json --url ws://localhost:8000/ws
```

- **Its scripted players** for tennis are `forehand_lover`, `baseline_grinder` and `even`, the same three the real game names in its `practice` block. Pick one with `--player`.
- **It sends early signs.** Before each player shot it sends `swing_start`, and after it the opponent's `anticipate` event. Each player shows the real shot at the start of the swing as often as their `tells` say, so `forehand_lover` gives it away and `baseline_grinder` disguises it.
- **It answers practice runs** the way the real game does, so the designer can playtest with it.

## Open the second screen

Go to `http://localhost:8000/screen/` in a browser on the machine that runs the server. It follows the latest match. A page opened late first gets the match so far.

Any other viewer can read the same stream from `ws://localhost:8000/watch`. Each line carries `match`, the match id. Add `?match_id=m_001` to follow one match only.

## Put the side panels in a game page

The side panels show what the agent side is doing next to the game's own view. The left one shows this player's strongest habits right now, each with one line on what the NPC does about it. The right one shows what the larger loop noticed and what it plans.

```html
<script type="module" src="http://AGENT_HOST:8000/screen/panels.js"></script>

<npc-panel side="left"></npc-panel>
<npc-panel side="right"></npc-panel>
```

- **They read the viewer stream** at `/watch` on the server the script came from. The page around them needs no other code.
- **They draw from the moment `ready` is sent**, with a title and one waiting line, and fill in as the match goes on.
- **They draw nothing when the server is down**, so the game page looks the same without them.
- **With more than one match going**, they stay on the match being played. Another game on the same server takes over only once the followed game has left, or when the followed match has had no player event and the other one gets one. A `match` attribute pins a panel to one match, like `<npc-panel side="left" match="m_001">`.
- **They pick an accent colour that shows on the colour behind them.** A page can set `--npc-accent` to choose its own, and `--npc-pad` for their inner padding.
- **`panels-test.html`** in `demo/tennis-screen/` shows them without a game. Open `http://localhost:8000/screen/panels-test.html?replay=sample-stream.jsonl&speed=4` to play a recorded match through them.

## Run the tests

```bash
./.venv/bin/python -m pytest -q
node sdk/js/test.mjs
```

They play scripted matches against fake parts on a free port, and check both SDKs against the same `pick` cases. No model is called, except by the live watcher test, which runs only when `AI_GATEWAY_API_KEY` is set.
