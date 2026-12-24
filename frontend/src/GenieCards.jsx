// Cards under a Genie reply: the dishes it recommended (with Add), and the order summary it is asking about.
// Everything shown comes from the tool results of that reply; nothing is made up here.
import { useState } from "react";
import { motion } from "motion/react";
import { api, cuisineImg, go, rupees } from "./api.js";
import { Button, Icon, VegMark } from "./ui/index.jsx";

const lower = (s = "") => s.toLowerCase();

/**
 * The dishes to show for one reply: dishes from get_menu results (only those safe for the user)
 * that the reply names. If it names none, nothing is shown, so cards never contradict the text.
 */
export function pickDishes(steps = [], text = "", cartIds = new Set()) {
  const t = lower(text);
  const byName = new Map(); // one card per dish name: menus can list the same name twice
  const score = (d) => (cartIds.has(d.id) ? 4 : 0) + (t.includes(lower(d.id)) ? 2 : 0) + (t.includes(`₹${d.price}`) ? 1 : 0);
  for (const s of steps) {
    if (s.name !== "get_menu" || !s.result || s.result.ok === false || !s.result.dishes) continue;
    const r = s.result.restaurant || {};
    for (const d of s.result.dishes) {
      if (d.safe_for_user === false) continue;
      const key = lower(d.name);
      if (!t.includes(key) && !t.includes(lower(d.id))) continue;
      const prev = byName.get(key);
      if (!prev || score(d) > score(prev)) byName.set(key, { ...d, restaurant: r });
    }
  }
  // "Hakka Noodles" also matches inside "Veg Hakka Noodles": keep only the longer name
  const names = [...byName.keys()];
  for (const k of names) if (names.some((n) => n !== k && n.includes(k))) byName.delete(k);
  // in the order the reply mentions them
  return [...byName.values()].sort((a, b) => t.indexOf(lower(a.name)) - t.indexOf(lower(b.name))).slice(0, 4);
}

function DishCard({ d, i, inCart, onCart }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [switchTo, setSwitchTo] = useState(false);

  async function add(force = false) {
    setBusy(true);
    setError("");
    try {
      if (force) await api("/cart", { method: "DELETE" });
      onCart(await api("/cart/items", { method: "POST", body: { dish_id: d.id, quantity: 1 } }));
      setSwitchTo(false);
    } catch (e) {
      if (e.body?.error === "cart_restaurant_mismatch") setSwitchTo(true);
      else setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <motion.article className="gcard" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.3, delay: i * 0.06, ease: [0.22, 1, 0.36, 1] }}>
      <div className="gcard-photo">
        <img src={cuisineImg(d.restaurant.cuisine)} alt="" loading="lazy" />
        <span className="rating-pill"><Icon name="star" size={11} /><span className="sr-only">rated </span>{d.rating}</span>
      </div>
      <div className="gcard-body">
        <h3 className="gcard-name"><VegMark type={d.veg_type} />{d.name}</h3>
        <button type="button" className="link gcard-rest" onClick={() => go(`/r/${d.restaurant.id}`)}>
          {d.restaurant.name}
        </button>
        <div className="gcard-foot">
          <span className="gcard-price">{rupees(d.price)}</span>
          {d.eta_minutes != null && <span className="gcard-eta"><Icon name="clock" size={12} />{d.eta_minutes} min</span>}
          {inCart ? (
            <span className="gcard-added"><Icon name="check" size={14} />In cart</span>
          ) : (
            <Button size="sm" variant="primary" icon="plus" loading={busy} onClick={() => add()}
                    aria-label={`Add ${d.name} to cart`}>Add</Button>
          )}
        </div>
        {switchTo && (
          <div className="gcard-switch" role="alert">
            <span>Your cart has dishes from another restaurant.</span>
            <Button size="sm" onClick={() => add(true)} loading={busy}>Start a new cart</Button>
          </div>
        )}
        {error && <p className="gcard-error" role="alert">{error}</p>}
      </div>
    </motion.article>
  );
}

export function DishCards({ dishes, cart, onCart }) {
  if (!dishes.length) return null;
  const inCart = new Set((cart?.items || []).map((x) => x.dish_id));
  return (
    <div className="gcards" role="group" aria-label="Recommended dishes">
      {dishes.map((d, i) => <DishCard key={d.id} d={d} i={i} inCart={inCart.has(d.id)} onCart={onCart} />)}
    </div>
  );
}

/** The latest preview_order result of a reply, shown as a summary card while Genie waits for a yes. */
export function lastPreview(steps = []) {
  const p = [...steps].reverse().find((s) => s.name === "preview_order" && s.result && s.result.ok !== false);
  return p?.result?.confirmation_id ? p.result : null;
}

export function OrderSummary({ p }) {
  return (
    <motion.section className="osum" aria-label="Order summary" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.3 }}>
      <header className="osum-head">
        <Icon name="receipt" size={16} />
        <span><strong>{p.restaurant?.name}</strong> · arrives in about {p.eta_minutes} min</span>
      </header>
      <ul className="osum-items">
        {p.items.map((it) => (
          <li key={it.dish_id}>
            <VegMark type={it.veg_type} />
            <span className="osum-name">{it.quantity} × {it.name}</span>
            <span className="osum-price">{rupees(it.line_total)}</span>
          </li>
        ))}
      </ul>
      <div className="osum-total"><span>Total</span><strong>{rupees(p.total)}</strong></div>
      <p className="osum-addr"><Icon name="pin" size={13} />{p.delivery_address}</p>
      {p.needs_extra_confirmation && (
        <p className="osum-warn"><Icon name="alert-triangle" size={13} />Over ₹2,000: Genie will ask you twice before placing it</p>
      )}
      {p.over_budget && (
        <p className="osum-warn"><Icon name="alert-triangle" size={13} />Over your usual budget of {rupees(p.budget)}</p>
      )}
    </motion.section>
  );
}
