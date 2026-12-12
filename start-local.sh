#!/usr/bin/env bash
# Run the whole app locally: the agent server on :8000 and the games on :5173.
# Needs Python 3.10+ and Node 22+. Ctrl+C stops both.
set -euo pipefail
cd "$(dirname "$0")"

[ -f .env ] || { cp .env.example .env; echo "Created .env from .env.example (add keys there when you have them)."; }

echo "▸ Agent server: installing Python packages…"
cd agents
[ -d .venv ] || python3 -m venv .venv
./.venv/bin/python -m pip install -q -r requirements.txt
SPONSOR_DEMO="${SPONSOR_DEMO:-1}" NPC_GUEST_PROGRESS="${NPC_GUEST_PROGRESS:-1}" BILT_DEMO="${BILT_DEMO:-1}" ./.venv/bin/python -m server &
SERVER=$!
CLIENT=
trap 'kill "$SERVER" ${CLIENT:+"$CLIENT"} 2>/dev/null || true' EXIT
trap 'exit 130' INT TERM
cd ..

echo "▸ Games: installing Node packages…"
cd client
npm install --no-audit --no-fund --loglevel=error
npm run dev -- --strictPort --open / &
CLIENT=$!
cd ..

echo
echo "  Ketchup      http://localhost:5173/"
echo "  Profile      http://localhost:5173/profile"
echo "  Sponsor desk http://localhost:5173/sponsor"
echo "  Create game  http://localhost:5173/create"
echo "  Tennis       http://localhost:5173/match"
echo "  Signal Duel  http://localhost:5173/signal-duel"
echo "  Tile Tactics http://localhost:5173/tile-tactics"
echo "  Neon Drift   http://localhost:5173/neon-drift"
echo "  Orb Rush     http://localhost:5173/orb-rush"
echo "  Server       http://localhost:8000/health"
echo
wait
