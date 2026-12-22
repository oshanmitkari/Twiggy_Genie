import os
import tempfile

import pytest

# Point the app at a throwaway DB *before* importing it.
_tmpdir = tempfile.mkdtemp(prefix="twiggy-test-")
os.environ["DATABASE_URL"] = f"sqlite:///{_tmpdir}/test.db"
os.environ["JWT_SECRET"] = "test-secret-at-least-32-bytes-long-xx"

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402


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
