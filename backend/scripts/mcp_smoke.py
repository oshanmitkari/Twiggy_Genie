"""End-to-end MCP smoke test against a running server, using the official MCP SDK client.

    python scripts/mcp_smoke.py                       # http://127.0.0.1:8000
    python scripts/mcp_smoke.py https://your-app.onrender.com

Gets a fresh eval token, lists tools, browses R001, adds D0001, previews, places, tracks and cancels.
"""
import asyncio
import json
import sys

import httpx
import httpx2
from mcp import Client
from mcp.client.streamable_http import streamable_http_client


async def main(base: str) -> None:
    token = httpx.post(f"{base}/api/eval/token", timeout=30,
                       json={"diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500}).json()["token"]
    http = httpx2.AsyncClient(headers={"Authorization": f"Bearer {token}"}, timeout=60)
    async with Client(streamable_http_client(f"{base}/mcp", http_client=http)) as c:
        print("tools:", ", ".join(t.name for t in (await c.list_tools()).tools))

        async def call(name, args=None):
            r = await c.call_tool(name, args or {})
            data = r.structured_content
            print(f"\n> {name}({json.dumps(args or {})})  is_error={r.is_error}")
            print(json.dumps(data, ensure_ascii=False)[:400])
            return data

        await call("get_menu", {"restaurant_id": "R001", "safe_only": True, "max_price": 300})
        await call("add_to_cart", {"dish_id": "D0010"})  # peanut -> refused
        await call("add_to_cart", {"dish_id": "D0001"})
        await call("place_order", {"confirmation_id": "made-up"})  # refused
        p = await call("preview_order")
        o = await call("place_order", {"confirmation_id": p["confirmation_id"]})
        await call("track_order", {"order_id": o["order_id"]})
        await call("cancel_order", {"order_id": o["order_id"]})


if __name__ == "__main__":
    asyncio.run(main((sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8000").rstrip("/")))
