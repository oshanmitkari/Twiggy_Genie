"""FastAPI app: REST API under /api (MCP will be mounted at /mcp in M3)."""
from contextlib import asynccontextmanager

from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .api import auth, eval_token, profile
from .db import SessionLocal, init_db
from .models import Restaurant


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    with SessionLocal() as db:  # auto-seed an empty DB so a fresh deploy just works
        if db.query(Restaurant).count() == 0:
            from .seed import seed

            seed(db)
    yield


app = FastAPI(title="Twiggy Commerce API", version="0.1.0", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

api = APIRouter(prefix="/api")


@api.get("/health", tags=["meta"])
def health():
    with SessionLocal() as db:
        return {"status": "ok", "restaurants": db.query(Restaurant).count()}


api.include_router(auth.router)
api.include_router(profile.router)
api.include_router(eval_token.router)
app.include_router(api)
