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

import json
import uuid
from collections.abc import AsyncIterator, Callable
from dataclasses import dataclass, field
from typing import Any

import httpx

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
class GeminiLLM:
    provider = "gemini"

    def __init__(self, api_key: str, model: str):
        from google import genai

        self.client = genai.Client(api_key=api_key)
        self.model = model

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
        parts, calls, usage = [], [], Usage()
        try:
            stream = await self.client.aio.models.generate_content_stream(
                model=self.model, contents=history, config=config)
            async for chunk in stream:
                if chunk.usage_metadata:
                    usage = Usage(chunk.usage_metadata.prompt_token_count or 0,
                                  (chunk.usage_metadata.candidates_token_count or 0)
                                  + (chunk.usage_metadata.thoughts_token_count or 0))
                cand = (chunk.candidates or [None])[0]
                if not cand or not cand.content or not cand.content.parts:
                    continue
                for p in cand.content.parts:
                    parts.append(p)
                    if p.function_call:
                        fc = p.function_call
                        calls.append(ToolCall(name=fc.name, args=dict(fc.args or {}), id=fc.id or ToolCall("", {}).id))
                    elif p.text and not p.thought:
                        yield TextDelta(p.text)
        except errors.APIError as e:
            raise LLMError(f"Gemini error {getattr(e, 'code', '')}: {getattr(e, 'message', e)}") from e
        history.append(types.Content(role="model", parts=parts or [types.Part.from_text(text="")]))
        yield usage
        if calls:
            yield ToolCalls(calls)


# --------------------------------------------------------------------------- OpenAI-compatible (Groq, OpenRouter, ...)
class OpenAICompatLLM:
    provider = "openai"

    def __init__(self, api_key: str, model: str, base_url: str):
        self.api_key, self.model, self.base_url = api_key, model, base_url.rstrip("/")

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
        raise LLMError("LLM_API_KEY is not set. Add it to .env (see .env.example).")
    if settings.llm_provider == "openai":
        return OpenAICompatLLM(settings.llm_api_key, settings.llm_model, settings.llm_base_url)
    return GeminiLLM(settings.llm_api_key, settings.llm_model)
