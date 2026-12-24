"""Preview -> confirmation id -> place. The id is the only key to placing an order, and it lives in the DB."""
import hashlib
from datetime import timedelta

from sqlalchemy import update
from sqlalchemy.orm import Session

from ..models import Cart, Confirmation, Order, OrderItem, User
from .cart import cart_eta, cart_view, get_cart
from .diet import check_dish
from .errors import DomainError
from .timeutil import as_utc, iso, now

CONFIRMATION_TTL = timedelta(minutes=5)
EXTRA_CONFIRMATION_THRESHOLD = 2000


def cart_hash(cart: Cart) -> str:
    parts = sorted(f"{i.dish_id}:{i.quantity}:{i.dish.price}" for i in cart.items)
    return hashlib.sha256("|".join(parts).encode()).hexdigest()


def _validate_cart(cart: Cart, user: User) -> None:
    if not cart.items:
        raise DomainError("cart_empty", "Your cart is empty.")
    r = cart.items[0].dish.restaurant
    if not r.is_open:
        raise DomainError("restaurant_closed", f"{r.name} is closed and cannot take orders.")
    for i in cart.items:
        ok, code, msg = check_dish(i.dish, user.diet, user.allergens or [])
        if not ok:
            raise DomainError(code, msg, 422, dish_id=i.dish_id)


def preview_order(db: Session, user: User) -> dict:
    cart = get_cart(db, user)
    _validate_cart(cart, user)
    view = cart_view(db, user)
    conf = Confirmation(
        user_id=user.id, cart_hash=cart_hash(cart), total=view["total"],
        eta_minutes=cart_eta(cart, user) or 0, expires_at=now() + CONFIRMATION_TTL,
    )
    db.add(conf)
    db.commit()
    r = cart.items[0].dish.restaurant
    return {
        "confirmation_id": conf.id, "expires_at": iso(conf.expires_at),
        "restaurant": {"id": r.id, "name": r.name, "city": r.city},
        "items": view["items"], "total": conf.total, "eta_minutes": conf.eta_minutes,
        "delivery_address": user.address or f"{user.city or 'your city'} (profile address)",
        "needs_extra_confirmation": conf.total > EXTRA_CONFIRMATION_THRESHOLD,
        "over_budget": bool(user.budget and conf.total > user.budget),
        "budget": user.budget,
        "next_step": "Show this summary to the user and ask them to confirm. Only after an explicit yes, call place_order "
                     "with this confirmation_id" + (" and acknowledge_over_2000=true after a second explicit yes."
                                                    if conf.total > EXTRA_CONFIRMATION_THRESHOLD else "."),
    }


def place_order(db: Session, user: User, confirmation_id: str, acknowledge_over_2000: bool = False) -> dict:
    conf = db.get(Confirmation, (confirmation_id or "").strip())
    if conf is None or conf.user_id != user.id:
        raise DomainError("invalid_confirmation", "Unknown confirmation id. Call preview_order first.", 400)
    if conf.used_at is not None:
        raise DomainError("confirmation_used", "This confirmation id was already used. Preview again.")
    if as_utc(conf.expires_at) <= now():
        raise DomainError("expired_confirmation", "This confirmation expired (5 min). Preview again.", 410)
    cart = get_cart(db, user)
    if not cart.items or cart_hash(cart) != conf.cart_hash:
        raise DomainError("cart_changed", "The cart changed since the preview. Preview again.")
    _validate_cart(cart, user)  # restaurant still open, profile still satisfied
    if conf.total > EXTRA_CONFIRMATION_THRESHOLD and not acknowledge_over_2000:
        raise DomainError("over_2000_not_acknowledged",
                          f"Total ₹{conf.total} is above ₹2,000. Ask the user a second time, then pass acknowledge_over_2000=true.")

    # Single use, race-safe: only one request can flip used_at from NULL.
    ts = now()
    claimed = db.execute(update(Confirmation).where(Confirmation.id == conf.id, Confirmation.used_at.is_(None))
                         .values(used_at=ts)).rowcount
    if claimed != 1:
        db.rollback()
        raise DomainError("confirmation_used", "This confirmation id was already used. Preview again.")

    order = Order(
        user_id=user.id, restaurant_id=cart.restaurant_id, status="PLACED", subtotal=conf.total,
        eta_minutes=conf.eta_minutes, prep_minutes=max(i.dish.prep_minutes for i in cart.items),
        delivery_address=user.address, delivery_lat=user.lat, delivery_lng=user.lng,
        confirmation_id=conf.id, created_at=ts,
        items=[OrderItem(dish_id=i.dish_id, name=i.dish.name, price=i.dish.price, quantity=i.quantity)
               for i in cart.items],
    )
    db.add(order)
    cart.items.clear()
    cart.restaurant_id = None
    db.commit()
    return {"ok": True, "order_id": order.id, "status": "PLACED", "total": order.subtotal,
            "eta_minutes": order.eta_minutes, "restaurant_id": order.restaurant_id, "placed_at": iso(ts)}
