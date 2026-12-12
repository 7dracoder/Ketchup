"""Redeeming points through Bilt.

Bilt's partner API is not public: the hackathon track guide hands out a
staging client and documents the endpoint. This adapter sends an order in the
shape that guide describes (integratorCustomerId, orderId, lineItems[]) to the
URL you configure, and changes nothing else in the server.

    BILT_ORDER_URL   the full URL of the order/checkout endpoint from Bilt's guide
    BILT_API_KEY     the bearer credential for it
    BILT_DEMO=1      no real call: redemptions are recorded as "demo" (for local demos)

With neither set, the Bilt reward is listed as unavailable.
"""
from __future__ import annotations

import os
import uuid
from typing import Any

import httpx

ORDER_URL = os.environ.get("BILT_ORDER_URL", "")
API_KEY = os.environ.get("BILT_API_KEY", "")
DEMO = os.environ.get("BILT_DEMO", "0") in ("1", "true", "yes")
TIMEOUT = float(os.environ.get("BILT_TIMEOUT_SECONDS", "15"))


def mode() -> str:
    """"live", "demo" or "off"."""
    if DEMO:
        return "demo"
    return "live" if ORDER_URL and API_KEY else "off"


class BiltError(RuntimeError):
    pass


def order_body(user_id: str, sku: str, title: str, cents: int) -> dict[str, Any]:
    return {
        "integratorCustomerId": user_id,
        "orderId": f"ketchup-{uuid.uuid4().hex[:16]}",
        "lineItems": [{
            "integratorSkuId": sku,
            "title": title,
            "lineItemType": "PRODUCT",
            "quantity": 1,
            "unitPriceCents": cents,
            "amountCents": cents,
            "currency": "USD",
        }],
    }


async def redeem(user_id: str, sku: str, title: str, cents: int, *, client: httpx.AsyncClient | None = None) -> dict[str, Any]:
    """Send one reward to Bilt. Returns {"status", "order_id", ...}. Raises BiltError."""
    body = order_body(user_id, sku, title, cents)
    current = mode()
    if current == "off":
        raise BiltError("Rewards aren't connected on this server yet.")
    if current == "demo":
        return {"status": "demo", "order_id": body["orderId"]}
    owns = client is None
    client = client or httpx.AsyncClient(timeout=TIMEOUT)
    try:
        reply = await client.post(ORDER_URL, json=body, headers={"Authorization": f"Bearer {API_KEY}"})
    except Exception as problem:
        raise BiltError(f"Couldn't reach the rewards service ({type(problem).__name__}).") from problem
    finally:
        if owns:
            await client.aclose()
    if reply.status_code >= 400:
        raise BiltError(f"The rewards service refused the order (HTTP {reply.status_code}).")
    try:
        data = reply.json()
    except ValueError:
        data = {}
    return {"status": "sent", "order_id": body["orderId"], "bilt": data if isinstance(data, dict) else {}}
