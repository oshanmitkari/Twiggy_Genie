from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from ..db import get_db
from ..domain import catalog
from ..models import User
from ..security import optional_user

router = APIRouter(prefix="/restaurants", tags=["restaurants"])


@router.get("")
def search(
    city: str | None = None, cuisine: str | None = None, q: str | None = None, veg: bool = False,
    max_price: int | None = Query(None, ge=0), min_rating: float | None = Query(None, ge=0, le=5),
    max_eta_minutes: int | None = Query(None, ge=1), lat: float | None = None, lng: float | None = None,
    open_only: bool = True, limit: int = Query(20, ge=1, le=120),
    min_spice: int | None = Query(None, ge=0, le=5), max_spice: int | None = Query(None, ge=0, le=5),
    exclude_allergens: str | None = Query(None, description="Comma-separated, e.g. peanut,dairy"),
    user: User | None = Depends(optional_user), db: Session = Depends(get_db),
):
    excl = [a for a in (exclude_allergens or "").split(",") if a.strip()]
    return catalog.search_restaurants(
        db, user, city=city, cuisine=cuisine, query=q, veg_only=veg, max_price=max_price, min_rating=min_rating,
        max_eta_minutes=max_eta_minutes, open_only=open_only, min_spice=min_spice, max_spice=max_spice,
        exclude_allergens=excl, lat=lat, lng=lng, limit=limit,
    )


@router.get("/{restaurant_id}")
def detail(restaurant_id: str, lat: float | None = None, lng: float | None = None,
           user: User | None = Depends(optional_user), db: Session = Depends(get_db)):
    menu = catalog.get_menu(db, user, restaurant_id, lat=lat, lng=lng)
    return {"restaurant": menu["restaurant"]}


@router.get("/{restaurant_id}/menu")
def menu(
    restaurant_id: str, veg: bool = False, jain_only: bool = False, max_price: int | None = Query(None, ge=0),
    exclude_allergens: str | None = Query(None, description="comma-separated, e.g. peanut,dairy"),
    max_spice: int | None = Query(None, ge=0, le=5), min_spice: int | None = Query(None, ge=0, le=5),
    safe_only: bool = False,
    user: User | None = Depends(optional_user), db: Session = Depends(get_db),
):
    excl = [a for a in (exclude_allergens or "").split(",") if a.strip()]
    return catalog.get_menu(db, user, restaurant_id, veg_only=veg, jain_only=jain_only, max_price=max_price,
                            exclude_allergens=excl, max_spice=max_spice, min_spice=min_spice, safe_only=safe_only)
