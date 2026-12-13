"""Game Studio's made games: the code-only builder, the cover art and where games are kept.

A made game is a spec (see `contract.check_game_spec`) that the client's generic
engine runs. Each saved game keeps its spec, its `setup` and its cover SVG together,
so deleting the game removes its thumbnail too. Hosted servers keep games in Postgres;
local development keeps one JSON file per game under `data/made_games/`.
"""
from __future__ import annotations

import datetime as dt
import json
import os
import re
import secrets
import time
from html import escape
from pathlib import Path
from typing import Any

from . import hosted
from .contract import GAME_ART, check_game_spec, game_setup

GAME_ID = re.compile(r"^made-[a-z0-9]{10}$")
# Model builds per player per UTC day. Past the limit the code-only builder answers instead.
FREE_DAILY = int(os.environ.get("NPC_STUDIO_FREE_DAILY", "3"))
PRO_DAILY = int(os.environ.get("NPC_STUDIO_PRO_DAILY", "40"))
MAX_GAMES_PER_PLAYER = 24

# ------------------------------------------------------------------ code-only builder

_MODE_WORDS = {
    "runner": ("race", "racing", "run", "runner", "running", "rooftop", "rooftops", "parkour", "jump", "jumping",
               "platform", "sprint", "dash", "chase", "marathon", "obstacle", "hurdle", "skate", "ski"),
    "dodge": ("space", "shooter", "shoot", "shooting", "asteroid", "asteroids", "meteor", "meteors", "dodge",
              "dodging", "alien", "aliens", "laser", "blaster", "galaxy", "rocket", "invaders", "bullet"),
    "timing": ("cook", "cooking", "kitchen", "chef", "bake", "baking", "timing", "timer", "rhythm", "beat",
               "flip", "pancake", "pancakes", "burger", "burgers", "recipe", "press", "music", "drum"),
    "arena": ("collect", "collecting", "gather", "grab", "arena", "catch", "garden", "harvest", "treasure",
              "hunt", "maze", "pick", "orb", "orbs", "fish", "fishing", "snack"),
}
_THINGS = {
    # word: (role, shape, name)
    "asteroid": ("hazard", "rock", "Asteroid"), "asteroids": ("hazard", "rock", "Asteroid"),
    "meteor": ("hazard", "rock", "Meteor"), "rock": ("hazard", "rock", "Rock"), "rocks": ("hazard", "rock", "Rock"),
    "alien": ("hazard", "ghost", "Alien"), "aliens": ("hazard", "ghost", "Alien"), "ghost": ("hazard", "ghost", "Ghost"),
    "fire": ("hazard", "flame", "Fire"), "lava": ("hazard", "flame", "Lava"), "burn": ("hazard", "flame", "Burn"),
    "chimney": ("hazard", "crate", "Chimney"), "chimneys": ("hazard", "crate", "Chimney"),
    "vent": ("hazard", "crate", "Vent"), "crate": ("hazard", "crate", "Crate"), "box": ("hazard", "crate", "Box"),
    "cloud": ("hazard", "cloud", "Storm cloud"), "storm": ("hazard", "cloud", "Storm cloud"),
    "bomb": ("hazard", "ball", "Bomb"), "spike": ("hazard", "bolt", "Spike"), "lightning": ("hazard", "bolt", "Lightning"),
    "star": ("pickup", "star", "Star"), "stars": ("pickup", "star", "Star"), "coin": ("pickup", "coin", "Coin"),
    "coins": ("pickup", "coin", "Coin"), "gem": ("pickup", "gem", "Gem"), "gems": ("pickup", "gem", "Gem"),
    "crystal": ("pickup", "gem", "Crystal"), "fuel": ("pickup", "drop", "Fuel"), "water": ("pickup", "drop", "Water"),
    "heart": ("pickup", "heart", "Heart"), "hearts": ("pickup", "heart", "Heart"), "leaf": ("pickup", "leaf", "Leaf"),
    "egg": ("pickup", "egg", "Egg"), "eggs": ("pickup", "egg", "Egg"), "burger": ("pickup", "burger", "Burger"),
    "burgers": ("pickup", "burger", "Burger"), "pancake": ("pickup", "egg", "Pancake"),
    "pancakes": ("pickup", "egg", "Pancake"), "steak": ("pickup", "pan", "Steak"), "pan": ("pickup", "pan", "Pan"),
    "fish": ("pickup", "fish", "Fish"), "orb": ("pickup", "ring", "Orb"), "orbs": ("pickup", "ring", "Orb"),
    "ring": ("pickup", "ring", "Ring"), "rings": ("pickup", "ring", "Ring"), "battery": ("pickup", "bolt", "Battery"),
}
_ACTORS = {"car": "car", "kart": "car", "cat": "cat", "robot": "robot", "ship": "ship", "rocket": "ship",
           "chef": "chef", "ghost": "ghost", "fish": "fish", "runner": "runner", "ninja": "runner"}
_THEME_WORDS = {
    "neon": ("space", "night", "neon", "galaxy", "cyber", "alien", "laser", "city", "rooftop", "rooftops"),
    "ember": ("cook", "cooking", "kitchen", "fire", "lava", "volcano", "bake", "chef", "burger"),
    "meadow": ("garden", "forest", "farm", "jungle", "harvest", "leaf", "park"),
    "ocean": ("ocean", "sea", "water", "fish", "beach", "ice", "snow", "winter"),
}
_VERBS = {"dodging", "dodge", "timing", "collect", "collecting", "avoid", "avoiding", "shooting", "gather", "gathering",
          "play", "playing", "jumping", "running", "grab", "grabbing", "catching"}
_TITLE_ENDS = {"runner": "Run", "dodge": "Blaster", "arena": "Grab", "timing": "Rush"}
_NUMBERS = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9}
_FILLER = {"a", "an", "the", "game", "games", "where", "with", "and", "of", "in", "on", "for", "to", "make", "me",
           "build", "create", "i", "want", "my", "round", "rounds", "that", "you", "some", "it", "is", "about",
           "please", "like", "style", "fun", "quick", "simple", *(_NUMBERS), "1", "2", "3", "4", "5", "6", "7", "8", "9"}


def keyword_spec(idea: str, base: dict[str, Any] | None = None) -> dict[str, Any]:
    """A new game from the words of the idea, with no model. Used when Claude is off, busy or out of builds."""
    words = re.findall(r"[a-z0-9]+", idea.lower())
    scores = {mode: sum(word in options for word in words) for mode, options in _MODE_WORDS.items()}
    mode = max(scores, key=scores.get) if any(scores.values()) else (base or {}).get("mode") or \
        ("runner", "dodge", "arena", "timing")[sum(map(ord, idea)) % 4]
    rounds = (base or {}).get("rounds", 3)
    count = re.search(r"\b([1-9]|one|two|three|four|five|six|seven|eight|nine)[\s-]*rounds?\b", idea.lower())
    if count:
        rounds = int(count.group(1)) if count.group(1).isdigit() else _NUMBERS[count.group(1)]
    named = re.search(r"\b(?:called|named|title[d]?)\s+[\"“']?([^\"”'.,!?]{2,44})", idea, re.I)
    if named:
        title = named.group(1).strip()
    elif base and base.get("title"):
        title = base["title"]
    else:
        keep = [w for w in re.findall(r"[A-Za-z][A-Za-z']*", idea) if w.lower() not in _FILLER | _VERBS]
        title = " ".join(w.capitalize() for w in keep[:3])
        if len(keep) < 2:
            title = f"{title} {_TITLE_ENDS[mode]}".strip()
    entities, seen = [], set()
    for word in words:
        if word in _THINGS and _THINGS[word][2] not in seen:
            role, shape, name = _THINGS[word]
            seen.add(name)
            entities.append({"id": name, "name": name, "role": role, "shape": shape,
                             "points": 2 if role == "pickup" else -1, "rate": 1.1, "speed": 1.2})
    if base and not entities:
        entities = base.get("entities", [])
    if mode == "timing" and not any(e["role"] == "pickup" for e in entities):
        entities.append({"id": "dish", "name": "Dish", "role": "pickup", "shape": "pan", "points": 3})
    level = "expert" if re.search(r"\b(hard|harder|tough|expert)\b", idea, re.I) else \
        "relaxed" if re.search(r"\b(easy|easier|relaxed|chill)\b", idea, re.I) else (base or {}).get("difficulty", "standard")
    theme = next((name for name, options in _THEME_WORDS.items() if any(w in options for w in words)),
                 (base or {}).get("theme") or "dusk")
    actor = next((_ACTORS[w] for w in words if w in _ACTORS), None)
    labels = {"runner": "Jump", "dodge": "Fire", "arena": "Dash", "timing": "Serve" if theme == "ember" else "Tap"}
    raw = {
        "title": title[:44], "mode": mode, "theme": theme, "rounds": rounds, "difficulty": level,
        "seconds": 30 if mode != "timing" else 25,
        "tagline": (idea.strip()[:1].upper() + idea.strip().rstrip(".")[1:88] + ".") if idea.strip() else "",
        "player": {"name": "You", **({"shape": actor} if actor else {})},
        "rival": {"name": "Rival", **({"shape": actor} if actor else {})},
        "action": {"kind": {"runner": "jump", "dodge": "shoot", "arena": "dash", "timing": "tap"}[mode], "label": labels[mode]},
        "entities": entities,
        "goal": {"kind": "distance" if mode == "runner" and re.search(r"\brace|racing|finish\b", idea, re.I) else "score"},
    }
    spec, _ = check_game_spec(raw)
    assert spec is not None
    return spec


# ------------------------------------------------------------------ cover art

def cover_svg(spec: dict[str, Any]) -> str:
    """A 764x338 cover in the lobby's style: a dark scene, a glowing grid floor and big lit shapes."""
    theme = GAME_ART["themes"][spec["theme"]]
    shapes = GAME_ART["shapes"]
    colors = theme["colors"]
    pickup = next(e for e in spec["entities"] if e["role"] == "pickup")
    hazard = next((e for e in spec["entities"] if e["role"] == "hazard"), pickup)
    seed = sum(map(ord, spec["title"]))
    stars = "".join(f'<circle cx="{(seed * (i + 7) * 37) % 764}" cy="{(seed * (i + 3) * 19) % 150}" r="{1 + i % 2}" '
                    f'fill="#faf8f6" opacity=".{3 + i % 5}"/>' for i in range(14))
    horizon = 236
    lines = "".join(f'<path d="M{382 + (x - 382) * .2:.0f} {horizon}L{x} 338" stroke="{colors[2]}" stroke-width="2" opacity=".55"/>'
                    for x in range(-300, 1100, 110))
    rows = "".join(f'<path d="M0 {y}H764" stroke="{colors[2]}" stroke-width="{1 + i}" opacity=".45"/>'
                   for i, y in enumerate((250, 272, 302)))

    def glow(ident: str, color: str) -> str:
        return (f'<radialGradient id="{ident}"><stop stop-color="{color}" stop-opacity=".75"/>'
                f'<stop offset=".45" stop-color="{color}" stop-opacity=".25"/><stop offset="1" stop-color="{color}" stop-opacity="0"/></radialGradient>')

    def thing(shape: str, color: str, x: float, y: float, size: float, tilt: int, halo: str, opacity: float = 1) -> str:
        scale = size / 24
        return (f'<circle cx="{x:.0f}" cy="{y:.0f}" r="{size * .85:.0f}" fill="url(#{halo})" opacity="{opacity}"/>'
                f'<ellipse cx="{x:.0f}" cy="{horizon + 14 + size * .1:.0f}" rx="{size * .45:.0f}" ry="{size * .07:.0f}" fill="#101015" opacity=".55"/>'
                f'<g opacity="{opacity}" transform="translate({x:.0f} {y:.0f}) rotate({tilt}) scale({scale:.3f}) translate(-12 -12)" filter="url(#g)">'
                f'<path d="{shapes[shape]}" fill="{color}"/>'
                f'<path d="{shapes[shape]}" fill="url(#shine)"/></g>')

    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 764 338" width="764" height="338">'
        '<defs>'
        f'<linearGradient id="sky" x2="0" y2="1"><stop stop-color="{theme["sky"][0]}"/><stop offset="1" stop-color="{theme["sky"][1]}"/></linearGradient>'
        f'<linearGradient id="floor" x2="0" y2="1"><stop stop-color="{colors[1]}" stop-opacity=".35"/><stop offset="1" stop-color="{theme["floor"]}"/></linearGradient>'
        '<linearGradient id="shine" x2="0" y2="1"><stop stop-color="#faf8f6" stop-opacity=".6"/>'
        '<stop offset=".4" stop-color="#faf8f6" stop-opacity="0"/><stop offset="1" stop-color="#101015" stop-opacity=".4"/></linearGradient>'
        + glow("h0", colors[0]) + glow("h1", colors[1]) + glow("h2", colors[2]) +
        '<filter id="g" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="1.4" result="b"/>'
        '<feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>'
        '</defs>'
        '<rect width="764" height="338" fill="url(#sky)"/>'
        f'{stars}<circle cx="560" cy="70" r="230" fill="url(#h1)" opacity=".35"/><circle cx="170" cy="60" r="200" fill="url(#h0)" opacity=".3"/>'
        f'<path d="M0 {horizon}H764V338H0Z" fill="url(#floor)"/>{lines}{rows}'
        f'<path d="M0 {horizon}H764" stroke="{colors[2]}" stroke-width="3"/>'
        + thing(spec["rival"]["shape"], colors[1], 655, 150, 110, 8, "h1", .9)
        + thing(hazard["shape"], colors[1], 520, 92, 92, 14, "h1")
        + thing(pickup["shape"], colors[2], 430, 168, 96, -12, "h2")
        + thing(spec["player"]["shape"], colors[0], 250, 140, 190, -6, "h0")
        + f'<title>{escape(spec["title"])}</title></svg>'
    )


# ------------------------------------------------------------------ storage

def _folder(data_dir: Path) -> Path:
    folder = data_dir / "made_games"
    folder.mkdir(parents=True, exist_ok=True)
    return folder


class Games:
    def __init__(self, data_dir: Path):
        self.data_dir = data_dir
        self.quota: dict[str, int] = {}

    def _path(self, game_id: str) -> Path:
        return _folder(self.data_dir) / f"{game_id}.json"

    def get(self, game_id: str) -> dict[str, Any] | None:
        if not GAME_ID.match(game_id):
            return None
        if hosted.enabled:
            return hosted.read("made_games", game_id)
        path = self._path(game_id)
        try:
            return json.loads(path.read_text(encoding="utf-8")) if path.is_file() else None
        except (OSError, ValueError):
            return None

    def mine(self, owner: str) -> list[dict[str, Any]]:
        if hosted.enabled:
            records = hosted.find("made_games", "owner", owner)
        else:
            records = []
            for path in _folder(self.data_dir).glob("made-*.json"):
                try:
                    record = json.loads(path.read_text(encoding="utf-8"))
                except (OSError, ValueError):
                    continue
                if record.get("owner") == owner:
                    records.append(record)
        return sorted(records, key=lambda r: r.get("created", 0), reverse=True)

    def save(self, owner: str, spec: dict[str, Any], game_id: str | None = None) -> dict[str, Any]:
        """Store a new game, or replace the spec of one this owner made. Raises PermissionError otherwise."""
        now = time.time()
        if game_id:
            old = self.get(game_id)
            if old is None or old.get("owner") != owner:
                raise PermissionError("Only the creator can change this game.")
            created = old.get("created", now)
        else:
            if len(self.mine(owner)) >= MAX_GAMES_PER_PLAYER:
                raise OverflowError(f"You can keep up to {MAX_GAMES_PER_PLAYER} games. Delete one to make room.")
            game_id, created = "made-" + secrets.token_hex(5), now
        record = {"id": game_id, "owner": owner, "created": created, "updated": now, "spec": spec,
                  "setup": game_setup(game_id, spec), "cover": cover_svg(spec)}
        if hosted.enabled:
            with hosted.transaction("made:" + game_id):
                hosted.write("made_games", game_id, record)
        else:
            path = self._path(game_id)
            temp = path.with_suffix(".tmp")
            temp.write_text(json.dumps(record), encoding="utf-8")
            temp.replace(path)
        return record

    def delete(self, owner: str, game_id: str) -> None:
        """Delete a game and its cover. KeyError when missing, PermissionError when someone else made it."""
        record = self.get(game_id)
        if record is None:
            raise KeyError(game_id)
        if record.get("owner") != owner:
            raise PermissionError("Only the creator can delete this game.")
        if hosted.enabled:
            hosted.delete("made_games", game_id)
        else:
            self._path(game_id).unlink(missing_ok=True)

    def take_build(self, player: str, pro: bool) -> bool:
        """Spend one model build from today's allowance. False when none are left."""
        limit = PRO_DAILY if pro else FREE_DAILY
        key = f"{player}:{dt.datetime.now(dt.timezone.utc).date().isoformat()}"
        if hosted.enabled:
            with hosted.transaction("studio:" + key):
                used = (hosted.read("studio_quota", key) or {}).get("used", 0)
                if used >= limit:
                    return False
                hosted.write("studio_quota", key, {"used": used + 1})
                return True
        used = self.quota.get(key, 0)
        if used >= limit:
            return False
        self.quota[key] = used + 1
        return True


def public(record: dict[str, Any], owner: str | None = None) -> dict[str, Any]:
    """What a player sees of a game: everything except who made it, plus whether it is theirs."""
    return {"id": record["id"], "spec": record["spec"], "setup": record["setup"], "created": record.get("created"),
            "cover": f"/studio/games/{record['id']}/cover.svg", "mine": owner is not None and record.get("owner") == owner}
