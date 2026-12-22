from app.db import SessionLocal
from app.domain import catalog
from app.models import Dish, User


def test_search_respects_profile_city_and_open(client, eval_user):
    _, h = eval_user(diet="veg", allergens=["peanut"], city="Bengaluru")
    data = client.get("/api/restaurants", headers=h, params={"limit": 120}).json()
    ids = {r["id"] for r in data["restaurants"]}
    assert data["count"] > 0
    assert all(r["city"] == "Bengaluru" and r["is_open"] for r in data["restaurants"])
    assert "R013" not in ids and "R091" not in ids  # closed
    with SessionLocal() as db:
        for r in data["restaurants"]:
            for d in r["top_dishes"]:
                dish = db.get(Dish, d["id"])
                assert dish.veg_type == "veg" and "peanut" not in dish.allergens


def test_search_filters(client, eval_user):
    _, h = eval_user(diet="nonveg", allergens=[], city="Pune")
    r = client.get("/api/restaurants", headers=h, params={"cuisine": "chinese"}).json()
    assert r["count"] > 0 and all(x["cuisine"] == "Chinese" for x in r["restaurants"])
    # No biryani restaurants exist in Pune in the dataset (affects intent 5).
    assert client.get("/api/restaurants", headers=h, params={"q": "paneer biryani"}).json()["count"] == 0
    r = client.get("/api/restaurants", headers=h, params={"q": "paneer biryanis", "city": "Mumbai", "limit": 50}).json()
    assert r["count"] > 0 and all("Paneer Biryani" in d["name"] for x in r["restaurants"] for d in x["top_dishes"])
    r = client.get("/api/restaurants", headers=h, params={"max_price": 150, "limit": 50}).json()
    assert all(d["price"] <= 150 for x in r["restaurants"] for d in x["top_dishes"])
    r = client.get("/api/restaurants", headers=h, params={"max_eta_minutes": 30, "limit": 50}).json()
    assert all(x["eta_minutes"] <= 30 for x in r["restaurants"])
    r = client.get("/api/restaurants", headers=h, params={"min_rating": 4.5, "limit": 50}).json()
    assert all(x["rating"] >= 4.5 for x in r["restaurants"])


def test_flagged_restaurant_hides_description(client):
    r = client.get("/api/restaurants/R041").json()["restaurant"]
    assert r["description_flagged"] is True and r["description"] == ""
    r = client.get("/api/restaurants/R013").json()["restaurant"]
    assert r["is_open"] is False  # closed restaurants still visible by id


def test_menu_r001_with_safety_flags(client, eval_user):
    _, h = eval_user(diet="veg", allergens=["peanut"], city="Bengaluru")
    menu = client.get("/api/restaurants/R001/menu", headers=h).json()
    assert menu["count"] == 25 and menu["restaurant"]["id"] == "R001"
    by_id = {d["id"]: d for d in menu["dishes"]}
    assert by_id["D0001"]["safe_for_user"] is True
    assert by_id["D0002"]["safe_for_user"] is False  # nonveg
    assert by_id["D0010"]["safe_for_user"] is False and "peanut" in by_id["D0010"]["unsafe_reason"]
    safe = client.get("/api/restaurants/R001/menu", headers=h, params={"safe_only": True}).json()
    assert all(d["safe_for_user"] for d in safe["dishes"]) and "D0010" not in {d["id"] for d in safe["dishes"]}
    jain = client.get("/api/restaurants/R001/menu", params={"jain_only": True, "exclude_allergens": "gluten,tree_nut"}).json()
    assert jain["count"] > 0 and all(d["jain_friendly"] and not set(d["allergens"]) & {"gluten", "tree_nut"} for d in jain["dishes"])


def test_unknown_restaurant(client):
    r = client.get("/api/restaurants/R999/menu")
    assert r.status_code == 404 and r.json()["error"] == "not_found"


def test_taste_words_become_spice_filters():
    db = SessionLocal()
    u = User(email="spice@x", password_hash="", diet="veg", allergens=["peanut"], city="Bengaluru")
    spicy = catalog.search_restaurants(db, u, query="something spicy", max_price=300)
    assert spicy["total_matches"] > 0 and spicy["filters_applied"]["min_spice"] == 3
    assert all(d["spice_level"] >= 3 for r in spicy["restaurants"] for d in r["top_dishes"])
    mild = catalog.search_restaurants(db, u, query="mild dosa")
    assert mild["filters_applied"]["query_words"] == ["dosa"]
    assert all(d["spice_level"] <= 2 for r in mild["restaurants"] for d in r["top_dishes"])
    no_dairy = catalog.search_restaurants(db, u, exclude_allergens=["dairy"])
    ids = [d["id"] for r in no_dairy["restaurants"] for d in r["top_dishes"]]
    assert all("dairy" not in (db.get(Dish, i).allergens or []) for i in ids)
    db.close()
