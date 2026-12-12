"""The owner unlock code and the HTTP round report used on hosts without WebSockets. No real service is called."""
import pytest
from fastapi.testclient import TestClient

from server import billing, sponsors, whop
from server.app import create_app

CODE = "test-owner-code-0123456789"
DRAFT = dict(brand="Acme", description="An example", audience="All ages", message="Hello!",
             callout="Try it", cta="Learn more", url="https://example.org", logo="", color="#1122ff",
             game="signal-duel", points=4, dailyCap=6, budget=40, start="2026-01-01", end="2026-12-31")


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.delenv("SPONSOR_DEMO", raising=False)
    monkeypatch.setattr(sponsors, "today", lambda: "2026-06-01")
    monkeypatch.setattr(whop, "GUEST_PROGRESS", True)
    monkeypatch.setattr(whop, "CLIENT_ID", "")
    monkeypatch.setattr(whop, "PRODUCT_ID", "")
    monkeypatch.setattr(billing, "API_KEY", "")
    monkeypatch.setattr(billing, "OWNER_CODE", CODE)
    monkeypatch.setattr(billing, "_code_tries", {})
    with TestClient(create_app(real_parts=False, data_dir=tmp_path), base_url="http://localhost") as c:
        yield c


def guest(c):
    return {"Authorization": "Bearer " + c.post("/auth/guest").json()["token"]}


def test_the_owner_code_unlocks_pro_and_wrong_codes_are_limited(client):
    player = guest(client)
    assert client.post("/billing/code", json={"code": CODE}).status_code == 401
    for _ in range(billing.CODE_TRIES):
        assert client.post("/billing/code", headers=player, json={"code": "nope"}).status_code == 403
    assert client.post("/billing/code", headers=player, json={"code": CODE}).status_code == 429
    other = guest(client)
    assert client.get("/me", headers=other).json()["plan"] == "free"
    assert client.post("/billing/code", headers=other, json={"code": CODE}).json() == {"ok": True, "plan": "pro"}
    assert client.get("/me", headers=other).json()["plan"] == "pro"
    assert client.post("/billing/code", headers=other, json={"code": CODE}).status_code == 409


def test_no_code_configured_means_no_unlock(client, monkeypatch):
    monkeypatch.setattr(billing, "OWNER_CODE", "")
    assert client.post("/billing/code", headers=guest(client), json={"code": ""}).status_code == 422
    assert client.post("/billing/code", headers=guest(client), json={"code": "x"}).status_code == 404


def test_the_global_limit_stops_guessing_across_accounts(monkeypatch):
    monkeypatch.setattr(billing, "OWNER_CODE", CODE)
    monkeypatch.setattr(billing, "_code_tries", {})
    for n in range(billing.CODE_TRIES_ALL):
        assert billing.redeem_code(f"player:{n}", "nope", now=1000.0) == "wrong"
    assert billing.redeem_code("player:new", CODE, now=1000.0) == "locked"
    assert billing.redeem_code("player:new", CODE, now=1000.0 + 3601) == "ok"


def test_the_owner_code_publishes_a_campaign_without_checkout(client):
    sponsor = {"Authorization": "Bearer " + client.post("/sponsor/register", json={
        "email": "team@example.org", "company": "Demo", "password": "test-password"}).json()["token"]}
    slug = client.post("/sponsor/campaigns", headers=sponsor, json=DRAFT).json()["slug"]
    path = f"/sponsor/campaigns/{slug}/checkout"
    assert client.post(path, headers=sponsor).status_code == 403  # still needs approval without the code
    assert client.post(path, headers=sponsor, json={"code": "nope"}).status_code == 403
    unlocked = client.post(path, headers=sponsor, json={"code": CODE}).json()
    assert unlocked["unlocked"] and unlocked["campaign"]["status"] == "live"
    assert client.get("/campaigns").json()["campaigns"][0]["slug"] == slug
    assert client.post(path, headers=sponsor, json={"code": CODE}).status_code == 409


def test_rounds_over_http_count_once_and_pay_sponsor_bonuses(client):
    sponsor = {"Authorization": "Bearer " + client.post("/sponsor/register", json={
        "email": "team@example.org", "company": "Demo", "password": "test-password"}).json()["token"]}
    slug = client.post("/sponsor/campaigns", headers=sponsor, json=DRAFT).json()["slug"]
    client.post(f"/sponsor/campaigns/{slug}/checkout", headers=sponsor, json={"code": CODE})
    player = guest(client)
    body = {"match_id": "signal-duel-abc", "game": "signal-duel", "round": 1, "winner": "player", "campaign": slug}
    assert client.post("/rounds", json=body).status_code == 401
    first = client.post("/rounds", headers=player, json=body).json()
    assert first == {"ok": True, "counted": True, "bonus": 4}
    assert client.post("/rounds", headers=player, json=body).json()["counted"] is False
    assert client.post("/rounds", headers=player, json={**body, "round": 2, "winner": "rival"}).json()["bonus"] == 2
    progress = client.get("/me/progress", headers=player).json()["progress"]
    assert progress["rounds"] == 2 and progress["wins"] == 1 and progress["matches"] == 1
    assert progress["points"] == 10 + 25 + 4 + 10 + 2
    assert client.post("/rounds", headers=player, json={**body, "game": "chess"}).status_code == 422
    assert client.post("/rounds", headers=player, json={**body, "round": 201}).status_code == 422
