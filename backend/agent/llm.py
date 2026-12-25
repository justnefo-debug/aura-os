"""Async OpenAI-compatible Gemini client preserving thought signatures."""

from __future__ import annotations

import asyncio
from typing import Any

import httpx

from backend.config import Settings, load_settings

DEFAULT_LLM_TIMEOUT_S = 8.0


class LLMError(RuntimeError):
    """Base error raised when an LLM call fails or returns unusable output."""


class LLMTimeoutError(LLMError):
    """Raised when the LLM request exceeds the configured timeout."""


class LLMHTTPError(LLMError):
    """Raised on HTTP errors or transport failures calling the LLM endpoint."""


class LLMResponseError(LLMError):
    """Raised when the LLM returns malformed JSON or an invalid choice payload."""


def _build_completions_url(base_url: str) -> str:
    cleaned = base_url.strip()
    if not cleaned:
        raise LLMError("AURA_LLM_BASE_URL is not configured")
    return f"{cleaned.rstrip('/')}/chat/completions"


async def complete_chat(
    messages: list[dict[str, Any]],
    tools: list[dict[str, Any]],
    *,
    settings: Settings | None = None,
    client: httpx.AsyncClient | None = None,
    timeout_s: float = DEFAULT_LLM_TIMEOUT_S,
) -> dict[str, Any]:
    """Send one non-streaming chat completion request and return the raw assistant message.

    CRITICAL: The returned assistant message dict is passed back unmodified so the
    caller preserves Gemini 3 tool_calls[].extra_content thought signatures verbatim.
    Sampling parameters (temperature, top_p, top_k) are intentionally omitted.
    """
    cfg = settings if settings is not None else load_settings()
    if not cfg.llm_key:
        raise LLMHTTPError("AURA_LLM_KEY is not configured")

    url = _build_completions_url(cfg.llm_base_url)
    payload: dict[str, Any] = {
        "model": cfg.llm_model,
        "messages": messages,
        "tools": tools,
        "stream": False,
    }
    headers = {
        "Authorization": f"Bearer {cfg.llm_key}",
        "Content-Type": "application/json",
    }

    async def _do_request() -> httpx.Response:
        if client is not None:
            return await client.post(url, json=payload, headers=headers)
        async with httpx.AsyncClient(timeout=timeout_s) as owned_client:
            return await owned_client.post(url, json=payload, headers=headers)

    try:
        response = await asyncio.wait_for(_do_request(), timeout=timeout_s)
    except asyncio.TimeoutError as exc:
        raise LLMTimeoutError(f"LLM request timed out after {timeout_s:.1f}s") from exc
    except httpx.TimeoutException as exc:
        raise LLMTimeoutError(f"LLM HTTP client timed out after {timeout_s:.1f}s") from exc
    except httpx.HTTPError as exc:
        raise LLMHTTPError(f"LLM transport error: {exc}") from exc

    if response.status_code >= 400:
        raise LLMHTTPError(f"LLM returned HTTP {response.status_code}")

    try:
        data = response.json()
    except ValueError as exc:
        raise LLMResponseError("LLM returned invalid JSON") from exc

    if not isinstance(data, dict):
        raise LLMResponseError("LLM response body must be a JSON object")

    choices = data.get("choices")
    if not isinstance(choices, list) or not choices:
        raise LLMResponseError("LLM response missing non-empty 'choices' list")

    first = choices[0]
    if not isinstance(first, dict):
        raise LLMResponseError("LLM choice entry must be a JSON object")

    message = first.get("message")
    if not isinstance(message, dict):
        raise LLMResponseError("LLM choice missing 'message' object")

    # Return the raw dict unchanged to preserve tool_calls[].extra_content.
    return message
