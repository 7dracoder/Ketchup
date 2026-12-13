<div align="center">

<img src="client/public/ketchup.svg" width="88" alt="Ketchup logo" />

# Ketchup

### Games that learn how you play.

A browser arcade with an adaptive rival, a conversational game creator, and sponsorship built into the action.

**[Play Ketchup](https://ketchup-navy.vercel.app)** · **[Watch the 2:48 demo](https://ketchup-demo-film.netlify.app)** · **[Create a game](https://ketchup-navy.vercel.app/create)** · **[Sponsor a game](https://ketchup-navy.vercel.app/sponsor)**

<img src="client/public/art/neon-drift.webp" width="48%" alt="Neon Drift racing game" />
<img src="client/public/art/tennis.webp" width="48%" alt="Ketchup Tennis" />

</div>

---

## The idea

A player opens Ketchup because they want something fun to play. A sponsor wants a place in an experience that earns attention. Ketchup connects those two goals through games, an opponent that responds to the player, and rewards for returning.

As agents take on more browsing, traditional placements can become easier to miss. Ketchup explores a different surface for brands. The logo can be on the court, the campaign can be on the racing arch, and a short brand line can arrive during a round. Sponsorship is identified in the interface, and players can follow the brand through a clickable placement.

The product has three connected paths.

| For players | For creators | For sponsors |
| --- | --- | --- |
| Pick a game, face a rival, build progress and earn arcade points. | Describe an idea, refine the design, and play or share the result. | Supply a brand brief and creative, preview placements, fund a campaign and measure play. |

## Play the arcade

The catalog includes eight starting games, plus games built in Studio.

| Game | What you do | Controls |
| --- | --- | --- |
| **Neon Drift** | Race three 310 m sectors, avoid barriers and hit boost pads. | A/D or Left/Right to steer. S or Down to brake. |
| **Tennis** | Rally against a rival that reads your shot patterns. | Space to start and swing, mouse to aim. Optional webcam and motion-sensor input. |
| **Sky Stack** | Time floor drops to build a tower. Centered drops earn extra score. | Space or tap. |
| **Dash Run** | Change lanes, clear hurdles and collect tokens. | A/D or Left/Right. Space or Up to jump. |
| **Orb Rush** | Collect crystals before the rival reaches them. | WASD or arrow keys. |
| **Signal Duel** | Choose Flare, Echo or Shield and read the rival's patterns. | Click or tap a signal. |
| **Tile Tactics** | Place X and make three in a row before the rival blocks you. | Click or tap a square. |
| **Pulse Tiles** | Meet incoming rhythm targets with a blade. | A/S/D, touch, or optional webcam hand tracking. |

Search and category filters help players find a game. The profile menu groups account details, progress and rewards. Games include a Cinema view for more room to play.

## A rival that learns during the match

Ketchup shares an opponent service across the arcade. Each game describes its legal decisions, events and adjustable settings through a common contract.

1. **Observe.** The watcher reads game events and updates a picture of the player's habits. Tennis can also send optional camera frames.
2. **Plan.** The adapter turns observations into a revised rule table and an explanation.
3. **Apply.** The client applies updates at the game's allowed boundaries and uses `pick` to choose a legal move locally.
4. **Explain.** The rival chat preserves the conversation, while the difficulty meter shows the current level, recent win share and adjustments.

The fairness loop targets a configurable win band. The interface exposes that band, with a default target of 40–60%, so the player can see how the challenge is changing. Rival Pass adds stored, per-game opponent profiles between matches.

With an Anthropic key configured, Claude handles observation, design and adaptation through one provider module. Games start with local behavior and keep playing while model calls run. Local development can use WebSockets. Vercel deployments use HTTP synchronization for rival updates and round reporting.

The implementation and message contract live in the server and shared SDK. [Read the protocol](agents/docs/api.md) · [Explore the rival service](agents/server/session.py) · [See HTTP synchronization](agents/server/http_session.py)

## Game Studio

Studio is a conversation with the Ketchup mascot. A player can describe an idea, attach a sketch, screenshot, PDF or notes, and refine what should happen.

For example, try **“a space shooter dodging asteroids”**, **“a rooftop race collecting batteries”**, or **“a cooking timing game called Midnight Kitchen.”**

The build pipeline turns that request into a structured game specification.

```mermaid
flowchart LR
    Idea[Idea and optional uploads] --> Designer[Studio designer]
    Designer --> Spec[Validated game specification]
    Spec --> Game[Playable game]
    Spec --> Rival[Rival setup]
    Spec --> Cover[Matching cover]
    Game --> Library[Player library and share link]
```

A generated specification controls the game mode, theme, characters, objects, hazards, pickups, action, scoring goal, round length and difficulty. The current generic engine supports **runner**, **dodge**, **arena** and **timing** games. Art comes from the project's supported shapes and themes.

Claude can write the specification when configured and the player's model-build allowance is available. A local keyword builder provides a fallback when the model is unavailable or its result fails validation. Every build passes through the game contract before it is saved.

The saved game keeps its specification, rival setup and generated cover together. Players can revise their own game, share its link, or delete it through their library. A revision of someone else's shared game becomes the player's own copy. Hosted deployments keep these records in Postgres, and the client keeps a browser copy for the library.

Studio also includes the existing-game remix path. Pulse Tiles remixes support arena, target and input choices, including webcam controls. A camera request requires browser permission and visible tracking landmarks. Other generated modes use the controls their engine supports.

Model-build allowances default to three per player per UTC day on the free plan and forty on Pro. These values are configurable. [Studio endpoints and specification](agents/docs/api.md#game-studio-optional) · [Builder and cover generation](agents/server/studio.py) · [Generic game engine](client/src/engine/MadeGame.ts)

## Sponsorship inside the game

A sponsor account has its own workspace and campaign credentials. The sponsor supplies a company brief, audience, destination URL, logo, accent, callout, tagline and short brand lines.

The campaign creative follows the player into the game through several placements.

| Placement | How it appears |
| --- | --- |
| **World surfaces** | Court signs, racing arches, boards, decals and other supported scene surfaces. |
| **Moment callouts** | Comic-style bursts during scoring, boosts or other game moments. |
| **Brand comments** | Short campaign lines that rotate during play. |
| **Corner badge** | A small clickable brand placement with an outbound link. |
| **2D ad band** | Creative inside supported boards and generated games. |
| **Between-round artwork** | Campaign banner creative when provided and supported by the game. |

Campaigns have dates, points per completed round, a daily player limit and a total point budget. The desk supports drafts, previews, checkout, pause and resume, and totals for plays, rounds, points issued and link clicks. Multiple active sponsors can share the arcade's inventory, with a placement chosen for a visit.

A confirmed sponsored round can add a campaign bonus to the player's Ketchup point ledger. Preview sessions stay outside reward accounting. Repeat round submissions are checked so a retried request earns its bonus once.

The Publish panel provides direct links, iframe embeds, social share links and a portal package. Source tags support plays by platform. Portal-specific review and SDK requirements still apply when taking a game to an external portal. [Campaign implementation](agents/server/sponsors.py) · [In-game placements](client/src/ui/Sponsor.tsx) · [Publishing tools](agents/server/publish.py)

## How the sponsors are used

The repository includes both service integrations and example campaign creative. A service's behavior depends on its configured credentials and environment. Brand artwork sources are recorded alongside the assets. [Logo sources](client/public/sponsors/SOURCES.md)

### Bilt · rewards and the daily circuit

Bilt connects the reward experience to a configured partner order endpoint. The adapter builds an order with a customer identifier, unique order identifier, SKU, quantity, currency and reward amount.

The **Bilt Arcade Circuit** awards 150 Ketchup points for completing a round in Tennis, Signal Duel and Tile Tactics on the same player-local day. The profile shows circuit progress, earned points and redemption history.

Set `BILT_ORDER_URL` and `BILT_API_KEY` using the partner configuration, then set `BILT_DEMO=0` for partner requests. With `BILT_DEMO=1`, sample redemptions are recorded and labeled **Demo**. Ketchup maintains its own arcade point balance, and the interface states the configured reward's cost and terms. [Bilt adapter](agents/server/bilt.py) · [Progress and circuit](agents/server/progress.py)

### Whop · Rival Pass and campaign checkout

Whop provides hosted checkout for **Ketchup Rival Pass** and sponsor campaigns. A successful, verified payment webhook unlocks the corresponding entitlement or campaign. Checkout metadata connects a payment to its player or campaign, and webhook processing handles retries.

Whop sign-in is available through a configured OAuth application. Players can also use the project's username/password account flow, optional Google OAuth, or guest sessions. Guest progress can transfer into a linked player account. Player and sponsor accounts have separate credentials and permissions.

Configure `WHOP_API_KEY`, `WHOP_COMPANY_ID` and `WHOP_WEBHOOK_SECRET` for checkout. OAuth additionally needs `WHOP_CLIENT_ID`, the registered `WHOP_REDIRECT_URI`, and a client secret when required by the application. Set `WHOP_ENVIRONMENT` to `sandbox` or `production` for the intended business. [Whop authentication](agents/server/whop.py) · [Checkout and fulfillment](agents/server/billing.py)

### String · browser playtesting

String Browser runs the arcade checks through browser inputs. The playtest harness connects over CDP, opens the configured game URL and checks the player-facing flows. The same harness can run in local Chrome.

The smoke checks cover gameplay, profile and circuit progress, and creation/share flows. Longer Tennis bots exercise different play styles against the opponent service.

Set `STRING_API_KEY` and a reachable `GAME_URL`, then run `npm run smoke` or `npm run bots` in `playtest/`. The local variants use Chrome. [Browser connection](playtest/browser.mjs) · [Arcade checks](playtest/smoke.mjs) · [Tennis bots](playtest/bots.mjs)

### Netlify · arcade delivery and the demo

Netlify serves the built Vite client with clean game URLs and long-lived caching for bundled assets. The root configuration defines the build, output folder, page routes and response headers.

The client can connect to the game API through `VITE_AGENT_HTTP_URL` and, for a socket-capable server, `VITE_AGENT_WS_URL`. The demo film is also published on a separate Netlify watch page with chapter controls, captions and an MP4 download. [Netlify configuration](netlify.toml) · [Watch the demo](https://ketchup-demo-film.netlify.app)

### Vercel · hosted client, account API and rival updates

Vercel hosts the main arcade and its FastAPI entrypoint under `/api`. The entrypoint enables hosted account storage when `DATABASE_URL` and `SESSION_SECRET` are configured.

Postgres keeps player progress, entitlements, profiles, games, login state and other hosted records durable across function instances. HTTP endpoints carry rival synchronization, completed rounds, Studio builds and account actions. Vercel creative can also appear in the campaign placement system. [Deployment configuration](vercel.json) · [API entrypoint](api/index.py) · [Hosted storage](agents/server/hosted.py)

### Massive · example brand creative

Massive has a reusable wordmark and square mark in the campaign artwork library. Campaigns can use that identity for in-game comments, badges, world placements and sponsor previews through the same creative pipeline. Its role in this repository is an example advertising placement. [Brand artwork mapping](client/src/account/sponsorLogos.ts)

### Claude · the AI behind the experience

Anthropic Claude powers the watcher, rival planning and Studio design when enabled. All direct model calls go through `agents/server/claude.py`. Model names and budgets can be changed with environment settings. The client continues choosing moves locally while the server prepares updates. [Provider module](agents/server/claude.py) · [Model configuration](agents/server/config.py)

## Profiles, progress and rewards

A player profile brings together account identity, generated games, match totals, recent points, daily goals, streaks, circuit completion, rival profiles and redeemed rewards.

Default point awards include 10 for a completed round, an additional 25 for a win, and 100 for finishing the daily goal. Streak milestones and campaign bonuses add further opportunities to earn. The server calculates the ledger and redemption state.

Persistent rival profiles are a Rival Pass feature. Guest progress and free in-match adaptation can be enabled independently with `NPC_GUEST_PROGRESS=1` and `NPC_FREE_PLAN_ADAPTS=1`. [Progress implementation](agents/server/progress.py) · [Profile page](client/src/player/ProfilePage.tsx)

## Run it locally

Use **Node.js 22+** and **Python 3.11+**.

```sh
git clone https://github.com/7dracoder/Ketchup.git
cd Ketchup
bash start-local.sh
```

The launcher installs dependencies, creates a root `.env` from `.env.example` when needed, and starts both services.

| Page | Local address |
| --- | --- |
| Arcade | http://localhost:5173 |
| Game Studio | http://localhost:5173/create |
| Player profile | http://localhost:5173/profile |
| Sponsor desk | http://localhost:5173/sponsor |
| Game server health | http://localhost:8000/health |

The local launcher defaults to simulated sponsor checkout, demo Bilt redemptions and guest progress. Its environment defaults take precedence over those settings in `.env`. Set the variables explicitly when running a different mode.

For a manual start, use two terminals.

```sh
# Terminal 1
cd agents
python3 -m venv .venv
./.venv/bin/pip install -r requirements.txt
./.venv/bin/python -m server
```

```sh
# Terminal 2
cd client
npm install
npm run dev
```

## Configuration

Keep secrets in the server environment or an ignored `.env` file. The template lists the starting options. [Environment template](.env.example)

| Purpose | Main settings |
| --- | --- |
| Claude | `ANTHROPIC_API_KEY`; optional `NPC_WATCHER_MODEL`, `NPC_DESIGNER_MODEL`, `NPC_ADAPTER_MODEL` overrides |
| Durable Vercel API | `DATABASE_URL`, `SESSION_SECRET`, `APP_ORIGINS` |
| Client API connection | `VITE_AGENT_HTTP_URL`; optional `VITE_AGENT_WS_URL` for a WebSocket server |
| Free player features | `NPC_GUEST_PROGRESS`, `NPC_FREE_PLAN_ADAPTS` |
| Whop checkout | `WHOP_ENVIRONMENT`, `WHOP_API_KEY`, `WHOP_COMPANY_ID`, `WHOP_WEBHOOK_SECRET` |
| Whop OAuth | `WHOP_CLIENT_ID`, `WHOP_REDIRECT_URI`; `WHOP_CLIENT_SECRET` when required |
| Google OAuth | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` |
| Bilt | `BILT_ORDER_URL`, `BILT_API_KEY`, `BILT_DEMO` |
| Sponsor checkout | `SPONSOR_DEMO`, `SPONSOR_PRICE` |
| String tests | `STRING_API_KEY`, `GAME_URL` |
| Studio model allowances | `NPC_STUDIO_FREE_DAILY`, `NPC_STUDIO_PRO_DAILY` |

Register OAuth callback URLs exactly as deployed and include permitted frontend origins in `APP_ORIGINS`. Configure the payment webhook against the same Whop environment as checkout. [Full server setup](agents/docs/running.md)

## Architecture

```mermaid
flowchart TD
    Browser[React arcade and local game engines] --> API[FastAPI]
    Browser --> Pick[Local legal-move selection]
    API --> Claude[Claude watcher, designer and adapter]
    API --> Store[Local files or hosted Postgres]
    API --> Whop[Whop sign-in and checkout]
    API --> Bilt[Bilt reward adapter]
    API --> Studio[Game specification and cover builder]
    Studio --> Browser
    API --> Campaigns[Campaigns, budgets and attribution]
    Campaigns --> Browser
```

| Directory | Responsibility |
| --- | --- |
| `client/` | React, TypeScript and Vite arcade, 3D scenes, Studio, profiles and sponsor UI |
| `agents/server/` | FastAPI, rival orchestration, provider adapters, accounts, campaigns and persistence |
| `agents/sdk/` | JavaScript and Python clients for the game contract |
| `agents/examples/` | Game setups used by the shared opponent service |
| `agents/tests/` | Contract, account, reward, campaign, Studio and rival tests |
| `shared/` | Shared client/server types |
| `playtest/` | Browser checks and Tennis bots |
| `api/` | Vercel ASGI entrypoint |
| `blender/` | Scripts for producing 3D assets |

## Verify and deploy

```sh
# Build the browser client
cd client
npm ci
npm run build

# Run the server tests
cd ../agents
./.venv/bin/python -m pytest -q

# Run browser checks against a running local server
cd ../playtest
npm ci
npm run smoke:local
```

Tests use fakes for model and partner calls. The client build performs TypeScript checks before producing `client/dist`.

For Vercel, deploy from the repository root using `vercel.json`, configure `DATABASE_URL` and `SESSION_SECRET`, and add the provider credentials for the features you enable.

For Netlify, use `netlify.toml` to build the static client and point it at the configured API. A separately hosted FastAPI service can expose WebSockets and use a persistent data directory. The Vercel deployment uses the HTTP route for the same game flows.

External reward fulfillment, OAuth, paid checkout and model calls each require their configured provider. Demo modes are labeled in the product. [Deployment and operations](agents/docs/running.md) · [API contract](agents/docs/api.md)

---

<div align="center">

**Come play. Catch up.**

[Open Ketchup](https://ketchup-navy.vercel.app) · [Watch the demo](https://ketchup-demo-film.netlify.app)

</div>
