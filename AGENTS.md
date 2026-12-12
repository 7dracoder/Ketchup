# AGENTS.md

Briefing for coding agents (Factory Droids and others). People should start with README.md.

## What this is

Ketchup is a browser arcade with Tennis, Neon Drift, Orb Rush, Signal Duel and Tile Tactics. The games share an opponent service that learns how players play.

| Folder | What | Language |
| --- | --- | --- |
| `agents/` | Agent server (FastAPI + WebSockets), JS/Python SDKs, docs, tests | Python 3.11+ |
| `client/` | Lobby and games, with optional Tennis sensor setup | React + Vite + TypeScript |
| `shared/` | Message types shared by the tennis client and the server | TypeScript |
| `playtest/` | Arcade checks and tennis bots in String Browser or local Chrome | Node 22 |
| `blender/` | 3D asset scripts | Python (Blender) |

## Commands

```bash
# server
cd agents && python -m venv .venv && ./.venv/bin/pip install -r requirements.txt
./.venv/bin/python -m server              # ws://localhost:8000/ws
./.venv/bin/python -m pytest -q           # all tests use fakes; no model or network calls

# client
cd client && npm install && npm run dev   # http://localhost:5173
npm run build                             # tsc --noEmit && vite build

# bots
cd playtest && npm install && npm run bots:local
```

## Done means

- `python -m pytest -q` passes in `agents/`.
- `npm run build` passes in `client/`.
- A new game's `setup` passes `server.contract.check_setup` (see `agents/examples/*/setup.json`).

## Rules

- Never commit secrets. Keys live in `.env` (see `.env.example`). Never print a key or put one in a log line.
- External services are wrapped in one module each. Change the call there, not at call sites:
  direct model calls `agents/server/claude.py`, sign-in `whop.py`, Pro checkout and webhook `billing.py`, rewards `bilt.py`, profiles `profiles.py`, streaks and points `progress.py`.
- The game never waits on the network: NPC choices go through `pick` locally. Keep it that way.
- The message contract is `agents/docs/api.md`. If you change a message, update the doc, `server/contract.py` and the tests together.
- UI uses the tokens and classes in `client/src/ui/theme.css`. Don't add a new colour or a UI library for one screen.
- Tests never call real services. Use `httpx.MockTransport` or the fakes in `agents/tests/fakes.py`.
