"""Game Studio builds NEW games: spec repair, the code-only builder, saving, covers and the owner-only delete.
No real model is called."""
import json

import pytest
from fastapi.testclient import TestClient

from server import billing, claude, sponsors, studio, whop
from server import app as app_module
from server.app import create_app
from server.contract import check_game_spec, check_message, check_setup, game_setup

PROMPTS = ("a five-round rooftop race", "a space shooter dodging asteroids", "a cooking timing game")
ARCADE = {"sky-stack", "dash-run", "tennis", "neon-drift", "orb-rush", "signal-duel", "tile-tactics", "pulse-tiles"}
MODEL_SPEC = {"title": "Comet Courier", "tagline": "Deliver parcels between moons.", "mode": "dodge", "theme": "neon",
              "rounds": 4, "seconds": 40, "difficulty": "expert", "player": {"name": "Pip", "shape": "ship"},
              "rival": {"name": "Vex", "shape": "dragon"}, "action": {"kind": "shoot", "label": "Zap"},
              "entities": [{"id": "Parcel!", "name": "Parcel", "role": "pickup", "shape": "box", "points": 99},
                           {"name": "Comet", "role": "hazard", "shape": "rock", "rate": 9},
                           {"name": "Bad", "role": "villain"}],
              "goal": {"kind": "distance"}}


def test_the_code_only_builder_makes_three_different_new_games():
    specs = [studio.keyword_spec(prompt) for prompt in PROMPTS]
    assert [s["mode"] for s in specs] == ["runner", "dodge", "timing"]
    assert specs[0]["rounds"] == 5 and specs[0]["goal"]["kind"] == "distance"
    assert len({s["title"] for s in specs}) == 3 and not {s["title"].lower() for s in specs} & ARCADE
    assert any(e["name"] == "Asteroid" and e["role"] == "hazard" for e in specs[1]["entities"])
    for spec in specs:
        assert check_game_spec(spec) == (spec, [])        # a built spec is already clean
        assert check_setup(game_setup("made-0123456789", spec)) == []
        assert studio.cover_svg(spec).startswith("<svg") and "<script" not in studio.cover_svg(spec)


def test_a_model_spec_is_repaired_not_trusted():
    spec, problems = check_game_spec(MODEL_SPEC)
    assert spec["rival"]["shape"] == "ship"                     # unknown shape: the mode's default
    assert spec["entities"][0] == {"id": "parcel", "name": "Parcel", "role": "pickup", "shape": "box",
                                   "points": 10, "rate": 1, "speed": 1, "size": 1}
    assert spec["entities"][1]["rate"] == 3 and len(spec["entities"]) == 2
    assert spec["goal"]["kind"] == "score"                      # distance is for runners only
    assert problems
    assert check_game_spec({"title": "", "mode": "runner"})[0] is None
    assert check_game_spec({"title": "X", "mode": "chess"})[0] is None
    # The rival's decisions come from the setup, so the adapter and `pick` work for any made game.
    setup = game_setup("made-0123456789", spec)
    event = {"type": "event", "match_id": setup["match_id"], "name": "pickup", "round": 1, "t": 1.0, "by": "player",
             "data": {"kind": "parcel", "zone": "left"}}
    assert check_message(setup, event) == []


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.delenv("SPONSOR_DEMO", raising=False)
    monkeypatch.setattr(sponsors, "today", lambda: "2026-06-01")
    monkeypatch.setattr(whop, "GUEST_PROGRESS", True)
    monkeypatch.setattr(whop, "CLIENT_ID", "")
    monkeypatch.setattr(whop, "PRODUCT_ID", "")
    monkeypatch.setattr(whop, "FREE_PLAN_ADAPTS", False)
    monkeypatch.setattr(billing, "API_KEY", "")
    monkeypatch.setattr(app_module, "BUILD_GAP", 0)
    monkeypatch.setattr(studio, "FREE_DAILY", 2)
    monkeypatch.setattr(claude, "enabled", lambda: True)
    asked = []

    async def fake_message(model, content, system, max_tokens):
        asked.append(content)
        return {"content": [{"type": "text", "text": json.dumps({"reply": "Built Comet Courier.", "spec": MODEL_SPEC})}]}

    monkeypatch.setattr(claude, "message", fake_message)
    with TestClient(create_app(adapt=False, data_dir=tmp_path), base_url="http://localhost") as c:
        c.asked = asked
        yield c


def guest(c):
    return {"Authorization": "Bearer " + c.post("/auth/guest").json()["token"]}


def test_free_players_get_model_builds_up_to_the_daily_limit_then_the_code_builder(client):
    me = guest(client)
    assert client.post("/studio/build", json={"idea": "x"}).status_code == 401
    first = client.post("/studio/build", headers=me, json={"idea": "parcels in space"}).json()
    assert first["source"] == "model" and first["game"]["spec"]["title"] == "Comet Courier"
    assert first["game"]["mine"] and first["game"]["setup"]["game"] == first["game"]["id"]
    client.post("/studio/build", headers=me, json={"idea": "again"})
    third = client.post("/studio/build", headers=me, json={"idea": PROMPTS[2]}).json()
    assert (third["source"], third["why"], third["game"]["spec"]["mode"]) == ("keywords", "limit", "timing")
    assert len(client.asked) == 2
    assert len(client.get("/studio/games", headers=me).json()["games"]) == 3


def test_a_revision_keeps_the_game_id_and_a_shared_game_opens_for_anyone(client):
    me, other = guest(client), guest(client)
    made = client.post("/studio/build", headers=me, json={"idea": PROMPTS[0]}).json()["game"]
    again = client.post("/studio/build", headers=me, json={"idea": "make it harder", "base": made["id"]}).json()["game"]
    assert again["id"] == made["id"]
    shared = client.get(f"/studio/games/{made['id']}", headers=other).json()
    assert shared["spec"] == again["spec"] and shared["mine"] is False
    # Someone else revising a shared game gets their own copy.
    copy = client.post("/studio/build", headers=other, json={"idea": "cats", "base": made["id"]}).json()["game"]
    assert copy["id"] != made["id"]
    cover = client.get(f"/studio/games/{made['id']}/cover.svg")
    assert cover.headers["content-type"].startswith("image/svg+xml") and "default-src 'none'" in cover.headers["content-security-policy"]
    assert cover.headers["cache-control"] == "no-cache"   # a deleted game's cover must not linger in a CDN


def test_only_the_creator_can_delete_a_game_and_its_cover_goes_with_it(client):
    me, other = guest(client), guest(client)
    game_id = client.post("/studio/build", headers=me, json={"idea": PROMPTS[1]}).json()["game"]["id"]
    assert client.delete(f"/studio/games/{game_id}").status_code == 401
    assert client.delete(f"/studio/games/{game_id}", headers=other).status_code == 403
    assert client.get(f"/studio/games/{game_id}").status_code == 200
    assert client.delete(f"/studio/games/{game_id}", headers=me).json() == {"ok": True}
    assert client.get(f"/studio/games/{game_id}").status_code == 404
    assert client.get(f"/studio/games/{game_id}/cover.svg").status_code == 404
    assert client.delete(f"/studio/games/{game_id}", headers=me).status_code == 404
    assert client.get("/studio/games", headers=me).json()["games"] == []


def test_a_made_game_syncs_its_stored_setup_over_http(client):
    me = guest(client)
    game = client.post("/studio/build", headers=me, json={"idea": PROMPTS[0]}).json()["game"]
    setup = {**game["setup"], "match_id": "made-match-1"}
    reply = client.post("/rival/sync", headers=me, json={"match_id": "made-match-1", "messages": [setup]}).json()
    assert reply["known"] is True
    assert any(message["type"] == "ready" for message in reply["messages"])
