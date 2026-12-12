"""Sign in with Whop, the paid plan gate, and saved player profiles.

No real Whop call is made: every HTTP request goes to a fake transport.
"""
from __future__ import annotations

import json
import time

import httpx
import pytest
from fakes import Client, FakeAdapter, FakeDesigner, FakeWatcher, fast_settings, running, tennis_setup
from test_server_flow import play_round

from server import google, whop
from server.app import create_app
from server.interfaces import PlayerState
from server.profiles import ProfileStore
from server.progress import ProgressStore

USER = {"id": "user_abc123", "name": "Sam", "picture": "https://example.com/p.png"}


@pytest.fixture
def whop_on(monkeypatch):
    monkeypatch.setattr(whop, "CLIENT_ID", "app_test")
    monkeypatch.setattr(whop, "PRODUCT_ID", "prod_test")
    monkeypatch.setattr(whop, "API_KEY", "key_test")
    monkeypatch.setattr(whop, "API_BASE", "https://api.whop.com")
    monkeypatch.setattr(whop, "APP_ORIGINS", ["http://localhost:5173"])
    monkeypatch.setattr(whop, "FREE_PLAN_ADAPTS", False)
    whop._access.clear()
    whop._pending.clear()
    yield
    whop._access.clear()
    whop._pending.clear()


# ------------------------------------------------------------ session tokens

def test_a_token_names_its_user_until_it_expires():
    token = whop.make_token(USER, now=1000, days=1)
    assert whop.read_token(token, now=1001) == USER
    assert whop.read_token(token, now=1000 + 86401) is None


def test_a_changed_token_is_refused():
    body, sig = whop.make_token(USER).split(".")
    forged = whop._b64(json.dumps({"uid": "user_other", "exp": time.time() + 999}).encode()) + "." + sig
    assert whop.read_token(forged) is None
    assert whop.read_token(body + "." + sig[:-2] + "xx") is None
    assert whop.read_token(None) is None and whop.read_token("junk") is None


def test_return_to_only_goes_back_to_the_game(whop_on):
    assert whop.safe_return_to("http://localhost:5173/match?x=1") == "http://localhost:5173/match?x=1"
    assert whop.safe_return_to("https://evil.example/phish") == "http://localhost:5173/match"


# ------------------------------------------------------------ the plan

async def test_whop_off_means_everyone_adapts(monkeypatch):
    monkeypatch.setattr(whop, "CLIENT_ID", "")
    account = await whop.account_for(None)
    assert account.adaptive and account.plan == "open"


async def test_signed_out_is_free(whop_on):
    account = await whop.account_for(None)
    assert account.plan == "free" and not account.adaptive and account.user is None


def access_transport(has: bool, seen: list[str]):
    def answer(request: httpx.Request) -> httpx.Response:
        seen.append(str(request.url))
        assert request.headers["authorization"] == "Bearer key_test"
        return httpx.Response(200, json={"has_access": has, "access_level": "customer" if has else "no_access"})
    return httpx.MockTransport(answer)


async def test_the_paid_plan_is_asked_of_whop_and_cached(whop_on):
    seen: list[str] = []
    async with httpx.AsyncClient(transport=access_transport(True, seen)) as client:
        assert await whop.has_access(USER["id"], client=client)
        assert await whop.has_access(USER["id"], client=client)
    assert seen == ["https://api.whop.com/api/v1/users/user_abc123/access/prod_test"]


async def test_a_failed_access_check_counts_as_free(whop_on):
    async with httpx.AsyncClient(transport=httpx.MockTransport(lambda r: httpx.Response(500))) as client:
        assert not await whop.has_access(USER["id"], client=client)


# ------------------------------------------------------------ OAuth

async def test_sign_in_trades_the_code_for_our_own_token(whop_on):
    url = whop.authorize_url("http://localhost:5173/match")
    query = dict(httpx.URL(url).params)
    assert query["code_challenge_method"] == "S256" and query["client_id"] == "app_test" and query["nonce"]
    state = query["state"]
    calls: list[tuple[str, dict]] = []

    def answer(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/oauth/token":
            body = json.loads(request.content)
            calls.append(("token", body))
            assert body["code_verifier"] and body["grant_type"] == "authorization_code"
            return httpx.Response(200, json={"access_token": "whop_at", "refresh_token": "r", "expires_in": 3600})
        calls.append(("userinfo", {}))
        assert request.headers["authorization"] == "Bearer whop_at"
        return httpx.Response(200, json={"sub": "user_abc123", "name": "Sam"})

    async with httpx.AsyncClient(transport=httpx.MockTransport(answer)) as client:
        token, back, guest_id, user_id = await whop.finish_sign_in("the_code", state, client=client)
    assert guest_id is None and user_id == "user_abc123"
    assert back == "http://localhost:5173/match"
    assert whop.read_token(token)["id"] == "user_abc123"
    assert "whop_at" not in token
    with pytest.raises(whop.SignInError):  # a state is single-use
        await whop.finish_sign_in("the_code", state)


@pytest.mark.parametrize("method", ["whop", "google"])
async def test_profile_login_preserves_guest_progress_and_binds_the_oauth_callback(tmp_path, whop_on, monkeypatch, method):
    if method == "google":
        monkeypatch.setattr(whop, "CLIENT_ID", "")
        monkeypatch.setattr(google, "CLIENT_ID", "test-client")
        monkeypatch.setattr(google, "CLIENT_SECRET", "test-secret")
    app = create_app(real_parts=False, data_dir=tmp_path)
    guest_token = whop.guest_token()
    guest_id = whop.read_token(guest_token)["id"]
    store = ProgressStore(tmp_path / "progress")
    store.round_ended(guest_id, "tennis", won=True, after_adapting=False)

    def provider_response(request: httpx.Request):
        if method == "google":
            if request.url.host == "oauth2.googleapis.com":
                assert b"code_verifier=" in request.content
                return httpx.Response(200, json={"access_token": "mock"})
            assert request.url.host == "openidconnect.googleapis.com"
            return httpx.Response(200, json={"sub": "123456", "name": "Sam", "picture": USER["picture"]})
        if request.url.path == "/oauth/token":
            return httpx.Response(200, json={"access_token": "test_whop_token"})
        assert request.url.path == "/oauth/userinfo"
        return httpx.Response(200, json={"sub": USER["id"], "name": USER["name"], "picture": USER["picture"]})

    async with httpx.AsyncClient(transport=httpx.MockTransport(provider_response)) as provider:
        finish = whop.finish_sign_in

        async def exchange(code, state, **kwargs):
            return await finish(code, state, client=provider, **kwargs)

        async def no_purchase(user_id, client=None):
            return False

        monkeypatch.setattr(whop, "finish_sign_in", exchange)
        monkeypatch.setattr(whop, "has_access", no_purchase)
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as browser:
            assert (await browser.get("/me")).json()["providers"][method]
            start = await browser.post(f"/auth/{method}/login", headers={"Origin": "http://localhost:5173"}, data={
                "return_to": "http://localhost:5173/profile", "guest": guest_token,
            })
            assert start.status_code == 303
            assert "HttpOnly" in start.headers["set-cookie"]
            assert guest_token not in start.headers["location"]
            query = dict(httpx.URL(start.headers["location"]).params)
            callback = {"code": "whop_code", "state": query["state"]}

            async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as other_browser:
                rejected = await other_browser.get(f"/auth/{method}/callback", params=callback)
                assert rejected.status_code == 400
                assert "Start sign-in from this browser" in rejected.text

            accepted = await browser.get(f"/auth/{method}/callback", params=callback)
            assert accepted.status_code == 302
            returned_url, token = accepted.headers["location"].split("#whop_session=")
            assert returned_url == "http://localhost:5173/profile"
            profile = (await browser.get("/me/progress", headers={"Authorization": f"Bearer {token}"})).json()
            assert profile["account"]["user"] == (USER if method == "whop" else {**USER, "id": "google_123456"})
            assert not profile["account"]["guest"]
            assert profile["progress"]["wins"] == 1
            assert profile["progress"]["points"] > 0
            assert not store.path(guest_id).exists()


# ------------------------------------------------------------ profiles

def test_a_profile_comes_back_for_the_values_still_tracked(tmp_path):
    store = ProfileStore(tmp_path)
    player = PlayerState(values={"side_forehand": 0.8, "old_value": 0.3}, confidence={"side_forehand": 0.9})
    store.save("user_abc123", "tennis", player, count_match=True)
    store.save("user_abc123", "tennis", player)
    assert store.load("user_abc123", "tennis")["matches"] == 1

    fresh = PlayerState()
    assert store.restore("user_abc123", "tennis", fresh, ["side_forehand", "side_backhand"]) == 1
    assert fresh.values == {"side_forehand": 0.8} and fresh.confidence == {"side_forehand": 0.9}
    assert store.restore("user_other", "tennis", PlayerState(), ["side_forehand"]) == 0


# ------------------------------------------------------------ end to end

def build(tmp_path, watcher, adapter):
    settings = fast_settings(parallel=1, update_gap=0.0, stop_on_change=False)
    return create_app(watcher, FakeDesigner(), adapter, real_parts=False, data_dir=tmp_path, settings=settings)


async def test_a_free_player_gets_no_reads_and_no_rewrites(tmp_path, whop_on):
    watcher, adapter = FakeWatcher(), FakeAdapter(delay=0.01)
    async with running(build(tmp_path, watcher, adapter)) as host:
        async with Client(f"ws://{host}/ws") as game:
            await game.send(tennis_setup())
            await game.until("ready")
            for number in (1, 2, 3):
                await play_round(game, "m_001", number)
            await game.drain(0.4)
    kinds = {m["type"] for m in game.got}
    assert "player_read" not in kinds
    assert watcher.reads == 0 and watcher.warmed == 0 and adapter.calls == []    # no model part runs
    # The free plan keeps only the code-only fairness check, and its updates carry the difficulty meter.
    for update in (m for m in game.got if m["type"] == "strategy_update"):
        assert "difficulty" in update and all(change.get("kind") == "fairness" for change in update["changes"])


async def test_a_paid_player_adapts_and_is_remembered_next_match(tmp_path, whop_on, monkeypatch):
    async def paid(user_id, client=None):
        return True
    monkeypatch.setattr(whop, "has_access", paid)
    token = whop.make_token(USER)

    watcher, adapter = FakeWatcher(), FakeAdapter(delay=0.01)
    app = build(tmp_path, watcher, adapter)
    async with running(app) as host:
        async with Client(f"ws://{host}/ws?session={token}") as game:
            await game.send(tennis_setup())
            await game.until("ready")
            for number in (1, 2):
                await play_round(game, "m_001", number)
                await game.until("player_read")
                await game.until("strategy_update")
            await game.drain(0.3)
        assert watcher.reads > 0
        saved = ProfileStore(tmp_path / "profiles").load(USER["id"], "tennis")
        assert saved and saved["values"] and saved["matches"] == 1

        async with Client(f"ws://{host}/watch") as viewer, Client(f"ws://{host}/ws?session={token}") as game:
            await game.send(tennis_setup(match_id="m_002"))
            await game.until("ready")
            seen = await viewer.drain(0.3)
    assert any("Welcome back" in json.dumps(m) for m in seen)
