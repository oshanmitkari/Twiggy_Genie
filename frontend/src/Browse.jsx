import { useEffect, useState } from "react";
import { CITIES, CUISINES, api, go, rupees } from "./api.js";
import { Alert, Button, EmptyState, Icon } from "./ui/index.jsx";

const DIET_LABEL = { veg: "veg", jain: "Jain", eggetarian: "eggetarian", nonveg: "non-veg" };
const ALLERGEN = (a) => a.replace("_", " ");

const defaults = (user) => ({
  q: "", cuisine: "", veg: user.diet === "veg" || user.diet === "jain",
  max_price: "", min_rating: "", max_eta_minutes: "", open_only: true,
});

function RestaurantCard({ r }) {
  const tone = `c${Math.max(0, CUISINES.indexOf(r.cuisine)) % 8}`;
  return (
    <button className={`rcard ${r.is_open ? "" : "closed"}`} onClick={() => go(`/r/${r.id}`)}
            aria-label={`${r.name}, ${r.cuisine}, rated ${r.rating}, ${r.eta_minutes} minutes${r.is_open ? "" : ", closed now"}`}>
      <div className={`rcard-art ${tone}`}>
        <span className="rcard-eta"><Icon name="clock" size={14} />{r.eta_minutes} min</span>
        <span className="rcard-cuisine">{r.cuisine}</span>
        {!r.is_open && <span className="rcard-closed">Closed now</span>}
      </div>
      <div className="rcard-body">
        <div className="rcard-title">
          <strong>{r.name}</strong>
          <span className="rating-pill"><Icon name="star" size={12} />{r.rating}</span>
        </div>
        <div className="muted small rcard-meta">
          {r.cuisine} · from {rupees(r.min_price)}
          {!r.is_open && r.open_hours ? ` · opens ${r.open_hours.split("-")[0]}` : ""}
        </div>
        {r.top_dishes?.length > 0 && (
          <div className="small rcard-dishes">{r.top_dishes.map((d) => d.name).join(" · ")}</div>
        )}
      </div>
    </button>
  );
}

function SkeletonGrid() {
  return (
    <div className="grid" aria-hidden="true">
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className="rcard-skeleton">
          <span className="skeleton block" />
          <div className="rcard-skeleton-body">
            <span className="skeleton title" />
            <span className="skeleton text" style={{ width: "70%" }} />
            <span className="skeleton text" style={{ width: "90%" }} />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function Browse({ user }) {
  const [city, setCity] = useState(user.city || "Bengaluru");
  const [f, setF] = useState(() => defaults(user));
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [retry, setRetry] = useState(0);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));

  useEffect(() => {
    const t = setTimeout(async () => {
      const p = new URLSearchParams({ city, limit: "120", open_only: String(f.open_only) });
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
  }, [f, city, retry]);

  const base = defaults(user);
  const filtered = Object.keys(base).some((k) => k !== "q" && f[k] !== base[k]);
  const clearFilters = () => setF((x) => ({ ...base, q: x.q }));
  const list = data?.restaurants || [];
  const count = data?.total_matches ?? 0;
  const safety = [DIET_LABEL[user.diet] || user.diet, ...(user.allergens || []).map((a) => `no ${ALLERGEN(a)}`)].join(", ");

  return (
    <div className="page browse">
      <header className="browse-head">
        <h1 className="t-title">What would you like to eat?</h1>
        <p className="browse-safety">
          <Icon name="shield" size={16} />
          <span>
            Showing restaurants with dishes that suit you: <strong>{safety}</strong>{" "}
            <button className="link inline" onClick={() => go("/profile")}>Edit</button>
          </span>
        </p>
      </header>

      <div className="searchbar" role="search">
        <span className="searchbar-field">
          <Icon name="search" size={18} />
          <input value={f.q} onChange={(e) => set("q", e.target.value)} type="search"
                 placeholder="Search a dish or restaurant, e.g. paneer, dosa, biryani" aria-label="Search dishes or restaurants" />
          {f.q && (
            <button type="button" className="plain icon-btn sm searchbar-clear" aria-label="Clear search" onClick={() => set("q", "")}>
              <Icon name="x" size={16} />
            </button>
          )}
        </span>
        <span className="searchbar-city">
          <Icon name="pin" size={16} />
          <select value={city} onChange={(e) => setCity(e.target.value)} aria-label="City">
            {CITIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </span>
      </div>

      <div className="filters">
        <div className="chips chips-scroll" role="group" aria-label="Cuisine">
          <button className={`chip ${f.cuisine === "" ? "on" : ""}`} aria-pressed={f.cuisine === ""} onClick={() => set("cuisine", "")}>All</button>
          {CUISINES.map((c) => (
            <button key={c} className={`chip ${f.cuisine === c ? "on" : ""}`} aria-pressed={f.cuisine === c}
                    onClick={() => set("cuisine", f.cuisine === c ? "" : c)}>{c}</button>
          ))}
        </div>
        <div className="filter-row">
          <label className={`toggle ${f.veg ? "on" : ""}`}>
            <input type="checkbox" checked={f.veg} onChange={(e) => set("veg", e.target.checked)} />
            <span className="dot" aria-hidden="true" /> Veg only
          </label>
          <select className="sm" value={f.max_price} onChange={(e) => set("max_price", e.target.value)} aria-label="Max dish price">
            <option value="">Any price</option>
            {[150, 250, 350, 500].map((v) => <option key={v} value={v}>Dishes under ₹{v}</option>)}
          </select>
          <select className="sm" value={f.min_rating} onChange={(e) => set("min_rating", e.target.value)} aria-label="Minimum rating">
            <option value="">Any rating</option>
            {[3.5, 4, 4.5].map((v) => <option key={v} value={v}>Rated {v}+</option>)}
          </select>
          <select className="sm" value={f.max_eta_minutes} onChange={(e) => set("max_eta_minutes", e.target.value)} aria-label="Delivery time">
            <option value="">Any delivery time</option>
            {[20, 30, 45].map((v) => <option key={v} value={v}>Within {v} min</option>)}
          </select>
          <label className={`toggle ${!f.open_only ? "on" : ""}`}>
            <input type="checkbox" checked={!f.open_only} onChange={(e) => set("open_only", !e.target.checked)} />
            Show closed
          </label>
          {filtered && <button className="link sm" onClick={clearFilters}>Clear filters</button>}
        </div>
      </div>

      <div className="results-bar" aria-live="polite">
        <span className="muted small">
          {!data && !error ? "Loading restaurants…" : `${count} restaurant${count === 1 ? "" : "s"} in ${city}`}
        </span>
        {loading && data && <span className="spinner sm" aria-hidden="true" />}
      </div>

      {error && (
        <Alert tone="danger" title="Couldn't load restaurants" action={<Button size="sm" onClick={() => setRetry((n) => n + 1)}>Try again</Button>}>
          {error}
        </Alert>
      )}

      {!data && !error ? (
        <SkeletonGrid />
      ) : (
        <div className={`grid ${loading ? "is-updating" : ""}`} aria-busy={loading || undefined}>
          {list.map((r) => <RestaurantCard key={r.id} r={r} />)}
        </div>
      )}

      {!loading && data && list.length === 0 && (
        <div className="card">
          <EmptyState
            icon="search"
            title={`Nothing matches in ${city}`}
            actions={<>
              {filtered && <Button onClick={clearFilters}>Clear filters</Button>}
              <Button variant="primary" icon="wand" onClick={() => go("/genie")}>Ask Genie</Button>
            </>}
          >
            Try another cuisine or city, loosen a filter, or describe what you want to Genie.
          </EmptyState>
        </div>
      )}
    </div>
  );
}
