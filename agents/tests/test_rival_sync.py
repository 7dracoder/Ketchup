"""The game's socket over HTTP (/rival/sync) and the difficulty meter. No model is called."""
import copy
import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from server import adapter as A
from server import billing, config, whop
from server.app import create_app
from server.contract import check_message
from server.interfaces import Design, MatchState

from fakes import FakeAdapter, FakeDesigner, FakeWatcher, fast_settings

EXAMPLES = Path(__file__).resolve().parent.parent / "examples"
TILES = json.loads((EXAMPLES / "tile-tactics" / "setup.json").read_text())
TENNIS = json.loads((EXAMPLES / "tennis" / "setup.json").read_text())


@pytest.fixture
def parts():
    return FakeWatcher(), FakeDesigner(), FakeAdapter()


@pytest.fixture
def client(tmp_path, monkeypatch, parts):
    monkeypatch.delenv("SPONSOR_DEMO", raising=False)
    monkeypatch.setattr(whop, "GUEST_PROGRESS", True)
    monkeypatch.setattr(whop, "CLIENT_ID", "")
    monkeypatch.setattr(whop, "PRODUCT_ID", "")
    monkeypatch.setattr(whop, "FREE_PLAN_ADAPTS", False)
    monkeypatch.setattr(billing, "API_KEY", "")
    watcher, designer, adapter = parts
    app = create_app(watcher, designer, adapter, real_parts=False, data_dir=tmp_path,
                     settings=fast_settings(first_adapt_events=1, min_play=0.0, resume_play=0.0, update_gap=0.0))
    with TestClient(app, base_url="http://localhost") as c:
        yield c


def guest(c):
    return {"Authorization": "Bearer " + c.post("/auth/guest").json()["token"]}


def tile_round(number, winner, t):
    return [
        {"type": "event", "name": "tile_played", "round": number, "t": t, "by": "player", "data": {"position": "center"}},
        {"type": "event", "name": "tile_played", "round": number, "t": t + 1, "by": "rival", "data": {"position": "corner"},
         "picked": {"placement": "corner"}, "by_rule": []},
        {"type": "round_end", "round": number, "t": t + 2, "winner": winner, "how": "win",
         "score": {"player": 0, "rival": 0}, "break": False},
    ]


def test_sync_needs_a_player_and_says_when_it_does_not_know_the_match(client):
    assert client.post("/rival/sync", json={"match_id": "m1", "messages": []}).status_code == 401
    player = guest(client)
    reply = client.post("/rival/sync", headers=player, json={"match_id": "m1", "start": 3, "messages": tile_round(1, "player", 1)})
    assert reply.json() == {"messages": [], "known": False}
    bad = client.post("/rival/sync", headers=player, json={"match_id": "m1", "messages": [{**TILES, "game": "chess"}]}).json()
    assert bad["known"] is False and bad["messages"][0]["type"] == "error"


def test_a_free_player_gets_the_code_only_fairness_check_and_no_model(client, parts):
    watcher, designer, adapter = parts
    player = guest(client)
    log = [{**TILES, "match_id": "m1"}]
    got = client.post("/rival/sync", headers=player, json={"match_id": "m1", "messages": log}).json()
    assert got["known"] is True and [m["type"] for m in got["messages"]] == ["ready"]
    updates = []
    t = 1.0
    for number in range(1, 4):
        batch = tile_round(number, "player", t)
        t += 3
        start = len(log)
        log += batch
        got = client.post("/rival/sync", headers=player, json={"match_id": "m1", "start": start, "messages": batch}).json()
        updates += [m for m in got["messages"] if m["type"] == "strategy_update"]
    assert updates, "the fairness check sends an update with the meter"
    for update in updates:
        assert check_message({**TILES, "match_id": "m1"}, update) == []
        meter = update["difficulty"]
        assert 0 <= meter["level"] <= 100 and meter["move"] in ("up", "down", "hold")
        assert meter["of"] >= 1 and meter["band"] == [config.FAIR_LOW, config.FAIR_HIGH]
    assert adapter.calls == [] and watcher.reads == 0 and designer.calls == 0     # the free plan calls no model part
    # The same batch sent twice counts once.
    again = client.post("/rival/sync", headers=player, json={"match_id": "m1", "start": 1, "messages": log[1:]}).json()
    assert again["known"] is True


def match_for(setup, behaviour=None):
    return MatchState(match_id="m", setup=setup, design=Design(values=[], behaviour=A.first_behaviour(setup)),
                      behaviour=behaviour or A.first_behaviour(setup))


def test_the_meter_is_fifty_at_the_start_and_reads_the_dial_and_the_counters(monkeypatch):
    monkeypatch.setenv("NPC_FAIRNESS_DIALS", "opponent_speed:up")
    match = match_for(TENNIS)
    start = {"settings": {"opponent_speed": 0.85}}
    assert A.dial_strength(match, start["settings"]) == {"opponent_speed": 0.0}
    assert A.difficulty_level(0.0, {}) == 50 and A.difficulty_level(0.0, {"opponent_speed": 0.0}) == 50
    assert A.dial_strength(match, {"opponent_speed": 1.25}) == {"opponent_speed": 1.0}
    assert A.dial_strength(match, {"opponent_speed": 0.65}) == {"opponent_speed": -1.0}
    assert A.difficulty_level(0.0, {"opponent_speed": 1.0}) == 75
    assert A.difficulty_level(1.0, {"opponent_speed": 1.0}) == 100
    assert A.difficulty_level(0.0, {"opponent_speed": -1.0}) == 25

    leaning = copy.deepcopy(A.first_behaviour(TILES))
    leaning["npcs"]["rival"]["decisions"]["placement"] = {"center": {"base": 1.0}, "corner": {"base": 0.0}, "edge": {"base": 0.0}}
    tiles = match_for(TILES)
    assert A.counter_strength(tiles, A.first_behaviour(TILES), {}) == 0.0
    assert A.counter_strength(tiles, leaning, {}) == pytest.approx(2 / 3, abs=0.01)

    update = {"plan": ["Wait on the centre."], "behaviour": leaning}
    meter = A.difficulty(tiles, [], update, {})
    assert meter["was"] == 50 and meter["level"] == 83 and meter["move"] == "up" and meter["why"] == "Wait on the centre."
    assert check_message({**TILES, "match_id": "m"}, {"type": "strategy_update", "match_id": "m", "version": 2, "source": "quick",
                                 "observations": ["x"], "plan": ["y"], "changes": [],
                                 "behaviour": {**leaning, "version": 2}, "difficulty": meter}) == []
    assert check_message({**TILES, "match_id": "m"}, {"type": "strategy_update", "match_id": "m", "version": 2, "source": "quick",
                                 "observations": ["x"], "plan": ["y"], "changes": [],
                                 "behaviour": {**leaning, "version": 2}, "difficulty": {**meter, "level": 140}})
