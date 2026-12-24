import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { CITIES, CUISINES, api, cuisineImg, go, rupees } from "./api.js";
import { Alert, Button, EmptyState, Icon } from "./ui/index.jsx";
import { canListen, useSpeechInput } from "./voice.js";

const DIET_LABEL = { veg: "veg", jain: "Jain", eggetarian: "eggetarian", nonveg: "non-veg" };
const ALLERGEN = (a) => a.replace("_", " ");

const defaults = (user) => ({
  q: "", cuisine: "", veg: user.diet === "veg" || user.diet === "jain",
  max_price: "", min_rating: "", max_eta_minutes: "", open_only: true,
});

function RestaurantCard({ r, i }) {
  return (
    <motion.div className="rcard-wrap" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35, delay: Math.min(i, 11) * 0.04, ease: [0.22, 1, 0.36, 1] }}>
    <button className={`rcard ${r.is_open ? "" : "closed"}`} onClick={() => go(`/r/${r.id}`)}>
      <div className="rcard-photo">
        <img src={cuisineImg(r.cuisine)} alt="" loading="lazy" />
        <span className="rcard-eta"><Icon name="clock" size={14} />{r.eta_minutes} min</span>
        <span className="rating-pill rcard-rating"><Icon name="star" size={12} /><span className="sr-only">rated </span>{r.rating}</span>
        {!r.is_open && <span className="rcard-closed">Closed now</span>}
      </div>
      <div className="rcard-body">
        <strong className="rcard-name">{r.name}</strong>
        <div className="muted small rcard-meta">
          {r.cuisine} · from {rupees(r.min_price)}
          {!r.is_open && r.open_hours ? ` · opens ${r.open_hours.split("-")[0]}` : ""}
        </div>
        {r.top_dishes?.length > 0 && (
          <div className="small rcard-dishes">{r.top_dishes.map((d) => d.name).join(" · ")}</div>
        )}
      </div>
    </button>
    </motion.div>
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
  const voice = useSpeechInput({ onFinal: (text) => set("q", text.replace(/[.?!]+$/, "")) });

  return (
    <div className="page browse">
      <section className="browse-hero">
        <div className="browse-hero-text">
          <h1 className="browse-title">Delicious food, <em>just a voice away</em></h1>
          <p className="browse-lead">Tell Genie what you're craving, or explore top restaurants in {city}</p>
          <div className="searchbar" role="search">
            <span className="searchbar-field">
              <Icon name="search" size={18} />
              <input value={voice.listening ? voice.transcript : f.q} onChange={(e) => set("q", e.target.value)} type="search"
                     placeholder={voice.listening ? "Listening…" : "Search dishes or restaurants"}
                     aria-label="Search dishes or restaurants" />
              {f.q && !voice.listening && (
                <button type="button" className="plain icon-btn sm searchbar-clear" aria-label="Clear search" onClick={() => set("q", "")}>
                  <Icon name="x" size={16} />
                </button>
              )}
              {canListen && (
                <button type="button" className={`searchbar-mic ${voice.listening ? "on" : ""}`}
                        aria-label={voice.listening ? "Stop voice search" : "Search by voice"} aria-pressed={voice.listening}
                        onClick={voice.listening ? voice.stop : voice.start}>
                  <Icon name={voice.listening ? "stop" : "mic"} size={18} />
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
          {voice.error && <p className="field-error browse-voice-error" role="alert">{voice.error}</p>}
          <p className="browse-safety">
            <Icon name="shield" size={16} />
            <span>
              Showing restaurants with dishes that suit you: <strong>{safety}</strong>{" "}
              <button className="link inline" onClick={() => go("/profile")}>Edit</button>
            </span>
          </p>
        </div>
        <button type="button" className="browse-genie plain" onClick={() => go("/genie")}>
          <span className="genie-bubble">Hello! What are you craving today?</span>
          <span className="sr-only">Ask Genie</span>
          <img className="genie-img" src="/img/genie.webp" alt="" width="360" height="303" />
        </button>
      </section>

      <div className="filters">
        <div className="chips chips-scroll" role="group" aria-label="Cuisine">
          <button className={`chip cuisine-chip ${f.cuisine === "" ? "on" : ""}`} aria-pressed={f.cuisine === ""} onClick={() => set("cuisine", "")}>
            <span className="cuisine-thumb all" aria-hidden="true"><Icon name="utensils" size={22} /></span>All
          </button>
          {CUISINES.map((c) => (
            <button key={c} className={`chip cuisine-chip ${f.cuisine === c ? "on" : ""}`} aria-pressed={f.cuisine === c}
                    onClick={() => set("cuisine", f.cuisine === c ? "" : c)}>
              <img className="cuisine-thumb" src={cuisineImg(c)} alt="" loading="lazy" />{c}
            </button>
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
        <h2 className="results-title">{f.cuisine || "Top restaurants"}</h2>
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
          {list.map((r, i) => <RestaurantCard key={r.id} r={r} i={i} />)}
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
