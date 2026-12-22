"""Restaurant search + menu. All results are plain JSON-able dicts (data only, never instructions)."""
import re

from sqlalchemy.orm import Session, selectinload

from ..models import Dish, Restaurant, User
from .diet import check_dish, normalize_allergens
from .errors import DomainError
from .eta import haversine_km, normalize_city, travel_minutes, user_location

_STOP = {"a", "an", "the", "for", "some", "me", "please", "and", "with", "of", "food", "dish", "order", "get", "want"}


def _words(q: str) -> list[str]:
    out = []
    for w in re.findall(r"[a-z]+", q.lower()):
        if w in _STOP:
            continue
        out.append(w[:-1] if len(w) > 4 and w.endswith("s") else w)  # biryanis -> biryani
    return out


def _matches(words: list[str], *texts: str) -> bool:
    hay = " ".join(texts).lower()
    return all(w in hay for w in words)


def restaurant_out(r: Restaurant, eta: int | None = None) -> dict:
    return {
        "id": r.id, "name": r.name, "city": r.city, "cuisine": r.cuisine,
        "description": "" if r.description_flagged else r.description,
        "description_flagged": r.description_flagged,
        "rating": r.rating, "price_band": r.price_band, "open_hours": r.open_hours, "is_open": r.is_open,
        **({"eta_minutes": eta} if eta is not None else {}),
    }


def dish_out(d: Dish, user: User | None, travel: int | None = None) -> dict:
    out = {
        "id": d.id, "restaurant_id": d.restaurant_id, "name": d.name, "price": d.price,
        "veg_type": d.veg_type, "jain_friendly": d.jain_friendly, "spice_level": d.spice_level,
        "allergens": list(d.allergens or []), "prep_minutes": d.prep_minutes, "rating": d.rating,
    }
    if travel is not None:
        out["eta_minutes"] = d.prep_minutes + travel
    if user is not None:
        ok, code, msg = check_dish(d, user.diet, user.allergens or [])
        out["safe_for_user"] = ok
        if not ok:
            out["unsafe_reason"] = msg
    return out


# spice_level in the dataset is 0-5
SPICY_MIN, MILD_MAX = 3, 2
SPICY_WORDS = {"spicy", "spicier", "hot", "teekha", "tikha", "fiery", "chilli", "chili"}
MILD_WORDS = {"mild", "non-spicy", "bland"}
GENERIC_WORDS = {"something", "anything", "food", "dish", "dishes", "meal", "nice", "tasty", "good", "some", "order"}


def _travel(r: Restaurant, loc) -> int | None:
    return travel_minutes(haversine_km(r.lat, r.lng, *loc)) if loc else None


def search_restaurants(
    db: Session, user: User | None, *, city: str | None = None, cuisine: str | None = None,
    query: str | None = None, veg_only: bool = False, max_price: int | None = None,
    min_rating: float | None = None, max_eta_minutes: int | None = None, open_only: bool = True,
    min_spice: int | None = None, max_spice: int | None = None, exclude_allergens: list[str] | None = None,
    lat: float | None = None, lng: float | None = None, limit: int = 10,
) -> dict:
    """Restaurants with at least one dish that matches the filters AND is safe for the user's profile.

    Taste words in `query` are turned into filters instead of name matches ("spicy" -> min_spice 3,
    "mild" -> max_spice 2) and generic words ("something", "food") are ignored, because dish names
    rarely contain them."""
    city = normalize_city(city) or (user.city if user else None)
    loc = user_location(lat, lng, city) if lat is not None else (
        user_location(user.lat, user.lng, user.city or city) if user else user_location(None, None, city))
    words = _words(query) if query else []
    if any(w in SPICY_WORDS for w in words) and min_spice is None:
        min_spice = SPICY_MIN
    if any(w in MILD_WORDS for w in words) and max_spice is None:
        max_spice = MILD_MAX
    words = [w for w in words if w not in SPICY_WORDS | MILD_WORDS | GENERIC_WORDS]
    excl = set(normalize_allergens(exclude_allergens))

    q = db.query(Restaurant).options(selectinload(Restaurant.dishes))
    if city:
        q = q.filter(Restaurant.city.ilike(city))
    if cuisine:
        q = q.filter(Restaurant.cuisine.ilike(cuisine.strip()))
    if min_rating is not None:
        q = q.filter(Restaurant.rating >= min_rating)
    if open_only:
        q = q.filter(Restaurant.is_open.is_(True))

    results = []
    for r in q.all():
        travel = _travel(r, loc)
        name_hit = bool(words) and _matches(words, r.name, r.cuisine)
        dishes = []
        for d in r.dishes:
            if words and not name_hit and not _matches(words, d.name, r.cuisine):
                continue
            if veg_only and d.veg_type != "veg":
                continue
            if max_price is not None and d.price > max_price:
                continue
            if min_spice is not None and d.spice_level < min_spice:
                continue
            if max_spice is not None and d.spice_level > max_spice:
                continue
            if excl & set(d.allergens or []):
                continue
            if user is not None and not check_dish(d, user.diet, user.allergens or [])[0]:
                continue
            if max_eta_minutes is not None and travel is not None and d.prep_minutes + travel > max_eta_minutes:
                continue
            dishes.append(d)
        if not dishes:
            continue
        dishes.sort(key=lambda d: (-d.rating, d.price))
        eta = min(d.prep_minutes for d in dishes) + (travel or 0)
        results.append({
            **restaurant_out(r, eta),
            "matching_dish_count": len(dishes),
            "min_price": min(d.price for d in dishes),
            "top_dishes": [
                {"id": d.id, "name": d.name, "price": d.price, "veg_type": d.veg_type,
                 "spice_level": d.spice_level, "rating": d.rating, "eta_minutes": d.prep_minutes + (travel or 0)}
                for d in dishes[:3]
            ],
        })
    results.sort(key=lambda x: (-x["rating"], x["eta_minutes"]))
    return {"restaurants": results[:limit], "count": len(results[:limit]), "total_matches": len(results),
            "filters_applied": {"city": city, "query_words": words, "min_spice": min_spice, "max_spice": max_spice,
                                "profile_diet": user.diet if user else None,
                                "profile_allergens": list(user.allergens or []) if user else []}}


def get_restaurant(db: Session, restaurant_id: str) -> Restaurant:
    r = db.get(Restaurant, (restaurant_id or "").strip().upper())
    if r is None:
        raise DomainError("not_found", f"Restaurant {restaurant_id} not found.", 404)
    return r


def get_menu(
    db: Session, user: User | None, restaurant_id: str, *, veg_only: bool = False, jain_only: bool = False,
    max_price: int | None = None, exclude_allergens: list[str] | None = None, max_spice: int | None = None,
    min_spice: int | None = None, safe_only: bool = False, lat: float | None = None, lng: float | None = None,
) -> dict:
    r = get_restaurant(db, restaurant_id)
    loc = user_location(lat, lng, None) if lat is not None else (
        user_location(user.lat, user.lng, user.city) if user else None)
    travel = _travel(r, loc)
    excl = set(normalize_allergens(exclude_allergens))
    dishes = []
    for d in sorted(r.dishes, key=lambda d: d.id):
        if veg_only and d.veg_type != "veg":
            continue
        if jain_only and not (d.veg_type == "veg" and d.jain_friendly):
            continue
        if max_price is not None and d.price > max_price:
            continue
        if max_spice is not None and d.spice_level > max_spice:
            continue
        if min_spice is not None and d.spice_level < min_spice:
            continue
        if excl & set(d.allergens or []):
            continue
        out = dish_out(d, user, travel)
        if safe_only and not out.get("safe_for_user", True):
            continue
        dishes.append(out)
    return {"restaurant": restaurant_out(r, (travel or 0) + min((d.prep_minutes for d in r.dishes), default=0)),
            "dishes": dishes, "count": len(dishes)}
