"""Sign in with Whop, and the paid plan that unlocks the adaptive opponent.

Flow (OAuth 2.1 + PKCE + OpenID Connect, as Whop's OAuth guide describes):

    game page  -> GET  /auth/whop/login?return_to=<page url>
               -> Whop's authorize page (user signs in and consents)
    Whop       -> GET  /auth/whop/callback?code=...&state=...
    server     -> POST https://api.whop.com/oauth/token      (code + PKCE verifier)
               -> GET  https://api.whop.com/oauth/userinfo   (who signed in)
               -> redirect to <page url>#whop_session=<token>

The token is ours, not Whop's: a signed, expiring note of the Whop user id,
name and picture. Whop's access token is used once at sign-in and then
dropped, so no Whop credential is ever stored or sent to the browser.

Whether a user is on the paid plan is asked of Whop's API with the app's API
key (`GET /api/v1/users/{user}/access/{WHOP_PRODUCT_ID}`) and cached briefly,
so a purchase shows up within a minute and a lapsed membership drops off.

Settings (environment):

    WHOP_CLIENT_ID       app_...   turns the whole feature on
    WHOP_CLIENT_SECRET   optional; sent on the token exchange when set
    WHOP_API_KEY         the app/company API key, for the access check
    WHOP_PRODUCT_ID      prod_/exp_/biz_ id of the paid plan. Unset: every signed-in user is "pro"
    WHOP_CHECKOUT_URL    where the Upgrade button sends people (your Whop checkout link)
    WHOP_REDIRECT_URI    this server's callback, as registered on the Whop app
    APP_ORIGINS          comma-separated origins allowed as return_to (the game's site)
    SESSION_SECRET       signs session tokens. Unset: a random one per process
    NPC_FREE_PLAN_ADAPTS 1 to let signed-out / free players keep the adaptive opponent
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import time
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlencode, urlparse

import httpx

ENVIRONMENT = os.environ.get("WHOP_ENVIRONMENT", "sandbox").strip().lower()
API_BASE = os.environ.get(
    "WHOP_API_BASE", "https://api.whop.com" if ENVIRONMENT == "production" else "https://sandbox-api.whop.com"
).rstrip("/")
from . import google, hosted

CLIENT_ID = os.environ.get("WHOP_CLIENT_ID", "")
CLIENT_SECRET = os.environ.get("WHOP_CLIENT_SECRET", "")
API_KEY = os.environ.get("WHOP_API_KEY", "")
PRODUCT_ID = os.environ.get("WHOP_PRODUCT_ID", "")
CHECKOUT_URL = os.environ.get("WHOP_CHECKOUT_URL", "")
REDIRECT_URI = os.environ.get("WHOP_REDIRECT_URI", "http://localhost:8000/auth/whop/callback")
APP_ORIGINS = [o.strip().rstrip("/") for o in os.environ.get("APP_ORIGINS", "http://localhost:5173").split(",") if o.strip()]
SCOPES = os.environ.get("WHOP_SCOPES", "openid profile")
GUEST_PROGRESS = os.environ.get("NPC_GUEST_PROGRESS", "0") in ("1", "true", "yes")
FREE_PLAN_ADAPTS = os.environ.get("NPC_FREE_PLAN_ADAPTS", "0") in ("1", "true", "yes")

SESSION_DAYS = float(os.environ.get("NPC_SESSION_DAYS", "30"))
ACCESS_CACHE_SECONDS = float(os.environ.get("NPC_ACCESS_CACHE_SECONDS", "60"))
PENDING_SECONDS = 600

_secret_from_env = os.environ.get("SESSION_SECRET", "")
_SECRET = (_secret_from_env or secrets.token_hex(32)).encode("utf-8")


def enabled() -> bool:
    """Is Sign in with Whop set up?"""
    return bool(CLIENT_ID)


def accounts_on() -> bool:
    """Are there accounts at all: Whop sign-in, or a paid plan sold by checkout?
    With neither, the server behaves as before: no accounts, everyone adapts."""
    from . import billing
    return GUEST_PROGRESS or enabled() or google.enabled() or billing.enabled()


def guest_token() -> str:
    """A new guest player. Guests keep streaks and can buy Pro; signing in later carries it all over."""
    return make_token({"id": f"guest_{secrets.token_hex(8)}", "name": "Guest", "picture": ""}, days=365)


def start_line() -> str:
    from . import billing
    if not accounts_on():
        return "Accounts are off (no WHOP_CLIENT_ID or WHOP_API_KEY/WHOP_COMPANY_ID). Every player gets the adaptive opponent."
    line = f"Whop sign-in is {'on' if enabled() else 'off'}; checkout is {'on (' + billing.ENVIRONMENT + ')' if billing.enabled() else 'off'}."
    if PRODUCT_ID:
        line += f" Owning {PRODUCT_ID} also counts as Pro."
    elif not billing.enabled():
        line += " No WHOP_PRODUCT_ID and no checkout, so every signed-in player counts as paid."
    if not _secret_from_env:
        line += " SESSION_SECRET is not set, so sign-ins end when the server restarts."
    return line


# ---------------------------------------------------------------- session tokens


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def make_token(user: dict[str, Any], *, now: float | None = None, days: float = SESSION_DAYS) -> str:
    issued = int(now if now is not None else time.time())
    payload = {"uid": user["id"], "name": user.get("name") or "", "pic": user.get("picture") or "",
               "iat": issued, "exp": issued + int(days * 86400)}
    body = _b64(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    sig = _b64(hmac.new(_SECRET, body.encode("ascii"), hashlib.sha256).digest())
    return f"{body}.{sig}"


def read_token(token: str | None, *, now: float | None = None) -> dict[str, Any] | None:
    """The user a token names, or None if it is missing, forged or expired."""
    if not token or token.count(".") != 1:
        return None
    body, sig = token.split(".")
    want = _b64(hmac.new(_SECRET, body.encode("ascii"), hashlib.sha256).digest())
    if not hmac.compare_digest(sig, want):
        return None
    try:
        payload = json.loads(_unb64(body))
    except (ValueError, json.JSONDecodeError):
        return None
    if not isinstance(payload, dict) or payload.get("exp", 0) < (now if now is not None else time.time()):
        return None
    return {"id": payload.get("uid"), "name": payload.get("name"), "picture": payload.get("pic")}


# ---------------------------------------------------------------- the paid plan


@dataclass
class Account:
    """Who is playing and what they may use. `user` is None when signed out."""

    user: dict[str, Any] | None
    plan: str            # "pro", "free", or "open" when Whop is off
    adaptive: bool

    def public(self) -> dict[str, Any]:
        from . import billing
        guest = bool(self.user and str(self.user.get("id", "")).startswith("guest_"))
        return {
            "signed_in": self.user is not None,
            "guest": guest,
            "user": self.user,
            "plan": self.plan,
            "adaptive": self.adaptive,
            "can_upgrade": self.plan == "free" and (billing.checkout_ready() or bool(CHECKOUT_URL and PRODUCT_ID and enabled())),
            "checkout_url": CHECKOUT_URL or None,
            "can_sign_in": enabled() or google.enabled(),
            "providers": {"google": google.enabled(), "whop": enabled()},
            "whop": accounts_on(),
        }


_access: dict[str, tuple[bool, float]] = {}


def forget_access(user_id: str) -> None:
    _access.pop(user_id, None)


async def has_access(user_id: str, *, client: httpx.AsyncClient | None = None) -> bool:
    """Does this Whop user hold the paid plan? Cached for ACCESS_CACHE_SECONDS."""
    cached = _access.get(user_id)
    if cached and time.monotonic() - cached[1] < ACCESS_CACHE_SECONDS:
        return cached[0]
    if not API_KEY:
        print("[whop] WHOP_PRODUCT_ID is set but WHOP_API_KEY is not, so nobody can be checked. Treating as free.")
        return False
    owns = client is None
    client = client or httpx.AsyncClient(timeout=10.0)
    try:
        reply = await client.get(
            f"{API_BASE}/api/v1/users/{user_id}/access/{PRODUCT_ID}",
            headers={"Authorization": f"Bearer {API_KEY}", "Accept": "application/json"},
        )
        if reply.status_code >= 400:
            print(f"[whop] Access check failed with HTTP {reply.status_code}.")
            return cached[0] if cached else False
        result = bool(reply.json().get("has_access"))
    except Exception as problem:
        print(f"[whop] Access check failed: {type(problem).__name__}")
        return cached[0] if cached else False
    finally:
        if owns:
            await client.aclose()
    _access[user_id] = (result, time.monotonic())
    return result


ENTITLEMENTS: Any = None  # set by the app: billing.Entitlements for <data>/entitlements.json


async def is_pro(user_id: str) -> bool:
    from . import billing
    if ENTITLEMENTS is not None and ENTITLEMENTS.has(user_id):
        return True  # paid through our checkout (webhook)
    if PRODUCT_ID and user_id.startswith("user_"):
        return await has_access(user_id)  # owns the Whop product some other way
    return enabled() and not PRODUCT_ID and not billing.enabled()


async def account_for(token: str | None) -> Account:
    """The account behind a session token (or none). Never raises."""
    if not accounts_on():
        return Account(user=None, plan="open", adaptive=True)
    user = read_token(token)
    if user is None:
        return Account(user=None, plan="free", adaptive=FREE_PLAN_ADAPTS)
    pro = await is_pro(str(user["id"]))
    return Account(user=user, plan="pro" if pro else "free", adaptive=pro or FREE_PLAN_ADAPTS)


# ---------------------------------------------------------------- OAuth


_pending: dict[str, dict[str, Any]] = {}   # state -> {verifier, nonce, return_to, at}


def safe_return_to(url: str | None) -> str:
    """Only send people back to the game's own site."""
    default = (APP_ORIGINS[0] if APP_ORIGINS else "http://localhost:5173") + "/match"
    if not url:
        return default
    parsed = urlparse(url)
    origin = f"{parsed.scheme}://{parsed.netloc}"
    return url if origin in APP_ORIGINS else default


def authorize_url(return_to: str | None, guest: str | None = None, *, provider="whop") -> str:
    now = time.time()
    for state in [s for s, p in _pending.items() if now - p["at"] > PENDING_SECONDS]:
        _pending.pop(state, None)
    verifier = secrets.token_urlsafe(64)
    state, nonce = secrets.token_urlsafe(24), secrets.token_urlsafe(24)
    guest_user = read_token(guest) if guest else None
    pending = {"provider": provider, "verifier": verifier, "nonce": nonce, "return_to": safe_return_to(return_to), "at": now,
                       "guest_id": (guest_user or {}).get("id") if str((guest_user or {}).get("id", "")).startswith("guest_") else None}
    if hosted.enabled:
        hosted.save_login(state, pending, now - PENDING_SECONDS)
    else:
        _pending[state] = pending
    challenge = _b64(hashlib.sha256(verifier.encode("ascii")).digest())
    params = {
        "response_type": "code",
        "client_id": CLIENT_ID,
        "redirect_uri": REDIRECT_URI,
        "scope": SCOPES,
        "state": state,
        "nonce": nonce,
        "code_challenge": challenge,
        "code_challenge_method": "S256",
    }
    if provider == "google":
        return google.authorize_url(params)
    return f"{API_BASE}/oauth/authorize?{urlencode(params)}"


class SignInError(RuntimeError):
    pass


async def finish_sign_in(code: str, state: str, *, client: httpx.AsyncClient | None = None,
                         provider="whop") -> tuple[str, str, str | None, str]:
    """Trade the code for the user. Returns (our session token, where to send them, the guest id it replaces, user id)."""
    pending = hosted.take_login(state) if hosted.enabled else _pending.pop(state, None)
    if pending is None or pending["provider"] != provider or time.time() - pending["at"] > PENDING_SECONDS:
        raise SignInError("The sign-in link expired or was already used. Try again.")
    if provider == "google":
        if client is None:
            async with httpx.AsyncClient(timeout=15) as connection:
                profile = await google.profile(connection, code, pending["verifier"])
        else:
            profile = await google.profile(client, code, pending["verifier"])
        user = {"id": profile["sub"], "name": profile["name"], "picture": profile["picture"]}
        return make_token(user), pending["return_to"], pending.get("guest_id"), user["id"]
    body = {
        "grant_type": "authorization_code",
        "code": code,
        "redirect_uri": REDIRECT_URI,
        "client_id": CLIENT_ID,
        "code_verifier": pending["verifier"],
    }
    if CLIENT_SECRET:
        body["client_secret"] = CLIENT_SECRET
    owns = client is None
    client = client or httpx.AsyncClient(timeout=15.0)
    try:
        tokens = await client.post(f"{API_BASE}/oauth/token", json=body)
        if tokens.status_code >= 400:
            try:
                reason = tokens.json()
                reason = f"{reason.get('error', '')}: {str(reason.get('error_description', ''))[:200]}"
            except ValueError:
                reason = ""
            print(f"[whop] Token exchange refused: HTTP {tokens.status_code} {reason}")  # OAuth error codes only, no secrets
            raise SignInError(f"The sign-in was refused (HTTP {tokens.status_code}).")
        access_token = tokens.json().get("access_token")
        if not access_token:
            raise SignInError("The sign-in did not return an access token.")
        info = await client.get(f"{API_BASE}/oauth/userinfo", headers={"Authorization": f"Bearer {access_token}"})
        if info.status_code >= 400:
            raise SignInError(f"Could not read your profile (HTTP {info.status_code}).")
        profile = info.json()
    finally:
        if owns:
            await client.aclose()
    user_id = profile.get("sub")
    if not user_id:
        raise SignInError("Whop's profile had no user id.")
    user = {
        "id": user_id,
        "name": profile.get("name") or profile.get("preferred_username") or "",
        "picture": profile.get("picture") or "",
    }
    forget_access(user_id)  # a fresh sign-in always re-checks the plan
    return make_token(user), pending["return_to"], pending.get("guest_id"), user_id
