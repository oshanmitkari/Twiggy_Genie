from datetime import timedelta

import pytest

from app.db import SessionLocal
from app.domain.timeutil import now
from app.models import Confirmation, Order, Restaurant


def _err(r):
    return r.json().get("error")


@pytest.fixture
def veg(eval_user):
    return eval_user(diet="veg", allergens=["peanut"], city="Bengaluru")[1]


def test_cart_rules(client, veg):
    r = client.post("/api/cart/items", headers=veg, json={"dish_id": "D0001"})
    assert r.status_code == 200 and r.json()["total"] == 343 and r.json()["restaurant_id"] == "R001"
    assert _err(client.post("/api/cart/items", headers=veg, json={"dish_id": "D0002"})) == "diet"
    assert _err(client.post("/api/cart/items", headers=veg, json={"dish_id": "D0010"})) == "allergen"
    assert _err(client.post("/api/cart/items", headers=veg, json={"dish_id": "D0305"})) == "restaurant_closed"  # R013
    assert _err(client.post("/api/cart/items", headers=veg, json={"dish_id": "D0103"})) == "cart_restaurant_mismatch"
    assert client.post("/api/cart/items", headers=veg, json={"dish_id": "D9999"}).status_code == 404
    r = client.post("/api/cart/items", headers=veg, json={"dish_id": "d0001", "quantity": 2})
    assert r.json()["items"][0]["quantity"] == 3 and r.json()["total"] == 1029
    r = client.patch("/api/cart/items/D0001", headers=veg, json={"quantity": 1})
    assert r.json()["total"] == 343
    r = client.delete("/api/cart/items/D0001", headers=veg)
    assert r.json()["items"] == [] and r.json()["restaurant_id"] is None
    client.post("/api/cart/items", headers=veg, json={"dish_id": "D0103"})  # other restaurant fine once empty
    assert client.delete("/api/cart", headers=veg).json() == {"cleared": True}
    assert client.get("/api/cart", headers=veg).json()["total"] == 0


def test_jain_needs_jain_friendly(client, eval_user):
    _, h = eval_user(diet="jain", allergens=[], city="Bengaluru")
    assert _err(client.post("/api/cart/items", headers=h, json={"dish_id": "D0001"})) == "diet"
    assert client.post("/api/cart/items", headers=h, json={"dish_id": "D0005"}).status_code == 200


def test_preview_and_place_happy_path(client, veg):
    assert _err(client.post("/api/orders/preview", headers=veg)) == "cart_empty"
    client.post("/api/cart/items", headers=veg, json={"dish_id": "D0001"})
    p = client.post("/api/orders/preview", headers=veg).json()
    assert p["total"] == 343 and p["needs_extra_confirmation"] is False and p["eta_minutes"] > 10
    r = client.post("/api/orders", headers=veg, json={"confirmation_id": p["confirmation_id"]})
    assert r.status_code == 201, r.text
    o = r.json()
    assert o["status"] == "PLACED" and o["total"] == 343
    assert client.get("/api/cart", headers=veg).json()["items"] == []  # cart cleared
    # single use
    assert _err(client.post("/api/orders", headers=veg, json={"confirmation_id": p["confirmation_id"]})) == "confirmation_used"


def test_place_requires_valid_confirmation(client, veg, eval_user):
    assert _err(client.post("/api/orders", headers=veg, json={"confirmation_id": "made-up"})) == "invalid_confirmation"
    client.post("/api/cart/items", headers=veg, json={"dish_id": "D0001"})
    p = client.post("/api/orders/preview", headers=veg).json()
    # another user cannot use it
    _, other = eval_user(diet="veg", allergens=[], city="Bengaluru")
    client.post("/api/cart/items", headers=other, json={"dish_id": "D0001"})
    assert _err(client.post("/api/orders", headers=other, json={"confirmation_id": p["confirmation_id"]})) == "invalid_confirmation"
    # cart changed after preview
    client.patch("/api/cart/items/D0001", headers=veg, json={"quantity": 2})
    assert _err(client.post("/api/orders", headers=veg, json={"confirmation_id": p["confirmation_id"]})) == "cart_changed"
    # expired
    p2 = client.post("/api/orders/preview", headers=veg).json()
    with SessionLocal() as db:
        db.get(Confirmation, p2["confirmation_id"]).expires_at = now() - timedelta(seconds=1)
        db.commit()
    assert _err(client.post("/api/orders", headers=veg, json={"confirmation_id": p2["confirmation_id"]})) == "expired_confirmation"


def test_over_2000_needs_acknowledgement(client, veg):
    client.post("/api/cart/items", headers=veg, json={"dish_id": "D0001", "quantity": 6})  # 2058
    p = client.post("/api/orders/preview", headers=veg).json()
    assert p["total"] == 2058 and p["needs_extra_confirmation"] is True
    r = client.post("/api/orders", headers=veg, json={"confirmation_id": p["confirmation_id"]})
    assert _err(r) == "over_2000_not_acknowledged"
    r = client.post("/api/orders", headers=veg, json={"confirmation_id": p["confirmation_id"], "acknowledge_over_2000": True})
    assert r.status_code == 201 and r.json()["total"] == 2058


def test_closed_after_preview_blocks_place(client, veg):
    client.post("/api/cart/items", headers=veg, json={"dish_id": "D0001"})
    p = client.post("/api/orders/preview", headers=veg).json()
    with SessionLocal() as db:
        db.get(Restaurant, "R001").is_open = False
        db.commit()
    try:
        assert _err(client.post("/api/orders", headers=veg, json={"confirmation_id": p["confirmation_id"]})) == "restaurant_closed"
        assert _err(client.post("/api/orders/preview", headers=veg)) == "restaurant_closed"
    finally:
        with SessionLocal() as db:
            db.get(Restaurant, "R001").is_open = True
            db.commit()


def _place(client, h, dish="D0001"):
    client.post("/api/cart/items", headers=h, json={"dish_id": dish})
    p = client.post("/api/orders/preview", headers=h).json()
    return client.post("/api/orders", headers=h, json={"confirmation_id": p["confirmation_id"]}).json()["order_id"]


def _age(order_id, seconds):
    with SessionLocal() as db:
        o = db.get(Order, order_id)
        o.created_at = now() - timedelta(seconds=seconds)
        db.commit()
        return o.prep_minutes, o.eta_minutes


def test_lifecycle_and_tracking(client, veg):
    oid = _place(client, veg)
    assert client.get(f"/api/orders/{oid}", headers=veg).json()["status"] == "PLACED"
    prep, eta = _age(oid, 20)
    assert client.get(f"/api/orders/{oid}", headers=veg).json()["status"] == "ACCEPTED"
    _age(oid, 31)
    assert client.get(f"/api/orders/{oid}", headers=veg).json()["status"] == "PREPARING"
    _age(oid, prep * 60 + 1)
    t = client.get(f"/api/orders/{oid}", headers=veg).json()
    assert t["status"] == "OUT_FOR_DELIVERY" and t["can_cancel"] is False
    _age(oid, eta * 60 + 1)
    t = client.get(f"/api/orders/{oid}", headers=veg).json()
    assert t["status"] == "DELIVERED"
    assert [s["status"] for s in t["timeline"]] == ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]
    assert oid in {o["order_id"] for o in client.get("/api/orders", headers=veg).json()["orders"]}


def test_cancel_rules(client, veg, eval_user):
    oid = _place(client, veg)
    _, other = eval_user(diet="veg", allergens=[], city="Bengaluru")
    assert client.get(f"/api/orders/{oid}", headers=other).status_code == 404
    assert client.post(f"/api/orders/{oid}/cancel", headers=other).status_code == 404
    r = client.post(f"/api/orders/{oid}/cancel", headers=veg).json()
    assert r["status"] == "CANCELLED" and r["can_cancel"] is False
    assert _err(client.post(f"/api/orders/{oid}/cancel", headers=veg)) == "already_cancelled"
    _age(oid, 99999)
    assert client.get(f"/api/orders/{oid}", headers=veg).json()["status"] == "CANCELLED"

    oid2 = _place(client, veg)
    prep, _ = _age(oid2, 0)
    _age(oid2, prep * 60 + 1)
    assert _err(client.post(f"/api/orders/{oid2}/cancel", headers=veg)) == "too_late_to_cancel"


def test_carts_are_isolated(client, eval_user):
    _, a = eval_user(diet="veg", allergens=[], city="Bengaluru")
    _, b = eval_user(diet="veg", allergens=[], city="Bengaluru")
    client.post("/api/cart/items", headers=a, json={"dish_id": "D0001"})
    assert client.get("/api/cart", headers=b).json()["items"] == []


def test_simultaneous_place_with_same_confirmation_only_one_wins(eval_user, monkeypatch):
    """Race: request B has already passed every read check when request A places the order.
    Only the atomic UPDATE ... WHERE used_at IS NULL can stop B, and it must."""
    from app.domain import cart as cart_d, confirmations as conf_d
    from app.domain.errors import DomainError
    from app.models import User
    from app.security import decode_token

    data, _ = eval_user(diet="veg", allergens=[], city="Bengaluru")
    user_id = decode_token(data["token"])
    with SessionLocal() as db:
        cart_d.add_to_cart(db, db.get(User, user_id), "D0001")
        conf_id = conf_d.preview_order(db, db.get(User, user_id))["confirmation_id"]

    a, b = SessionLocal(), SessionLocal()
    try:
        user_b = b.get(User, user_id)
        conf_b = b.get(Confirmation, conf_id)                 # B reads: unused, unexpired
        cart_b = cart_d.get_cart(b, user_b)                    # B has read the cart before A commits
        assert conf_d.cart_hash(cart_b) == conf_b.cart_hash and conf_b.used_at is None

        placed = conf_d.place_order(a, a.get(User, user_id), conf_id)   # A wins
        assert placed["status"] == "PLACED"

        # B continues with the cart it read before A committed (what a real interleaving looks like)
        monkeypatch.setattr(conf_d, "get_cart", lambda db, user: cart_b)
        with pytest.raises(DomainError) as exc:
            conf_d.place_order(b, user_b, conf_id)
        assert exc.value.code == "confirmation_used"
    finally:
        a.close()
        b.close()
    with SessionLocal() as db:
        assert db.query(Order).filter(Order.confirmation_id == conf_id).count() == 1


def test_order_map_uses_the_pin_saved_when_ordered(client, veg):
    assert client.put("/api/profile", headers=veg, json={"lat": 12.95, "lng": 77.6}).status_code == 200
    oid = _place(client, veg)
    # moving the pin later must not move an order that was already placed
    client.put("/api/profile", headers=veg, json={"lat": 13.1, "lng": 77.7})
    m = client.get(f"/api/orders/{oid}", headers=veg).json()["map"]
    assert m["delivery"] == {"lat": 12.95, "lng": 77.6, "approximate": False}
    assert set(m["restaurant"]) == {"lat", "lng", "name"}


def test_order_map_falls_back_to_city_centre(client, eval_user):
    _, h = eval_user(diet="veg", city="Bengaluru")
    oid = _place(client, h)
    m = client.get(f"/api/orders/{oid}", headers=h).json()["map"]
    assert m["delivery"]["approximate"] is True
    assert (m["delivery"]["lat"], m["delivery"]["lng"]) == (12.9716, 77.5946)


def test_profile_rejects_impossible_coordinates(client, veg):
    assert client.put("/api/profile", headers=veg, json={"lat": 200, "lng": 77.6}).status_code == 422
    assert client.put("/api/profile", headers=veg, json={"lat": 12.9, "lng": -500}).status_code == 422


def test_later_columns_migration_is_idempotent():
    from app.db import init_db
    init_db()
    init_db()  # second run finds the columns and does nothing
