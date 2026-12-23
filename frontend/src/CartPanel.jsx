import { useState } from "react";
import { OrderCard, useOrders } from "./Orders.jsx";
import { go, rupees } from "./api.js";
import { Button, Icon, VegMark } from "./ui/index.jsx";

// Side panel next to the Genie chat: live cart + latest orders.
// On phones it folds into one bar under the chat that opens on tap.
export default function CartPanel({ cart, refreshKey }) {
  const { orders, cancel, cancelDialog } = useOrders(refreshKey, 5);
  const [open, setOpen] = useState(false);
  const items = cart?.items || [];
  const count = items.reduce((n, i) => n + i.quantity, 0);
  const active = (orders || []).filter((o) => !["DELIVERED", "CANCELLED"].includes(o.status)).length;

  return (
    <aside className={`side ${open ? "open" : ""}`} aria-label="Your cart and orders">
      <button type="button" className="side-toggle plain" aria-expanded={open} aria-controls="side-body" onClick={() => setOpen(!open)}>
        <Icon name="cart" size={18} />
        <span className="side-toggle-text">
          {count ? <><strong>{count} item{count > 1 ? "s" : ""}</strong> · {rupees(cart.total)}</> : "Cart is empty"}
          {active > 0 && <span className="muted"> · {active} order{active > 1 ? "s" : ""} on the way</span>}
        </span>
        <Icon name="chevron-down" size={18} className="side-toggle-chevron" />
      </button>

      <div className="side-body" id="side-body">
        <section className="card side-card" aria-labelledby="side-cart-h">
          <div className="side-card-head">
            <h2 id="side-cart-h">Your cart</h2>
            {cart?.restaurant_name && <span className="muted small">{cart.restaurant_name}</span>}
          </div>
          {items.length === 0 ? (
            <div className="side-empty">
              <Icon name="cart" size={20} />
              <p>Dishes Genie adds for you show up here.</p>
            </div>
          ) : (
            <>
              <ul className="cart">
                {items.map((i) => (
                  <li key={i.dish_id}>
                    <span className="cart-name"><VegMark type={i.veg_type} /> {i.quantity}× {i.name}</span>
                    <span className="amount">{rupees(i.line_total)}</span>
                  </li>
                ))}
              </ul>
              <div className="total">
                <span>Total</span>
                <strong>{rupees(cart.total)}</strong>
              </div>
              {cart.eta_minutes != null && (
                <p className="side-fact"><Icon name="clock" size={14} />Arrives in about {cart.eta_minutes} min</p>
              )}
              {cart.total > 2000 && (
                <p className="side-fact warn"><Icon name="alert-triangle" size={14} />Above ₹2,000: you'll be asked to confirm twice</p>
              )}
              <p className="muted small side-hint">Ask Genie to place it, or check out yourself.</p>
              <Button size="sm" block iconRight="chevron-right" onClick={() => go("/cart")}>Check out yourself</Button>
            </>
          )}
        </section>

        <section className="card side-card" aria-labelledby="side-orders-h">
          <div className="side-card-head">
            <h2 id="side-orders-h">Recent orders</h2>
            {orders?.length > 0 && (
              <button className="link inline small" onClick={() => go("/orders")}>All orders</button>
            )}
          </div>
          {orders === null ? <p className="muted small">Loading…</p>
            : !orders.length ? <p className="muted small">No orders yet.</p>
            : orders.map((o) => <OrderCard key={o.order_id} order={o} onCancel={cancel} />)}
        </section>
      </div>
      {cancelDialog}
    </aside>
  );
}
