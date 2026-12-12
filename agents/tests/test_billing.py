"""The paid plan: hosted checkout, the payment webhook, and guests who sign in later.

No real Whop call is made.
"""
from __future__ import annotations

import json
import time

import httpx
import pytest

from server import billing, whop

SECRET = "ws_0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"


def test_the_signature_matches_whops_published_vector():
    body = b'{"id":"msg_bQPHmO2eBnHYtWWuxAN9K3Xd","type":"payment.succeeded","api_version":"v1"}'
    headers = {"webhook-id": "msg_bQPHmO2eBnHYtWWuxAN9K3Xd", "webhook-timestamp": "1786381404",
               "webhook-signature": "v1,046B11XXOpx7zrQSTM+XYW8FwYZ+NqHCuvMDAF5Wr/A="}
    event = billing.verify(headers, body, secret=SECRET, check_time=False)
    assert event["type"] == "payment.succeeded"


def signed(body: dict, secret: str = SECRET, ts: int | None = None) -> tuple[dict, bytes]:
    raw = json.dumps(body).encode()
    ts = ts or int(time.time())
    return {"webhook-id": "msg_1", "webhook-timestamp": str(ts),
            "webhook-signature": billing.sign(secret, "msg_1", str(ts), raw)}, raw


def test_a_forged_or_stale_webhook_is_refused():
    headers, raw = signed({"type": "payment.succeeded"}, secret="ws_other")
    with pytest.raises(billing.BillingError):
        billing.verify(headers, raw, secret=SECRET)
    headers, raw = signed({"type": "payment.succeeded"}, ts=int(time.time()) - 3600)
    with pytest.raises(billing.BillingError):
        billing.verify(headers, raw, secret=SECRET)
    headers, raw = signed({"type": "payment.succeeded"})
    with pytest.raises(billing.BillingError):
        billing.verify(headers, raw + b" ", secret=SECRET)  # the raw body is what's signed


def test_payment_succeeded_unlocks_the_player_in_its_metadata_once(tmp_path):
    store = billing.Entitlements(tmp_path / "e.json")
    event = {"id": "evt_1", "type": "payment.succeeded",
             "data": {"id": "pay_1", "status": "paid", "metadata": {"user_id": "guest_abc"}}}
    assert billing.handle(event, store) == {"handled": True, "user_id": "guest_abc", "repeat": False}
    assert billing.handle(event, store)["repeat"] is True
    assert store.has("guest_abc") and not store.has("guest_xyz")
    assert billing.handle({"type": "membership.went_valid", "data": {}}, store)["handled"] is False


def test_entitlements_follow_a_guest_who_signs_in(tmp_path):
    store = billing.Entitlements(tmp_path / "e.json")
    store.grant("guest_abc", {"payment_id": "pay_1"})
    store.move("guest_abc", "user_123")
    assert store.has("user_123") and not store.has("guest_abc")


async def test_checkout_carries_our_player_id_and_comes_back_to_the_game(monkeypatch):
    monkeypatch.setattr(billing, "API_KEY", "key")
    monkeypatch.setattr(billing, "COMPANY_ID", "biz_1")
    monkeypatch.setattr(billing, "VARIANT_ID", "")
    seen = []

    def answer(request: httpx.Request) -> httpx.Response:
        seen.append((str(request.url), json.loads(request.content)))
        return httpx.Response(200, json={"id": "ch_1", "purchase_url": "/checkout/plan_1?session=s"})

    async with httpx.AsyncClient(transport=httpx.MockTransport(answer)) as client:
        url = await billing.create_checkout("guest_abc", "https://ketchup.example/?upgraded=1", client=client)
    assert url == "https://sandbox.whop.com/checkout/plan_1?session=s"
    target, body = seen[0]
    assert target == "https://sandbox-api.whop.com/api/v1/checkout_configurations"
    assert body["metadata"] == {"user_id": "guest_abc"} and body["account_id"] == "biz_1"
    assert body["variant"]["billing_type"] == "one_time" and body["redirect_url"].endswith("upgraded=1")


async def test_a_paid_guest_is_pro_and_an_unpaid_one_is_free(tmp_path, monkeypatch):
    monkeypatch.setattr(billing, "API_KEY", "key")
    monkeypatch.setattr(billing, "COMPANY_ID", "biz_1")
    monkeypatch.setattr(billing, "VARIANT_ID", "")
    monkeypatch.setattr(whop, "CLIENT_ID", "")
    monkeypatch.setattr(whop, "PRODUCT_ID", "")
    store = billing.Entitlements(tmp_path / "e.json")
    monkeypatch.setattr(whop, "ENTITLEMENTS", store)
    token = whop.guest_token()
    guest_id = whop.read_token(token)["id"]
    free = await whop.account_for(token)
    assert free.plan == "free" and not free.adaptive and free.public()["can_upgrade"] and free.public()["guest"]
    store.grant(guest_id, {"payment_id": "pay_1"})
    paid = await whop.account_for(token)
    assert paid.plan == "pro" and paid.adaptive
