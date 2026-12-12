"""What points can buy.

    streak_freeze   kept on the player's account; covers one missed day so the streak survives
    bilt_reward     sent to Bilt (see bilt.py). Listed only as available when Bilt is connected.
"""
from __future__ import annotations

import os
import time
from typing import Any

from . import bilt

BILT_COST = int(os.environ.get("BILT_REWARD_POINTS", "1000"))
BILT_TITLE = os.environ.get("BILT_REWARD_TITLE", "$5 Bilt reward")
BILT_CENTS = int(os.environ.get("BILT_REWARD_CENTS", "500"))
FREEZE_COST = 300
MAX_FREEZES = 2


def catalog(progress: dict[str, Any] | None) -> list[dict[str, Any]]:
    points = (progress or {}).get("points", 0)
    freezes = (progress or {}).get("freezes", 0)
    bilt_mode = bilt.mode()
    items = [
        {
            "id": "streak_freeze", "title": "Streak freeze",
            "about": "Miss a day without losing your streak. Used automatically.",
            "cost": FREEZE_COST, "kind": "in_game",
            "owned": freezes, "available": freezes < MAX_FREEZES,
            "why_not": None if freezes < MAX_FREEZES else f"You can hold {MAX_FREEZES} at a time.",
        },
        {
            "id": "bilt_reward", "title": BILT_TITLE,
            "about": "Redeem Ketchup points for a Bilt reward." if bilt_mode == "live" else
                     "Try a sample redemption using Ketchup points.",
            "cost": BILT_COST, "kind": "bilt", "mode": bilt_mode,
            "available": bilt_mode != "off",
            "why_not": None if bilt_mode != "off" else "Real rewards are coming soon.",
        },
    ]
    for item in items:
        item["affordable"] = points >= item["cost"]
    return items


def record(item_id: str, status: str, extra: dict[str, Any] | None = None) -> dict[str, Any]:
    return {"id": item_id, "status": status, "at": time.strftime("%Y-%m-%d %H:%M:%S"), **(extra or {})}
