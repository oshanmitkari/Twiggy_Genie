"""Entry point: `uvicorn app.main:app`.

`app` is a tiny ASGI dispatcher: /mcp -> MCP Streamable HTTP server, everything else -> FastAPI (`api_app`).
(Dispatching instead of `mount` avoids Starlette's /mcp -> /mcp/ redirect, which MCP clients don't follow.)
"""
import logging
from contextlib import asynccontextmanager

from fastapi import APIRouter, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from .api import auth, cart, chat, eval_token, orders, profile, restaurants
from .config import DEV_JWT_SECRET, REPO_ROOT, settings
from .db import SessionLocal, init_db
from .domain.errors import DomainError
from .mcp_server import build_mcp_asgi, mcp
from .models import Restaurant


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    if settings.jwt_secret == DEV_JWT_SECRET or len(settings.jwt_secret) < 32:
        logging.getLogger("twiggy").warning("JWT_SECRET is the dev default or too short: set a long random value "
                                            "in production, or tokens can be forged.")
    with SessionLocal() as db:  # auto-seed an empty DB so a fresh deploy just works
        if db.query(Restaurant).count() == 0:
            from .seed import seed

            seed(db)
    async with mcp.session_manager.run():  # task group for the /mcp transport
        yield


api_app = FastAPI(title="Twiggy Commerce API", version="0.3.0", lifespan=lifespan)
api_app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


@api_app.exception_handler(DomainError)
async def domain_error_handler(request: Request, exc: DomainError):
    return JSONResponse(status_code=exc.status, content=exc.to_dict())

api = APIRouter(prefix="/api")


@api.get("/health", tags=["meta"])
def health():
    with SessionLocal() as db:
        return {"status": "ok", "restaurants": db.query(Restaurant).count()}


api.include_router(auth.router)
api.include_router(profile.router)
api.include_router(eval_token.router)
api.include_router(restaurants.router)
api.include_router(cart.router)
api.include_router(orders.router)
api.include_router(chat.router)
api_app.include_router(api)

# The built Genie web app (frontend/dist), if present, is served at "/".
_dist = REPO_ROOT / "frontend" / "dist"
if _dist.is_dir():
    api_app.mount("/", StaticFiles(directory=_dist, html=True), name="web")

_mcp_asgi = build_mcp_asgi()


async def app(scope, receive, send):
    path = scope.get("path", "")
    if scope["type"] == "http" and (path == "/mcp" or path.startswith("/mcp/")):
        await _mcp_asgi(scope, receive, send)
    else:  # http, websocket and lifespan
        await api_app(scope, receive, send)
