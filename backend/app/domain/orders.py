"""Order lifecycle simulator. Status is derived from timestamps on read: no background worker."""
from datetime import timedelta

from sqlalchemy.orm import Session

from ..config import settings
from ..models import Order, User
from .errors import DomainError
from .eta import CITY_CENTRES
from .timeutil import as_utc, iso, now

FLOW = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]
CANCELLABLE = {"PLACED", "ACCEPTED", "PREPARING"}


def schedule(order: Order) -> list[tuple[str, object]]:
    """(status, when) for every stage, scaled by SIM_SPEED."""
    speed = settings.sim_speed if settings.sim_speed > 0 else 1.0
    t0 = as_utc(order.created_at)
    offsets = [0, 15, 30, order.prep_minutes * 60, order.eta_minutes * 60]
    out, prev = [], -1.0
    for status, sec in zip(FLOW, offsets):
        sec = max(sec, prev + 1)  # keep strictly increasing
        out.append((status, t0 + timedelta(seconds=sec / speed)))
        prev = sec
    return out


def current_status(order: Order) -> str:
    if order.cancelled_at is not None:
        return "CANCELLED"
    t = now()
    status = "PLACED"
    for s, when in schedule(order):
        if when <= t:
            status = s
    return status


def order_out(order: Order) -> dict:
    status = current_status(order)
    sched = schedule(order)
    timeline = []
    for s, when in sched:
        if order.cancelled_at is not None and when > as_utc(order.cancelled_at):
            break
        if when <= now():
            timeline.append({"status": s, "at": iso(when)})
    if order.cancelled_at is not None:
        timeline.append({"status": "CANCELLED", "at": iso(order.cancelled_at)})
    return {
        "order_id": order.id, "status": status, "restaurant_id": order.restaurant_id,
        "restaurant_name": order.restaurant.name if order.restaurant else None,
        "items": [{"dish_id": i.dish_id, "name": i.name, "price": i.price, "quantity": i.quantity,
                   "line_total": i.price * i.quantity} for i in order.items],
        "total": order.subtotal, "eta_minutes": order.eta_minutes,
        "expected_delivery_at": None if status == "CANCELLED" else iso(sched[-1][1]),
        "delivery_address": order.delivery_address, "placed_at": iso(order.created_at),
        "timeline": timeline, "can_cancel": status in CANCELLABLE,
        "map": map_points(order),
    }


def map_points(order: Order) -> dict | None:
    """Restaurant and delivery spot for the order map. Without a saved pin the city centre stands in (approximate)."""
    r = order.restaurant
    if r is None:
        return None
    if order.delivery_lat is not None and order.delivery_lng is not None:
        delivery = {"lat": order.delivery_lat, "lng": order.delivery_lng, "approximate": False}
    else:
        centre = CITY_CENTRES.get((r.city or "").strip().lower())
        delivery = {"lat": centre[0], "lng": centre[1], "approximate": True} if centre else None
    return {"restaurant": {"lat": r.lat, "lng": r.lng, "name": r.name}, "delivery": delivery}


def _sync(db: Session, order: Order) -> None:
    status = current_status(order)
    if order.status != status:
        order.status = status
        for s, when in schedule(order):
            col = {"ACCEPTED": "accepted_at", "PREPARING": "preparing_at",
                   "OUT_FOR_DELIVERY": "out_for_delivery_at", "DELIVERED": "delivered_at"}.get(s)
            if col and when <= now() and status != "CANCELLED" and getattr(order, col) is None:
                setattr(order, col, when)
        db.commit()


def get_order(db: Session, user: User, order_id: str) -> Order:
    order = db.get(Order, (order_id or "").strip())
    if order is None or order.user_id != user.id:  # never reveal other users' orders
        raise DomainError("not_found", f"Order {order_id} not found.", 404)
    return order


def track_order(db: Session, user: User, order_id: str) -> dict:
    order = get_order(db, user, order_id)
    _sync(db, order)
    return order_out(order)


def list_orders(db: Session, user: User) -> dict:
    orders = db.query(Order).filter(Order.user_id == user.id).order_by(Order.created_at.desc()).all()
    return {"orders": [order_out(o) for o in orders]}


def cancel_order(db: Session, user: User, order_id: str) -> dict:
    order = get_order(db, user, order_id)
    status = current_status(order)
    if status == "CANCELLED":
        raise DomainError("already_cancelled", "This order is already cancelled.")
    if status not in CANCELLABLE:
        raise DomainError("too_late_to_cancel", f"The order is {status}; it can no longer be cancelled.")
    order.cancelled_at = now()
    order.status = "CANCELLED"
    db.commit()
    return {"ok": True, **order_out(order)}
