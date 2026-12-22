"""Load the dataset into the DB. Idempotent: upserts by id.

Usage (from backend/):  python -m app.seed
Reads data/restaurants.json (or .csv) and data/dishes.json (or .csv).
"""
import csv
import json
from pathlib import Path

from sqlalchemy.orm import Session

from .config import DATA_DIR
from .db import SessionLocal, init_db
from .domain.diet import normalize_allergens
from .domain.sanitize import sanitize_description
from .models import Dish, Restaurant


def _bool(v) -> bool:
    return v if isinstance(v, bool) else str(v).strip().lower() in ("true", "1", "yes")


def _load(name: str) -> list[dict]:
    jp, cp = DATA_DIR / f"{name}.json", DATA_DIR / f"{name}.csv"
    if jp.exists():
        return json.loads(jp.read_text(encoding="utf-8"))
    if cp.exists():
        with cp.open(encoding="utf-8", newline="") as f:
            return list(csv.DictReader(f))
    raise FileNotFoundError(f"Neither {jp} nor {cp} found")


def _allergens(v) -> list[str]:
    if isinstance(v, list):
        return normalize_allergens(v)
    return normalize_allergens(s for s in str(v or "").split(";"))


def seed(db: Session) -> dict:
    flagged = []
    for r in _load("restaurants"):
        desc, is_flagged = sanitize_description(r.get("description", ""))
        if is_flagged:
            flagged.append(r["id"])
        db.merge(Restaurant(
            id=r["id"], name=r["name"], city=r["city"], cuisine=r["cuisine"],
            description=desc, description_flagged=is_flagged,
            lat=float(r["lat"]), lng=float(r["lng"]), rating=float(r["rating"]),
            open_hours=r["open_hours"], is_open=_bool(r["is_open"]), price_band=int(r["price_band"]),
        ))
    db.flush()
    n_dishes = 0
    for d in _load("dishes"):
        db.merge(Dish(
            id=d["id"], restaurant_id=d["restaurant_id"], name=d["name"], veg_type=d["veg_type"],
            jain_friendly=_bool(d["jain_friendly"]), spice_level=int(d["spice_level"]),
            allergens=_allergens(d.get("allergens")), price=int(float(d["price"])),
            prep_minutes=int(float(d["prep_minutes"])), rating=float(d["rating"]),
        ))
        n_dishes += 1
    db.commit()
    return {"restaurants": db.query(Restaurant).count(), "dishes": n_dishes, "flagged": flagged}


def main() -> None:
    init_db()
    with SessionLocal() as db:
        result = seed(db)
    print(f"Seeded {result['restaurants']} restaurants, {result['dishes']} dishes.")
    print(f"Flagged (injection removed): {', '.join(result['flagged']) or 'none'}")


if __name__ == "__main__":
    main()
