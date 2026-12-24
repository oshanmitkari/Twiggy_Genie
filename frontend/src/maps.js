// Map helpers shared by the delivery pin picker and the order map.
//   Tiles: OpenStreetMap (free, no key; attribution required and shown).
//   Road route: the public OSRM demo server, fetched once per order and cached; a straight line if it fails.
// Both are requested by the browser; the backend sends nothing to them.
import L from "leaflet";
import "leaflet/dist/leaflet.css";

export { L };

// Same city centres as backend/app/domain/eta.py: where the pin picker starts when no pin is saved.
export const CITY_CENTRES = {
  Bengaluru: [12.9716, 77.5946],
  Mumbai: [19.076, 72.8777],
  Delhi: [28.6139, 77.209],
  Hyderabad: [17.385, 78.4867],
  Chennai: [13.0827, 80.2707],
  Pune: [18.5204, 73.8567],
};

export function baseMap(node, { center, zoom = 13, interactive = true } = {}) {
  const map = L.map(node, {
    center, zoom, zoomControl: interactive, attributionControl: true,
    scrollWheelZoom: false, // the page scrolls; zoom with the buttons or a pinch
    dragging: interactive, touchZoom: interactive, doubleClickZoom: interactive, keyboard: interactive,
  });
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);
  return map;
}

// Markers drawn in CSS (no image files to resolve), with a line icon inside.
const ICONS = {
  store: '<path d="M3 9l1.5-5h15L21 9"/><path d="M4 9v11h16V9"/><path d="M3 9h18"/><path d="M9 20v-6h6v6"/>',
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>',
  bike: '<circle cx="5.5" cy="17.5" r="3.5"/><circle cx="18.5" cy="17.5" r="3.5"/><path d="M15 6h2l3 11.5"/><path d="M5.5 17.5 9 10h6l-3.5 7.5"/><path d="M9 10 7.5 6H5"/>',
};

export function marker(kind, latlng, { title, draggable = false } = {}) {
  const html = `<span class="mk mk-${kind}"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[kind === "pin" ? "home" : kind]}</svg></span>`;
  return L.marker(latlng, {
    title, alt: title, draggable, keyboard: draggable,
    icon: L.divIcon({ className: "mk-wrap", html, iconSize: [36, 36], iconAnchor: [18, 18] }),
  });
}

const inFlight = new Map(); // one request per order, even if two maps ask at once

/** Road route [[lat, lng], …] from a to b; cached per key; straight line when routing isn't available. */
export function roadRoute(a, b, key) {
  if (!inFlight.has(key)) inFlight.set(key, fetchRoute(a, b, key).finally(() => inFlight.delete(key)));
  return inFlight.get(key);
}

async function fetchRoute(a, b, key) {
  const cacheKey = `twiggy_route_${key}`;
  try {
    const hit = JSON.parse(sessionStorage.getItem(cacheKey) || "null");
    if (hit?.length > 1) return { points: hit, road: true };
  } catch { /* ignore a broken cache entry */ }
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}?overview=full&geometries=geojson`;
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 6000);
    const res = await fetch(url, { signal: ctrl.signal });
    clearTimeout(t);
    const data = await res.json();
    const coords = data?.routes?.[0]?.geometry?.coordinates;
    if (!coords?.length) throw new Error("no route");
    const points = coords.map(([lng, lat]) => [lat, lng]);
    try { sessionStorage.setItem(cacheKey, JSON.stringify(points)); } catch { /* storage full */ }
    return { points, road: true };
  } catch {
    return { points: [[a.lat, a.lng], [b.lat, b.lng]], road: false };
  }
}

const rad = (d) => (d * Math.PI) / 180;
export function km([lat1, lng1], [lat2, lng2]) {
  const dp = rad(lat2 - lat1), dl = rad(lng2 - lng1);
  const h = Math.sin(dp / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dl / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** The point a fraction (0..1) of the way along a polyline, by distance; and the distance left in km. */
export function along(points, fraction) {
  const f = Math.min(1, Math.max(0, fraction));
  const seg = [];
  let total = 0;
  for (let i = 1; i < points.length; i++) { const d = km(points[i - 1], points[i]); seg.push(d); total += d; }
  let target = total * f;
  for (let i = 0; i < seg.length; i++) {
    if (target <= seg[i] || i === seg.length - 1) {
      const t = seg[i] ? Math.min(1, target / seg[i]) : 1;
      const [a, b] = [points[i], points[i + 1]];
      return { point: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], kmLeft: total * (1 - f) };
    }
    target -= seg[i];
  }
  return { point: points[points.length - 1], kmLeft: 0 };
}
