import os
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import pytest

# Point the app at a throwaway DB *before* importing it.
# Set TEST_DATABASE_URL (e.g. a throwaway Postgres) to run the whole suite against another database;
# its tables are dropped and recreated first.
_tmpdir = tempfile.mkdtemp(prefix="twiggy-test-")
os.environ["DATABASE_URL"] = os.environ.get("TEST_DATABASE_URL") or f"sqlite:///{_tmpdir}/test.db"
os.environ["JWT_SECRET"] = "test-secret-at-least-32-bytes-long-xx"
os.environ["SIM_SPEED"] = "1"  # tests assume real-time order stages, whatever .env says

import httpx  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402

if os.environ.get("TEST_DATABASE_URL"):
    from app.db import Base, engine, init_db  # noqa: E402

    init_db()
    Base.metadata.drop_all(engine)


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as c:  # runs lifespan -> init_db + auto-seed
        yield c


@pytest.fixture
def eval_user(client):
    def make(**profile):
        r = client.post("/api/eval/token", json=profile)
        assert r.status_code == 200, r.text
        data = r.json()
        return data, {"Authorization": f"Bearer {data['token']}"}
    return make


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@pytest.fixture(scope="session")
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


