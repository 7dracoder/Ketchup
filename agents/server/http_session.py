"""A match played over HTTP, for hosts with no WebSocket (Vercel functions).

The game posts what it would have sent on the socket, in batches, to
`POST /rival/sync`. Each batch is fed to a normal `Session`, and the reply
carries whatever the session sent back since the last batch: `ready`,
`player_read`, `strategy_update`. The game never waits on the reply.

Two things differ from the socket:

- The play clock runs on the game's own `t`, because a batch delivers many
  events in one moment and the gap between batches would look like a pause.
- Sessions live in this process's memory. A batch that reaches another
  instance gets `known: false`, and the game sends its whole match again.
"""
from __future__ import annotations

import asyncio
import json
import time
from typing import Any

from server.interfaces import Message
from server.session import Session


class Outbox:
    """Stands in for the game's socket: keeps what the session sends until the next batch collects it."""

    def __init__(self) -> None:
        self.messages: list[Message] = []

    async def send_text(self, text: str) -> None:
        if len(self.messages) < 64:
            self.messages.append(json.loads(text))

    def drain(self) -> list[Message]:
        out, self.messages = self.messages, []
        return out


class _Counted:
    """Wraps the adapter so the session knows while a look is still being written."""

    def __init__(self, inner: Any, session: "HttpSession") -> None:
        self.inner, self.session = inner, session

    async def adapt(self, match: Any, source: str) -> Message | None:
        self.session.thinking += 1
        try:
            return await self.inner.adapt(match, source)
        finally:
            self.session.thinking -= 1

    def waiting(self, match_id: str) -> bool:
        waiting = getattr(self.inner, "waiting", None)
        return bool(waiting(match_id)) if callable(waiting) else False


class HttpSession(Session):
    """A `Session` fed in batches. The play clock reads the game's `t`."""

    def __init__(self, *args: Any, **kwargs: Any) -> None:
        super().__init__(*args, **kwargs)
        self.outbox = Outbox()
        self.touched = time.monotonic()
        self._game_t: float | None = None       # the `t` of the message being taken in
        self._last_game_t: float | None = None
        self.seen = 0                           # how many messages of the match's log were taken in, `setup` included
        self.thinking = 0                       # looks whose adapter call has not returned yet

    def _looker(self) -> Any:
        inner = super()._looker()
        return None if inner is None else _Counted(inner, self)

    async def _take(self, message: Message) -> None:
        t = message.get("t")
        self._game_t = float(t) if isinstance(t, (int, float)) and not isinstance(t, bool) else None
        await super()._take(message)

    def _tick_play(self) -> None:
        if self._game_t is None:
            super()._tick_play()
            return
        if self._last_game_t is not None and 0 <= self._game_t - self._last_game_t < self.settings.play_gap:
            self.play_seconds += self._game_t - self._last_game_t
        self._last_game_t = self._game_t
        self._last_play_at = time.monotonic()   # when it arrived: an update waiting for the game to speak goes now
        self._play_moved.set()
        if self.match is not None:
            self.match.play_seconds = self.play_seconds

    def busy(self) -> bool:
        """Whether a read or a look is still running, so the reply can wait a little for its result."""
        if self.match is None:
            return True
        watching = self._watching is not None and not self._watching.done()
        return watching or self.thinking > 0

    async def settle(self, seconds: float) -> list[Message]:
        """Wait up to `seconds` for the reads and looks in flight, then hand back what was sent."""
        deadline = time.monotonic() + max(0.0, seconds)
        await asyncio.sleep(0.05)               # let the work this batch started get going
        while self.busy() and time.monotonic() < deadline:
            await asyncio.sleep(0.1)
        landing = min(deadline, time.monotonic() + 1.2)   # a finished look lands after the gap between updates
        while self._landing.locked() and not self.outbox.messages and time.monotonic() < landing:
            await asyncio.sleep(0.05)
        self.touched = time.monotonic()
        return self.outbox.drain()
