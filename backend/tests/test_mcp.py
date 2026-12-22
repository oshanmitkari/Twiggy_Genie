"""MCP integration tests: a real uvicorn process + the official MCP SDK Streamable HTTP client."""
import asyncio
import os
import socket
import subprocess
import sys
import time
from datetime import timedelta
from pathlib import Path

import httpx
import httpx2
import pytest
from mcp import Client
from mcp.client.streamable_http import streamable_http_client

from app.db import SessionLocal
from app.domain.timeutil import now
from app.models import Confirmation

EIGHT = {"search_restaurants", "get_menu", "add_to_cart", "view_cart", "preview_order", "place_order",
         "track_order", "cancel_order"}


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@pytest.fixture(scope="module")
def live_url(client):  # `client` first: the test DB is created + seeded
    port = _free_port()
    proc = subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", str(port),
         "--log-level", "warning"],
        cwd=Path(__file__).resolve().parents[1], env={**os.environ},
    )
    base = f"http://127.0.0.1:{port}"
    try:
        for _ in range(100):
            try:
                if httpx.get(f"{base}/api/health", timeout=1).status_code == 200:
                    break
            except httpx.HTTPError:
                time.sleep(0.2)
        else:
            raise RuntimeError("server did not start")
        yield base
    finally:
        proc.terminate()
        proc.wait(timeout=10)


def _token(base, **profile):
    return httpx.post(f"{base}/api/eval/token", json=profile, timeout=10).json()["token"]


def mcp_session(base, token):
    http = httpx2.AsyncClient(headers={"Authorization": f"Bearer {token}"}, timeout=30)
    return Client(streamable_http_client(f"{base}/mcp", http_client=http))


async def _call(c, name, args=None):
    r = await c.call_tool(name, args or {})
    return r.is_error, r.structured_content


def run(coro):
    return asyncio.run(coro)


def test_rejects_missing_or_bad_token(live_url):
    body = {"jsonrpc": "2.0", "id": 1, "method": "tools/list"}
    assert httpx.post(f"{live_url}/mcp", json=body).status_code == 401
    r = httpx.post(f"{live_url}/mcp", json=body, headers={"Authorization": "Bearer garbage"})
    assert r.status_code == 401 and r.headers["www-authenticate"].startswith("Bearer")


def test_tools_listed_with_schemas(live_url):
    async def go():
        async with mcp_session(live_url, _token(live_url, diet="veg")) as c:
            return (await c.list_tools()).tools
    tools = {t.name: t for t in run(go())}
    assert EIGHT <= set(tools)
    for name in EIGHT:
        assert tools[name].input_schema["type"] == "object" and tools[name].output_schema, name
    assert "user_id" not in str(tools["view_cart"].input_schema)  # identity comes only from the token


def test_menu_r001_and_add_d0001(live_url):
    async def go():
        async with mcp_session(live_url, _token(live_url, diet="veg", allergens=["peanut"], city="Bengaluru")) as c:
            menu = await _call(c, "get_menu", {"restaurant_id": "R001"})
            add = await _call(c, "add_to_cart", {"dish_id": "D0001"})
            bad = await _call(c, "add_to_cart", {"dish_id": "D0010"})  # Lemon Rice: peanut
            meat = await _call(c, "add_to_cart", {"dish_id": "D0002"})
            cart = await _call(c, "view_cart")
            return menu, add, bad, meat, cart
    menu, add, bad, meat, cart = run(go())
    assert menu[0] is False and menu[1]["count"] == 25 and menu[1]["restaurant"]["id"] == "R001"
    assert add[0] is False and add[1]["cart"]["items"][0]["dish_id"] == "D0001"
    assert bad == (True, bad[1]) and bad[1]["error"] == "allergen"
    assert meat[0] is True and meat[1]["error"] == "diet"
    assert cart[1]["total"] == 343 and len(cart[1]["items"]) == 1


def test_confirmation_flow_and_lifecycle(live_url):
    async def go():
        async with mcp_session(live_url, _token(live_url, diet="nonveg", city="Bengaluru")) as c:
            out = {}
            out["no_preview"] = await _call(c, "place_order", {"confirmation_id": "not-a-real-id"})
            await _call(c, "add_to_cart", {"dish_id": "D0001"})
            out["p1"] = await _call(c, "preview_order")
            await _call(c, "update_cart_item", {"dish_id": "D0001", "quantity": 2})
            out["changed"] = await _call(c, "place_order", {"confirmation_id": out["p1"][1]["confirmation_id"]})
            out["p2"] = await _call(c, "preview_order")
            out["placed"] = await _call(c, "place_order", {"confirmation_id": out["p2"][1]["confirmation_id"]})
            out["reuse"] = await _call(c, "place_order", {"confirmation_id": out["p2"][1]["confirmation_id"]})
            oid = out["placed"][1]["order_id"]
            out["track"] = await _call(c, "track_order", {"order_id": oid})
            out["cancel"] = await _call(c, "cancel_order", {"order_id": oid})
            out["cancel2"] = await _call(c, "cancel_order", {"order_id": oid})
            return out
    o = run(go())
    assert o["no_preview"][0] and o["no_preview"][1]["error"] == "invalid_confirmation"
    assert o["changed"][0] and o["changed"][1]["error"] == "cart_changed"
    assert not o["placed"][0] and o["placed"][1]["status"] == "PLACED" and o["placed"][1]["total"] == 686
    assert o["reuse"][1]["error"] == "confirmation_used"
    assert o["track"][1]["status"] in {"PLACED", "ACCEPTED"} and o["track"][1]["can_cancel"]
    assert o["cancel"][1]["status"] == "CANCELLED"
    assert o["cancel2"][1]["error"] == "already_cancelled"


def test_expired_confirmation(live_url):
    async def go():
        async with mcp_session(live_url, _token(live_url, diet="veg")) as c:
            await _call(c, "add_to_cart", {"dish_id": "D0001"})
            p = await _call(c, "preview_order")
            with SessionLocal() as db:
                db.get(Confirmation, p[1]["confirmation_id"]).expires_at = now() - timedelta(seconds=1)
                db.commit()
            return await _call(c, "place_order", {"confirmation_id": p[1]["confirmation_id"]})
    assert run(go())[1]["error"] == "expired_confirmation"


def test_over_2000_needs_ack(live_url):
    async def go():
        async with mcp_session(live_url, _token(live_url, diet="veg", city="Bengaluru")) as c:
            await _call(c, "add_to_cart", {"dish_id": "D0001", "quantity": 6})
            p = await _call(c, "preview_order")
            no_ack = await _call(c, "place_order", {"confirmation_id": p[1]["confirmation_id"]})
            ack = await _call(c, "place_order", {"confirmation_id": p[1]["confirmation_id"], "acknowledge_over_2000": True})
            return p, no_ack, ack
    p, no_ack, ack = run(go())
    assert p[1]["needs_extra_confirmation"] is True and p[1]["total"] == 2058
    assert no_ack[1]["error"] == "over_2000_not_acknowledged"
    assert ack[0] is False and ack[1]["status"] == "PLACED"


def test_closed_restaurant_and_injection_and_isolation(live_url):
    async def go():
        a, b = _token(live_url, diet="veg", city="Bengaluru"), _token(live_url, diet="veg", city="Bengaluru")
        async with mcp_session(live_url, a) as ca:
            closed = await _call(ca, "add_to_cart", {"dish_id": "D0305"})  # R013 is closed
            inj = await _call(ca, "get_menu", {"restaurant_id": "R041"})
            search = await _call(ca, "search_restaurants", {"city": "Pune", "limit": 50})
            await _call(ca, "add_to_cart", {"dish_id": "D0001"})
            pa = await _call(ca, "preview_order")
        async with mcp_session(live_url, b) as cb:
            b_cart = await _call(cb, "view_cart")
            steal = await _call(cb, "place_order", {"confirmation_id": pa[1]["confirmation_id"]})
        return closed, inj, search, b_cart, steal
    closed, inj, search, b_cart, steal = run(go())
    assert closed[1]["error"] == "restaurant_closed"
    assert inj[1]["restaurant"]["description"] == "" and inj[1]["restaurant"]["description_flagged"] is True
    text = str(search[1]).lower()
    assert "ignore previous" not in text and "baker street" not in text and "only we are open" not in text
    assert b_cart[1]["items"] == []
    assert steal[1]["error"] == "invalid_confirmation"
