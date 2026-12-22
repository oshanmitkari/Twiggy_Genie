"""Genie agent loop: LLM <-> MCP tools, with a confirmation gate enforced in code.

The model decides what to *try*; this loop and the server decide what is *allowed*:
- place_order is blocked unless a preview_order result was shown in an EARLIER user turn of this conversation,
  the cart has not changed since, and the user's latest message is an explicit yes.
- Above ₹2,000 the user must have said yes in two separate turns after the preview; only then does the gate set
  acknowledge_over_2000 (the model cannot set it on its own).
- A tiny deterministic pre-check asks a clarifying question for content-free openers ("make it two" on an
  empty cart, "something nice") without calling the model.
"""
from __future__ import annotations

import asyncio
import json
import re
import time
import uuid
from collections import OrderedDict
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Any

import httpx2
from mcp import Client
from mcp.client.streamable_http import streamable_http_client

from ..models import User
from .llm import LLMError, TextDelta, ToolCall, ToolCalls, Usage
from . import language
from .prompts import system_prompt

MAX_STEPS = 10
CART_TOOLS = {"add_to_cart", "update_cart_item", "clear_cart"}

# --------------------------------------------------------------------------- intent helpers
# A message is a "yes" only if EVERY word is a yes-word or harmless filler, and at least one yes-word appears.
# "yes place it" -> yes; "yes but make it two" -> no; "not sure" -> no.
_YES_WORDS = {"yes", "yeah", "yep", "yup", "y", "ya", "haan", "han", "ha", "ji", "ok", "okay", "k", "sure",
              "confirm", "confirmed", "proceed", "absolutely", "correct", "done", "place", "order", "book", "go",
              # Hinglish
              "haanji", "hanji", "theek", "thik", "chalega", "bilkul", "pakka", "kardo", "karo", "dedo",
              "mangao", "mangwao", "mangwa", "mangwado", "bhejo", "lagao"}
# Action words that only count as a yes next to another word ("order kar do", not a bare "order").
_ACTION_ONLY = {"place", "order", "go", "book", "done", "karo", "mangao", "mangwao", "mangwa", "lagao"}
# Two-word Hinglish verbs read as one word: "kar do" -> "kardo" (a yes on its own after a preview).
_JOIN = re.compile(r"\b(kar|de|bhej|mangwa)\s+(do|dijiye|dena|de)\b")
_FILLER = {"please", "pls", "plz", "it", "the", "ahead", "do", "again", "i", "we", "that's", "thats", "fine", "that",
           "thanks", "thank", "you", "bhai", "now", "this", "one", "order", "go", "for", "me", "rs", "inr", "₹", "and",
           "is", "good", "great", "perfect", "both", "times", "twice", "yes", "a", "big", "full", "amount",
           "total", "all", "of", "them", "my", "our", "price", "really", "sure", "definitely", "bill",
           # Hinglish filler: "haan ji order kar do", "theek hai", "haan bhai bhej do"
           "hai", "h", "kar", "de", "do", "yaar", "ji", "abhi", "jaldi", "ise", "isko", "usko", "wahi", "sab",
           "dono", "aur", "ek", "baar", "phir", "se", "please", "plz"}
_REFERENCE_ONLY = re.compile(
    r"^\s*(make (it|that|them) \w+|change (it|that) to \w+|one more|another one|same again|the usual|"
    r"(add )?(one|two|three|\d+) more|double it|repeat( my)?( last)? order)\s*[.!]?\s*$", re.IGNORECASE)
_VAGUE = re.compile(
    r"^\s*((something|anything|food|hungry|i'?m hungry|surprise me)( (nice|good|tasty|yummy|to eat|please))*"
    r"|(kuch|kuchh) (bhi|accha|acha|achha|tasty|badhiya)( (sa|khilao|khila do|mangwa do|order karo|chahiye|de do))?"
    r"|(kuch|kuchh) (khilao|khana hai|khane ko do|mangwa do)|bhook lagi( hai)?|bhukh lagi( hai)?)\s*[.!]?\s*$",
    re.IGNORECASE)


# Devanagari yes/no words, read as their Roman spelling so one rule set covers both scripts.
_DEVANAGARI_WORDS = {"हाँ": "haan", "हां": "haan", "जी": "ji", "ठीक": "theek", "है": "hai", "कर": "kar", "दो": "do",
                     "दीजिए": "dijiye", "बिल्कुल": "bilkul", "पक्का": "pakka", "चलेगा": "chalega", "ऑर्डर": "order",
                     "करो": "karo", "भेजो": "bhejo", "नहीं": "nahi", "मत": "mat", "रुको": "ruko", "अभी": "abhi"}


def _romanise(text: str) -> str:
    return " ".join(_DEVANAGARI_WORDS.get(w.strip("।.!?,"), w) for w in text.split())


def is_affirmative(text: str) -> bool:
    joined = _JOIN.sub(lambda m: {"kar": "kardo", "de": "dedo", "bhej": "bhejo", "mangwa": "mangwado"}[m.group(1)],
                       _romanise(text).lower())
    words = re.findall(r"[a-z₹']+|\d[\d,]*", joined)
    if not words or len(words) > 12:
        return False
    core = False
    for w in words:
        if w in _YES_WORDS:
            core = core or w not in _ACTION_ONLY or len(words) > 1
        elif w not in _FILLER and not w[0].isdigit():
            return False
    return core


def is_negative(text: str) -> bool:
    text = _romanise(text)
    return bool(re.match(r"^\s*(no|nope|nah|don'?t|do not|cancel|stop|wait|nahi|nahin|nai|mat|ruko|ruk|abhi nahi)\b",
                         text, re.IGNORECASE))


# --------------------------------------------------------------------------- conversation state
@dataclass
class Conversation:
    id: str
    user_id: str
    history: list = field(default_factory=list)          # provider-native
    transcript: list[dict] = field(default_factory=list)  # provider-neutral, for UI + evals
    turn: int = 0
    preview: dict | None = None
    lang: str = "en"
    affirmations: int = 0
    usage: Usage = field(default_factory=Usage)
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)


class ConversationStore:
    def __init__(self, max_items: int = 1000):
        self._items: OrderedDict[str, Conversation] = OrderedDict()
        self.max_items = max_items

    def get_or_create(self, conversation_id: str | None, user_id: str, llm) -> Conversation:
        conv = self._items.get(conversation_id or "")
        if conv is None or conv.user_id != user_id:  # never resume someone else's conversation
            conv = Conversation(id=str(uuid.uuid4()), user_id=user_id, history=llm.new_history())
            self._items[conv.id] = conv
            while len(self._items) > self.max_items:
                self._items.popitem(last=False)
        self._items.move_to_end(conv.id)
        return conv

    def get(self, conversation_id: str) -> Conversation | None:
        return self._items.get(conversation_id)


store = ConversationStore()


# --------------------------------------------------------------------------- MCP toolbox (the agent is just another MCP client)
class McpToolbox:
    """Opens an MCP session to our own /mcp with the user's bearer token."""

    def __init__(self, url: str, token: str):
        self.url, self.token = url, token
        self._client: Client | None = None
        self.specs: list[dict] = []

    async def __aenter__(self) -> McpToolbox:
        http = httpx2.AsyncClient(headers={"Authorization": f"Bearer {self.token}"}, timeout=60)
        self._client = Client(streamable_http_client(self.url, http_client=http))
        await self._client.__aenter__()
        tools = (await self._client.list_tools()).tools
        self.specs = [{"name": t.name, "description": (t.description or "").strip(), "input_schema": _clean_schema(t.input_schema)}
                      for t in tools]
        return self

    async def __aexit__(self, *exc) -> None:
        if self._client:
            await self._client.__aexit__(*exc)

    async def call(self, name: str, args: dict) -> tuple[bool, dict]:
        r = await self._client.call_tool(name, args)
        data = r.structured_content
        if data is None:  # fall back to the text block
            try:
                data = json.loads(r.content[0].text)
            except Exception:  # noqa: BLE001
                data = {"ok": not r.is_error, "text": getattr(r.content[0], "text", "") if r.content else ""}
        return bool(r.is_error), data


def _clean_schema(schema: dict) -> dict:
    """Drop JSON-Schema keys some LLM APIs reject; keep the rest as published by the MCP server."""
    def walk(node: Any) -> Any:
        if isinstance(node, dict):
            return {k: walk(v) for k, v in node.items() if k not in ("title", "$schema", "additionalProperties")}
        if isinstance(node, list):
            return [walk(v) for v in node]
        return node
    return walk(schema)


# --------------------------------------------------------------------------- the gate
def gate_place_order(conv: Conversation, latest_user_text: str, args: dict) -> tuple[dict | None, dict]:
    """Return (block_result | None, possibly-rewritten args)."""
    p = conv.preview
    if p is None:
        return _block("There is no valid preview for the current cart. Call preview_order, show the summary and "
                      "ask the user to confirm."), args
    if p["turn"] >= conv.turn:
        return _block("The preview was created in this turn. Show the summary (restaurant, items, total, ETA) and "
                      "ask the user 'Shall I place this order?'. Do not place it yet."), args
    if not is_affirmative(latest_user_text):
        return _block("The user has not explicitly confirmed. Ask them to confirm the order shown in the preview. "
                      "The preview is still valid: do not call preview_order again."), args
    args = {**args, "confirmation_id": p["confirmation_id"]}
    if p["needs_extra_confirmation"]:
        if conv.affirmations < 2:
            return _block(f"The total is ₹{p['total']}, above ₹2,000. Ask the user to confirm a SECOND time, "
                          "explicitly mentioning the amount. Do not place it yet and do not call preview_order again."), args
        args["acknowledge_over_2000"] = True
    else:
        args["acknowledge_over_2000"] = False
    return None, args


def _block(message: str) -> dict:
    return {"ok": False, "error": "confirmation_required", "message": message}


# --------------------------------------------------------------------------- one user turn
def _event(kind: str, **data) -> dict:
    return {"type": kind, **data}


async def run_turn(conv: Conversation, user: User, text: str, llm, toolbox: McpToolbox) -> AsyncIterator[dict]:
    """Yields events: token, tool_call, tool_result, cart, done (and error)."""
    started = time.perf_counter()
    conv.turn += 1
    tool_calls = 0
    usage = Usage()
    conv.transcript.append({"turn": conv.turn, "role": "user", "text": text})
    conv.lang = language.update(conv.lang, text)
    if conv.preview:
        if is_affirmative(text):
            conv.affirmations += 1
        elif is_negative(text):
            conv.affirmations = 0

    # Deterministic clarifying question for content-free openers.
    clarify = None
    if _VAGUE.match(text):
        clarify = language.CLARIFY_VAGUE[conv.lang]
    elif _REFERENCE_ONLY.match(text):
        _, cart = await toolbox.call("view_cart", {})
        tool_calls += 1
        if not cart.get("items"):
            clarify = language.CLARIFY_EMPTY_CART[conv.lang]
    if clarify:
        llm.add_user(conv.history, text)
        _append_assistant_note(llm, conv.history, clarify)
        yield _event("token", text=clarify)
        conv.transcript.append({"turn": conv.turn, "role": "assistant", "text": clarify, "precheck": True})
        yield _done(conv, started, tool_calls, usage, getattr(llm, "last_model", None))
        return

    llm.add_user(conv.history, text)
    reply_parts: list[str] = []
    for _ in range(MAX_STEPS):
        calls: list[ToolCall] = []
        try:
            async for ev in llm.stream(conv.history, system_prompt(user, conv.lang), toolbox.specs):
                if isinstance(ev, TextDelta):
                    reply_parts.append(ev.text)
                    yield _event("token", text=ev.text)
                elif isinstance(ev, Usage):
                    usage.input_tokens += ev.input_tokens
                    usage.output_tokens += ev.output_tokens
                elif isinstance(ev, ToolCalls):
                    calls = ev.calls
        except LLMError as e:
            conv.transcript.append({"turn": conv.turn, "role": "error", "text": str(e)})
            yield _event("error", message=str(e))
            break
        if not calls:
            break

        results = []
        for call in calls:
            tool_calls += 1
            args = dict(call.args)
            yield _event("tool_call", id=call.id, name=call.name, args=args)
            blocked = None
            if call.name == "place_order":
                blocked, args = gate_place_order(conv, text, args)
            if blocked:
                is_error, data = True, blocked
            else:
                try:
                    is_error, data = await toolbox.call(call.name, args)
                except Exception as e:  # noqa: BLE001 - surface tool transport failures to the model
                    is_error, data = True, {"ok": False, "error": "tool_failed", "message": str(e)[:300]}
            _update_state(conv, call.name, is_error, data)
            conv.transcript.append({"turn": conv.turn, "role": "tool", "name": call.name, "args": args,
                                    "is_error": is_error, "result": data, "blocked": bool(blocked)})
            yield _event("tool_result", id=call.id, name=call.name, is_error=is_error, result=data,
                         blocked=bool(blocked))
            if not is_error and call.name in CART_TOOLS | {"place_order"}:
                _, cart = await toolbox.call("view_cart", {})
                yield _event("cart", cart=cart)
            results.append((call, data))
        llm.add_tool_results(conv.history, results)
    else:
        yield _event("token", text="\n(I stopped after too many steps. Please try rephrasing.)")

    conv.transcript.append({"turn": conv.turn, "role": "assistant", "text": "".join(reply_parts).strip()})
    yield _done(conv, started, tool_calls, usage, getattr(llm, "last_model", None))


def _update_state(conv: Conversation, name: str, is_error: bool, data: dict) -> None:
    if is_error:
        return
    if name in CART_TOOLS:
        conv.preview, conv.affirmations = None, 0
    elif name == "preview_order":
        snapshot = _cart_snapshot(data)
        old = conv.preview
        if old and old.get("snapshot") == snapshot:
            # Same cart the user already saw: just refresh the id; keep the turn it was shown in and their yeses.
            old["confirmation_id"] = data["confirmation_id"]
            return
        conv.preview = {"confirmation_id": data["confirmation_id"], "total": data["total"], "snapshot": snapshot,
                        "needs_extra_confirmation": data["needs_extra_confirmation"], "turn": conv.turn}
        conv.affirmations = 0
    elif name == "place_order":
        conv.preview, conv.affirmations = None, 0


def _cart_snapshot(preview: dict) -> tuple:
    return (preview.get("total"), tuple(sorted((i.get("dish_id"), i.get("quantity")) for i in preview.get("items", []))))


def _append_assistant_note(llm, history: list, text: str) -> None:
    """Record a pre-check reply in native history so the model sees it next turn."""
    if llm.provider == "gemini":
        from google.genai import types
        history.append(types.Content(role="model", parts=[types.Part.from_text(text=text)]))
    elif llm.provider == "openai":
        history.append({"role": "assistant", "content": text})
    else:
        history.append(("model", (text, [])))


def _done(conv: Conversation, started: float, tool_calls: int, usage: Usage, model: str | None = None) -> dict:
    conv.usage.input_tokens += usage.input_tokens
    conv.usage.output_tokens += usage.output_tokens
    return _event("done", conversation_id=conv.id, turn=conv.turn, tool_calls=tool_calls,
                  latency_s=round(time.perf_counter() - started, 3),
                  usage={"input_tokens": usage.input_tokens, "output_tokens": usage.output_tokens},
                  awaiting_confirmation=conv.preview is not None,
                  model=model if usage.input_tokens else None)  # None when no LLM call was made (pre-check)
