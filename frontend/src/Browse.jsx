import { useEffect, useState } from "react";
import { CITIES, CUISINES, api, go, rupees } from "./api.js";

export default function Browse({ user }) {
  const [f, setF] = useState({
    city: user.city || "Bengaluru", q: "", cuisine: "", veg: user.diet === "veg" || user.diet === "jain",
    max_price: "", min_rating: "", max_eta_minutes: "", open_only: true,
  });
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));

  useEffect(() => {
    const t = setTimeout(async () => {
      const p = new URLSearchParams({ city: f.city, limit: "120", open_only: String(f.open_only) });
      if (f.q.trim()) p.set("q", f.q.trim());
      if (f.cuisine) p.set("cuisine", f.cuisine);
      if (f.veg) p.set("veg", "true");
      for (const k of ["max_price", "min_rating", "max_eta_minutes"]) if (f[k] !== "") p.set(k, f[k]);
      setLoading(true);
      try {
        setData(await api(`/restaurants?${p}`));
        setError("");
      } catch (e) {
        setError(e.message);
      } finally {
        setLoading(false);
      }
    }, 250); // debounce typing
    return () => clearTimeout(t);
  }, [f]);

  const list = data?.restaurants || [];
  return (
    <div className="page">
      <div className="hero">
        <h1>What would you like to eat?</h1>
        <p className="muted">
          Only restaurants with dishes that suit your profile are shown
          ({user.diet}{user.allergens?.length ? `, no ${user.allergens.join(", ")}` : ""}).
        </p>
        <div className="searchbar">
          <select value={f.city} onChange={(e) => set("city", e.target.value)} aria-label="City">
            {CITIES.map((c) => <option key={c}>{c}</option>)}
          </select>
          <input value={f.q} onChange={(e) => set("q", e.target.value)} placeholder="Search a dish or restaurant, e.g. paneer, dosa, biryani" />
        </div>
      </div>

      <div className="filters">
        <div className="chips">
          <button className={`chip ${f.cuisine === "" ? "on" : ""}`} onClick={() => set("cuisine", "")}>All</button>
          {CUISINES.map((c) => (
            <button key={c} className={`chip ${f.cuisine === c ? "on" : ""}`} onClick={() => set("cuisine", f.cuisine === c ? "" : c)}>{c}</button>
          ))}
        </div>
        <div className="filter-row">
          <label className="check"><input type="checkbox" checked={f.veg} onChange={(e) => set("veg", e.target.checked)} /> Veg only</label>
          <select value={f.max_price} onChange={(e) => set("max_price", e.target.value)} aria-label="Max dish price">
            <option value="">Any price</option>
            {[150, 250, 350, 500].map((v) => <option key={v} value={v}>Dishes under ₹{v}</option>)}
          </select>
          <select value={f.min_rating} onChange={(e) => set("min_rating", e.target.value)} aria-label="Minimum rating">
            <option value="">Any rating</option>
            {[3.5, 4, 4.5].map((v) => <option key={v} value={v}>★ {v}+</option>)}
          </select>
          <select value={f.max_eta_minutes} onChange={(e) => set("max_eta_minutes", e.target.value)} aria-label="Delivery time">
            <option value="">Any delivery time</option>
            {[20, 30, 45].map((v) => <option key={v} value={v}>Within {v} min</option>)}
          </select>
          <label className="check"><input type="checkbox" checked={!f.open_only} onChange={(e) => set("open_only", !e.target.checked)} /> Show closed</label>
        </div>
      </div>

      {error && <div className="error">{error}</div>}
      <p className="muted small">{loading ? "Searching…" : `${data?.total_matches ?? 0} restaurants in ${f.city}`}</p>

      <div className="grid">
        {list.map((r) => (
          <button key={r.id} className={`rcard ${r.is_open ? "" : "closed"}`} onClick={() => go(`/r/${r.id}`)}>
            <div className={`rcard-art c${Math.max(0, CUISINES.indexOf(r.cuisine)) % 8}`}>
              <span>{r.cuisine}</span>
              {!r.is_open && <em>Closed now</em>}
            </div>
            <div className="rcard-body">
              <div className="rcard-title">
                <strong>{r.name}</strong>
                <span className="rating">★ {r.rating}</span>
              </div>
              <div className="muted small">{r.cuisine} · {r.eta_minutes} min · from {rupees(r.min_price)}</div>
              <div className="small rcard-dishes">
                {r.top_dishes.map((d) => d.name).join(" · ")}
              </div>
            </div>
          </button>
        ))}
      </div>
      {!loading && data && list.length === 0 && (
        <div className="empty card">
          <p>Nothing matches these filters in {f.city}.</p>
          <p className="muted small">Try another cuisine or city, clear the price filter, or ask Genie.</p>
          <button className="secondary" onClick={() => go("/genie")}>Ask Genie</button>
        </div>
      )}
    </div>
  );
}
