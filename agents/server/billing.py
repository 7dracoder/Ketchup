"""The paid plan, sold through a hosted Whop checkout and unlocked by a webhook.

    POST /billing/checkout   (signed in or guest)  -> {"purchase_url"}
    POST /webhooks/whop      payment.succeeded     -> the player's plan becomes Pro

The checkout carries our own player id in `metadata.user_id`; payments made
from it inherit that metadata, so the webhook knows whom to unlock. Webhooks
are verified (Standard Webhooks: HMAC-SHA256 over "id.timestamp.body", keyed
with the UTF-8 bytes of the whole ws_ secret) against the raw body before any
JSON is parsed, and replays outside 5 minutes are refused.

Settings (environment):

    WHOP_ENVIRONMENT      sandbox (default) or production
    WHOP_API_KEY          the account API key (server only)
    WHOP_COMPANY_ID       biz_... that owns the plan (accounts.me returns it)
    WHOP_WEBHOOK_SECRET   ws_... from Developer > Webhooks
    WHOP_VARIANT_ID       optional existing one-time Rival Pass variant
    PRO_PRICE             one-time price in USD (default 4.99)
    PRO_TITLE             what the checkout says (default "Pro")
    OWNER_UNLOCK_CODE     optional: a code that unlocks Pro or a sponsor campaign without paying
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import threading
import time
from pathlib import Path
from typing import Any

import httpx
from . import hosted

ENVIRONMENT = os.environ.get("WHOP_ENVIRONMENT", "sandbox").strip().lower()
API_BASE = os.environ.get(
    "WHOP_BILLING_API_BASE",
    "https://api.whop.com/api/v1" if ENVIRONMENT == "production" else "https://sandbox-api.whop.com/api/v1",
).rstrip("/")
SITE_BASE = "https://whop.com" if ENVIRONMENT == "production" else "https://sandbox.whop.com"
API_KEY = os.environ.get("WHOP_API_KEY", "")
COMPANY_ID = os.environ.get("WHOP_COMPANY_ID", "")
WEBHOOK_SECRET = os.environ.get("WHOP_WEBHOOK_SECRET", "")
VARIANT_ID = os.environ.get("WHOP_VARIANT_ID", "")
PRICE = float(os.environ.get("PRO_PRICE", "4.99"))
SPONSOR_PRICE = float(os.environ.get("SPONSOR_PRICE", "49.00"))
TITLE = os.environ.get("PRO_TITLE", "Ketchup Rival Pass")
TOLERANCE_SECONDS = 300
# The owner's code unlocks Pro and sponsor campaigns without a payment. Server-side only; never logged.
OWNER_CODE = os.environ.get("OWNER_UNLOCK_CODE", "")
CODE_TRIES = 5        # wrong codes per player or sponsor per hour
CODE_TRIES_ALL = 30   # wrong codes from everyone per hour

_lock = threading.Lock()
_code_tries: dict[str, list[float]] = {}


def redeem_code(who: str, code: Any, now: float | None = None) -> str:
    """Check the owner unlock code for one player or sponsor: "ok", "wrong", "locked" or "off"."""
    if not OWNER_CODE:
        return "off"
    now = time.time() if now is None else now
    with _lock, hosted.transaction("owner-unlock"):
        stored = (hosted.read("unlock_tries", "all") or {}) if hosted.enabled else _code_tries
        tries = {k: kept for k, v in stored.items() if (kept := [t for t in v if now - t < 3600])}
        if len(tries.get(who, [])) >= CODE_TRIES or sum(map(len, tries.values())) >= CODE_TRIES_ALL:
            return "locked"
        text = code if isinstance(code, str) and len(code) <= 200 else ""
        good = hmac.compare_digest(hashlib.sha256(text.encode("utf-8", "replace")).digest(),
                                   hashlib.sha256(OWNER_CODE.encode("utf-8")).digest())
        if not good:
            tries.setdefault(who, []).append(now)
        if hosted.enabled:
            hosted.write("unlock_tries", "all", tries)
        else:
            _code_tries.clear()
            _code_tries.update(tries)
        return "ok" if good else "wrong"


def enabled() -> bool:
    return bool(API_KEY and COMPANY_ID)


def checkout_ready() -> bool:
    return enabled() and (ENVIRONMENT == "sandbox" or bool(WEBHOOK_SECRET))


class BillingError(RuntimeError):
    pass


# ---------------------------------------------------------------- who has paid


class Entitlements:
    """One small JSON file: player id -> how they got Pro."""

    def __init__(self, path: Path) -> None:
        self.path = Path(path)

    def _load(self) -> dict[str, Any]:
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
            return data if isinstance(data, dict) else {}
        except (OSError, ValueError):
            return {}

    def has(self, user_id: str | None) -> bool:
        if hosted.enabled:
            return bool(user_id and hosted.read("pro", user_id))
        return bool(user_id) and user_id in self._load()

    def grant(self, user_id: str, record: dict[str, Any]) -> bool:
        """Returns False when this payment was already applied (webhooks can repeat)."""
        if hosted.enabled:
            with hosted.transaction(user_id):
                if (hosted.read("pro", user_id) or {}).get("payment_id") == record.get("payment_id"):
                    return False
                hosted.write("pro", user_id, record)
                return True
        with _lock:
            data = self._load()
            if data.get(user_id, {}).get("payment_id") == record.get("payment_id"):
                return False
            data[user_id] = {**record, "at": time.strftime("%Y-%m-%d %H:%M:%S")}
            self.path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(json.dumps(data, indent=2), encoding="utf-8")
            tmp.replace(self.path)
            return True

    def move(self, from_id: str, to_id: str) -> None:
        with _lock:
            data = self._load()
            if from_id in data and to_id not in data:
                data[to_id] = data.pop(from_id)
                tmp = self.path.with_suffix(".tmp")
                tmp.write_text(json.dumps(data, indent=2), encoding="utf-8")
                tmp.replace(self.path)


# ---------------------------------------------------------------- checkout


def checkout_body(user_id: str, redirect_url: str) -> dict[str, Any]:
    body: dict[str, Any] = {
        "account_id": COMPANY_ID,
        "mode": "payment",
        "metadata": {"user_id": user_id},
    }
    if VARIANT_ID:
        body["variant_id"] = VARIANT_ID
    else:
        body["variant"] = {
            "account_id": COMPANY_ID,
            "currency": "usd",
            "initial_price": PRICE,
            "billing_type": "one_time",
            "title": TITLE,
        }
    if redirect_url.startswith("https://"):
        body["redirect_url"] = redirect_url
    return body


async def create_checkout(user_id: str, redirect_url: str, *, client: httpx.AsyncClient | None = None) -> str:
    """Create a hosted checkout for this player and return the URL to send them to."""
    if not enabled():
        raise BillingError("Upgrades aren't set up on this server.")
    return await _hosted(checkout_body(user_id, redirect_url), client)


async def campaign_checkout(checkout: str, redirect_url: str, *, client: httpx.AsyncClient | None = None) -> str:
    if not enabled() or not WEBHOOK_SECRET or not (0 < SPONSOR_PRICE < float("inf")):
        raise BillingError("Campaign billing isn't configured.")
    return await _hosted({
        "account_id": COMPANY_ID, "mode": "payment", "redirect_url": redirect_url,
        "metadata": {"kind": "campaign", "campaign_checkout": checkout},
        "variant": {"account_id": COMPANY_ID, "currency": "usd", "initial_price": SPONSOR_PRICE,
                    "billing_type": "one_time", "title": "Ketchup sponsored campaign"},
    }, client)


async def _hosted(body: dict[str, Any], client: httpx.AsyncClient | None) -> str:
    owns = client is None
    client = client or httpx.AsyncClient(timeout=15.0)
    try:
        reply = await client.post(
            f"{API_BASE}/checkout_configurations",
            json=body,
            headers={"Authorization": f"Bearer {API_KEY}", "Accept": "application/json"},
        )
    except Exception as problem:
        raise BillingError(f"Couldn't reach checkout ({type(problem).__name__}).") from problem
    finally:
        if owns:
            await client.aclose()
    if reply.status_code >= 400:
        try:
            detail = str((reply.json().get("error") or {}).get("message", ""))[:200]
        except ValueError:
            detail = ""
        print(f"[billing] Checkout create failed: HTTP {reply.status_code} {detail}")
        raise BillingError("Checkout couldn't be started. Try again in a moment.")
    url = str(reply.json().get("purchase_url") or "")
    if not url:
        raise BillingError("Checkout didn't return a link.")
    return url if url.startswith("http") else f"{SITE_BASE}{url if url.startswith('/') else '/' + url}"


# ---------------------------------------------------------------- webhooks


def sign(secret: str, msg_id: str, timestamp: str, body: bytes) -> str:
    signed = f"{msg_id}.{timestamp}.".encode("utf-8") + body
    return "v1," + base64.b64encode(hmac.new(secret.encode("utf-8"), signed, hashlib.sha256).digest()).decode("ascii")


def verify(headers: dict[str, str], body: bytes, *, secret: str | None = None, now: float | None = None,
           check_time: bool = True) -> dict[str, Any]:
    """Check a webhook against its raw body and return the parsed event. Raises BillingError."""
    secret = secret if secret is not None else WEBHOOK_SECRET
    if not secret:
        raise BillingError("No webhook secret configured.")
    h = {k.lower(): v for k, v in headers.items()}
    msg_id, timestamp, signatures = h.get("webhook-id", ""), h.get("webhook-timestamp", ""), h.get("webhook-signature", "")
    if not (msg_id and timestamp and signatures):
        raise BillingError("Missing webhook headers.")
    if check_time:
        try:
            age = abs((now if now is not None else time.time()) - int(timestamp))
        except ValueError as problem:
            raise BillingError("Bad webhook timestamp.") from problem
        if age > TOLERANCE_SECONDS:
            raise BillingError("Webhook timestamp is too old.")
    expected = sign(secret, msg_id, timestamp, body)
    if not any(hmac.compare_digest(expected, s) for s in signatures.split()):
        raise BillingError("Webhook signature doesn't match.")
    try:
        event = json.loads(body)
    except ValueError as problem:
        raise BillingError("Webhook body isn't JSON.") from problem
    if not isinstance(event, dict):
        raise BillingError("Webhook body isn't an object.")
    return event


def _find_user_id(node: Any, depth: int = 0) -> str | None:
    """Our player id from the payment's metadata, wherever the payload nests it."""
    if depth > 4 or not isinstance(node, dict):
        return None
    meta = node.get("metadata")
    if isinstance(meta, dict) and isinstance(meta.get("user_id"), str) and meta["user_id"]:
        return meta["user_id"]
    for value in node.values():
        found = _find_user_id(value, depth + 1)
        if found:
            return found
    return None


def _campaign_metadata(node, depth=0):
    if not isinstance(node, dict) or depth > 4:
        return None
    meta = node.get("metadata")
    if isinstance(meta, dict) and (meta.get("kind") == "campaign" or "campaign_checkout" in meta):
        return meta
    for value in node.values():
        if found := _campaign_metadata(value, depth + 1):
            return found
    return None


def handle(event: dict[str, Any], entitlements: Entitlements, sponsors=None) -> dict[str, Any]:
    """Apply one verified event. Returns what happened, for the response and the log."""
    kind = event.get("type")
    data = event.get("data") if isinstance(event.get("data"), dict) else {}
    if kind != "payment.succeeded":
        return {"handled": False, "type": kind}
    if meta := _campaign_metadata(data):
        checkout, payment = meta.get("campaign_checkout"), data.get("id")
        try:
            amount = float(data.get("subtotal", data.get("total")))
        except (TypeError, ValueError, OverflowError):
            return {"handled": False}
        if (not sponsors or not isinstance(checkout, str) or not checkout or not isinstance(payment, str)
                or not payment or str(data.get("currency")).lower() != "usd" or amount != SPONSOR_PRICE):
            return {"handled": False}
        return sponsors.paid(checkout, payment)
    user_id = _find_user_id(data)
    if not user_id:
        print(f"[billing] payment.succeeded {data.get('id')} has no metadata.user_id; nothing unlocked.")
        return {"handled": False, "reason": "no user id in metadata"}
    fresh = entitlements.grant(user_id, {"plan": "pro", "payment_id": data.get("id"), "event_id": event.get("id")})
    print(f"[billing] Pro unlocked for {user_id} by payment {data.get('id')}{'' if fresh else ' (repeat)'}.")
    return {"handled": True, "user_id": user_id, "repeat": not fresh}
