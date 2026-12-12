"""The retention loop: streaks, a daily goal, points and milestones.

Everything is worked out from messages the server already sees (`setup` and
`round_end`), so a game needs no extra code to take part. One JSON file per
signed-in player:

    <data>/progress/<user id>.json

Days are the player's own calendar days: the game passes its UTC offset in
minutes (`tz` on the socket URL), so a streak doesn't break at UTC midnight.
"""
from __future__ import annotations

import datetime as dt
import hashlib
import json
import re
import threading
from . import hosted
from pathlib import Path
from typing import Any

POINTS = {
    "round_played": 10,
    "round_won": 25,
    "daily_goal": 100,
}

# (days in a row, bonus points, name)
MILESTONES: list[tuple[int, int, str]] = [
    (3, 150, "Warming up"),
    (7, 500, "One full week"),
    (14, 1200, "Two weeks strong"),
    (30, 3000, "Monthly regular"),
]

# The goal of the day is the same for everyone and changes at local midnight.
GOALS: list[dict[str, Any]] = [
    {"id": "play_5", "title": "Play 5 rounds", "metric": "rounds", "target": 5},
    {"id": "win_3", "title": "Win 3 rounds against your rival", "metric": "wins", "target": 3},
    {"id": "streak_2", "title": "Win 2 rounds in a row", "metric": "win_run", "target": 2},
    {"id": "adapted_win", "title": "Win a round after your rival changed its plan", "metric": "adapted_wins", "target": 1},
    {"id": "play_10", "title": "Play 10 rounds", "metric": "rounds", "target": 10},
]

CIRCUIT_GAMES = ("tennis", "signal-duel", "tile-tactics")
CIRCUIT_BONUS = 150

LEDGER_KEEP = 40
_lock = threading.Lock()


def _safe(text: str) -> str:
    return re.sub(r"[^A-Za-z0-9_-]+", "_", text).strip("_")[:80] or "x"


def local_day(tz_minutes: int = 0, now: dt.datetime | None = None) -> dt.date:
    now = now or dt.datetime.now(dt.timezone.utc)
    return (now + dt.timedelta(minutes=max(-840, min(840, tz_minutes)))).date()


def goal_for(day: dt.date) -> dict[str, Any]:
    index = int(hashlib.sha256(day.isoformat().encode()).hexdigest(), 16) % len(GOALS)
    return dict(GOALS[index])


def _blank() -> dict[str, Any]:
    return {
        "points": 0, "lifetime_points": 0,
        "streak": 0, "best_streak": 0, "last_day": None,
        "rounds": 0, "wins": 0, "matches": 0,
        "milestones": [], "ledger": [], "today": None, "redeemed": [], "freezes": 0,
    }


class ProgressStore:
    def __init__(self, folder: Path) -> None:
        self.folder = Path(folder)

    def path(self, user_id: str) -> Path:
        return self.folder / f"{_safe(user_id)}.json"

    def load(self, user_id: str) -> dict[str, Any]:
        if hosted.enabled:
            return {**_blank(), **(hosted.read("progress", user_id) or {})}
        try:
            data = json.loads(self.path(user_id).read_text(encoding="utf-8"))
            if isinstance(data, dict):
                return {**_blank(), **data}
        except (OSError, ValueError):
            pass
        return _blank()

    def _write(self, user_id: str, data: dict[str, Any]) -> None:
        if hosted.enabled:
            hosted.write("progress", user_id, data)
            return
        self.folder.mkdir(parents=True, exist_ok=True)
        path = self.path(user_id)
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(data, indent=2), encoding="utf-8")
        tmp.replace(path)

    # ------------------------------------------------------------ updates

    @staticmethod
    def _earn(data: dict[str, Any], points: int, why: str, day: dt.date) -> None:
        data["points"] += points
        data["lifetime_points"] += points
        data["ledger"] = ([{"day": day.isoformat(), "points": points, "why": why}] + data["ledger"])[:LEDGER_KEEP]

    @staticmethod
    def _today(data: dict[str, Any], day: dt.date) -> dict[str, Any]:
        today = data.get("today")
        if not today or today.get("day") != day.isoformat():
            goal = goal_for(day)
            today = data["today"] = {
                "day": day.isoformat(), "goal": goal, "progress": 0, "done": False,
                "rounds": 0, "wins": 0, "win_run": 0, "best_run": 0, "adapted_wins": 0, "games": [],
            }
        return today

    def _touch_day(self, data: dict[str, Any], day: dt.date) -> list[str]:
        """Count today toward the streak. Returns any notes worth showing."""
        notes: list[str] = []
        last = data.get("last_day")
        if last == day.isoformat():
            return notes
        gap = (day - dt.date.fromisoformat(last)).days if last else None
        if gap == 1:
            data["streak"] += 1
        elif gap == 2 and data.get("freezes", 0) > 0:
            data["freezes"] -= 1  # a streak freeze covers the missed day
            data["streak"] += 1
            notes.append("A streak freeze saved your streak.")
        else:
            data["streak"] = 1
        data["last_day"] = day.isoformat()
        data["best_streak"] = max(data["best_streak"], data["streak"])
        for days, bonus, name in MILESTONES:
            key = f"streak_{days}"
            if data["streak"] >= days and key not in data["milestones"]:
                data["milestones"].append(key)
                self._earn(data, bonus, f"{name}: {days}-day streak", day)
                notes.append(f"{name}! +{bonus} points")
        return notes

    def _check_goal(self, data: dict[str, Any], today: dict[str, Any], day: dt.date) -> None:
        goal = today["goal"]
        metric = goal["metric"]
        value = len(today["games"]) if metric == "games" else (
            today["best_run"] if metric == "win_run" else today.get(metric, 0))
        today["progress"] = min(value, goal["target"])
        if not today["done"] and value >= goal["target"]:
            today["done"] = True
            self._earn(data, POINTS["daily_goal"], f"Daily goal: {goal['title']}", day)

    def match_started(self, user_id: str, game: str, tz: int = 0) -> None:
        with _lock, hosted.transaction(user_id):
            data, day = self.load(user_id), local_day(tz)
            today = self._today(data, day)
            self._touch_day(data, day)
            data["matches"] += 1
            if game not in today["games"]:
                today["games"].append(game)
            self._check_goal(data, today, day)
            self._write(user_id, data)

    def round_ended(self, user_id: str, game: str, won: bool, after_adapting: bool, tz: int = 0,
                    bonus: tuple[int, str] | None = None) -> None:
        with _lock, hosted.transaction(user_id):
            data, day = self.load(user_id), local_day(tz)
            today = self._today(data, day)
            self._touch_day(data, day)
            data["rounds"] += 1
            today["rounds"] += 1
            self._earn(data, POINTS["round_played"], f"Played a round of {game}", day)
            if won:
                data["wins"] += 1
                today["wins"] += 1
                today["win_run"] += 1
                today["best_run"] = max(today["best_run"], today["win_run"])
                if after_adapting:
                    today["adapted_wins"] += 1
                self._earn(data, POINTS["round_won"], f"Won a round of {game}", day)
            else:
                today["win_run"] = 0
            if game not in today["games"]:
                today["games"].append(game)
            completed = today.setdefault("circuit_games", [])
            if game in CIRCUIT_GAMES and game not in completed:
                completed.append(game)
                if len(completed) == len(CIRCUIT_GAMES):
                    self._earn(data, CIRCUIT_BONUS, "Completed the Bilt Arcade Circuit", day)
            self._check_goal(data, today, day)
            if bonus:
                self._earn(data, bonus[0], f"Sponsored by {bonus[1]}", day)
            self._write(user_id, data)

    def spend(self, user_id: str, points: int, why: str, record: dict[str, Any], tz: int = 0,
              add_freeze: bool = False) -> dict[str, Any] | None:
        """Take points for a reward. None when the balance is too low."""
        with _lock, hosted.transaction(user_id):
            data, day = self.load(user_id), local_day(tz)
            if data["points"] < points:
                return None
            data["points"] -= points
            if add_freeze:
                data["freezes"] = data.get("freezes", 0) + 1
            data["ledger"] = ([{"day": day.isoformat(), "points": -points, "why": why}] + data["ledger"])[:LEDGER_KEEP]
            data["redeemed"] = ([record] + data.get("redeemed", []))[:50]
            self._write(user_id, data)
            return data

    # ------------------------------------------------------------ reading

    def summary(self, user_id: str, tz: int = 0) -> dict[str, Any]:
        data, day = self.load(user_id), local_day(tz)
        today = data.get("today") if (data.get("today") or {}).get("day") == day.isoformat() else None
        if today is None:
            goal = goal_for(day)
            today = {"day": day.isoformat(), "goal": goal, "progress": 0, "done": False}
        last = data.get("last_day")
        allowed_gap = 2 if data.get("freezes", 0) > 0 else 1
        alive = bool(last) and dt.date.fromisoformat(last) >= day - dt.timedelta(days=allowed_gap)
        streak = data["streak"] if alive else 0
        upcoming = [m for m in MILESTONES if f"streak_{m[0]}" not in data["milestones"]]
        nxt = upcoming[0] if upcoming else None
        return {
            "points": data["points"],
            "lifetime_points": data["lifetime_points"],
            "streak": streak,
            "best_streak": data["best_streak"],
            "played_today": last == day.isoformat(),
            "rounds": data["rounds"],
            "wins": data["wins"],
            "matches": data["matches"],
            "freezes": data.get("freezes", 0),
            "today": {k: today[k] for k in ("day", "goal", "progress", "done")},
            "circuit": {"games": CIRCUIT_GAMES, "completed": today.get("circuit_games", []),
                        "bonus": CIRCUIT_BONUS},
            "next_milestone": {"days": nxt[0], "bonus": nxt[1], "name": nxt[2]} if nxt else None,
            "milestones": [{"days": d, "bonus": b, "name": n, "earned": f"streak_{d}" in data["milestones"]} for d, b, n in MILESTONES],
            "ledger": data["ledger"][:12],
            "redeemed": data.get("redeemed", [])[:10],
        }
