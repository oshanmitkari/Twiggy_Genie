"""Haversine distance + delivery ETA."""
import math

AVG_SPEED_KMH = 20.0

CITY_CENTRES: dict[str, tuple[float, float]] = {
    "bengaluru": (12.9716, 77.5946),
    "mumbai": (19.0760, 72.8777),
    "delhi": (28.6139, 77.2090),
    "hyderabad": (17.3850, 78.4867),
    "chennai": (13.0827, 80.2707),
    "pune": (18.5204, 73.8567),
}
_CITY_ALIASES = {"bangalore": "bengaluru", "bombay": "mumbai", "new delhi": "delhi", "madras": "chennai"}


def normalize_city(city: str | None) -> str | None:
    if not city:
        return None
    c = city.strip().lower()
    c = _CITY_ALIASES.get(c, c)
    return c.title() if c in CITY_CENTRES else city.strip()


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = math.radians(lat2 - lat1), math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def travel_minutes(distance_km: float) -> int:
    return math.ceil(distance_km / AVG_SPEED_KMH * 60)


def user_location(lat: float | None, lng: float | None, city: str | None) -> tuple[float, float] | None:
    """Profile lat/lng if set, else the city centre, else None."""
    if lat is not None and lng is not None:
        return lat, lng
    if city:
        return CITY_CENTRES.get(city.strip().lower())
    return None


def eta_minutes(prep_minutes: int, rest_lat: float, rest_lng: float, user_loc: tuple[float, float] | None) -> int:
    if user_loc is None:
        return prep_minutes
    return prep_minutes + travel_minutes(haversine_km(rest_lat, rest_lng, *user_loc))
