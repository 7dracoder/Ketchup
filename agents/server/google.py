"""Google's authorization-code flow for player accounts only."""
import os
from urllib.parse import urlencode

import httpx

CLIENT_ID = os.getenv("GOOGLE_CLIENT_ID", "")
CLIENT_SECRET = os.getenv("GOOGLE_CLIENT_SECRET", "")
REDIRECT_URI = os.getenv("GOOGLE_REDIRECT_URI", "http://localhost:8000/auth/google/callback")


def enabled():
    return bool(CLIENT_ID and CLIENT_SECRET)


def authorize_url(params):
    return "https://accounts.google.com/o/oauth2/v2/auth?" + urlencode({
        **params, "client_id": CLIENT_ID, "redirect_uri": REDIRECT_URI,
        "scope": "openid profile", "prompt": "select_account",
    })


async def profile(client: httpx.AsyncClient, code: str, verifier: str):
    tokens = await client.post("https://oauth2.googleapis.com/token", data={
        "grant_type": "authorization_code", "code": code, "code_verifier": verifier,
        "client_id": CLIENT_ID, "client_secret": CLIENT_SECRET, "redirect_uri": REDIRECT_URI,
    })
    tokens.raise_for_status()
    access = tokens.json()["access_token"]
    info = await client.get("https://openidconnect.googleapis.com/v1/userinfo",
                            headers={"Authorization": f"Bearer {access}"})
    info.raise_for_status()
    data = info.json()
    subject = data["sub"]
    if not isinstance(subject, str) or not subject.isascii() or not subject.isdecimal():
        raise ValueError("Missing Google identity")
    return {"sub": f"google_{subject}", "name": data.get("name") or "Google player",
            "picture": data.get("picture") or ""}
