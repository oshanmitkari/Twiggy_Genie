from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..db import get_db
from ..domain import confirmations, orders
from ..models import User
from ..security import current_user

router = APIRouter(prefix="/orders", tags=["orders"])


class PlaceIn(BaseModel):
    confirmation_id: str
    acknowledge_over_2000: bool = False


@router.post("/preview")
def preview(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return confirmations.preview_order(db, user)


@router.post("", status_code=201)
def place(body: PlaceIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    placed = confirmations.place_order(db, user, body.confirmation_id, body.acknowledge_over_2000)
    return {**placed, "order": orders.track_order(db, user, placed["order_id"])}


@router.get("")
def list_(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return orders.list_orders(db, user)


@router.get("/{order_id}")
def track(order_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return orders.track_order(db, user, order_id)


@router.post("/{order_id}/cancel")
def cancel(order_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return orders.cancel_order(db, user, order_id)
