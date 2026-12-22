import uuid


def _email():
    return f"u-{uuid.uuid4().hex[:8]}@example.com"


def test_register_login_profile(client):
    email = _email()
    r = client.post("/api/auth/register", json={
        "name": "Asha", "email": email, "password": "secret123", "city": "bangalore",
        "diet": "veg", "allergens": ["Peanuts", "dairy"], "budget": 400,
    })
    assert r.status_code == 201, r.text
    user = r.json()["user"]
    assert user["city"] == "Bengaluru" and user["allergens"] == ["dairy", "peanut"]
    assert "password" not in str(r.json()).lower()

    assert client.post("/api/auth/register", json={"name": "x", "email": email, "password": "secret123"}).status_code == 409
    assert client.post("/api/auth/login", json={"email": email, "password": "wrong!!"}).status_code == 401

    token = client.post("/api/auth/login", json={"email": email.upper(), "password": "secret123"}).json()["token"]
    h = {"Authorization": f"Bearer {token}"}
    assert client.get("/api/profile", headers=h).json()["user"]["email"] == email

    r = client.put("/api/profile", headers=h, json={"diet": "jain", "lat": 12.9, "lng": 77.6})
    assert r.status_code == 200 and r.json()["user"]["diet"] == "jain"
    assert r.json()["user"]["allergens"] == ["dairy", "peanut"]  # untouched fields kept


def test_password_is_hashed(client):
    from app.db import SessionLocal
    from app.models import User

    email = _email()
    client.post("/api/auth/register", json={"name": "B", "email": email, "password": "hunter22"})
    with SessionLocal() as db:
        u = db.query(User).filter(User.email == email).one()
        assert u.password_hash.startswith("$2") and "hunter22" not in u.password_hash


def test_auth_required_and_bad_tokens(client):
    assert client.get("/api/profile").status_code == 401
    assert client.get("/api/profile", headers={"Authorization": "Bearer nope"}).status_code == 401
    from app.security import create_token
    assert client.get("/api/profile", headers={"Authorization": f"Bearer {create_token('ghost-user')}"}).status_code == 401


def test_eval_token_creates_fresh_user_each_call(client, eval_user):
    a, ha = eval_user(diet="veg", allergens=["peanut"], city="Bengaluru", budget=500)
    b, hb = eval_user(diet="nonveg", allergens=[], city="Pune")
    assert a["user_id"] != b["user_id"] and a["token"] != b["token"]
    pa = client.get("/api/profile", headers=ha).json()["user"]
    pb = client.get("/api/profile", headers=hb).json()["user"]
    assert (pa["id"], pa["diet"], pa["allergens"], pa["budget"]) == (a["user_id"], "veg", ["peanut"], 500)
    assert (pb["id"], pb["diet"], pb["city"]) == (b["user_id"], "nonveg", "Pune")


def test_eval_token_empty_body(client):
    r = client.post("/api/eval/token")
    assert r.status_code == 200 and r.json()["token"]
