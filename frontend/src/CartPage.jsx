import { useState } from "react";
import { QtyStepper } from "./Restaurant.jsx";
import { api, go, rupees } from "./api.js";

const RETRY_PREVIEW = new Set(["expired_confirmation", "cart_changed", "confirmation_used", "invalid_confirmation"]);

export default function CartPage({ user, cart, onCart, onOrderPlaced }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState(null);
  const [ack, setAck] = useState(false);

  const items = cart?.items || [];

  async function setQty(dishId, qty) {
    setBusy(true);
    setError("");
    try {
      onCart(await api(`/cart/items/${dishId}`, { method: "PATCH", body: { quantity: Math.max(0, qty) } }));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function clear() {
    setBusy(true);
    try {
      await api("/cart", { method: "DELETE" });
      onCart(await api("/cart"));
    } finally {
      setBusy(false);
    }
  }

  async function review() {
    setBusy(true);
    setError("");
    setAck(false);
    try {
      setPreview(await api("/orders/preview", { method: "POST" }));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function place() {
    setBusy(true);
    setError("");
    try {
      const res = await api("/orders", {
        method: "POST",
        body: { confirmation_id: preview.confirmation_id, acknowledge_over_2000: preview.needs_extra_confirmation && ack },
      });
      setPreview(null);
      onCart(await api("/cart"));
      onOrderPlaced(res.order?.order_id || res.order_id);
    } catch (e) {
      if (RETRY_PREVIEW.has(e.body?.error)) {
        // the summary went stale (5-minute expiry or the cart changed): show a fresh one
        setError(`${e.message} Here is an updated summary.`);
        try { setPreview(await api("/orders/preview", { method: "POST" })); } catch { setPreview(null); }
      } else {
        setError(e.message);
      }
    } finally {
      setBusy(false);
    }
  }

  if (!items.length) {
    return (
      <div className="page narrow">
        <h1>Your cart</h1>
        <div className="empty card">
          <p>Your cart is empty.</p>
          <div className="row">
            <button className="primary" onClick={() => go("/")}>Browse restaurants</button>
            <button className="secondary" onClick={() => go("/genie")}>Ask Genie</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="page narrow">
      <h1>Your cart</h1>
      <div className="card">
        <div className="cart-rest">
          <strong>{cart.restaurant_name}</strong>
          <button className="link" onClick={() => go(`/r/${cart.restaurant_id}`)}>Add more items</button>
        </div>
        {items.map((i) => (
          <div key={i.dish_id} className="cart-line">
            <span><span className={`dot ${i.veg_type}`} /> {i.name}</span>
            <QtyStepper qty={i.quantity} busy={busy} onChange={(n) => setQty(i.dish_id, n)} />
            <span className="amount">{rupees(i.line_total)}</span>
          </div>
        ))}
        <div className="total"><span>Total</span><strong>{rupees(cart.total)}</strong></div>
        {cart.eta_minutes != null && <p className="muted small">Arrives in about {cart.eta_minutes} min</p>}
        {user.budget && cart.total > user.budget && (
          <p className="warn small">This is above your budget of {rupees(user.budget)}.</p>
        )}
        {cart.total > 2000 && <p className="warn small">Orders above ₹2,000 need an extra confirmation.</p>}
        {error && <div className="error">{error}</div>}
        <div className="row end">
          <button className="link" onClick={clear} disabled={busy}>Clear cart</button>
          <button className="primary" onClick={review} disabled={busy}>Review order</button>
        </div>
      </div>

      {preview && (
        <div className="overlay" onClick={() => !busy && setPreview(null)}>
          <div className="card dialog" onClick={(e) => e.stopPropagation()}>
            <h3>Confirm your order</h3>
            <p className="muted small">{preview.restaurant.name}, {preview.restaurant.city}</p>
            {preview.items.map((i) => (
              <div key={i.dish_id} className="cart-line"><span>{i.quantity}× {i.name}</span><span className="amount">{rupees(i.line_total)}</span></div>
            ))}
            <div className="total"><span>Total</span><strong>{rupees(preview.total)}</strong></div>
            <p className="small">Delivery to <strong>{preview.delivery_address}</strong> in about {preview.eta_minutes} min</p>
            {!user.address && (
              <p className="small warn">
                No delivery address saved. <button className="link inline" onClick={() => go("/profile")}>Add one in your profile</button>
              </p>
            )}
            {preview.over_budget && <p className="warn small">Above your budget of {rupees(preview.budget)}.</p>}
            {preview.needs_extra_confirmation && (
              <label className="check confirm-big">
                <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
                Yes, I want to place this order of {rupees(preview.total)} (above ₹2,000)
              </label>
            )}
            {error && <div className="error">{error}</div>}
            <p className="muted small">This summary is valid for 5 minutes.</p>
            <div className="row end">
              <button className="secondary" onClick={() => setPreview(null)} disabled={busy}>Back</button>
              <button className="primary" onClick={place} disabled={busy || (preview.needs_extra_confirmation && !ack)}>
                Place order · {rupees(preview.total)}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
