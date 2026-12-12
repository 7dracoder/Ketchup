"""Keeps each signed-in player's read across matches, so the opponent remembers them.

One small JSON file per player and game:

    <data>/profiles/<user id>/<game>.json
    {"values": {...}, "confidence": {...}, "matches": 3, "updated_at": "..."}

Only the values the current design still tracks are restored, so a game
whose setup changed keeps what still applies and drops the rest.
"""
from __future__ import annotations

import json
import re
import time
from pathlib import Path
from typing import Any

from . import hosted
from .interfaces import PlayerState


def _safe(text: str) -> str:
    return re.sub(r"[^A-Za-z0-9_-]+", "_", text).strip("_")[:80] or "x"


class ProfileStore:
    def __init__(self, folder: Path) -> None:
        self.folder = Path(folder)

    def path(self, user_id: str, game: str) -> Path:
        return self.folder / _safe(user_id) / f"{_safe(game.lower())}.json"

    def load(self, user_id: str, game: str) -> dict[str, Any] | None:
        if hosted.enabled:
            return self.games(user_id).get(_safe(game.lower()))
        path = self.path(user_id, game)
        if not path.is_file():
            return None
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None
        return data if isinstance(data, dict) else None

    def restore(self, user_id: str, game: str, player: PlayerState, names: list[str]) -> int:
        """Fill `player` from the saved profile. Returns how many values came back."""
        saved = self.load(user_id, game)
        if not saved:
            return 0
        values = saved.get("values") or {}
        confidence = saved.get("confidence") or {}
        restored = 0
        for name in names:
            value = values.get(name)
            if isinstance(value, (int, float)) and not isinstance(value, bool):
                player.values[name] = min(max(float(value), 0.0), 1.0)
                sure = confidence.get(name)
                if isinstance(sure, (int, float)):
                    player.confidence[name] = min(max(float(sure), 0.0), 1.0)
                restored += 1
        return restored

    def save(self, user_id: str, game: str, player: PlayerState, *, count_match: bool = False,
             labels: dict[str, dict[str, str]] | None = None) -> Path | None:
        """Write the player's current read. Nothing is written before the first read.

        `count_match` adds one to the match count. The session passes it on
        the first save of each match.
        """
        if not player.values:
            return None
        path = self.path(user_id, game)
        before = self.load(user_id, game) or {}
        values = dict(before.get("values") or {})
        values.update({k: round(float(v), 4) for k, v in player.values.items()})
        confidence = dict(before.get("confidence") or {})
        confidence.update({k: round(float(v), 4) for k, v in player.confidence.items()})
        about = dict(before.get("labels") or {})
        about.update(labels or {})
        record = {
            "values": values,
            "confidence": confidence,
            "labels": about,
            "matches": int(before.get("matches") or 0) + (1 if count_match else 0),
            "updated_at": time.strftime("%Y-%m-%d %H:%M:%S"),
        }
        if hosted.enabled:
            with hosted.transaction(user_id):
                games = self.games(user_id)
                games[path.stem] = record
                hosted.write("profiles", user_id, games)
            return path
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(record, indent=2), encoding="utf-8")
        tmp.replace(path)
        return path

    def games(self, user_id: str) -> dict[str, dict[str, Any]]:
        """Every game this player has a profile for, keyed by game name."""
        if hosted.enabled:
            return hosted.read("profiles", user_id) or {}
        folder = self.folder / _safe(user_id)
        out: dict[str, dict[str, Any]] = {}
        if folder.is_dir():
            for path in sorted(folder.glob("*.json")):
                try:
                    data = json.loads(path.read_text(encoding="utf-8"))
                except (OSError, ValueError):
                    continue
                if isinstance(data, dict):
                    out[path.stem] = data
        return out


def rival_notes(profile: dict[str, Any], limit: int = 6) -> list[dict[str, Any]]:
    """The habits the rival is surest about, as {name, label, value, confidence}. Likeness reads are left out."""
    labels = profile.get("labels") or {}
    confidence = profile.get("confidence") or {}
    rows = []
    for name, value in (profile.get("values") or {}).items():
        meta = labels.get(name) or {}
        if meta.get("kind") == "likeness" or name.startswith("like_"):
            continue
        rows.append({"name": name, "label": meta.get("label") or name.replace("_", " "),
                     "kind": meta.get("kind", "share"), "value": value,
                     "confidence": confidence.get(name, 0.0)})
    rows.sort(key=lambda r: (abs(r["value"] - 0.5) * (0.5 + r["confidence"])), reverse=True)
    return rows[:limit]
