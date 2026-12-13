import base64
import io
import json
import sqlite3
import time
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient
from PIL import Image
from pydantic import ValidationError

from server import billing, claude, sponsors, whop
from server.app import create_app
from server.contract import check_message, check_setup

ACCOUNT = {"email": "team@example.org", "company": "Demo", "password": "test-password"}
DRAFT = dict(brand="Acme", description="An example", audience="All ages", message="Hello!",
             callout="Try it", cta="Learn more", url="https://example.org", logo="", color="#1122ff",
             points=4, dailyCap=6, budget=9, start="2026-01-01", end="2026-12-31")
PATH = "/sponsor/campaigns"


@pytest.fixture
def local(tmp_path, monkeypatch):
    monkeypatch.setenv("SPONSOR_DEMO", "1")
    monkeypatch.setattr(sponsors, "today", lambda: "2026-06-01")
    monkeypatch.setattr(whop, "GUEST_PROGRESS", True)
    monkeypatch.setattr(whop, "CLIENT_ID", "")
    monkeypatch.setattr(whop, "PRODUCT_ID", "")
    monkeypatch.setattr(whop, "ENTITLEMENTS", None)
    monkeypatch.setattr(billing, "API_KEY", "")

    def client(peer="127.0.0.1"):
        return TestClient(create_app(real_parts=False, data_dir=tmp_path), base_url="http://localhost",
                          client=(peer, 1234))
    return client


def auth(client, email=ACCOUNT["email"]):
    response = client.post("/sponsor/register", json={**ACCOUNT, "email": email})
    assert response.status_code == 200, response.text
    return {"Authorization": "Bearer " + response.json()["token"]}


def test_player_account_persists_separately_from_sponsor(local):
    form = {"username": "ArcadePlayer", "password": "test-password"}
    with local() as c:
        sponsor = auth(c)
        registered = c.post("/player/register", json=form)
        assert registered.status_code == 200
        user = whop.read_token(registered.json()["token"])
        assert user["id"].startswith("player_")
        assert c.post("/player/register", json=form).status_code == 409
        assert c.get("/me", headers=sponsor).json()["signed_in"] is False
    with local() as c:
        login = c.post("/player/login", json={**form, "username": "arcadeplayer"})
        player = {"Authorization": "Bearer " + login.json()["token"]}
        assert c.get("/me", headers=player).json()["user"] == user
        assert c.get(PATH, headers=player).status_code == 401
        assert c.post("/player/login", json={**form, "password": "not-the-password"}).status_code == 401


def test_orgs_and_credentials(local, tmp_path):
    with local() as c:
        a = auth(c)
        b = auth(c, "other@example.org")
        assert c.post("/sponsor/register", json=ACCOUNT).status_code == 409
        assert c.post("/sponsor/login", json={**ACCOUNT, "password": "incorrect"}).status_code == 401
        assert c.get(PATH).status_code == 401
        assert c.get(PATH, params={"session": a["Authorization"][7:]}).status_code == 401
        assert c.get(PATH, headers={"Authorization": "Bearer " + whop.guest_token()}).status_code == 401
        item = c.post(PATH, headers=a, json=DRAFT).json()
        slug = item["slug"]
        path = f"{PATH}/{slug}"
        assert c.get(PATH, headers=b).json()["campaigns"] == []
        assert c.put(path, headers=b, json=DRAFT).status_code == 404
        assert c.delete(path, headers=b).status_code == 404
        for action in ("pause", "resume", "checkout"):
            assert c.post(f"{path}/{action}", headers=b).status_code == 404
        assert c.put(path, headers=a, json={**DRAFT, "brand": "New"}).json()["brand"] == "New"
        assert c.post("/sponsor/logout", headers=a).is_success
        assert c.get(PATH, headers=a).status_code == 401
        token = c.post("/sponsor/login", json=ACCOUNT).json()["token"]
        h = {"Authorization": "Bearer " + token}
    with local() as c:
        assert c.get(PATH, headers=h).json()["campaigns"][0]["brand"] == "New"
        assert c.delete(path, headers=h).is_success
        assert c.get(PATH, headers=h).json()["campaigns"] == []
        db = tmp_path / "sponsors-demo.db"
        assert token.encode() not in db.read_bytes() and ACCOUNT["password"].encode() not in db.read_bytes()
        with sqlite3.connect(db) as conn:
            conn.execute("UPDATE tokens SET expires=0")
        assert c.get(PATH, headers=h).status_code == 401


@pytest.mark.parametrize("changes", [
    {"gameTitle": "a" * 45}, {"item": "a" * 19}, {"setting": "unknown"}, {"difficulty": "invalid"},
    {"brand": " "}, {"url": "http://example.org"}, {"cta": "a" * 29}, {"game": "other"},
    {"points": True}, {"points": 11}, {"dailyCap": 0}, {"dailyCap": 101}, {"budget": 100001},
    {"color": "#333"}, {"start": "2026-02-29"}, {"end": "2025-12-12"}, {"start": "20260101"},
    {"logo": "data:image/png;base64,YWJj"}, {"logo": "data:image/svg+xml;base64,AA=="},
    {"logo": "data:image/png;base64," + "A" * 273068}, {"status": "live"}, {"issued": 0},
])
def test_input_validation(changes):
    with pytest.raises(ValidationError):
        sponsors.Draft(**{**DRAFT, **changes})


@pytest.mark.parametrize("game", ["sky-stack", "dash-run", "neon-drift"])
def test_world_settings(local, game):
    setup = json.loads((Path(__file__).parents[1] / "examples" / game / "setup.json").read_text())
    assert setup["game"] == game and not check_setup(setup)
    fields = dict(game=game, gameTitle="Acme City", item="Parcel", setting="midnight", difficulty="expert")
    with local() as c:
        headers = auth(c)
        slug = c.post(PATH, headers=headers, json={**DRAFT, **fields}).json()["slug"]
        assert c.post(f"{PATH}/{slug}/checkout", headers=headers).json() == {"demo": True}
        public = c.get(f"/campaigns/{slug}").json()
        assert fields.items() <= public.items()


def test_designer_only_returns_creative_fields(local, tmp_path, monkeypatch):
    proposal = dict(game="sky-stack", gameTitle="Cloud City", setting="lagoon", difficulty="standard",
                    item="Room", message="Build a tower", callout="Nice floor!", cta="Learn more")
    brief = dict(brand="Acme", audience="Renters", description="Homes", request="City", current="")

    async def fake_message(model, content, system, max_tokens):
        assert json.loads(content) == brief
        return {"content": [{"type": "text", "text": json.dumps(proposal)}]}

    monkeypatch.setattr(claude, "message", fake_message)
    monkeypatch.setattr(claude, "enabled", lambda: True)
    with TestClient(create_app(adapt=False, data_dir=tmp_path), base_url="http://localhost",
                    client=("127.0.0.1", 1234)) as c:
        assert c.post("/sponsor/design", json=brief).status_code == 401
        headers = auth(c)
        assert c.post("/sponsor/design", headers=headers, json=brief).json() == proposal
        proposal["budget"] = 500
        assert c.post("/sponsor/design", headers=headers, json=brief).status_code == 502
        assert c.get(PATH, headers=headers).json()["campaigns"] == []


def test_demo_lifecycle(local, monkeypatch):
    with local("192.0.2.1") as remote:
        assert remote.post("/sponsor/register", json=ACCOUNT).status_code == 403
    with local() as c:
        h = auth(c)
        assert c.get(PATH, headers=h).json()["demo"] is True
        assert c.get(PATH, headers={**h, "Origin": "https://outside.example"}).status_code == 403
        assert c.get(PATH, headers={**h, "Host": "outside.example"}).status_code == 403
        image = io.BytesIO()
        Image.new("RGB", (4, 4)).save(image, format="PNG")
        logo = "data:image/png;base64," + base64.b64encode(image.getvalue()).decode()
        slug = c.post(PATH, headers=h, json={**DRAFT, "logo": logo, "start": "2026-07-01"}).json()["slug"]
        path, public = f"{PATH}/{slug}", "/campaigns/" + slug
        assert c.get(public).status_code == 404
        assert c.post(path + "/checkout", headers=h).json() == {"demo": True}
        assert c.get(PATH, headers=h).json()["campaigns"][0]["status"] == "scheduled"
        assert c.put(path, headers=h, json=DRAFT).status_code == 409
        assert c.get("/campaigns").json()["campaigns"] == []
        monkeypatch.setattr(sponsors, "today", lambda: "2026-07-01")
        item = c.get(public).json()
        assert item["logo"] == logo and item["dailyCap"] == 6
        assert not {"audience", "budget", "clicks", "plays", "issued", "rounds"} & item.keys()
        assert c.get("/campaigns").json()["campaigns"] == [item]
        assert c.post(public + "/click").is_success
        assert c.post(path + "/pause", headers=h).json()["status"] == "paused"
        assert c.post(public + "/click").status_code == 404
        assert c.post(path + "/resume", headers=h).json()["clicks"] == 1
        monkeypatch.setattr(sponsors, "today", lambda: "2027-01-01")
        assert c.get(public).status_code == 404
        assert c.get(PATH, headers=h).json()["campaigns"][0]["status"] == "ended"


def test_signed_whop_payment(local, monkeypatch, tmp_path):
    monkeypatch.delenv("SPONSOR_DEMO")
    monkeypatch.setattr(billing, "WEBHOOK_SECRET", "test-only")
    monkeypatch.setattr(billing, "API_KEY", "fake")
    monkeypatch.setattr(billing, "COMPANY_ID", "test-co")
    monkeypatch.setattr(billing, "VARIANT_ID", "pass")
    calls = []

    def fake(request):
        calls.append(json.loads(request.content))
        return httpx.Response(200, json={"purchase_url": "https://example.org/pay"})

    original = billing.campaign_checkout

    async def checkout(key, redirect):
        async with httpx.AsyncClient(transport=httpx.MockTransport(fake)) as client:
            return await original(key, redirect, client=client)

    monkeypatch.setattr(billing, "campaign_checkout", checkout)
    with local() as c:
        h = auth(c)
        slug = c.post(PATH, headers=h, json=DRAFT).json()["slug"]
        path = f"{PATH}/{slug}/checkout"
        assert c.post(path, headers=h).status_code == 403 and not calls
        with sqlite3.connect(tmp_path / "sponsors.db") as db:
            db.execute("UPDATE campaigns SET approved=1 WHERE slug=?", (slug,))
        assert c.put(f"{PATH}/{slug}", headers=h, json=DRAFT).is_success
        assert c.post(path, headers=h).status_code == 403
        with sqlite3.connect(tmp_path / "sponsors.db") as db:
            db.execute("UPDATE campaigns SET approved=1 WHERE slug=?", (slug,))
        assert c.post(path, headers=h).json()["purchase_url"] == "https://example.org/pay"
        assert c.post(path, headers=h).json()["purchase_url"] == "https://example.org/pay"
        assert len(calls) == 1
        body = calls[0]
        assert "variant_id" not in body and body["redirect_url"].endswith("/sponsor")
        assert body["variant"]["initial_price"] == billing.SPONSOR_PRICE
        assert "user_id" not in body["metadata"]
        assert c.get("/campaigns").json()["campaigns"] == []

        def send(secret="test-only", amount=billing.SPONSOR_PRICE):
            data = dict(id="payment", metadata=body["metadata"], currency="usd", total=amount,
                        nested={"metadata": {"user_id": "no-pass"}})
            raw = json.dumps({"type": "payment.succeeded", "data": data}).encode()
            stamp = str(int(time.time()))
            return c.post("/webhooks/whop", content=raw, headers={
                "webhook-id": "id", "webhook-timestamp": stamp,
                "webhook-signature": billing.sign(secret, "id", stamp, raw)})

        assert send("wrong").status_code == 400
        assert not send(amount=0).json()["handled"]
        assert send().json() == {"ok": True, "handled": True, "repeat": False}
        assert send().json()["repeat"]
        assert not whop.ENTITLEMENTS.has("no-pass")
        assert c.get("/campaigns").json()["campaigns"][0]["slug"] == slug


def test_game_socket_awards(local, monkeypatch):
    with local() as c:
        h = auth(c)
        slug = c.post(PATH, headers=h, json=DRAFT).json()["slug"]
        c.post(f"{PATH}/{slug}/checkout", headers=h).raise_for_status()
        token = c.post("/auth/guest").json()["token"]

        def play(match, game="signal-duel", extra="", rounds=(1,)):
            setup = json.loads((Path(__file__).parents[1] / "examples" / game / "setup.json").read_text())
            with c.websocket_connect(f"ws://localhost/ws?session={token}&campaign={slug}{extra}") as ws:
                ws.send_json({**setup, "match_id": match})
                assert ws.receive_json()["type"] == "ready"
                for number in rounds:
                    ws.send_json(dict(type="round_end", match_id=match, round=number, winner="player"))
                ws.send_json(dict(type="unknown", match_id=match))
                receipts = []
                while (reply := ws.receive_json())["type"] == "campaign_reward":
                    assert not check_message({**setup, "match_id": match}, reply)
                    receipts.append((reply["round"], reply["points"]))
                assert reply["type"] == "error"
                return receipts

        def stats():
            item = c.get(PATH, headers=h).json()["campaigns"][0]
            return item["plays"], item["rounds"], item["issued"], item["status"]

        assert play("preview", extra="&preview=1") == []
        assert stats() == (0, 0, 0, "live")
        assert play("first", rounds=(1, 1, 2, 3)) == [(1, 4), (2, 2)]
        assert play("second", extra="&tz=800") == []
        assert stats() == (2, 4, 6, "live")
        monkeypatch.setattr(sponsors, "today", lambda: "2026-06-02")
        assert play("third") == [(1, 3)]
        assert stats() == (3, 5, 9, "ended")
        assert c.get("/campaigns").json()["campaigns"] == []
        ledger = c.get("/me/progress", headers={"Authorization": "Bearer " + token}).json()["progress"]["ledger"]
        assert [entry["points"] for entry in ledger if "Acme" in entry["why"]] == [3, 2, 4]


def test_brand_lines_are_kept_public_and_bounded(local):
    client = local()
    owner = auth(client)
    lines = ["Earn points on rent", "No-fee card for renters"]
    slug = client.post(PATH, headers=owner, json={**DRAFT, "brand_lines": lines}).json()["slug"]
    client.post(f"{PATH}/{slug}/checkout", headers=owner)
    assert client.get(f"/campaigns/{slug}").json()["brand_lines"] == lines
    assert client.post(PATH, headers=owner, json=DRAFT).json()["brand_lines"] == []
    for bad in (["x" * 81], [""], ["line"] * 13, "not a list"):
        assert client.post(PATH, headers=owner, json={**DRAFT, "brand_lines": bad}).status_code == 422


def test_pulse_tiles_campaign_records_a_round_once(local):
    with local() as client:
        sponsor = auth(client)
        response = client.post(PATH, headers=sponsor, json=DRAFT)
        assert response.is_success, response.text
        slug = response.json()["slug"]
        assert client.post(f"{PATH}/{slug}/checkout", headers=sponsor).json() == {"demo": True}
        assert client.get(f"/campaigns/{slug}").json()["game"] == "all"

        player = {"Authorization": "Bearer " + client.post("/auth/guest").json()["token"]}
        result = {"match_id": "pulse-test", "round": 1, "game": "pulse-tiles", "winner": "player", "campaign": slug}
        assert client.post("/rounds", headers=player, json=result).json() == {"ok": True, "counted": True, "bonus": 4}
        assert client.post("/rounds", headers=player, json=result).json() == {"ok": True, "counted": False, "bonus": 0}


def test_one_campaign_runs_in_every_game_including_made_games(local):
    with local() as client:
        sponsor = auth(client)
        slug = client.post(PATH, headers=sponsor, json=DRAFT).json()["slug"]
        client.post(f"{PATH}/{slug}/checkout", headers=sponsor).raise_for_status()
        listed = client.get("/campaigns").json()["campaigns"]
        assert [c["slug"] for c in listed] == [slug] and listed[0]["weight"] == DRAFT["budget"]
        player = {"Authorization": "Bearer " + client.post("/auth/guest").json()["token"]}
        bonuses = []
        for number, game in enumerate(("orb-rush", "tennis", "made-abcdef1234"), 1):
            result = {"match_id": f"m{number}", "round": 1, "game": game, "winner": "player", "campaign": slug}
            bonuses.append(client.post("/rounds", headers=player, json=result).json()["bonus"])
        assert bonuses == [4, 2, 0]   # 4 + 2 reaches the daily cap of 6
        mine = client.get(PATH, headers=sponsor).json()["campaigns"][0]
        assert (mine["plays"], mine["rounds"]) == (3, 3)


def _image(kind, size=(64, 32)):
    buffer = io.BytesIO()
    Image.new("RGB", size, "#ff634c").save(buffer, format=kind)
    return base64.b64encode(buffer.getvalue()).decode()


def test_logo_and_banner_uploads_are_checked(local):
    with local() as client:
        sponsor = auth(client)
        good = {**DRAFT, "logo": "data:image/webp;base64," + _image("WEBP"),
                "banner": "data:image/jpeg;base64," + _image("JPEG", (600, 150))}
        saved = client.post(PATH, headers=sponsor, json=good)
        assert saved.is_success, saved.text
        assert saved.json()["banner"] == good["banner"]
        for bad in ({"banner": "data:image/png;base64," + _image("JPEG")},          # bytes are not the named type
                    {"banner": "data:image/svg+xml;base64," + base64.b64encode(b"<svg/>").decode()},
                    {"logo": "data:image/png;base64," + base64.b64encode(b"x" * 300_000).decode()}):
            assert client.post(PATH, headers=sponsor, json={**DRAFT, **bad}).status_code == 422


def test_old_single_game_campaigns_are_backed_up_and_opened_to_every_game(tmp_path, monkeypatch):
    monkeypatch.setenv("SPONSOR_DEMO", "1")
    # A database from before the change: the campaigns table only, holding a one-game campaign.
    with sqlite3.connect(tmp_path / "sponsors-demo.db") as db:
        db.execute("CREATE TABLE campaigns (slug TEXT PRIMARY KEY, owner TEXT, draft TEXT, approved INTEGER DEFAULT 0, "
                   "checkout TEXT UNIQUE, payment TEXT UNIQUE, paused INTEGER DEFAULT 0, plays INTEGER DEFAULT 0, "
                   "rounds INTEGER DEFAULT 0, issued INTEGER DEFAULT 0, clicks INTEGER DEFAULT 0)")
        db.execute("INSERT INTO campaigns(slug,owner,draft) VALUES(?,?,?)",
                   ("old-1", "team@example.org", json.dumps({**DRAFT, "game": "tennis"})))
    sponsors.Sponsors(tmp_path)
    sponsors.Sponsors(tmp_path)  # a second start keeps the first backup
    with sqlite3.connect(tmp_path / "sponsors-demo.db") as db:
        assert json.loads(db.execute("SELECT draft FROM campaigns").fetchone()[0])["game"] == "all"
        assert json.loads(db.execute("SELECT draft FROM campaigns_backup_one_game").fetchone()[0])["game"] == "tennis"
