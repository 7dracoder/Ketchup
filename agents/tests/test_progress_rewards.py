"""Streaks, the daily goal, points, rewards and rival notes.

No real rewards-service call is made.
"""
from __future__ import annotations

import datetime as dt
import json

import httpx
import pytest

from server import bilt, progress, rewards
from server.interfaces import PlayerState
from server.profiles import ProfileStore, rival_notes
from server.progress import ProgressStore


@pytest.fixture
def on_day(monkeypatch):
    """Pin 'today' to a chosen date."""
    def set_day(day: dt.date) -> None:
        monkeypatch.setattr(progress, "local_day", lambda tz=0, now=None: day)
    return set_day


D0 = dt.date(2026, 12, 10)


def test_a_streak_grows_one_day_at_a_time_and_pays_its_milestone(tmp_path, on_day):
    store = ProgressStore(tmp_path)
    for i in range(3):
        on_day(D0 + dt.timedelta(days=i))
        store.match_started("u", "tennis")
        store.match_started("u", "tennis")  # twice in a day counts once
    summary = store.summary("u")
    assert summary["streak"] == 3 and summary["best_streak"] == 3
    assert [m["earned"] for m in summary["milestones"]][:2] == [True, False]
    assert summary["points"] == 150  # the 3-day milestone


def test_a_missed_day_resets_the_streak_unless_a_freeze_covers_it(tmp_path, on_day):
    store = ProgressStore(tmp_path)
    on_day(D0)
    store.match_started("u", "tennis")
    on_day(D0 + dt.timedelta(days=2))
    store.match_started("u", "tennis")
    assert store.summary("u")["streak"] == 1

    store2 = ProgressStore(tmp_path / "b")
    on_day(D0)
    store2.match_started("v", "tennis")
    store2.round_ended("v", "tennis", won=True, after_adapting=False)
    store2._write("v", {**store2.load("v"), "points": 1000})
    assert store2.spend("v", 300, "freeze", rewards.record("streak_freeze", "done"), add_freeze=True)
    on_day(D0 + dt.timedelta(days=2))
    store2.match_started("v", "tennis")
    summary = store2.summary("v")
    assert summary["streak"] == 2 and summary["freezes"] == 0


def test_rounds_earn_points_and_complete_the_daily_goal(tmp_path, on_day, monkeypatch):
    monkeypatch.setattr(progress, "goal_for", lambda day: {"id": "win_3", "title": "Win 3", "metric": "wins", "target": 3})
    store = ProgressStore(tmp_path)
    on_day(D0)
    store.match_started("u", "tennis")
    for won in (True, False, True, True):
        store.round_ended("u", "tennis", won=won, after_adapting=False)
    summary = store.summary("u")
    assert summary["today"]["done"] and summary["today"]["progress"] == 3
    assert summary["points"] == 4 * 10 + 3 * 25 + 100
    assert summary["ledger"][0]["why"].startswith("Daily goal")


def test_spending_more_than_the_balance_is_refused(tmp_path, on_day):
    on_day(D0)
    store = ProgressStore(tmp_path)
    assert store.spend("u", 10, "x", {}) is None


def test_the_daily_goal_is_the_same_for_everyone_on_a_day():
    assert progress.goal_for(D0) == progress.goal_for(D0)
    assert {progress.goal_for(D0 + dt.timedelta(days=i))["id"] for i in range(40)} == {g["id"] for g in progress.GOALS}


# ------------------------------------------------------------ rewards and Bilt

def test_bilt_is_listed_as_unavailable_until_it_is_connected(monkeypatch):
    monkeypatch.setattr(bilt, "ORDER_URL", "")
    monkeypatch.setattr(bilt, "API_KEY", "")
    monkeypatch.setattr(bilt, "DEMO", False)
    item = next(i for i in rewards.catalog({"points": 5000}) if i["id"] == "bilt_reward")
    assert not item["available"] and item["why_not"]


async def test_bilt_demo_mode_sends_nothing(monkeypatch):
    monkeypatch.setattr(bilt, "ORDER_URL", "")
    monkeypatch.setattr(bilt, "DEMO", True)
    sent = await bilt.redeem("user_1", "bilt_reward", "$5 reward", 500)
    assert sent["status"] == "demo"


async def test_a_live_bilt_order_carries_the_documented_fields(monkeypatch):
    monkeypatch.setattr(bilt, "ORDER_URL", "https://bilt.example/orders")
    monkeypatch.setattr(bilt, "API_KEY", "k")
    seen = []

    def answer(request: httpx.Request) -> httpx.Response:
        seen.append(json.loads(request.content))
        assert request.headers["authorization"] == "Bearer k"
        return httpx.Response(200, json={"ok": True})

    async with httpx.AsyncClient(transport=httpx.MockTransport(answer)) as client:
        sent = await bilt.redeem("user_1", "bilt_reward", "$5 reward", 500, client=client)
    body = seen[0]
    assert sent["status"] == "sent" and body["integratorCustomerId"] == "user_1"
    item = body["lineItems"][0]
    assert item["amountCents"] == 500 and item["lineItemType"] == "PRODUCT" and item["currency"] == "USD"


# ------------------------------------------------------------ rival notes

def test_rival_notes_lead_with_the_strongest_habits_and_skip_likeness(tmp_path):
    store = ProfileStore(tmp_path)
    player = PlayerState(values={"buys_dips": 0.9, "flat": 0.5, "like_scalper": 0.99},
                         confidence={"buys_dips": 0.8, "flat": 0.8, "like_scalper": 1.0})
    store.save("u", "tennis", player, labels={"buys_dips": {"label": "Goes cross-court", "kind": "share"},
                                                   "like_scalper": {"label": "Like a scalper", "kind": "likeness"}})
    notes = rival_notes(store.games("u")["tennis"])
    assert [n["name"] for n in notes] == ["buys_dips", "flat"]
    assert notes[0]["label"] == "Goes cross-court"


def test_bilt_circuit_counts_finished_rounds_once_per_game(tmp_path):
    store = ProgressStore(tmp_path)
    player = "circuit-player"
    for game in ("tennis", "signal-duel", "tile-tactics"):
        store.match_started(player, game)
    assert store.summary(player)["circuit"]["completed"] == []

    for game in ("tennis", "tennis", "signal-duel", "tile-tactics", "tile-tactics"):
        store.round_ended(player, game, won=False, after_adapting=False)

    summary = store.summary(player)
    assert summary["circuit"]["completed"] == ["tennis", "signal-duel", "tile-tactics"]
    assert [entry["points"] for entry in summary["ledger"] if "Bilt Arcade Circuit" in entry["why"]] == [150]
