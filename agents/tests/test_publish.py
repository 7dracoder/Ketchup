"""Publishing: plays per source and the itch.io key check. No real service is called."""
import httpx
import pytest
from fastapi.testclient import TestClient

from server import billing, publish, sponsors, whop
from server.app import create_app

CODE = "test-owner-code-0123456789"
DRAFT = dict(brand="Acme", description="An example", audience="All ages", message="Hello!", callout="Try it",
             cta="Learn more", url="https://example.org", logo="", color="#1122ff", game="tile-tactics",
             points=2, dailyCap=6, budget=40, start="2026-01-01", end="2026-12-31")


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
    monkeypatch.setattr(publish, "ITCHIO_API_KEY", "")
    with TestClient(create_app(real_parts=False, data_dir=tmp_path), base_url="http://localhost") as c:
        yield c


def test_plays_are_counted_per_platform(client):
    owner = {"Authorization": "Bearer " + client.post("/sponsor/register", json={
        "email": "team@example.org", "company": "Demo", "password": "test-password"}).json()["token"]}
    slug = client.post("/sponsor/campaigns", headers=owner, json=DRAFT).json()["slug"]
    client.post(f"/sponsor/campaigns/{slug}/checkout", headers=owner, json={"code": CODE})
    for n, source in enumerate(["reddit", "reddit", "embed", "evil<script>", None]):
        player = {"Authorization": "Bearer " + client.post("/auth/guest").json()["token"]}
        body = {"match_id": f"m{n}", "game": "tile-tactics", "round": 1, "winner": "player", "campaign": slug, "source": source}
        assert client.post("/rounds", headers=player, json=body).json()["counted"]
    item = client.get("/sponsor/campaigns", headers=owner).json()["campaigns"][0]
    assert item["sources"] == {"reddit": 2, "embed": 1, "other": 1, "direct": 1} and item["plays"] == 5
    assert "sources" not in client.get(f"/campaigns/{slug}").json()


def test_publish_options_need_a_sponsor_and_show_itch_unconnected(client):
    assert client.get("/sponsor/publish").status_code == 401
    owner = {"Authorization": "Bearer " + client.post("/sponsor/register", json={
        "email": "team@example.org", "company": "Demo", "password": "test-password"}).json()["token"]}
    options = client.get("/sponsor/publish", headers=owner).json()
    assert options["itch"] == {"connected": False, "user": None}
    assert {p["id"] for p in options["portals"]} == {"itch", "crazygames", "poki", "gamedistribution", "newgrounds"}
    assert "x" in options["shares"]


@pytest.mark.asyncio
async def test_itch_key_check_reports_the_user_and_never_the_key(monkeypatch):
    monkeypatch.setattr(publish, "ITCHIO_API_KEY", "itch-secret")
    seen = []

    def answer(request):
        seen.append(request.headers["authorization"])
        return httpx.Response(200, json={"user": {"username": "ketchup"}})

    async with httpx.AsyncClient(transport=httpx.MockTransport(answer)) as client:
        status = await publish.itch_status(client)
    assert status == {"connected": True, "user": "ketchup"} and seen == ["Bearer itch-secret"]
    async with httpx.AsyncClient(transport=httpx.MockTransport(lambda r: httpx.Response(401, json={}))) as client:
        assert await publish.itch_status(client) == {"connected": False, "user": None}
