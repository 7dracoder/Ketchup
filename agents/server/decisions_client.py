"""A small client for the Decisions API on Vercel AI Gateway (`POST /decisions`).

The watcher calls `ask` about once a second. The rest of the server speaks
one internal question format, kept from the original design:

    {"type": "noul",   "instructions": ...}                       a yes/no question
    {"type": "score",  "instructions": ..., "criteria": [lo..hi]}   ordered levels
    {"type": "choice", "instructions": ..., "criteria": {key: meaning}}

and one internal input format:

    {"type": "text", "text": ...}
    {"type": "image", "mime_type": "image/jpeg", "data": "<base64>", "resolution": "low"}

This file translates both into AI Gateway's predicate / score / choice
questions and `input_text` / `input_image` parts, and turns the answers back
into the internal shape, so the watcher, designer and anchors are unchanged.
"""
from __future__ import annotations

import asyncio
from typing import Any

from server import claude, config, gateway, keys

TIMEOUT_SECONDS = 3.0


# ---------------------------------------------------------------- out


def to_gateway_input(parts: list[dict[str, Any]]) -> list[dict[str, Any]]:
    content: list[dict[str, Any]] = []
    for part in parts:
        kind = part.get("type")
        if kind == "text":
            content.append({"type": "input_text", "text": str(part.get("text", ""))})
        elif kind == "image":
            mime = part.get("mime_type", "image/jpeg")
            detail = {"low": "low", "medium": "auto", "high": "high"}.get(str(part.get("resolution", "low")), "low")
            content.append({
                "type": "input_image",
                "image_url": f"data:{mime};base64,{part.get('data', '')}",
                "detail": detail,
            })
    return [{"role": "user", "content": content}]


def to_gateway_question(name: str, question: dict[str, Any]) -> dict[str, Any]:
    kind = question.get("type")
    instructions = str(question.get("instructions") or name)
    criteria = question.get("criteria")
    if kind == "score":
        labels = [str(c) for c in (criteria or [])][:10] or ["never", "sometimes", "often"]
        return {"type": "score", "name": name, "instructions": instructions,
                "levels": [{"label": label} for label in labels]}
    if kind == "choice":
        items = criteria.items() if isinstance(criteria, dict) else ((str(c), str(c)) for c in (criteria or []))
        return {"type": "choice", "name": name, "instructions": instructions,
                "choices": [{"value": str(key), "description": str(meaning)} for key, meaning in items][:255]}
    # "noul", "boolean" and anything else yes/no-shaped
    return {"type": "predicate", "name": name, "instructions": instructions}


# ---------------------------------------------------------------- back


def from_gateway_answer(answer: dict[str, Any], question: dict[str, Any]) -> dict[str, Any] | None:
    kind = answer.get("type")
    if kind == "predicate":
        p = float(answer.get("probability", 0.0))
        return {"type": "noul", "noul": p, "confidence": max(p, 1.0 - p)}
    if kind == "score":
        probabilities = answer.get("probabilities") or []
        confidence = answer.get("confidence")
        if confidence is None:
            confidence = max((float(x.get("probability", 0.0)) for x in probabilities), default=0.0)
        return {"type": "score", "score": float(answer.get("score", 0.0)), "confidence": float(confidence),
                "legend": [str(c) for c in (question.get("criteria") or [])]}
    if kind == "choice":
        probabilities = {str(x.get("value")): float(x.get("probability", 0.0))
                         for x in (answer.get("probabilities") or [])}
        chosen = str(answer.get("choice"))
        if not probabilities and answer.get("choice") is not None:
            probabilities = {chosen: 1.0}
        confidence = answer.get("confidence")
        if confidence is None:
            confidence = max(probabilities.values(), default=0.0)
        return {"type": "choice", "choice": chosen, "confidence": float(confidence), "probabilities": probabilities}
    return None  # a refusal, or a type we don't know: the watcher skips a missing answer


async def ask(
    input_parts: list[dict[str, Any]],
    questions: dict[str, dict[str, Any]],
    *,
    model: str | None = None,
    timeout: float = TIMEOUT_SECONDS,
) -> dict[str, Any]:
    """Ask every question about one input.

    Returns {"answers": {name: answer}, "usage": {...}} in the internal shape.
    Raises on a timeout or an API error. The watcher catches everything.
    """
    body = {
        "model": model or config.WATCHER_MODEL,
        "input": to_gateway_input(input_parts),
        "questions": [to_gateway_question(name, q) for name, q in questions.items()],
    }

    async def create() -> dict[str, Any]:
        return await asyncio.wait_for(gateway.post("/decisions", body), timeout=timeout)

    # If the key has run out of credit and another is waiting, this moves to it and asks once more.
    if claude.enabled():
        reply = await asyncio.wait_for(
            claude.observe(body["model"], input_parts, body["questions"]), max(timeout, 7.0)
        )
    else:
        reply = await keys.with_fallback(create)
    answers: dict[str, Any] = {}
    for answer in reply.get("answers") or []:
        name = answer.get("name")
        if name in questions:
            converted = from_gateway_answer(answer, questions[name])
            if converted is not None:
                answers[name] = converted
    usage = reply.get("usage") or {}
    return {
        "answers": answers,
        "usage": {"total_input_tokens": int(usage.get("input_tokens") or 0),
                  "total_output_tokens": int(usage.get("output_tokens") or 0)},
        "model": reply.get("model"),
    }
