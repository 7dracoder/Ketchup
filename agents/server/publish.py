"""Publishing a sponsored game off Ketchup: embed, share links, web game portals, and itch.io.

Every outside link carries `src=<source>` so the sponsor desk can show plays per platform.
The only outside call is the optional itch.io key check; uploads themselves use itch.io's
`butler` CLI, which needs a machine of the owner's, not a serverless function.

Settings (environment):

    ITCHIO_API_KEY   optional itch.io API key (Account settings > API keys). Unset: "connect itch.io".
"""
from __future__ import annotations

import os
from typing import Any

import httpx

ITCHIO_API_KEY = os.environ.get("ITCHIO_API_KEY", "")

SHARES = ("x", "facebook", "reddit", "linkedin", "whatsapp", "telegram", "discord")
PORTALS: list[dict[str, Any]] = [
    {"id": "itch", "name": "itch.io", "submit": "https://itch.io/game/new",
     "steps": ["Kind of project: HTML", "Upload the zip and tick 'This file will be played in the browser'",
               "Viewport 1280 x 720, enable the fullscreen button", "Add the cover image and publish"]},
    {"id": "crazygames", "name": "CrazyGames", "submit": "https://developer.crazygames.com/",
     "steps": ["Create a developer account and a new game", "Upload the zip as an HTML5 build",
               "Their review asks for their SDK and self-hosted files; this build loads the hosted game"]},
    {"id": "poki", "name": "Poki", "submit": "https://developers.poki.com/",
     "steps": ["Apply through Poki for Developers", "Share the direct link for review first",
               "Poki requires its SDK and self-hosted files before release"]},
    {"id": "gamedistribution", "name": "GameDistribution", "submit": "https://developer.gamedistribution.com/",
     "steps": ["Create a game in the developer portal", "Upload the zip as HTML5",
               "Their SDK is required for monetized release"]},
    {"id": "newgrounds", "name": "Newgrounds", "submit": "https://www.newgrounds.com/projects/games",
     "steps": ["New project > HTML5 game", "Upload the zip and set 1280 x 720", "Submit for the portal"]},
]
SOURCES = frozenset({"direct", "embed", *SHARES, *(p["id"] for p in PORTALS)})


def source_tag(value: Any) -> str:
    """A known platform name, or "other". Never trusted as anything but a label."""
    return value if isinstance(value, str) and value in SOURCES else "other"


async def itch_status(client: httpx.AsyncClient | None = None) -> dict[str, Any]:
    """Is an itch.io key connected, and whose is it? Never raises; the key is never returned."""
    if not ITCHIO_API_KEY:
        return {"connected": False, "user": None}
    owns = client is None
    client = client or httpx.AsyncClient(timeout=8)
    try:
        reply = await client.get("https://itch.io/api/1/key/me", headers={"Authorization": f"Bearer {ITCHIO_API_KEY}"})
        user = (reply.json().get("user") or {}) if reply.is_success else {}
    except (httpx.HTTPError, ValueError):
        user = {}
    finally:
        if owns:
            await client.aclose()
    return {"connected": bool(user), "user": user.get("username")}
