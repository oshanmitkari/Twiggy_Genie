import { useEffect, useMemo, useState } from "react";
import { ALLERGEN_LABEL, api, go, rupees } from "./api.js";

function Spice({ level }) {
  if (!level) return <span className="muted small">not spicy</span>;
  return (
    <span className="spice" title={`Spice ${level}/5`} aria-label={`Spice ${level} of 5`}>
      {[1, 2, 3, 4, 5].map((i) => <i key={i} className={i <= level ? "on" : ""} />)}
    </span>
  );
}

export function QtyStepper({ qty, onChange, busy }) {
  return (
    <div className="stepper">
      <button onClick={() => onChange(qty - 1)} disabled={busy} aria-label="Remove one">−</button>
      <span>{qty}</span>
      <button onClick={() => onChange(qty + 1)} disabled={busy} aria-label="Add one">+</button>
    </div>
  );
}

export default function Restaurant({ id, cart, onCart }) {
  const [menu, setMenu] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(null);
  const [notice, setNotice] = useState("");
  const [q, setQ] = useState("");
  const [vegOnly, setVegOnly] = useState(false);
  const [switchTo, setSwitchTo] = useState(null); // dish waiting for "start a new cart?"

  useEffect(() => {
    setMenu(null);
    api(`/restaurants/${id}/menu`).then(setMenu).catch((e) => setError(e.message));
  }, [id]);

  const qtyOf = (dishId) => cart?.items?.find((i) => i.dish_id === dishId)?.quantity || 0;

  async function add(dish, force = false) {
    setBusy(dish.id);
    setNotice("");
    try {
      if (force) await api("/cart", { method: "DELETE" });
      onCart(await api("/cart/items", { method: "POST", body: { dish_id: dish.id, quantity: 1 } }));
      setSwitchTo(null);
    } catch (e) {
      if (e.body?.error === "cart_restaurant_mismatch") setSwitchTo(dish);
      else setNotice(e.message);
    } finally {
      setBusy(null);
    }
  }

  async function setQty(dish, qty) {
    setBusy(dish.id);
    setNotice("");
    try {
      onCart(await api(`/cart/items/${dish.id}`, { method: "PATCH", body: { quantity: Math.max(0, qty) } }));
    } catch (e) {
      setNotice(e.message);
    } finally {
      setBusy(null);
    }
  }

  const { safe, unsafe } = useMemo(() => {
    const words = q.trim().toLowerCase();
    const list = (menu?.dishes || []).filter((d) =>
      (!words || d.name.toLowerCase().includes(words)) && (!vegOnly || d.veg_type === "veg"));
    const byRating = (a, b) => b.rating - a.rating || a.price - b.price;
    return {
      safe: list.filter((d) => d.safe_for_user !== false).sort(byRating),
      unsafe: list.filter((d) => d.safe_for_user === false).sort(byRating),
    };
  }, [menu, q, vegOnly]);

  if (error) return <div className="page"><div className="error">{error}</div><button className="link" onClick={() => go("/")}>← Back</button></div>;
  if (!menu) return <div className="page muted">Loading menu…</div>;
  const r = menu.restaurant;
  const cartHere = cart?.restaurant_id === r.id ? cart : null;

  return (
    <div className="page">
      <button className="link back" onClick={() => go("/")}>← All restaurants</button>
      <div className="rhead card">
        <div>
          <h1>{r.name}</h1>
          <div className="muted">{r.cuisine} · {r.city} · {r.open_hours}</div>
          {r.description && <p className="small">{r.description}</p>}
        </div>
        <div className="rhead-stats">
          <div><strong>★ {r.rating}</strong><span className="muted small">rating</span></div>
          {r.eta_minutes != null && <div><strong>{r.eta_minutes} min</strong><span className="muted small">delivery</span></div>}
          <div><strong>{"₹".repeat(r.price_band || 1)}</strong><span className="muted small">price</span></div>
        </div>
      </div>
      {!r.is_open && <div className="banner warn">This restaurant is closed right now, so it can't take orders.</div>}

      <div className="filter-row">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search this menu" />
        <label className="check"><input type="checkbox" checked={vegOnly} onChange={(e) => setVegOnly(e.target.checked)} /> Veg only</label>
      </div>
      {notice && <div className="error">{notice}</div>}

      <h3>Suits your profile <span className="muted small">({safe.length})</span></h3>
      <div className="dishes">
        {safe.map((d) => {
          const qty = qtyOf(d.id);
          return (
            <div key={d.id} className="dish card">
              <div className="dish-info">
                <div><span className={`dot ${d.veg_type}`} title={d.veg_type} /> <strong>{d.name}</strong></div>
                <div className="small">{rupees(d.price)} · ★ {d.rating} · <Spice level={d.spice_level} /></div>
                <div className="muted small">
                  {d.allergens.length ? `Contains ${d.allergens.map(ALLERGEN_LABEL).join(", ")}` : "No listed allergens"}
                  {d.jain_friendly && " · Jain friendly"} · {d.prep_minutes} min prep
                </div>
              </div>
              {!r.is_open ? <span className="muted small">Closed</span>
                : qty ? <QtyStepper qty={qty} busy={busy === d.id} onChange={(n) => setQty(d, n)} />
                : <button className="secondary" disabled={busy === d.id} onClick={() => add(d)}>Add</button>}
            </div>
          );
        })}
        {safe.length === 0 && <p className="muted">No dishes here match your profile{q || vegOnly ? " and these filters" : ""}.</p>}
      </div>

      {unsafe.length > 0 && (
        <details className="unsafe">
          <summary>Not suitable for you ({unsafe.length})</summary>
          <div className="dishes">
            {unsafe.map((d) => (
              <div key={d.id} className="dish card disabled">
                <div className="dish-info">
                  <div><span className={`dot ${d.veg_type}`} /> <strong>{d.name}</strong> <span className="small">{rupees(d.price)}</span></div>
                  <div className="small warn">{d.unsafe_reason}</div>
                </div>
              </div>
            ))}
          </div>
        </details>
      )}

      {cartHere?.items?.length > 0 && (
        <div className="cartbar">
          <span>{cartHere.item_count} item{cartHere.item_count > 1 ? "s" : ""} · <strong>{rupees(cartHere.total)}</strong></span>
          <button className="primary" onClick={() => go("/cart")}>View cart →</button>
        </div>
      )}

      {switchTo && (
        <div className="overlay" onClick={() => setSwitchTo(null)}>
          <div className="card dialog" onClick={(e) => e.stopPropagation()}>
            <h3>Start a new cart?</h3>
            <p>Your cart has items from <strong>{cart?.restaurant_name}</strong>. One order can only come from one restaurant.
              Clear it and add <strong>{switchTo.name}</strong>?</p>
            <div className="row end">
              <button className="secondary" onClick={() => setSwitchTo(null)}>Keep my cart</button>
              <button className="primary" onClick={() => add(switchTo, true)}>Start new cart</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
