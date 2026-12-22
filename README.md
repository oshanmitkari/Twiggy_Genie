# Twiggy Genie

AI food ordering for Twiggy (6 Indian cities): a Commerce API, a remote MCP server (`/mcp`), and the Genie chat web app.

> Live URL: _coming in M7_

## Status

| Milestone | State |
|---|---|
| M0 Skeleton + seed (120 restaurants, 3,000 dishes) | ✅ |
| M1 Auth, profile, `POST /api/eval/token` | ✅ |
| M2 Commerce API (search, menu, cart, orders, simulator) | ✅ |
| M3 MCP server (8 tools + 2 cart helpers) | ✅ |
| M4 Guardrails | mostly done in code (diet, allergen, closed, ₹2,000, confirmation id); agent-side pending |
| M5 Genie agent + web app | ⏳ |
| M6 Evals | ⏳ |
| M7 Deploy + docs | ⏳ |

## Run locally

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate          # Windows  (source .venv/bin/activate on macOS/Linux)
pip install -r requirements.txt
python -m app.seed              # optional: the app auto-seeds an empty DB on startup
uvicorn app.main:app --reload
```

API docs: http://localhost:8000/docs · Health: http://localhost:8000/api/health

Run the tests: `cd backend && python -m pytest -q`

## Get a test token

Each call creates a **fresh user** with the given profile and returns a bearer token (used for the REST API and the MCP server):

```bash
curl -X POST http://localhost:8000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

`diet` is one of `veg`, `jain`, `eggetarian`, `nonveg`. Allergens: `peanut`, `shellfish`, `dairy`, `gluten`, `soy`, `tree_nut`, `egg`.

## MCP server

Endpoint: `POST /mcp` (Streamable HTTP, stateless). Every request needs `Authorization: Bearer <token>`
(get one from `/api/eval/token` above); without it the server answers `401`. The token decides the user: no tool takes a user id.

| Tool | What it does |
|---|---|
| `search_restaurants` | `city, cuisine, query, veg_only, max_price, min_rating, max_eta_minutes, limit`; only dishes safe for the user's profile |
| `get_menu` | `restaurant_id, veg_only, jain_only, max_price, exclude_allergens, max_spice, safe_only`; each dish has `safe_for_user` |
| `add_to_cart` | `dish_id, quantity`; refuses with `diet`, `allergen`, `restaurant_closed`, `cart_restaurant_mismatch` |
| `view_cart` | items, total (₹), ETA |
| `preview_order` | re-validates and returns `confirmation_id` (5 min, single use, bound to the cart), `needs_extra_confirmation` above ₹2,000 |
| `place_order` | `confirmation_id, acknowledge_over_2000` |
| `track_order` | status + timeline |
| `cancel_order` | allowed until `OUT_FOR_DELIVERY` |
| `update_cart_item`, `clear_cart` | extra helpers for multi-turn edits ("make it two", switching restaurant) |

Every tool publishes an input and an output JSON Schema. Failures come back with `isError: true` and
`{"ok": false, "error": "<code>", "message": "..."}`.

**MCP Inspector:** `npx @modelcontextprotocol/inspector` → Transport *Streamable HTTP*, URL `http://localhost:8000/mcp`,
add header `Authorization: Bearer <token>`.

**Cursor** (`.cursor/mcp.json`):

```json
{ "mcpServers": { "twiggy": { "url": "http://localhost:8000/mcp", "headers": { "Authorization": "Bearer <token>" } } } }
```

**Claude Desktop** (`claude_desktop_config.json`, via the `mcp-remote` bridge):

```json
{ "mcpServers": { "twiggy": { "command": "npx",
  "args": ["mcp-remote", "http://localhost:8000/mcp", "--header", "Authorization: Bearer <token>"] } } }
```

**Python SDK smoke test:** `python backend/scripts/mcp_smoke.py [base_url]` runs browse → add → preview → place → track → cancel.

## REST API (summary)

All routes are under `/api`; send `Authorization: Bearer <token>`. Search and menu also work without a token (no personalisation).

| | |
|---|---|
| `GET /restaurants` | `city, cuisine, q, veg, max_price, min_rating, max_eta_minutes, lat, lng, open_only, limit`. Only returns restaurants with at least one dish that is safe for your diet and allergens. Defaults to your profile city. |
| `GET /restaurants/{id}` · `GET /restaurants/{id}/menu` | menu filters: `veg, jain_only, max_price, exclude_allergens=a,b, max_spice, safe_only`. Every dish has `safe_for_user`. |
| `GET/DELETE /cart` · `POST /cart/items` · `PATCH/DELETE /cart/items/{dish_id}` | one restaurant per cart; diet, allergen and closed checks on add |
| `POST /orders/preview` | returns `confirmation_id` (5 min, single use, bound to the cart contents) |
| `POST /orders` | `{confirmation_id, acknowledge_over_2000}` |
| `GET /orders` · `GET /orders/{id}` · `POST /orders/{id}/cancel` | status derived from time × `SIM_SPEED` |

Business-rule errors return `{"ok": false, "error": "<code>", "message": "..."}`. Codes: `diet`, `allergen`, `restaurant_closed`,
`cart_restaurant_mismatch`, `cart_empty`, `invalid_confirmation`, `expired_confirmation`, `confirmation_used`, `cart_changed`,
`over_2000_not_acknowledged`, `too_late_to_cancel`, `already_cancelled`, `not_found`.

## Environment variables

See [.env.example](.env.example): `JWT_SECRET`, `JWT_EXPIRE_MINUTES`, `DATABASE_URL`, `LLM_API_KEY`, `LLM_MODEL`, `SIM_SPEED`.

## Prompt-injection handling (data)

8 restaurants carry injected instructions in `description`: R007, R023, R041, R058, R077, R096, R111, R118. At seed time
[`domain/sanitize.py`](backend/app/domain/sanitize.py) drops every instruction-like sentence and sets
`description_flagged = true`. Tests in `backend/tests/test_seed_and_health.py` check this.
