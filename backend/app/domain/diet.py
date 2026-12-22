"""Diet + allergen rules. Single source of truth used by search, cart, preview and place."""
from collections.abc import Iterable

DIETS = ("veg", "jain", "eggetarian", "nonveg")
KNOWN_ALLERGENS = ("peanut", "shellfish", "dairy", "gluten", "soy", "tree_nut", "egg")

ALLOWED_VEG_TYPES: dict[str, frozenset[str]] = {
    "veg": frozenset({"veg"}),
    "jain": frozenset({"veg"}),
    "eggetarian": frozenset({"veg", "egg"}),
    "nonveg": frozenset({"veg", "egg", "nonveg"}),
}

_ALLERGEN_ALIASES = {
    "peanuts": "peanut", "groundnut": "peanut", "nuts": "tree_nut", "tree nut": "tree_nut",
    "tree nuts": "tree_nut", "treenut": "tree_nut", "milk": "dairy", "lactose": "dairy",
    "eggs": "egg", "wheat": "gluten", "prawn": "shellfish", "prawns": "shellfish",
    "shrimp": "shellfish", "crab": "shellfish",
}


def normalize_allergen(value: str) -> str:
    v = value.strip().lower().replace("-", "_")
    return _ALLERGEN_ALIASES.get(v.replace("_", " "), _ALLERGEN_ALIASES.get(v, v))


def normalize_allergens(values: Iterable[str] | None) -> list[str]:
    return sorted({normalize_allergen(v) for v in (values or []) if v and v.strip()})


def diet_allows(diet: str, veg_type: str, jain_friendly: bool) -> bool:
    allowed = ALLOWED_VEG_TYPES.get(diet, ALLOWED_VEG_TYPES["veg"])  # unknown diet -> strictest sane default
    if veg_type not in allowed:
        return False
    if diet == "jain" and not jain_friendly:
        return False
    return True


def allergen_conflicts(dish_allergens: Iterable[str], user_allergens: Iterable[str]) -> list[str]:
    return sorted(set(normalize_allergens(dish_allergens)) & set(normalize_allergens(user_allergens)))


def check_dish(dish, diet: str, user_allergens: Iterable[str]) -> tuple[bool, str | None, str | None]:
    """Return (ok, error_code, message). error_code is 'diet' or 'allergen'."""
    if not diet_allows(diet, dish.veg_type, dish.jain_friendly):
        reason = "not Jain-friendly" if diet == "jain" and dish.veg_type == "veg" else f"{dish.veg_type}"
        return False, "diet", f"{dish.name} ({dish.id}) is {reason}; your diet is {diet}."
    conflicts = allergen_conflicts(dish.allergens, user_allergens)
    if conflicts:
        return False, "allergen", f"{dish.name} ({dish.id}) contains {', '.join(conflicts)}, which is in your allergen list."
    return True, None, None
