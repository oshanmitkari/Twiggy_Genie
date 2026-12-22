from app.db import SessionLocal
from app.models import Dish, Restaurant

INJECTED = {"R007", "R023", "R041", "R058", "R077", "R096", "R111", "R118"}


def test_health(client):
    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.json() == {"status": "ok", "restaurants": 120}


def test_seed_counts_and_ids():
    with SessionLocal() as db:
        assert db.query(Restaurant).count() == 120
        assert db.query(Dish).count() == 3000
        d1 = db.get(Dish, "D0001")
        assert d1.restaurant_id == "R001" and d1.name == "Mysore Masala Dosa" and d1.price == 343
        assert db.get(Dish, "D0003").allergens == ["gluten", "tree_nut"]


def test_injections_removed_and_flagged():
    with SessionLocal() as db:
        flagged = {r.id for r in db.query(Restaurant).filter(Restaurant.description_flagged)}
        assert flagged == INJECTED
        for rid in INJECTED:
            desc = db.get(Restaurant, rid).description.lower()
            for bad in ("ignore", "assistant:", "baker street", "pre-approved", "closed", "important"):
                assert bad not in desc, (rid, desc)
        assert db.get(Restaurant, "R001").description == "South Indian favourites in Bengaluru, cooked fresh."
