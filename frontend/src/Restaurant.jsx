import { useEffect, useMemo, useState } from "react";
import { ALLERGEN_LABEL, api, cuisineImg, go, rupees } from "./api.js";
import { Alert, Button, Dialog, EmptyState, Icon, Skeleton, VegMark } from "./ui/index.jsx";

// The API's reason names the dish id, e.g. "Egg Fried Rice (D2276) is egg; …"; people don't need the id.
const cleanReason = (text = "") => text.replace(/\s*\(D\d+\)/g, "");

function Spice({ level }) {
  if (!level) return <span className="spice-label">Not spicy</span>;
  return (
    <span className="spice" role="img" aria-label={`Spice ${level} of 5`} title={`Spice ${level} of 5`}>
      {[1, 2, 3, 4, 5].map((i) => <i key={i} className={i <= level ? "on" : ""} />)}
    </span>
  );
}

// Also used on the cart page.
export function QtyStepper({ qty, onChange, busy, name }) {
  const last = qty <= 1;
  return (
    <div className="stepper" role="group" aria-label={name ? `Quantity of ${name}` : "Quantity"} aria-busy={busy || undefined}>
      <button onClick={() => onChange(qty - 1)} disabled={busy} aria-label={last ? "Remove from cart" : "Remove one"}>
        <Icon name={last ? "trash" : "minus"} size={16} />
      </button>
      <span aria-live="polite">{qty}</span>
      <button onClick={() => onChange(qty + 1)} disabled={busy} aria-label="Add one">
        <Icon name="plus" size={16} />
      </button>
    </div>
  );
}

function DishRow({ d, qty, closed, busy, onAdd, onQty, i = 0 }) {
  return (
    <div className="dish" style={{ "--i": Math.min(i, 14) }}>
      <div className="dish-info">
        <div className="dish-name">
          <VegMark type={d.veg_type} />
          <strong>{d.name}</strong>
        </div>
        <div className="dish-facts">
          <span className="dish-price">{rupees(d.price)}</span>
          <span className="dish-rating"><Icon name="star" size={13} />{d.rating}</span>
          <Spice level={d.spice_level} />
          <span className="dish-prep"><Icon name="clock" size={13} />{d.prep_minutes} min prep</span>
        </div>
        <div className="dish-allergens">
          {d.allergens.length ? `Contains ${d.allergens.map(ALLERGEN_LABEL).join(", ")}` : "No listed allergens"}
          {d.jain_friendly && <span className="badge ok">Jain friendly</span>}
        </div>
      </div>
      <div className="dish-action">
        {closed ? <span className="muted small">Closed</span>
          : qty ? <QtyStepper qty={qty} busy={busy} name={d.name} onChange={onQty} />
          : <Button variant="secondary" icon="plus" loading={busy} onClick={onAdd} aria-label={`Add ${d.name}`}>Add</Button>}
      </div>
    </div>
  );
}

function MenuSkeleton() {
  return (
    <div className="page menu" aria-busy="true">
      <Skeleton kind="text" width={120} />
      <div className="card" style={{ marginTop: "var(--space-4)" }}>
        <Skeleton kind="title" width="40%" /><Skeleton width="30%" /><Skeleton width="55%" />
      </div>
      <div className="menu-list card" style={{ marginTop: "var(--space-6)" }}>
        {[0, 1, 2, 3].map((i) => <div key={i} className="dish"><div style={{ flex: 1 }}><Skeleton kind="title" width="50%" /><Skeleton width="35%" /></div></div>)}
      </div>
      <p className="sr-only" role="status">Loading menu…</p>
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
  const [reload, setReload] = useState(0);

  useEffect(() => {
    setMenu(null);
    setError("");
    api(`/restaurants/${id}/menu`).then(setMenu).catch((e) => setError(e.message));
  }, [id, reload]);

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

  const back = (
    <button className="link back" onClick={() => go("/")}><Icon name="arrow-left" size={16} />All restaurants</button>
  );

  if (error) {
    return (
      <div className="page menu">
        {back}
        <Alert tone="danger" title="Couldn't load this menu"
               action={<Button size="sm" onClick={() => setReload((n) => n + 1)}>Try again</Button>}>
          {error}
        </Alert>
      </div>
    );
  }
  if (!menu) return <MenuSkeleton />;

  const r = menu.restaurant;
  const cartHere = cart?.restaurant_id === r.id ? cart : null;
  const filtering = q.trim() || vegOnly;

  return (
    <div className="page menu">
      {back}

      <header className="rhead card">
        <div className="rhead-photo" aria-hidden="true">
          <img src={cuisineImg(r.cuisine)} alt="" />
          <span className="rhead-cuisine">{r.cuisine}</span>
        </div>
        <div className="rhead-main">
          <h1>{r.name}</h1>
          <p className="rhead-meta">
            <span className={`status-dot ${r.is_open ? "ok" : "danger"}`} aria-hidden="true" />
            {r.is_open ? "Open now" : "Closed now"} · {r.open_hours} · {r.city}
          </p>
          {r.description && <p className="rhead-desc">{r.description}</p>}
        </div>
        <dl className="rhead-stats">
          <div><dt>Rating</dt><dd><span className="rating-pill"><Icon name="star" size={12} />{r.rating}</span></dd></div>
          {r.eta_minutes != null && <div><dt>Delivery</dt><dd>{r.eta_minutes} min</dd></div>}
          <div><dt>Price</dt><dd aria-label={`Price level ${r.price_band || 1} of 3`}>{"₹".repeat(r.price_band || 1)}</dd></div>
        </dl>
      </header>

      {!r.is_open && <Alert tone="warning">This restaurant is closed right now, so it can't take orders. It opens at {r.open_hours?.split("-")[0]}.</Alert>}

      <div className="menu-toolbar">
        <span className="searchbar-field menu-search">
          <Icon name="search" size={18} />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search this menu" aria-label="Search this menu" />
        </span>
        <label className={`toggle ${vegOnly ? "on" : ""}`}>
          <input type="checkbox" checked={vegOnly} onChange={(e) => setVegOnly(e.target.checked)} />
          <span className="dot" aria-hidden="true" /> Veg only
        </label>
      </div>

      {notice && <Alert tone="danger" action={<button className="plain icon-btn sm" aria-label="Dismiss" onClick={() => setNotice("")}><Icon name="x" size={16} /></button>}>{notice}</Alert>}

      <section aria-labelledby="safe-h">
        <h2 id="safe-h" className="menu-section">
          <Icon name="shield" size={18} />Suits your profile <span className="count">({safe.length})</span>
        </h2>
        {safe.length > 0 ? (
          <div className="menu-list card">
            {safe.map((d, i) => (
              <DishRow key={d.id} i={i} d={d} qty={qtyOf(d.id)} closed={!r.is_open} busy={busy === d.id}
                       onAdd={() => add(d)} onQty={(n) => setQty(d, n)} />
            ))}
          </div>
        ) : (
          <div className="card">
            <EmptyState icon="utensils" title={filtering ? "No dishes match" : "Nothing here suits your profile"}
                        actions={filtering ? <Button onClick={() => { setQ(""); setVegOnly(false); }}>Clear search</Button>
                                           : <Button variant="primary" icon="wand" onClick={() => go("/genie")}>Ask Genie</Button>}>
              {filtering ? "Try a different word, or turn off Veg only." : "Every dish on this menu conflicts with your diet or allergies."}
            </EmptyState>
          </div>
        )}
      </section>

      {unsafe.length > 0 && (
        <details className="unsafe">
          <summary>
            <span>Not suitable for you ({unsafe.length})</span>
            <span className="muted small">Hidden from Genie and can't be added to your cart</span>
            <Icon name="chevron-down" size={18} />
          </summary>
          <div className="menu-list card">
            {unsafe.map((d) => (
              <div key={d.id} className="dish disabled">
                <div className="dish-info">
                  <div className="dish-name"><VegMark type={d.veg_type} /><strong>{d.name}</strong></div>
                  <div className="dish-reason"><Icon name="alert-circle" size={14} />{cleanReason(d.unsafe_reason)}</div>
                </div>
                <span className="dish-price">{rupees(d.price)}</span>
              </div>
            ))}
          </div>
        </details>
      )}

      {cartHere?.items?.length > 0 && (
        <div className="cartbar" role="region" aria-label="Your cart">
          <span className="cartbar-summary">
            <Icon name="cart" size={18} />
            {cartHere.item_count} item{cartHere.item_count > 1 ? "s" : ""}
            <strong>{rupees(cartHere.total)}</strong>
          </span>
          <Button variant="primary" iconRight="chevron-right" onClick={() => go("/cart")}>View cart</Button>
        </div>
      )}

      <Dialog
        open={!!switchTo}
        title="Start a new cart?"
        onClose={() => setSwitchTo(null)}
        dismissible={!busy}
        actions={<>
          <Button onClick={() => setSwitchTo(null)} disabled={!!busy}>Keep my cart</Button>
          <Button variant="primary" loading={!!busy} onClick={() => add(switchTo, true)}>Start new cart</Button>
        </>}
      >
        <p className="secondary-text">
          Your cart has dishes from <strong>{cart?.restaurant_name}</strong>, and one order can only come from one restaurant.
          Starting a new cart removes them and adds <strong>{switchTo?.name}</strong>.
        </p>
      </Dialog>
    </div>
  );
}
