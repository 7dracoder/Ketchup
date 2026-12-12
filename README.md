# Ketchup

Ketchup is a browser arcade with five games and rivals that learn from your play. Play a quick round, work through the daily circuit, or come back to a rival that remembers you.

| Game | Category | Controls |
| --- | --- | --- |
| [Neon Drift](http://localhost:5173/neon-drift) | 3D racing | Steer with A/D or Left/Right. Use S or Down to brake. |
| [Orb Rush](http://localhost:5173/orb-rush) | 3D action | Move with WASD or the arrow keys. Collect five crystals before the rival. |
| [Tennis](http://localhost:5173/match) | Sports | Space to start and swing, mouse to aim. Webcam and motion-sensor input are optional. |
| [Signal Duel](http://localhost:5173/signal-duel) | Mind games | Choose Flare, Echo, or Shield over seven rounds. |
| [Tile Tactics](http://localhost:5173/tile-tactics) | Strategy | Place X on the grid and make three in a row. Complete three boards per match. |

## Create a game

Open the [Game Studio](http://localhost:5173/create) from the top navigation. Describe what you want to play and launch a matching arcade game, or build a version of Neon Drift, Orb Rush, Signal Duel, or Tile Tactics. Choose a title, round count, and rival difficulty. Your versions appear in the arcade on this browser and can be shared by link. Custom games use a local rival and do not earn rewards or count toward the Bilt circuit.

## Run locally

Use Python 3.10+ and Node 22+. The launcher creates `.env` from the template when needed.

```sh
bash start-local.sh
```

Open [the player profile](http://localhost:5173/profile) for Whop sign-in, progress and rewards.

Open [the Ketchup lobby](http://localhost:5173). The [game server](http://localhost:8000/health) listens on port 8000. Games have local opponents so a slow model or unavailable server does not stop play.

Set `ANTHROPIC_API_KEY` in the server's environment or the root `.env` to use Claude. Haiku reads events and optional Tennis frames. Sonnet designs and revises rival tactics. Browsers keep the game rules and apply legal tactics locally.

## Sponsor integrations

| Sponsor | Role in Ketchup | Setup |
| --- | --- | --- |
| **Bilt** | The Bilt Arcade Circuit awards 150 Ketchup points for completing a round in Tennis, Signal Duel, and Tile Tactics on the same day. Earned points appear in the rewards panel. | `BILT_DEMO=1` enables clearly labeled sample redemptions. For partner orders, turn demo mode off and configure the order URL and credential from the Bilt track guide. Ketchup points are arcade credits. |
| **Whop** | Ketchup Rival Pass saves separate rival profiles for each game and restores them between matches. Players start as guests and can carry progress over via Whop sign-in when configured. | Set `WHOP_API_KEY`, `WHOP_COMPANY_ID`, and `WHOP_WEBHOOK_SECRET` for hosted checkout and verified fulfillment. Set `WHOP_CLIENT_ID` and `WHOP_CLIENT_SECRET` for your Whop OAuth app, enable `oauth:token_exchange`, and register the exact server callback URL in `WHOP_REDIRECT_URI`. For local development, use `http://localhost:8000/auth/whop/callback`. Sandbox is the default. Set `WHOP_VARIANT_ID` to reuse an existing pass. Automatic returns require an HTTPS client URL. |
| **String** | String Browser drives the arcade through the same inputs players use. It checks the five games and the daily circuit bonus on a single guest profile. The longer tennis bots test different play styles. | Set `STRING_API_KEY` and `GAME_URL` to a reachable Netlify site or preview. Run `npm run smoke` or `npm run bots` from `playtest/`. |
| **Netlify** | Serves the game client, game deep links, and cacheable bundles. A preview can be the target for the String arcade checks. | Use the root `netlify.toml` and set `VITE_AGENT_WS_URL` to the game server's secure WebSocket URL. |

Guest progress and free in-match adaptation are on in the local template. Rival Pass adds cross-match memory. The local Bilt demo does not send partner orders.

## Verify or deploy

```sh
(cd client && npm ci && npm run build)
(cd agents && ./.venv/bin/python -m pytest -q)
(cd playtest && npm ci && npm run smoke:local)
```

Deploy the client to Netlify and run the Python service on a host with long-lived WebSockets and a persistent `agents/data/` directory. Set `APP_ORIGINS` to the client origins, including any preview you want to test. Store Claude, Whop, Bilt, and session credentials on the server. Keep String credentials in the environment that runs the playtests.

See [server configuration](agents/docs/running.md) and the [game protocol](agents/docs/api.md) for development details.
