"""Which API key is in use, and the move to a second key when the first runs out.

Every key here is a made-up string and every client is a fake. No real call
is made, and no real .env file is read.
"""
from __future__ import annotations

import asyncio
from types import SimpleNamespace

import httpx
import pytest

from server import config, decisions_client, gateway, keys, models_client

FIRST = "made-up-first-key-AAAA1111"
SECOND = "made-up-second-key-BBBB2222"


class OutOfCredit(Exception):
    """Shaped like the SDK's error for HTTP 402."""

    code = 402

    def __init__(self) -> None:
        super().__init__("402 PAYMENT_REQUIRED. The prepaid credit for this key has run out.")


@pytest.fixture
def two_keys(tmp_path, monkeypatch):
    """The first key in the environment, the second in a stand-in for the project's .env."""
    keys.reset()
    monkeypatch.setenv("AI_GATEWAY_API_KEY", FIRST)
    repo_env = tmp_path / "repo.env"
    repo_env.write_text(f'# the event key\nOTHER=1\nAI_GATEWAY_API_KEY="{SECOND}"\n')
    keys.load([(tmp_path / "missing.env", "agents/.env"), (repo_env, "the project's .env")])
    said: list[str] = []
    keys.on_notice(said.append)
    yield said
    keys.reset()
    gateway.reset()


@pytest.fixture
def one_key(tmp_path, monkeypatch):
    """Only the environment has a key, so there is nothing to move to."""
    keys.reset()
    monkeypatch.setenv("AI_GATEWAY_API_KEY", FIRST)
    keys.load([(tmp_path / "missing.env", "agents/.env"), (tmp_path / "also-missing.env", "the project's .env")])
    yield
    keys.reset()
    gateway.reset()


def no_key_in(*texts: str) -> None:
    for text in texts:
        for key in (FIRST, SECOND):
            assert key not in text
            assert key[:8] not in text and key[-4:] not in text
            assert str(len(key)) not in text


# ------------------------------------------------------------ where the key came from

def test_the_start_line_names_the_source_and_never_the_key(two_keys, tmp_path, monkeypatch, capsys):
    assert keys.source() == "the environment" and config.api_key() == FIRST
    assert keys.start_line() == (
        "The API key in use comes from the environment. "
        "If its credit runs out, the server moves to the key from the project's .env."
    )
    no_key_in(keys.start_line())

    monkeypatch.delenv("AI_GATEWAY_API_KEY")
    assert keys.source() == "the project's .env" and config.api_key() == SECOND
    assert keys.start_line() == "The API key in use comes from the project's .env."

    agents_env = tmp_path / "agents.env"
    agents_env.write_text(f"export AI_GATEWAY_API_KEY={FIRST}\n")
    keys.load([(agents_env, "agents/.env"), (tmp_path / "repo.env", "the project's .env")])
    assert keys.source() == "agents/.env" and config.api_key() == FIRST
    assert "moves to the key from the project's .env" in keys.start_line()

    keys.load([(tmp_path / "missing.env", "agents/.env")])
    assert keys.source() == "" and keys.start_line().startswith("No AI_GATEWAY_API_KEY found.")

    # The placeholder line from .env.example is not a key, in a file or in the environment.
    agents_env.write_text("AI_GATEWAY_API_KEY=your_api_key_here\n")
    keys.load([(agents_env, "agents/.env")])
    monkeypatch.setenv("AI_GATEWAY_API_KEY", "<paste your key>")
    assert keys.source() == "" and keys.start_line().startswith("No AI_GATEWAY_API_KEY found.")
    monkeypatch.delenv("AI_GATEWAY_API_KEY")
    with pytest.raises(RuntimeError, match="AI_GATEWAY_API_KEY is not set"):
        config.api_key()
    no_key_in(capsys.readouterr().out)


def test_the_same_key_in_both_places_is_not_a_fallback(tmp_path, monkeypatch):
    keys.reset()
    monkeypatch.setenv("AI_GATEWAY_API_KEY", FIRST)
    same = tmp_path / "repo.env"
    same.write_text(f"AI_GATEWAY_API_KEY={FIRST}\n")
    keys.load([(same, "the project's .env")])
    assert keys.start_line() == "The API key in use comes from the environment."
    assert keys.move_to_fallback() is False and keys.generation() == 0
    keys.reset()


# ------------------------------------------------------------ the move on HTTP 402

async def test_a_402_moves_to_the_fallback_and_retries_exactly_once(two_keys, capsys):
    calls: list[str] = []

    async def call() -> str:
        calls.append(config.api_key())
        if config.api_key() == FIRST:
            raise OutOfCredit()
        return "answered"

    assert await keys.with_fallback(call) == "answered"
    assert calls == [FIRST, SECOND]
    assert config.api_key() == SECOND and keys.source() == "the project's .env" and keys.generation() == 1
    line = "The first key ran out of credit. Moved to the key from the project's .env."
    assert two_keys == [line]
    printed = capsys.readouterr().out
    assert printed == f"[server] {line}\n"
    no_key_in(printed, *two_keys, keys.start_line())

    # Later calls go straight out on the second key. Nothing more is said.
    assert await keys.with_fallback(call) == "answered"
    assert calls == [FIRST, SECOND, SECOND] and two_keys == [line]


async def test_no_fallback_means_no_move_and_no_retry(one_key, capsys):
    calls = 0

    async def call() -> str:
        nonlocal calls
        calls += 1
        raise OutOfCredit()

    with pytest.raises(OutOfCredit):
        await keys.with_fallback(call)
    assert calls == 1 and keys.generation() == 0 and config.api_key() == FIRST
    assert capsys.readouterr().out == ""


async def test_a_fallback_that_is_also_spent_fails_after_one_retry(two_keys, capsys):
    calls = 0

    async def call() -> str:
        nonlocal calls
        calls += 1
        raise OutOfCredit()

    with pytest.raises(OutOfCredit):
        await keys.with_fallback(call)
    assert calls == 2 and len(two_keys) == 1
    with pytest.raises(OutOfCredit):
        await keys.with_fallback(call)   # already on the last key: one try, no more moves
    assert calls == 3 and len(two_keys) == 1 and keys.generation() == 1
    no_key_in(capsys.readouterr().out)


async def test_other_errors_are_left_alone(two_keys):
    calls = 0

    async def call() -> str:
        nonlocal calls
        calls += 1
        raise ValueError("HTTP 500: 4020 tokens were too many")

    with pytest.raises(ValueError):
        await keys.with_fallback(call)
    assert calls == 1 and keys.generation() == 0 and two_keys == []
    assert keys.out_of_credit(RuntimeError("call failed: ClientError: 402 PAYMENT_REQUIRED"))
    assert keys.out_of_credit(SimpleNamespace(status_code=402))
    assert not keys.out_of_credit(RuntimeError("429 RESOURCE_EXHAUSTED"))


async def test_two_calls_that_fail_together_move_only_once(two_keys):
    gate = asyncio.Event()
    calls: list[str] = []

    async def call() -> str:
        key = config.api_key()
        calls.append(key)
        if key == FIRST:
            await gate.wait()
            raise OutOfCredit()
        return "answered"

    both = asyncio.gather(keys.with_fallback(call), keys.with_fallback(call))
    await asyncio.sleep(0.01)
    gate.set()
    assert await both == ["answered", "answered"]
    assert calls == [FIRST, FIRST, SECOND, SECOND] and len(two_keys) == 1 and keys.generation() == 1


# ------------------------------------------------------------ inside the two gateway clients

def fake_gateway(monkeypatch, spent: set[str]) -> tuple[list[str], list[str]]:
    """Point the gateway at a fake server that answers 402 to any key in `spent`.

    Returns (keys each client was built with, keys each request carried).
    """
    built: list[str] = []
    seen: list[str] = []

    def answer(request: httpx.Request) -> httpx.Response:
        key = request.headers["authorization"].removeprefix("Bearer ")
        seen.append(key)
        if key in spent:
            return httpx.Response(402, json={"error": {"message": "No positive credit balance"}})
        if request.url.path.endswith("/decisions"):
            return httpx.Response(200, json={
                "model": "test/decider",
                "answers": [{"type": "predicate", "name": "q", "probability": 0.9}],
                "usage": {"input_tokens": 12, "output_tokens": 0},
            })
        return httpx.Response(200, json={
            "choices": [{"message": {"role": "assistant", "content": '{"answer": "yes"}'}, "finish_reason": "stop"}],
            "usage": {"prompt_tokens": 3, "completion_tokens": 4, "completion_tokens_details": {"reasoning_tokens": 1}},
        })

    real = httpx.AsyncClient

    def make(**options):
        built.append(options["headers"]["Authorization"].removeprefix("Bearer "))
        return real(transport=httpx.MockTransport(answer), **options)

    monkeypatch.setattr(gateway.httpx, "AsyncClient", make)
    gateway.reset()
    return built, seen


async def test_the_decisions_client_answers_on_the_retry(two_keys, monkeypatch, capsys):
    built, seen = fake_gateway(monkeypatch, spent={FIRST})
    reply = await decisions_client.ask([{"type": "text", "text": "hello"}], {"q": {"type": "noul", "instructions": "?"}})
    assert reply["answers"]["q"]["noul"] == pytest.approx(0.9)
    assert built == [FIRST, SECOND] and seen == [FIRST, SECOND]
    await decisions_client.ask([{"type": "text", "text": "again"}], {"q": {"type": "noul", "instructions": "?"}})
    assert built == [FIRST, SECOND] and seen == [FIRST, SECOND, SECOND]   # the new client is kept
    assert len(two_keys) == 1
    no_key_in(capsys.readouterr().out, *two_keys)


async def test_the_models_client_answers_on_the_retry(two_keys, monkeypatch, capsys):
    built, seen = fake_gateway(monkeypatch, spent={FIRST})
    reply = await models_client.ask_json("some/model", "low", "Say yes.", {"type": "object"})
    assert reply.data == {"answer": "yes"} and reply.usage == {"input": 3, "output": 4, "thinking": 1}
    assert built == [FIRST, SECOND] and seen == [FIRST, SECOND]
    assert len(two_keys) == 1
    no_key_in(capsys.readouterr().out, *two_keys)


async def test_the_models_client_fails_as_before_with_nothing_to_move_to(one_key, monkeypatch, capsys):
    built, seen = fake_gateway(monkeypatch, spent={FIRST})
    with pytest.raises(models_client.ModelError, match="402"):
        await models_client.ask_json("some/model", "low", "Say yes.", {"type": "object"})
    assert seen == [FIRST]
    assert capsys.readouterr().out == ""


def test_questions_and_answers_translate_both_ways():
    q_score = {"type": "score", "instructions": "How often?", "criteria": ["never", "sometimes", "often"]}
    q_choice = {"type": "choice", "instructions": "Which?", "criteria": {"left": "Left side", "right": "Right side"}}
    assert decisions_client.to_gateway_question("s", q_score)["levels"] == [
        {"label": "never"}, {"label": "sometimes"}, {"label": "often"}]
    assert decisions_client.to_gateway_question("c", q_choice)["choices"][1] == {"value": "right", "description": "Right side"}
    assert decisions_client.to_gateway_question("n", {"type": "noul", "instructions": "Yes?"})["type"] == "predicate"
    parts = decisions_client.to_gateway_input([
        {"type": "text", "text": "hi"}, {"type": "image", "mime_type": "image/jpeg", "data": "QUJD", "resolution": "low"}])
    assert parts[0]["content"][1] == {"type": "input_image", "image_url": "data:image/jpeg;base64,QUJD", "detail": "low"}
    back = decisions_client.from_gateway_answer(
        {"type": "choice", "name": "c", "choice": "left", "confidence": 0.7,
         "probabilities": [{"value": "left", "probability": 0.7}, {"value": "right", "probability": 0.3}]}, q_choice)
    assert back["probabilities"] == {"left": 0.7, "right": 0.3}
    score = decisions_client.from_gateway_answer({"type": "score", "name": "s", "score": 1.0, "confidence": 0.5}, q_score)
    assert score["score"] == 1.0 and score["legend"] == ["never", "sometimes", "often"]
    assert decisions_client.from_gateway_answer({"type": "refusal", "name": "x"}, {}) is None


# ------------------------------------------------------------ on the viewer stream

async def test_viewers_see_the_source_and_the_move_but_never_a_key(two_keys, tmp_path, capsys):
    from fakes import Client, FakeAdapter, FakeDesigner, FakeWatcher, fast_settings, running, tennis_setup

    from server.app import create_app

    # All three parts are given, so nothing real is loaded, but the server still counts as using a key.
    app = create_app(FakeWatcher(), FakeDesigner(), FakeAdapter(), data_dir=tmp_path, settings=fast_settings())
    async with running(app) as host:
        async with Client(f"ws://{host}/ws") as game, Client(f"ws://{host}/watch") as viewer:
            await game.send(tennis_setup())
            await game.until("ready")
            assert keys.move_to_fallback() is True
            seen = await viewer.drain(0.3)
    abouts = [line["message"]["about"] for line in seen if line["dir"] == "trace"]
    assert (
        "The API key in use comes from the environment. "
        "If its credit runs out, the server moves to the key from the project's .env."
    ) in abouts
    assert "The first key ran out of credit. Moved to the key from the project's .env." in abouts
    import json

    # Viewer lines carry clock times, so the whole stream is checked for the keys themselves,
    # and the words people read are checked for anything about a key, its length included.
    stream = json.dumps(seen)
    assert FIRST not in stream and SECOND not in stream
    no_key_in(*abouts, capsys.readouterr().out)
