// Live delivery map on an order: restaurant, your spot, the road route and the rider.
// The rider is simulated like the order statuses: it waits at the restaurant until "On the way", then moves along
// the route in step with the time left until the expected delivery, and stops at your door when delivered.
import { useEffect, useRef, useState } from "react";
import { Icon } from "./ui/index.jsx";
import { along, baseMap, marker, roadRoute, L } from "./maps.js";

function progress(order, now) {
  if (order.status === "DELIVERED") return 1;
  const out = order.timeline?.find((t) => t.status === "OUT_FOR_DELIVERY")?.at;
  if (!out || order.status !== "OUT_FOR_DELIVERY") return 0;
  const start = new Date(out).getTime(), end = new Date(order.expected_delivery_at).getTime();
  return end > start ? (now - start) / (end - start) : 1;
}

export default function DeliveryMap({ order }) {
  const node = useRef(null);
  const map = useRef(null);
  const rider = useRef(null);
  const [route, setRoute] = useState(null);
  const [now, setNow] = useState(Date.now());
  const { restaurant: rest, delivery: home } = order.map || {};
  const moving = order.status === "OUT_FOR_DELIVERY";

  // the map, both ends and the route
  useEffect(() => {
    if (!rest || !home) return undefined;
    const m = baseMap(node.current, { center: [rest.lat, rest.lng], zoom: 13 });
    map.current = m;
    marker("store", [rest.lat, rest.lng], { title: rest.name }).addTo(m);
    marker("home", [home.lat, home.lng], { title: home.approximate ? "Your city centre (no pin saved)" : "Your delivery spot" }).addTo(m);
    m.fitBounds(L.latLngBounds([rest.lat, rest.lng], [home.lat, home.lng]), { padding: [36, 36] });
    let live = true;
    roadRoute(rest, home, order.order_id).then((r) => {
      if (!live || !map.current) return;
      setRoute(r);
      L.polyline(r.points, { color: "#c2410c", weight: 5, opacity: 0.85, dashArray: r.road ? null : "6 8" }).addTo(m);
      m.fitBounds(L.latLngBounds(r.points), { padding: [36, 36] });
    });
    return () => { live = false; m.remove(); map.current = null; rider.current = null; };
  }, [order.order_id]); // eslint-disable-line react-hooks/exhaustive-deps

  // tick while the rider is moving
  useEffect(() => {
    if (!moving) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [moving]);

  const f = progress(order, now);
  const pos = route ? along(route.points, f) : null;

  useEffect(() => {
    if (!pos || !map.current) return;
    if (!rider.current) rider.current = marker("bike", pos.point, { title: "Rider" }).addTo(map.current);
    else rider.current.setLatLng(pos.point);
  }, [pos?.point[0], pos?.point[1]]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!rest || !home) return null;
  const minsLeft = Math.max(0, Math.ceil((new Date(order.expected_delivery_at).getTime() - now) / 60000));
  const status = order.status === "DELIVERED" ? "Delivered to your door"
    : moving ? `Rider on the way · ${pos ? `${pos.kmLeft.toFixed(1)} km` : "…"} · about ${minsLeft} min`
    : "The rider will leave the restaurant once your food is ready";

  return (
    <div className="dmap">
      <div ref={node} className="dmap-map" role="region"
           aria-label={`Delivery map from ${rest.name} to ${home.approximate ? "your city centre" : "your delivery spot"}`} />
      <p className="dmap-status" aria-live="off">
        <Icon name="bike" size={16} />
        <span>{status}</span>
      </p>
      {(home.approximate || (route && !route.road)) && (
        <p className="dmap-note small muted">
          {home.approximate && <>No delivery pin saved, so the map uses your city centre. Set a pin in your profile. </>}
          {route && !route.road && <>Road route unavailable right now; showing a straight line.</>}
        </p>
      )}
    </div>
  );
}
