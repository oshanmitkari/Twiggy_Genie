// Delivery pin on a map (Profile → Delivery). Tap the map or drag the pin; or use the device's location.
// The pin is saved with the profile (lat, lng): it sets delivery times and where the rider goes.
import { useEffect, useRef, useState } from "react";
import { Button, Icon } from "./ui/index.jsx";
import { CITY_CENTRES, baseMap, marker } from "./maps.js";

const round = (n) => Math.round(n * 1e5) / 1e5; // ~1 m

export default function LocationPicker({ lat, lng, city, onChange }) {
  const node = useRef(null);
  const map = useRef(null);
  const pin = useRef(null);
  const change = useRef(onChange);
  change.current = onChange;
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState("");
  const has = lat != null && lng != null;

  function place(ll) {
    change.current({ lat: round(ll.lat), lng: round(ll.lng) });
  }

  useEffect(() => {
    const start = has ? [lat, lng] : CITY_CENTRES[city] || CITY_CENTRES.Bengaluru;
    const m = baseMap(node.current, { center: start, zoom: has ? 16 : 12 });
    m.on("click", (e) => place(e.latlng));
    map.current = m;
    return () => { m.remove(); map.current = null; pin.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // keep the pin in step with the form (Undo, Use my location, a click)
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    if (!has) {
      pin.current?.remove();
      pin.current = null;
      return;
    }
    if (!pin.current) {
      pin.current = marker("pin", [lat, lng], { title: "Your delivery spot", draggable: true }).addTo(m);
      pin.current.on("dragend", (e) => place(e.target.getLatLng()));
    } else {
      pin.current.setLatLng([lat, lng]);
    }
  }, [lat, lng, has]);

  // a new city without a pin: move the map there
  useEffect(() => {
    if (!has && map.current && CITY_CENTRES[city]) map.current.setView(CITY_CENTRES[city], 12);
  }, [city, has]);

  function useMine() {
    if (!navigator.geolocation) return setError("This browser can't share its location. Tap the map instead.");
    setLocating(true);
    setError("");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const ll = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        place(ll);
        map.current?.setView([ll.lat, ll.lng], 16);
      },
      (e) => {
        setLocating(false);
        setError(e.code === 1 ? "Location access is blocked. Allow it in the browser, or tap the map instead."
          : "Couldn't find your location. Tap the map instead.");
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  }

  return (
    <div className="locpick">
      <div className="locpick-head">
        <span className="locpick-label" id="locpick-label">Delivery pin</span>
        <span className="field-hint">
          {has ? "Drag the pin or tap the map to move it" : "Tap the map where the rider should come, or use your location"}
        </span>
      </div>
      <div ref={node} className="locpick-map" role="region" aria-labelledby="locpick-label"
           aria-describedby="locpick-status" />
      <div className="locpick-foot">
        <span id="locpick-status" className="small secondary-text" aria-live="polite">
          {has ? <><Icon name="pin" size={14} />Pin set · {lat.toFixed(4)}, {lng.toFixed(4)}</> : "No pin yet: delivery times use the city centre"}
        </span>
        <span className="locpick-actions">
          <Button size="sm" icon="pin" loading={locating} onClick={useMine}>Use my location</Button>
          {has && <Button size="sm" variant="ghost" onClick={() => change.current({ lat: null, lng: null })}>Remove pin</Button>}
        </span>
      </div>
      {error && <p className="locpick-error small" role="alert">{error}</p>}
    </div>
  );
}
