"""Local sponsor accounts, campaign lifecycle and UTC award limits."""
from __future__ import annotations

import base64
import datetime as dt
import hashlib
import io
import json
import os
import re
import secrets
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Annotated, Literal

from PIL import Image
from . import hosted, publish
from pydantic import (BaseModel, ConfigDict, Field, HttpUrl, StringConstraints, TypeAdapter,
                      field_validator, model_validator)


LOGO_BYTES = 200 * 1024
BANNER_BYTES = 600 * 1024
DRAFT_MAX_BODY = 1_200_000


class Problem(Exception):
    def __init__(self, status: int, message: str):
        self.status, self.message = status, message


class Credentials(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(min_length=8, max_length=256)
    company: str = Field(default="", max_length=100)

    @field_validator("email")
    @classmethod
    def email_address(cls, value):
        value = value.strip().lower()
        if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", value):
            raise ValueError("Invalid email")
        return value


class DesignBrief(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    brand: str = Field(min_length=1, max_length=40)
    description: str = Field(min_length=1, max_length=400)
    audience: str = Field(min_length=1, max_length=120)
    request: str = Field(max_length=400)
    current: str = Field(max_length=500)


class World(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    game: Literal["sky-stack", "dash-run", "neon-drift"]
    gameTitle: str = Field(min_length=1, max_length=44)
    item: str = Field(min_length=1, max_length=18)
    setting: Literal["sunset", "midnight", "lagoon"]
    difficulty: Literal["relaxed", "standard", "expert"]
    message: str = Field(min_length=1, max_length=90)
    callout: str = Field(min_length=1, max_length=70)
    cta: str = Field(min_length=1, max_length=28)


class Draft(BaseModel):
    model_config = ConfigDict(strict=True, str_strip_whitespace=True, str_min_length=1, extra="forbid")
    brand: str = Field(max_length=40)
    description: str = Field(max_length=400)
    audience: str = Field(max_length=120)
    message: str = Field(max_length=90)
    callout: str = Field(max_length=70)
    tagline: str = Field(default="", min_length=0, max_length=32)  # the in-game callout burst
    # What the brand does, rotated as in-game comment bubbles.
    brand_lines: list[Annotated[str, StringConstraints(min_length=1, max_length=80)]] = Field(
        default_factory=list, max_length=12)
    cta: str = Field(max_length=28)
    url: str = Field(max_length=500)
    logo: str = Field(default="", min_length=0, max_length=LOGO_BYTES * 4 // 3 + 40)
    # An optional wide banner, shown between rounds in every game.
    banner: str = Field(default="", min_length=0, max_length=BANNER_BYTES * 4 // 3 + 40)
    color: str = Field(pattern=r"^#[a-fA-F0-9]{6}$")
    # Campaigns run in every game, made games included. Older drafts named one game; it is kept only as a record.
    game: Literal["all", "sky-stack", "dash-run", "tennis", "neon-drift", "orb-rush", "signal-duel", "tile-tactics",
                  "pulse-tiles"] = "all"
    gameTitle: str = Field(default="", min_length=0, max_length=44)
    item: str = Field(default="", min_length=0, max_length=18)
    setting: Literal["sunset", "midnight", "lagoon"] = "sunset"
    difficulty: Literal["relaxed", "standard", "expert"] = "standard"
    points: int = Field(ge=1, le=10)
    dailyCap: int = Field(ge=1, le=100)
    budget: int = Field(ge=1, le=100000)
    start: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    end: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")

    @model_validator(mode="after")
    def date_range(self):
        if dt.date.fromisoformat(self.start) > dt.date.fromisoformat(self.end):
            raise ValueError("End must be on or after start")
        return self

    @field_validator("url")
    @classmethod
    def https(cls, value):
        parsed = TypeAdapter(HttpUrl).validate_python(value)
        if (not value.lower().startswith("https://") or parsed.username or parsed.password
                or re.search(r"[\s\\\x00-\x1f]", value)):
            raise ValueError("Use an HTTPS link without credentials")
        return value

    @field_validator("logo")
    @classmethod
    def logo_image(cls, value):
        return image_upload(value, LOGO_BYTES, "Logo")

    @field_validator("banner")
    @classmethod
    def banner_image(cls, value):
        return image_upload(value, BANNER_BYTES, "Banner")


IMAGE_FORMATS = {"image/png": "PNG", "image/jpeg": "JPEG", "image/webp": "WEBP"}


def image_upload(value: str, limit: int, label: str) -> str:
    """A PNG, JPEG or WebP data URL whose bytes really are that type, static, under `limit` bytes and 4 megapixels."""
    if not value:
        return ""
    kind, _, data = value.partition(";base64,")
    kind = kind.removeprefix("data:")
    if not value.startswith("data:") or kind not in IMAGE_FORMATS or not data:
        raise ValueError(f"Use a PNG, JPEG or WebP {label.lower()}")
    try:
        raw = base64.b64decode(data, validate=True)
    except ValueError as exc:
        raise ValueError(f"{label} data must be base64") from exc
    if len(raw) > limit:
        raise ValueError(f"{label} exceeds {limit // 1024} KB")
    try:
        with Image.open(io.BytesIO(raw), formats=[IMAGE_FORMATS[kind]]) as image:
            if image.width * image.height > 4_000_000 or getattr(image, "is_animated", False):
                raise ValueError(f"Use a static {label.lower()} up to four megapixels")
            image.verify()
        with Image.open(io.BytesIO(raw), formats=[IMAGE_FORMATS[kind]]) as image:
            image.load()
    except (OSError, SyntaxError, Image.DecompressionBombError) as exc:
        raise ValueError(f"Invalid {label.lower()} image") from exc
    return value


def today():
    return dt.datetime.now(dt.timezone.utc).date().isoformat()


def digest(token):
    return hashlib.sha256(token.encode()).digest()


def campaign(row, day, public=False):
    fields = json.loads(row["draft"])
    if not row["payment"]:
        status = "draft"
    elif day > fields["end"] or row["issued"] >= fields["budget"]:
        status = "ended"
    elif row["paused"]:
        status = "paused"
    elif day < fields["start"]:
        status = "scheduled"
    else:
        status = "live"
    fields.update(slug=row["slug"], status=status)
    if public:
        # Each game visit picks among live campaigns weighted by the points they have left.
        fields["weight"] = max(0, fields["budget"] - row["issued"])
        for key in ("audience", "budget", "start", "end"):
            del fields[key]
    else:
        fields.update({key: row[key] for key in ("plays", "rounds", "issued", "clicks")})
    return fields


class PostgresCampaigns:
    """Use the same parameterized queries and transaction boundaries as local SQLite."""

    def __init__(self, connection):
        self.connection = connection

    def execute(self, sql, args=()):
        return self.connection.execute(sql.replace("?", "%s"), args)

    def executescript(self, sql):
        self.connection.execute(sql.replace(" BLOB", " BYTEA").replace("slug TEXT PRIMARY KEY",
                                "rowid BIGSERIAL, slug TEXT PRIMARY KEY"))


class Sponsors:
    def __init__(self, folder: Path):
        folder.mkdir(parents=True, exist_ok=True)
        self.demo = os.getenv("SPONSOR_DEMO") == "1"
        self.path = folder / ("sponsors-demo.db" if self.demo else "sponsors.db")
        with self.db() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS players (
                    handle TEXT PRIMARY KEY, player TEXT UNIQUE, name TEXT, salt BLOB, password BLOB);
                CREATE TABLE IF NOT EXISTS orgs (
                    email TEXT PRIMARY KEY, company TEXT, salt BLOB, password BLOB);
                CREATE TABLE IF NOT EXISTS tokens (
                    hash BLOB PRIMARY KEY, owner TEXT, expires INTEGER);
                CREATE TABLE IF NOT EXISTS campaigns (
                    slug TEXT PRIMARY KEY, owner TEXT, draft TEXT, approved INTEGER DEFAULT 0,
                    checkout TEXT UNIQUE, payment TEXT UNIQUE, paused INTEGER DEFAULT 0,
                    plays INTEGER DEFAULT 0, rounds INTEGER DEFAULT 0,
                    issued INTEGER DEFAULT 0, clicks INTEGER DEFAULT 0);
                CREATE TABLE IF NOT EXISTS daily (
                    slug TEXT, player TEXT, day TEXT, points INTEGER, PRIMARY KEY(slug, player, day));
                CREATE TABLE IF NOT EXISTS links (checkout TEXT PRIMARY KEY, url TEXT);
                CREATE TABLE IF NOT EXISTS sources (slug TEXT, source TEXT, plays INTEGER, PRIMARY KEY(slug, source));
            """)
            self.run_everywhere(db)

    @staticmethod
    def run_everywhere(db):
        """Campaigns used to name one game. Keep a copy of the table as it was, then let every campaign run in every game."""
        db.execute("CREATE TABLE IF NOT EXISTS campaigns_backup_one_game AS SELECT * FROM campaigns")
        for row in db.execute("SELECT slug, draft FROM campaigns").fetchall():
            draft = json.loads(row["draft"])
            if draft.get("game", "all") != "all":
                draft["game"] = "all"
                db.execute("UPDATE campaigns SET draft=? WHERE slug=?", (json.dumps(draft), row["slug"]))

    @contextmanager
    def db(self):
        if hosted.enabled:
            with hosted.pool.connection() as db:
                # Match SQLite's BEGIN IMMEDIATE for budget checks and checkout transitions.
                db.execute("SELECT pg_advisory_xact_lock(14922001)")
                yield PostgresCampaigns(db)
            return
        db = sqlite3.connect(self.path)
        db.row_factory = sqlite3.Row
        try:
            with db:
                db.execute("BEGIN IMMEDIATE")
                yield db
        finally:
            db.close()

    def authenticate(self, form: Credentials, register: bool):
        if register and not form.company.strip():
            raise Problem(422, "Enter your company name.")
        with self.db() as db:
            org = db.execute("SELECT * FROM orgs WHERE email=?", (form.email,)).fetchone()
        salt = org["salt"] if org else secrets.token_bytes(16)
        hashed = hashlib.scrypt(form.password.encode(), salt=salt, n=2**15, r=8, p=1, maxmem=64 << 20)
        with self.db() as db:
            if register:
                company = form.company.strip()
                if not db.execute("INSERT INTO orgs VALUES(?,?,?,?) ON CONFLICT(email) DO NOTHING",
                                  (form.email, company, salt, hashed)).rowcount:
                    raise Problem(409, "Email already registered.")
            elif not org or not secrets.compare_digest(hashed, org["password"]):
                raise Problem(401, "Invalid email or password.")
            else:
                company = org["company"]
            token = secrets.token_urlsafe(32)
            db.execute("DELETE FROM tokens WHERE expires<=?", (time.time(),))
            db.execute("INSERT INTO tokens VALUES(?,?,?)", (digest(token), form.email, int(time.time()) + 86400))
            return {"token": token, "company": company}

    def owner(self, header, logout=False):
        scheme, _, token = header.partition(" ")
        if scheme.lower() == "bearer" and token:
            with self.db() as db:
                row = db.execute("SELECT owner FROM tokens WHERE hash=? AND expires>?",
                                 (digest(token), time.time())).fetchone()
                if row:
                    if logout:
                        db.execute("DELETE FROM tokens WHERE hash=?", (digest(token),))
                    return row["owner"]
        raise Problem(401, "Sign in as a sponsor.")

    def listing(self, owner=None):
        day = today()
        with self.db() as db:
            if owner:
                items = [campaign(row, day) for row in db.execute(
                    "SELECT * FROM campaigns WHERE owner=? ORDER BY rowid DESC", (owner,))]
                for item in items:
                    item["sources"] = {row["source"]: row["plays"] for row in db.execute(
                        "SELECT source, plays FROM sources WHERE slug=?", (item["slug"],))}
                return items
            return [item for row in db.execute("SELECT * FROM campaigns WHERE payment IS NOT NULL")
                    if (item := campaign(row, day, public=True))["status"] == "live"]

    @staticmethod
    def owned(db, owner, slug):
        row = db.execute("SELECT * FROM campaigns WHERE owner=? AND slug=?", (owner, slug)).fetchone()
        if not row:
            raise Problem(404, "Campaign not found.")
        return row

    def save(self, owner, draft, slug=None):
        with self.db() as db:
            if slug is None:
                prefix = re.sub("[^a-z0-9]+", "-", draft.brand.lower()).strip("-") or "game"
                slug = f"{prefix}-{secrets.token_hex(5)}"
                db.execute("INSERT INTO campaigns(slug,owner,draft) VALUES(?,?,?)",
                           (slug, owner, draft.model_dump_json()))
            else:
                self.editable(db, owner, slug)
                db.execute("UPDATE campaigns SET draft=?, approved=0 WHERE slug=?", (draft.model_dump_json(), slug))
            return campaign(self.owned(db, owner, slug), today())

    def editable(self, db, owner, slug):
        row = self.owned(db, owner, slug)
        if row["payment"] or row["checkout"]:
            raise Problem(409, "Only drafts without pending checkout can be changed.")
        return row

    def delete(self, owner, slug):
        with self.db() as db:
            self.editable(db, owner, slug)
            db.execute("DELETE FROM campaigns WHERE slug=?", (slug,))

    def pause(self, owner, slug, paused):
        with self.db() as db:
            status = campaign(self.owned(db, owner, slug), today())["status"]
            if status not in (("live", "scheduled") if paused else ("paused",)):
                raise Problem(409, "Campaign cannot change state.")
            db.execute("UPDATE campaigns SET paused=? WHERE slug=?", (int(paused), slug))  # Postgres: integer column
            return campaign(self.owned(db, owner, slug), today())

    def checkout(self, owner, slug):
        with self.db() as db:
            row = self.owned(db, owner, slug)
            if row["payment"] or json.loads(row["draft"])["end"] < today():
                raise Problem(409, "Campaign already paid or expired.")
            if self.demo:
                db.execute("UPDATE campaigns SET payment=? WHERE slug=?", ("demo-" + slug, slug))
                return None, None
            if not row["approved"]:
                raise Problem(403, "Admin approval required before checkout.")
            if row["checkout"]:
                link = db.execute("SELECT url FROM links WHERE checkout=?", (row["checkout"],)).fetchone()
                if link:
                    return row["checkout"], link["url"]
                raise Problem(409, "Checkout is already starting.")
            checkout = secrets.token_urlsafe(24)
            db.execute("UPDATE campaigns SET checkout=? WHERE slug=?", (checkout, slug))
            return checkout, None

    def unlock(self, owner, slug):
        """The owner code stands in for approval and payment."""
        with self.db() as db:
            row = self.owned(db, owner, slug)
            if row["payment"] or json.loads(row["draft"])["end"] < today():
                raise Problem(409, "Campaign already paid or expired.")
            db.execute("UPDATE campaigns SET approved=1, checkout=NULL, payment=? WHERE slug=?", ("owner-" + slug, slug))
            return campaign(self.owned(db, owner, slug), today())

    def checkout_result(self, checkout, url):
        with self.db() as db:
            if url:
                db.execute("INSERT INTO links VALUES(?,?)", (checkout, url))
            else:
                db.execute("UPDATE campaigns SET checkout=NULL WHERE checkout=? AND payment IS NULL", (checkout,))

    def paid(self, checkout, payment):
        with self.db() as db:
            row = db.execute("SELECT * FROM campaigns WHERE checkout=? AND approved=1", (checkout,)).fetchone()
            if not row or self.demo:
                return {"handled": False}
            if row["payment"]:
                return {"handled": row["payment"] == payment, "repeat": True}
            changed = db.execute("UPDATE campaigns SET payment=? WHERE checkout=? AND NOT EXISTS "
                                 "(SELECT 1 FROM campaigns WHERE payment=?)", (payment, checkout, payment)).rowcount
            return {"handled": bool(changed), "repeat": False}

    def public(self, slug, click=False):
        with self.db() as db:
            row = db.execute("SELECT * FROM campaigns WHERE slug=?", (slug,)).fetchone()
            if not row or (item := campaign(row, today(), public=True))["status"] != "live":
                raise Problem(404, "Campaign unavailable.")
            if click:
                db.execute("UPDATE campaigns SET clicks=clicks+1 WHERE slug=?", (slug,))
            return item

    def play(self, slug, game, player=None, source="direct"):
        """No player: bind a new play (counted under its source). Otherwise settle one validated, distinct round."""
        day = today()
        with self.db() as db:
            row = db.execute("SELECT * FROM campaigns WHERE slug=?", (slug,)).fetchone()
            if not row:
                return None
            item = campaign(row, day)
            if item["status"] != "live":  # every live campaign runs in every game
                return None
            if player is None:
                db.execute("UPDATE campaigns SET plays=plays+1 WHERE slug=?", (slug,))
                db.execute("INSERT INTO sources VALUES(?,?,1) ON CONFLICT(slug, source) DO UPDATE SET plays=sources.plays+1",
                           (slug, publish.source_tag(source)))
                return slug
            key = (slug, player, day)
            used = db.execute("SELECT points FROM daily WHERE slug=? AND player=? AND day=?", key).fetchone()
            amount = min(item["points"], item["dailyCap"] - (used["points"] if used else 0), item["budget"] - item["issued"])
            db.execute("UPDATE campaigns SET rounds=rounds+1, issued=issued+? WHERE slug=?", (amount, slug))
            if amount:
                db.execute("INSERT INTO daily VALUES(?,?,?,?) ON CONFLICT(slug,player,day) DO UPDATE SET points=daily.points+excluded.points",
                           (*key, amount))
                return amount, item["brand"]
            return None
