"""One small way to ask a language model for JSON, through Vercel AI Gateway.

Every call sends a JSON schema (`response_format: json_schema`), so the reply
is always structured output and never free text we have to parse. The
`thinking` level is passed as AI Gateway's `reasoning.effort`
(none, minimal, low, medium, high), which the gateway maps to each
provider's own reasoning setting.
"""
from __future__ import annotations

import asyncio
import json
import time
from dataclasses import dataclass, field
from typing import Any

from server import claude, gateway, keys


class ModelError(RuntimeError):
    """The model call failed, timed out, or did not return JSON."""


@dataclass
class ModelReply:
    """What came back from one call."""

    data: dict[str, Any]
    model: str
    thinking: str
    ms: float
    usage: dict[str, int] = field(default_factory=dict)


def _usage(reply: dict[str, Any]) -> dict[str, int]:
    """Token counts from a reply. Reasoning tokens bill as output."""
    usage = reply.get("usage") or {}
    details = usage.get("completion_tokens_details") or {}
    return {
        "input": int(usage.get("prompt_tokens") or 0),
        "output": int(usage.get("completion_tokens") or 0),
        "thinking": int(details.get("reasoning_tokens") or 0),
    }


def _text(reply: dict[str, Any]) -> str:
    choices = reply.get("choices") or []
    if not choices:
        return ""
    content = (choices[0].get("message") or {}).get("content")
    if isinstance(content, list):  # some providers answer in parts
        return "".join(str(part.get("text", "")) for part in content if isinstance(part, dict))
    return content or ""


async def ask_json(
    model: str,
    thinking: str,
    prompt: str,
    schema: dict[str, Any],
    *,
    system: str | None = None,
    timeout: float = 120.0,
) -> ModelReply:
    """Ask `model` one question and get back JSON that fits `schema`.

    Raises ModelError on a timeout, an API error or a reply that is not a
    JSON object. The caller decides what to do then.
    """
    messages: list[dict[str, Any]] = []
    if system:
        messages.append({"role": "system", "content": system})
    messages.append({"role": "user", "content": prompt})
    body: dict[str, Any] = {
        "model": model,
        "messages": messages,
        "stream": False,
        "response_format": {"type": "json_schema", "json_schema": {"name": "answer", "schema": schema}},
    }
    if thinking and thinking != "none":
        body["reasoning"] = {"effort": thinking, "exclude": True}

    async def create() -> dict[str, Any]:
        if claude.enabled():
            return await claude.complete(body)
        return await gateway.post("/chat/completions", body)

    started = time.monotonic()
    try:
        # If the key has run out of credit and another is waiting, this moves to it and asks once more.
        reply = await asyncio.wait_for(create() if claude.enabled() else keys.with_fallback(create), timeout)
    except asyncio.TimeoutError as error:
        raise ModelError(f"{model} did not answer within {timeout:.0f} seconds") from error
    except Exception as error:  # HTTP and transport errors are all treated the same
        raise ModelError(f"{model} call failed: {type(error).__name__}: {str(error)[:300]}") from error
    ms = (time.monotonic() - started) * 1000

    text = _text(reply).strip()
    if text.startswith("```"):  # a model that wraps JSON in a fence anyway
        text = text.strip("`").removeprefix("json").strip()
    finish = ((reply.get("choices") or [{}])[0]).get("finish_reason")
    try:
        data = json.loads(text)
    except json.JSONDecodeError as error:
        raise ModelError(
            f"{model} did not return whole JSON after {ms / 1000:.0f} seconds "
            f"(finish {finish}, {len(text)} characters): {text[:80]!r}"
        ) from error
    if not isinstance(data, dict):
        raise ModelError(f"{model} returned JSON that is not an object")
    return ModelReply(data=data, model=model, thinking=thinking, ms=ms, usage=_usage(reply))
