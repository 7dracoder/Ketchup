"""The rival's commentary over HTTP and the campaign tagline. No real model is called."""
import pytest
from fastapi.testclient import TestClient

from server import billing, claude, sponsors, whop
from server import app as app_module
from server.app import create_app

ROUND = {"game": "signal-duel", "round": 2, "winner": "player", "player": 2, "rival": 0}


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.delenv("SPONSOR_DEMO", raising=False)
    monkeypatch.setattr(sponsors, "today", lambda: "2026-06-01")
    monkeypatch.setattr(whop, "GUEST_PROGRESS", True)
    monkeypatch.setattr(whop, "CLIENT_ID", "")
    monkeypatch.setattr(whop, "PRODUCT_ID", "")
    monkeypatch.setattr(whop, "FREE_PLAN_ADAPTS", True)
    monkeypatch.setattr(billing, "API_KEY", "")
    monkeypatch.setattr(app_module, "RIVAL_LINE_GAP", 0)
    monkeypatch.setattr(claude, "enabled", lambda: True)
    asked = []

    async def fake_message(model, content, system, max_tokens):
        asked.append((content, system))
        return {"content": [{"type": "text", "text": '"Lucky  read.\nBilt it next time."'}]}

    monkeypatch.setattr(claude, "message", fake_message)
    with TestClient(create_app(adapt=False, data_dir=tmp_path), base_url="http://localhost") as c:
        c.asked = asked
        yield c


def guest(c):
    return {"Authorization": "Bearer " + c.post("/auth/guest").json()["token"]}


def test_the_rival_speaks_in_one_clean_line(client):
    assert client.post("/rival/line", json=ROUND).status_code == 401
    reply = client.post("/rival/line", headers=guest(client), json=ROUND).json()
    assert reply == {"line": "Lucky read. Bilt it next time.", "sponsored": False}
    assert '"winner":"player"' in client.asked[0][0]
    assert client.post("/rival/line", headers=guest(client), json={**ROUND, "game": "chess"}).status_code == 422


def test_free_players_without_adaptation_get_no_model_call(client, monkeypatch):
    monkeypatch.setattr(whop, "FREE_PLAN_ADAPTS", False)
    assert client.post("/rival/line", headers=guest(client), json=ROUND).json() == {"line": None, "why": "off"}
    assert client.asked == []


def test_lines_are_rate_limited_per_player(client, monkeypatch):
    monkeypatch.setattr(app_module, "RIVAL_LINE_GAP", 60)
    player = guest(client)
    assert client.post("/rival/line", headers=player, json=ROUND).json()["line"]
    assert client.post("/rival/line", headers=player, json=ROUND).json() == {"line": None, "why": "busy"}
    assert len(client.asked) == 1


def test_a_campaign_tagline_is_kept_and_can_reach_the_rival(client, monkeypatch):
    monkeypatch.setattr(app_module.random, "random", lambda: 0)
    monkeypatch.setattr(billing, "OWNER_CODE", "test-code-0123456789")
    monkeypatch.setattr(billing, "_code_tries", {})
    owner = {"Authorization": "Bearer " + client.post("/sponsor/register", json={
        "email": "team@example.org", "company": "Demo", "password": "test-password"}).json()["token"]}
    draft = dict(brand="Acme", description="An example", audience="All ages", message="Hello!", callout="Try it",
                 tagline="Acme it!", cta="Learn more", url="https://example.org", logo="", color="#1122ff",
                 game="signal-duel", points=4, dailyCap=6, budget=40, start="2026-01-01", end="2026-12-31")
    slug = client.post("/sponsor/campaigns", headers=owner, json=draft).json()["slug"]
    client.post(f"/sponsor/campaigns/{slug}/checkout", headers=owner, json={"code": "test-code-0123456789"})
    assert client.get(f"/campaigns/{slug}").json()["tagline"] == "Acme it!"
    reply = client.post("/rival/line", headers=guest(client), json={**ROUND, "campaign": slug}).json()
    assert reply["sponsored"] is True
    content, system = client.asked[-1]
    assert '"tagline":"Acme it!"' in content and "sponsor" in system
    long = client.post("/sponsor/campaigns", headers=owner, json={**draft, "tagline": "x" * 33})
    assert long.status_code == 422
