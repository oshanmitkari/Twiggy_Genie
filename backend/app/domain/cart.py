"""Cart rules: one restaurant per cart, diet/allergen/open checks on every add."""
from sqlalchemy.orm import Session

from ..models import Cart, CartItem, Dish, User
from .diet import check_dish
from .errors import DomainError
from .eta import haversine_km, travel_minutes, user_location

MAX_QTY = 50


def get_cart(db: Session, user: User) -> Cart:
    cart = db.query(Cart).filter(Cart.user_id == user.id).first()
    if cart is None:
        cart = Cart(user_id=user.id)
        db.add(cart)
        db.flush()
    return cart


def cart_eta(cart: Cart, user: User) -> int | None:
    if not cart.items:
        return None
    r = cart.items[0].dish.restaurant
    loc = user_location(user.lat, user.lng, user.city)
    travel = travel_minutes(haversine_km(r.lat, r.lng, *loc)) if loc else 0
    return max(i.dish.prep_minutes for i in cart.items) + travel


def cart_view(db: Session, user: User) -> dict:
    cart = get_cart(db, user)
    items = [{
        "dish_id": i.dish_id, "name": i.dish.name, "price": i.dish.price, "quantity": i.quantity,
        "line_total": i.dish.price * i.quantity, "allergens": list(i.dish.allergens or []),
        "veg_type": i.dish.veg_type, "spice_level": i.dish.spice_level,
    } for i in cart.items]
    r = cart.items[0].dish.restaurant if cart.items else None
    return {
        "restaurant_id": r.id if r else None, "restaurant_name": r.name if r else None,
        "items": items, "item_count": sum(i["quantity"] for i in items),
        "total": sum(i["line_total"] for i in items), "eta_minutes": cart_eta(cart, user),
    }


def _validate_qty(quantity: int) -> None:
    if not isinstance(quantity, int) or quantity < 1 or quantity > MAX_QTY:
        raise DomainError("invalid_quantity", f"Quantity must be between 1 and {MAX_QTY}.", 422)


def get_dish(db: Session, dish_id: str) -> Dish:
    d = db.get(Dish, (dish_id or "").strip().upper())
    if d is None:
        raise DomainError("not_found", f"Dish {dish_id} not found.", 404)
    return d


def add_to_cart(db: Session, user: User, dish_id: str, quantity: int = 1) -> dict:
    _validate_qty(quantity)
    dish = get_dish(db, dish_id)
    if not dish.restaurant.is_open:
        raise DomainError("restaurant_closed", f"{dish.restaurant.name} is closed and cannot take orders.")
    ok, code, msg = check_dish(dish, user.diet, user.allergens or [])
    if not ok:
        raise DomainError(code, msg, 422)
    cart = get_cart(db, user)
    if cart.items and cart.restaurant_id != dish.restaurant_id:
        raise DomainError(
            "cart_restaurant_mismatch",
            f"Your cart has items from another restaurant ({cart.restaurant_id}). Clear the cart first.",
            cart_restaurant_id=cart.restaurant_id,
        )
    existing = next((i for i in cart.items if i.dish_id == dish.id), None)
    if existing:
        if existing.quantity + quantity > MAX_QTY:
            raise DomainError("invalid_quantity", f"Quantity must be between 1 and {MAX_QTY}.", 422)
        existing.quantity += quantity
    else:
        cart.items.append(CartItem(dish_id=dish.id, quantity=quantity))
    cart.restaurant_id = dish.restaurant_id
    db.commit()
    db.refresh(cart)
    return cart_view(db, user)


def set_quantity(db: Session, user: User, dish_id: str, quantity: int) -> dict:
    cart = get_cart(db, user)
    item = next((i for i in cart.items if i.dish_id == (dish_id or "").strip().upper()), None)
    if item is None:
        raise DomainError("not_in_cart", f"Dish {dish_id} is not in your cart.", 404)
    if quantity == 0:
        cart.items.remove(item)
    else:
        _validate_qty(quantity)
        item.quantity = quantity
    if not cart.items:
        cart.restaurant_id = None
    db.commit()
    db.refresh(cart)
    return cart_view(db, user)


def remove_item(db: Session, user: User, dish_id: str) -> dict:
    return set_quantity(db, user, dish_id, 0)


def clear_cart(db: Session, user: User) -> dict:
    cart = get_cart(db, user)
    cart.items.clear()
    cart.restaurant_id = None
    db.commit()
    return {"cleared": True}
