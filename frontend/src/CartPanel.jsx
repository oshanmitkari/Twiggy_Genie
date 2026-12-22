import { useEffect, useState } from "react";
import { api, rupees } from "./api.js";

const STEPS = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];

function OrderCard({ order, onCancel }) {
  const idx = STEPS.indexOf(order.status);
  return (
    <div className={`order ${order.status.toLowerCase()}`}>
      <div className="order-head">
        <strong>{order.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")}</strong>
        <span>{rupees(order.total)}</span>
      </div>
      {order.status === "CANCELLED" ? (
        <div className="status cancelled">Cancelled</div>
      ) : (
        <div className="progress">
          {STEPS.map((s, i) => (
            <div key={s} className={`step ${i <= idx ? "done" : ""}`} title={s}>
              <span />
              <small>{s.replaceAll("_", " ").toLowerCase()}</small>
            </div>
          ))}
        </div>
      )}
      <div className="order-foot muted small">
        #{order.order_id.slice(0, 8)} · ETA {order.eta_minutes} min
        {order.can_cancel && <button className="link" onClick={() => onCancel(order.order_id)}>Cancel</button>}
      </div>
    </div>
  );
}

export default function CartPanel({ cart, refreshKey }) {
  const [orders, setOrders] = useState([]);

  async function loadOrders() {
    try {
      setOrders((await api("/orders")).orders.slice(0, 5));
    } catch {
      /* ignore */
    }
  }

  useEffect(() => {
    loadOrders();
  }, [refreshKey]);

  useEffect(() => {
    const active = orders.some((o) => !["DELIVERED", "CANCELLED"].includes(o.status));
    if (!active) return;
    const t = setInterval(loadOrders, 5000);
    return () => clearInterval(t);
  }, [orders]);

  async function cancel(id) {
    try {
      await api(`/orders/${id}/cancel`, { method: "POST" });
    } catch (e) {
      alert(e.message);
    }
    loadOrders();
  }

  const items = cart?.items || [];
  return (
    <aside className="side">
      <section className="card">
        <h3>Your cart {cart?.restaurant_name && <span className="muted small">· {cart.restaurant_name}</span>}</h3>
        {items.length === 0 ? (
          <p className="muted">Empty. Ask Genie for something!</p>
        ) : (
          <>
            <ul className="cart">
              {items.map((i) => (
                <li key={i.dish_id}>
                  <span>
                    <span className={`dot ${i.veg_type}`} title={i.veg_type} /> {i.quantity}× {i.name}
                  </span>
                  <span>{rupees(i.line_total)}</span>
                </li>
              ))}
            </ul>
            <div className="total">
              <span>Total</span>
              <strong>{rupees(cart.total)}</strong>
            </div>
            {cart.eta_minutes != null && <p className="muted small">Arrives in about {cart.eta_minutes} min</p>}
            {cart.total > 2000 && <p className="warn small">Above ₹2,000: Genie will ask you twice.</p>}
          </>
        )}
      </section>
      <section className="card">
        <h3>Orders</h3>
        {orders.length === 0 ? <p className="muted">No orders yet.</p> : orders.map((o) => (
          <OrderCard key={o.order_id} order={o} onCancel={cancel} />
        ))}
      </section>
    </aside>
  );
}
