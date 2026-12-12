# client/ (the games and the lobby)

Follow the root AGENTS.md. Specific to this folder:

- Pages: `index.html` → `src/lobby`, `match.html` → `src/matchMain.tsx`, `hardware.html` → `src/main.tsx`. Signal Duel and Tile Tactics share `src/arcade`. Neon Drift and Orb Rush share `src/three-games`. A new page needs an entry in `vite.config.ts` (`build.rollupOptions.input` and the dev rewrite) and in `../netlify.toml`.
- Talk to the server only through `src/account/api.ts` and `src/account/WhopAccount.ts`. Game sockets get `withSession(url)` so the server knows the player and their time zone.
- Game rules live in `src/engine/` with no UI, so they stay testable.
- Keep `window.__arenaBot` (in `LiveMatchView.tsx`) read-only and stable: the playtest bots read the match through it.
- The stadium's lettering is swapped at load in `src/scene/CourtStadium.tsx` (`VITE_ARENA_BRAND`, default BILT).
- Every screen handles: loading, server offline, signed out, free plan, paid plan.
