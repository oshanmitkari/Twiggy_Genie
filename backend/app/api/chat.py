"""POST /api/chat -> Server-Sent Events from the Genie agent.

Events: conversation, token, tool_call, tool_result, cart, error, done.
The agent calls our own MCP server with the caller's bearer token, so it can do exactly what the user can.
"""
import json
import logging
from functools import lru_cache

from fastapi import APIRouter, Depends, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from ..agent.llm import LLMError, make_llm
from ..agent.loop import McpToolbox, run_turn, store
from ..config import settings
from ..models import User
from ..security import current_user

router = APIRouter(prefix="/chat", tags=["chat"])
log = logging.getLogger("twiggy.chat")


class ChatIn(BaseModel):
    message: str = Field(min_length=1, max_length=2000)
    conversation_id: str | None = None


@lru_cache(maxsize=1)
def _default_llm():
    return make_llm()


async def get_llm():
    """FastAPI dependency (tests override it with a FakeLLM). Async so the client is built on the server event loop."""
    try:
        return _default_llm()
    except LLMError as e:
        return e


def get_mcp_url() -> str:
    return settings.agent_mcp_url


def _root_cause(e: BaseException) -> BaseException:
    """The MCP client runs inside a TaskGroup, so errors arrive wrapped in ExceptionGroups: unwrap them."""
    while isinstance(e, BaseExceptionGroup) and e.exceptions:
        e = e.exceptions[0]
    return e


def _sse(event: dict) -> str:
    return f"event: {event['type']}\ndata: {json.dumps(event, ensure_ascii=False, default=str)}\n\n"


@router.post("")
async def chat(body: ChatIn, request: Request, user: User = Depends(current_user),
               llm=Depends(get_llm), mcp_url: str = Depends(get_mcp_url)):
    token = request.headers["authorization"].split(" ", 1)[1].strip()

    async def events():
        if isinstance(llm, LLMError):
            yield _sse({"type": "error", "message": str(llm)})
            yield _sse({"type": "done", "conversation_id": body.conversation_id})
            return
        conv = store.get_or_create(body.conversation_id, user.id, llm)
        yield _sse({"type": "conversation", "conversation_id": conv.id})
        async with conv.lock:  # one turn at a time per conversation
            try:
                async with McpToolbox(mcp_url, token) as toolbox:
                    _, cart = await toolbox.call("view_cart", {})
                    yield _sse({"type": "cart", "cart": cart})
                    async for ev in run_turn(conv, user, body.message, llm, toolbox):
                        yield _sse(ev)
            except Exception as e:  # noqa: BLE001 - always close the stream cleanly
                root = _root_cause(e)
                log.exception("chat turn failed (root cause %s)", type(root).__name__)
                yield _sse({"type": "error", "message": f"Agent failed: {type(root).__name__}: {str(root)[:200]}"})
                yield _sse({"type": "done", "conversation_id": conv.id})

    return StreamingResponse(events(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@router.get("/{conversation_id}")
def transcript(conversation_id: str, user: User = Depends(current_user)):
    conv = store.get(conversation_id)
    if conv is None or conv.user_id != user.id:
        return {"conversation_id": conversation_id, "transcript": []}
    return {"conversation_id": conv.id, "transcript": conv.transcript,
            "usage": {"input_tokens": conv.usage.input_tokens, "output_tokens": conv.usage.output_tokens}}
