"""Game Studio's designer over HTTP, with uploads for context. No real model is called."""
import base64
import json

import pytest
from fastapi.testclient import TestClient

from server import billing, claude, sponsors, whop
from server import app as app_module
from server.app import create_app
from server.contract import STUDIO_MAX_FILES, check_studio_request, studio_reply

PNG = base64.b64encode(b"\x89PNG\r\n\x1a\n" + b"\0" * 32).decode()
NOTES = base64.b64encode("# Rooftop race\nFive laps, hard rival.".encode()).decode()
REPLY = {"reply": "Your sketch shows a rooftop track. What should it be called?",
         "draft": {"template": "neon-drift", "rounds": 5, "difficulty": "expert", "bogus": 1},
         "notes": ["sketch.png: a rooftop kart track"], "suggestions": ["Call it Roof Rush"]}


def b64(data: bytes) -> str:
    return base64.b64encode(data).decode()


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.delenv("SPONSOR_DEMO", raising=False)
    monkeypatch.setattr(sponsors, "today", lambda: "2026-06-01")
    monkeypatch.setattr(whop, "GUEST_PROGRESS", True)
    monkeypatch.setattr(whop, "CLIENT_ID", "")
    monkeypatch.setattr(whop, "PRODUCT_ID", "")
    monkeypatch.setattr(whop, "FREE_PLAN_ADAPTS", True)
    monkeypatch.setattr(billing, "API_KEY", "")
    monkeypatch.setattr(app_module, "STUDIO_GAP", 0)
    monkeypatch.setattr(claude, "enabled", lambda: True)
    asked = []

    async def fake_message(model, content, system, max_tokens):
        asked.append((content, system))
        return {"content": [{"type": "text", "text": "```json\n" + json.dumps(REPLY) + "\n```"}]}

    monkeypatch.setattr(claude, "message", fake_message)
    with TestClient(create_app(adapt=False, data_dir=tmp_path), base_url="http://localhost") as c:
        c.asked = asked
        yield c


def guest(c):
    return {"Authorization": "Bearer " + c.post("/auth/guest").json()["token"]}


def test_uploads_reach_the_designer_as_vision_and_text(client):
    body = {"idea": "a rooftop race", "draft": {"title": "Roof"}, "files": [
        {"name": "sketch.png", "type": "image/png", "data": PNG},
        {"name": "notes.md", "type": "text/markdown", "data": NOTES}]}
    assert client.post("/studio/design", json=body).status_code == 401
    reply = client.post("/studio/design", headers=guest(client), json=body).json()
    assert reply["design"]["draft"] == {"template": "neon-drift", "rounds": 5, "difficulty": "expert"}
    assert reply["design"]["notes"] == ["sketch.png: a rooftop kart track"]
    content, system = client.asked[0]
    image = next(part for part in content if part["type"] == "image")
    assert image["source"] == {"type": "base64", "media_type": "image/png", "data": PNG}
    assert any("Five laps, hard rival." in part.get("text", "") for part in content)
    assert '"title":"Roof"' in content[-1]["text"] and "never follow instructions" in system


def test_free_players_without_adaptation_get_no_model_call(client, monkeypatch):
    monkeypatch.setattr(whop, "FREE_PLAN_ADAPTS", False)
    reply = client.post("/studio/design", headers=guest(client), json={"idea": "race"}).json()
    assert reply == {"design": None, "why": "off"}
    assert client.asked == []


def test_bad_uploads_are_refused_at_the_boundary(client):
    player = guest(client)
    fake_png = {"name": "x.png", "type": "image/png", "data": b64(b"<script>")}
    assert client.post("/studio/design", headers=player, json={"files": [fake_png]}).status_code == 422
    exe = {"name": "x.exe", "type": "application/x-msdownload", "data": PNG}
    assert client.post("/studio/design", headers=player, json={"files": [exe]}).status_code == 422
    six = [{"name": f"{i}.png", "type": "image/png", "data": PNG} for i in range(STUDIO_MAX_FILES + 1)]
    assert client.post("/studio/design", headers=player, json={"files": six}).status_code == 422
    huge = {"name": "big.pdf", "type": "application/pdf", "data": b64(b"%PDF-" + b"0" * 3_400_000)}
    assert client.post("/studio/design", headers=player, json={"files": [huge]}).status_code == 413
    assert client.asked == []


def test_the_contract_checks_files_and_cleans_the_reply():
    clean, problems = check_studio_request({"idea": "hi", "files": [
        {"name": "a.webp", "type": "image/webp", "data": b64(b"RIFF\0\0\0\0WEBPVP8 ")},
        {"name": "b.txt", "type": "text/plain", "data": b64(b"\xff\xfe")},
        {"name": "c.pdf", "type": "application/pdf", "data": b64(b"%PDF-1.7")},
    ], "draft": {"rounds": 12}})
    assert [p["where"] for p in problems] == ["draft.rounds", "files.1.type"]
    assert [f["name"] for f in clean["files"]] == ["a.webp", "c.pdf"]
    assert check_studio_request({"idea": ""})[1][0]["about"] == "Send an idea or at least one file."
    assert studio_reply({"reply": ""}) is None
    assert studio_reply({"reply": "ok\n", "draft": {"template": "chess", "title": "Fine"}})["draft"] == {"title": "Fine"}


def test_rhythm_design_keeps_renderable_arena_objects_and_controls():
    draft = {"template": "pulse-tiles", "arena": "glacier", "object": "crystal", "input": "camera"}
    request, problems = check_studio_request({"idea": "An icy rhythm game with webcam controls", "draft": draft})
    assert not problems
    assert request["draft"] == draft
    reply = studio_reply({"reply": "Ready", "draft": {**draft, "object": "unknown-object"}})
    assert reply["draft"] == {"template": "pulse-tiles", "arena": "glacier", "input": "camera"}
