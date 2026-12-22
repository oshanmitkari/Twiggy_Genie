from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..db import get_db
from ..domain import cart as cart_svc
from ..models import User
from ..security import current_user

router = APIRouter(prefix="/cart", tags=["cart"])


class AddItemIn(BaseModel):
    dish_id: str
    quantity: int = Field(1, ge=1, le=cart_svc.MAX_QTY)


class QuantityIn(BaseModel):
    quantity: int = Field(ge=0, le=cart_svc.MAX_QTY)


@router.get("")
def view(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return cart_svc.cart_view(db, user)


@router.post("/items")
def add(body: AddItemIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return cart_svc.add_to_cart(db, user, body.dish_id, body.quantity)


@router.patch("/items/{dish_id}")
def set_qty(dish_id: str, body: QuantityIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return cart_svc.set_quantity(db, user, dish_id, body.quantity)


@router.delete("/items/{dish_id}")
def remove(dish_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return cart_svc.remove_item(db, user, dish_id)


@router.delete("")
def clear(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return cart_svc.clear_cart(db, user)
