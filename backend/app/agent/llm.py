"""LLM adapters behind one small interface, so the agent loop never sees provider details.

Each adapter keeps its own *native* history list (opaque to the loop). Gemini needs its own `Content`
objects replayed verbatim (function-call parts carry thought signatures), so we never rebuild them.

    history = llm.new_history()
    llm.add_user(history, "hi")
    async for ev in llm.stream(history, system, tools):   # ev: TextDelta | ToolCalls | Usage
        ...
    llm.add_tool_results(history, [(call, result_dict), ...])
"""
from __future__ import annotations

import asyncio
import json
import logging
import time
import uuid
from collections.abc import AsyncIterator, Callable
from dataclasses import dataclass, field
from typing import Any

import httpx

log = logging.getLogger("twiggy.llm")

from ..config import settings


@dataclass
class ToolCall:
    name: str
    args: dict[str, Any]
    id: str = field(default_factory=lambda: f"call_{uuid.uuid4().hex[:12]}")


@dataclass
class TextDelta:
    text: str


@dataclass
class ToolCalls:
    calls: list[ToolCall]


@dataclass
class Usage:
    input_tokens: int = 0
    output_tokens: int = 0


class LLMError(RuntimeError):
    pass


# --------------------------------------------------------------------------- Gemini (google-genai)
def _quota_info(e) -> tuple[str | None, float]:
    """(quotaId, retry seconds) from a Gemini 429 body, e.g. ('GenerateRequestsPerMinute...', 12.0)."""
    det = e.details if isinstance(getattr(e, "details", None), dict) else {}
    quota, retry = None, 0.0
    for d in (det.get("error") or {}).get("details") or []:
        for v in d.get("violations") or []:
            quota = quota or v.get("quotaId")
        if d.get("retryDelay"):
            try:
                retry = float(str(d["retryDelay"]).rstrip("s"))
            except ValueError:
                pass
    return quota, retry


class GeminiLLM:
    """Streams from `model`. On 429/500/503 *before any output*, retries once, then falls back down `fallbacks`."""

    provider = "gemini"
    RETRYABLE = {429, 500, 503}
    FIRST_CHUNK_TIMEOUT = 20.0  # seconds to wait for a model to start answering before falling back
    COOLDOWN = 120.0  # after a model fails, skip it for this long (unless it is the last one left)
    MAX_QUOTA_WAIT = 30.0  # wait up to this long when Google says "retry in Ns" for a per-minute quota

    def __init__(self, api_key: str, model: str, fallbacks: list[str] | None = None):
        from google import genai

        self.client = genai.Client(api_key=api_key)
        self.model = model
        self.models = [model, *[m for m in (fallbacks or []) if m and m != model]]
        self.last_model = model  # which model actually answered the last call (for cost reporting)
        self._cooling: dict[str, float] = {}  # model -> monotonic time it may be tried again

    def new_history(self) -> list:
        return []

    def add_user(self, history: list, text: str) -> None:
        from google.genai import types

        history.append(types.Content(role="user", parts=[types.Part.from_text(text=text)]))

    def add_tool_results(self, history: list, results: list[tuple[ToolCall, dict]]) -> None:
        from google.genai import types

        history.append(types.Content(role="user", parts=[
            types.Part.from_function_response(name=c.name, response={"result": r}, id=c.id) for c, r in results
        ]))

    def _tools(self, tools: list[dict]):
        from google.genai import types

        return [types.Tool(function_declarations=[
            types.FunctionDeclaration(name=t["name"], description=t["description"],
                                      parameters_json_schema=t["input_schema"]) for t in tools
        ])]

    async def stream(self, history: list, system: str, tools: list[dict]) -> AsyncIterator:
        from google.genai import errors, types

        config = types.GenerateContentConfig(
            system_instruction=system, tools=self._tools(tools), temperature=0.2,
            automatic_function_calling=types.AutomaticFunctionCallingConfig(disable=True),
        )
        last_error: Exception | None = None
        daily_hours = 0.0
        now = time.monotonic()
        ready = [m for m in self.models if self._cooling.get(m, 0) <= now]
        for model in ready or self.models[-1:]:
            for attempt in range(2):
                if attempt:
                    await asyncio.sleep(2.0)
                parts: list = []
                calls: list[ToolCall] = []
                usage, emitted = Usage(), False
                t0 = time.perf_counter()
                try:
                    stream = await asyncio.wait_for(self.client.aio.models.generate_content_stream(
                        model=model, contents=history, config=config), self.FIRST_CHUNK_TIMEOUT)
                    it = stream.__aiter__()
                    first = True
                    while True:
                        try:
                            chunk = await (asyncio.wait_for(it.__anext__(), self.FIRST_CHUNK_TIMEOUT)
                                           if first and not emitted else it.__anext__())
                        except StopAsyncIteration:
                            break
                        first = False
                        if chunk.usage_metadata:
                            um = chunk.usage_metadata
                            usage = Usage(um.prompt_token_count or 0,
                                          (um.candidates_token_count or 0) + (um.thoughts_token_count or 0))
                        cand = (chunk.candidates or [None])[0]
                        if not cand or not cand.content or not cand.content.parts:
                            continue
                        for p in cand.content.parts:
                            parts.append(p)
                            if p.function_call:
                                fc = p.function_call
                                calls.append(ToolCall(name=fc.name, args=dict(fc.args or {}),
                                                      id=fc.id or f"call_{uuid.uuid4().hex[:12]}"))
                            elif p.text and not p.thought:
                                emitted = True
                                yield TextDelta(p.text)
                except asyncio.TimeoutError as e:
                    last_error = e
                    log.warning("gemini %s attempt %d: no output after %.1fs, falling back", model, attempt + 1,
                                time.perf_counter() - t0)
                    self._cooling[model] = time.monotonic() + self.COOLDOWN
                    break  # a queued model won't get faster by retrying: go to the next model
                except (httpx.HTTPError, OSError) as e:  # network trouble (connect/read timeouts, resets)
                    last_error = e
                    log.warning("gemini %s attempt %d: network error %s after %.1fs", model, attempt + 1,
                                type(e).__name__, time.perf_counter() - t0)
                    if emitted:
                        raise LLMError(f"Gemini connection dropped mid-answer: {type(e).__name__}") from e
                    if attempt:
                        self._cooling[model] = time.monotonic() + self.COOLDOWN
                    continue
                except errors.APIError as e:
                    last_error = e
                    quota, retry_after = _quota_info(e)
                    log.warning("gemini %s attempt %d: error %s%s after %.1fs", model, attempt + 1,
                                getattr(e, "code", "?"), f" ({quota}, retry in {retry_after:.0f}s)" if quota else "",
                                time.perf_counter() - t0)
                    if not emitted and getattr(e, "code", None) in self.RETRYABLE:
                        if quota and "PerDay" in quota:
                            # daily quota: no point retrying this model today
                            daily_hours = max(daily_hours, retry_after / 3600)
                            self._cooling[model] = time.monotonic() + max(retry_after, 3600)
                            break
                        if quota and retry_after <= self.MAX_QUOTA_WAIT and not attempt:
                            await asyncio.sleep(retry_after + 0.5)  # per-minute quota: wait it out, same model
                            continue
                        if attempt:
                            self._cooling[model] = time.monotonic() + self.COOLDOWN
                        continue  # nothing streamed yet: safe to retry, then fall back to the next model
                    raise LLMError(f"Gemini error {getattr(e, 'code', '')}: {getattr(e, 'message', e)}") from e
                self.last_model = model
                self._cooling.pop(model, None)
                log.info("gemini %s ok in %.1fs (%d tool calls)", model, time.perf_counter() - t0, len(calls))
                history.append(types.Content(role="model", parts=parts or [types.Part.from_text(text="")]))
                yield usage
                if calls:
                    yield ToolCalls(calls)
                return
        if daily_hours and last_error is not None and "PerDay" in str(_quota_info(last_error)[0]):
            raise LLMError("Genie has used up today's free AI quota, so chat is paused for about "
                           f"{max(1, round(daily_hours))} h. Browsing, cart and checkout still work.")
        raise LLMError(f"Gemini is busy (tried {', '.join(self.models)}). Please try again in a minute. "
                       f"Last error: {getattr(last_error, 'message', None) or type(last_error).__name__}")


# --------------------------------------------------------------------------- OpenAI-compatible (Groq, OpenRouter, ...)
class OpenAICompatLLM:
    provider = "openai"

    def __init__(self, api_key: str, model: str, base_url: str):
        self.api_key, self.model, self.base_url = api_key, model, base_url.rstrip("/")
        self.last_model = model

    def new_history(self) -> list:
        return []

    def add_user(self, history: list, text: str) -> None:
        history.append({"role": "user", "content": text})

    def add_tool_results(self, history: list, results: list[tuple[ToolCall, dict]]) -> None:
        for c, r in results:
            history.append({"role": "tool", "tool_call_id": c.id, "content": json.dumps(r, ensure_ascii=False)})

    async def stream(self, history: list, system: str, tools: list[dict]) -> AsyncIterator:
        body = {
            "model": self.model, "temperature": 0.2,
            "messages": [{"role": "system", "content": system}, *history],
            "tools": [{"type": "function", "function": {"name": t["name"], "description": t["description"],
                                                        "parameters": t["input_schema"]}} for t in tools],
        }
        async with httpx.AsyncClient(timeout=120) as http:
            r = await http.post(f"{self.base_url}/chat/completions", json=body,
                                headers={"Authorization": f"Bearer {self.api_key}"})
        if r.status_code >= 400:
            raise LLMError(f"LLM error {r.status_code}: {r.text[:300]}")
        data = r.json()
        msg = data["choices"][0]["message"]
        history.append({k: v for k, v in msg.items() if k in ("role", "content", "tool_calls")})
        if msg.get("content"):
            yield TextDelta(msg["content"])
        u = data.get("usage") or {}
        yield Usage(u.get("prompt_tokens", 0), u.get("completion_tokens", 0))
        calls = [ToolCall(name=tc["function"]["name"], args=json.loads(tc["function"]["arguments"] or "{}"), id=tc["id"])
                 for tc in msg.get("tool_calls") or []]
        if calls:
            yield ToolCalls(calls)


# --------------------------------------------------------------------------- scripted fake (tests, offline demo)
class FakeLLM:
    """`script(transcript) -> (text, [ToolCall])`. transcript is a list of ("user"|"tool", payload) items."""

    provider = "fake"

    def __init__(self, script: Callable[[list], tuple[str, list[ToolCall]]]):
        self.script = script

    def new_history(self) -> list:
        return []

    def add_user(self, history: list, text: str) -> None:
        history.append(("user", text))

    def add_tool_results(self, history: list, results: list[tuple[ToolCall, dict]]) -> None:
        for c, r in results:
            history.append(("tool", (c, r)))

    async def stream(self, history: list, system: str, tools: list[dict]) -> AsyncIterator:
        self.last_system = system
        text, calls = self.script(history)
        history.append(("model", (text, calls)))
        for word in (text or "").split(" "):
            if word:
                yield TextDelta(word + " ")
        yield Usage(0, 0)
        if calls:
            yield ToolCalls(calls)


def make_llm():
    if not settings.llm_api_key:
        raise LLMError("LLM_API_KEY is not set. Add it to .env locally, or as an environment variable on the server.")
    if settings.llm_provider == "openai":
        return OpenAICompatLLM(settings.llm_api_key, settings.llm_model, settings.llm_base_url)
    fallbacks = [m.strip() for m in settings.llm_fallback_models.split(",")]
    return GeminiLLM(settings.llm_api_key, settings.llm_model, fallbacks)
