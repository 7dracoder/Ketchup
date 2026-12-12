"""The one HTTP connection to Vercel AI Gateway.

Both model clients (`models_client` for JSON answers, `decisions_client` for
the fast player reads) talk to the same OpenAI-compatible base URL. One
`httpx.AsyncClient` is kept for the life of the process, so the connection
stays open between calls. It is made again if the key changes.
"""
from __future__ import annotations

import os
from typing import Any

import httpx

from server import config, keys

BASE_URL = os.environ.get("AI_GATEWAY_BASE_URL", "https://ai-gateway.vercel.sh/v1").rstrip("/")

_client: httpx.AsyncClient | None = None
_made_with = -1  # the key generation the shared client was built under


class GatewayError(RuntimeError):
    """A non-2xx reply from AI Gateway. `status` is the HTTP code."""

    def __init__(self, status: int, message: str) -> None:
        super().__init__(f"{status} {message}")
        self.status = status
        self.code = status  # keys.out_of_credit reads `code`


def _get_client() -> httpx.AsyncClient:
    global _client, _made_with
    if _client is None or _made_with != keys.generation():
        _client = httpx.AsyncClient(
            base_url=BASE_URL,
            headers={"Authorization": f"Bearer {config.api_key()}", "Content-Type": "application/json"},
            timeout=httpx.Timeout(300.0, connect=10.0),
        )
        _made_with = keys.generation()
    return _client


def reset() -> None:
    """Forget the shared client. For tests."""
    global _client, _made_with
    _client, _made_with = None, -1


async def post(path: str, body: dict[str, Any]) -> dict[str, Any]:
    """POST `body` to `path` and return the JSON reply. Raises GatewayError on a non-2xx."""
    reply = await _get_client().post(path, json=body)
    if reply.status_code >= 400:
        try:
            message = str((reply.json().get("error") or {}).get("message") or reply.text)
        except Exception:
            message = reply.text
        raise GatewayError(reply.status_code, message[:300])
    return reply.json()
