# agents/ (the agent server)

Follow the root AGENTS.md. Specific to this folder:

- Run everything from `agents/`: `./.venv/bin/python -m server`, `./.venv/bin/python -m pytest -q`.
- `server/session.py` runs one match. Gates for the free plan are `self.adaptive` checks in `_want_read`, `_maybe_adapt`, `_warm_watcher` and `_prepare_adapter`. Keep any new model-calling path behind the same check.
- Per-player data lives under `data/` (git-ignored): `profiles/`, `progress/`, `designs/`, `entitlements.json`. Writes go through a temp file and `replace` so a crash never leaves half a file.
- New server settings are environment variables with a default, read in one module, and listed in `docs/running.md`.
- A new HTTP route belongs in `server/app.py` and must work for a signed-out player (return a clear 401 or a guest view, never a stack trace).
