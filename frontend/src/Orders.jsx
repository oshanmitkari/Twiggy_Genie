import { useEffect, useState } from "react";
import { api, go, rupees } from "./api.js";

const STEPS = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
const LABEL = { PLACED: "Placed", ACCEPTED: "Accepted", PREPARING: "Preparing", OUT_FOR_DELIVERY: "On the way", DELIVERED: "Delivered", CANCELLED: "Cancelled" };
const time = (iso) => (iso ? new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "");

export function OrderCard({ order, onCancel, detailed = false, highlight = false }) {
  const idx = STEPS.indexOf(order.status);
  return (
    <div className={`order ${order.status.toLowerCase()} ${highlight ? "highlight" : ""}`}>
      <div className="order-head">
        <div>
          {order.restaurant_name && <div className="small muted">{order.restaurant_name}</div>}
          <strong>{order.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")}</strong>
        </div>
        <span>{rupees(order.total)}</span>
      </div>
      {order.status === "CANCELLED" ? (
        <div className="status cancelled">Cancelled</div>
      ) : (
        <div className="progress">
          {STEPS.map((s, i) => (
            <div key={s} className={`step ${i <= idx ? "done" : ""}`} title={s}>
              <span />
              <small>{LABEL[s]}</small>
            </div>
          ))}
        </div>
      )}
      {detailed && (
        <div className="small muted order-detail">
          Placed {new Date(order.placed_at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}
          {order.delivery_address && <> · to {order.delivery_address}</>}
          {order.status !== "DELIVERED" && order.status !== "CANCELLED" && order.expected_delivery_at &&
            <> · expected by {time(order.expected_delivery_at)}</>}
        </div>
      )}
      <div className="order-foot muted small">
        <span>#{order.order_id.slice(0, 8)} · {LABEL[order.status]}{order.status !== "CANCELLED" ? ` · ETA ${order.eta_minutes} min` : ""}</span>
        {order.can_cancel && onCancel && <button className="link" onClick={() => onCancel(order.order_id)}>Cancel</button>}
      </div>
    </div>
  );
}

// Loads the user's orders and keeps them fresh while any order is still moving.
export function useOrders(refreshKey, limit) {
  const [orders, setOrders] = useState(null);

  async function load() {
    try {
      const all = (await api("/orders")).orders;
      setOrders(limit ? all.slice(0, limit) : all);
    } catch {
      /* keep the last list */
    }
  }

  useEffect(() => {
    load();
  }, [refreshKey]);

  useEffect(() => {
    const active = (orders || []).some((o) => !["DELIVERED", "CANCELLED"].includes(o.status));
    if (!active) return undefined;
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [orders]);

  async function cancel(id) {
    if (!confirm("Cancel this order?")) return;
    try {
      await api(`/orders/${id}/cancel`, { method: "POST" });
    } catch (e) {
      alert(e.message);
    }
    load();
  }

  return { orders, cancel };
}

export default function Orders({ refreshKey, highlight }) {
  const { orders, cancel } = useOrders(refreshKey);
  if (orders === null) return <div className="page narrow muted">Loading orders…</div>;
  const active = orders.filter((o) => !["DELIVERED", "CANCELLED"].includes(o.status));
  const past = orders.filter((o) => ["DELIVERED", "CANCELLED"].includes(o.status));
  return (
    <div className="page narrow">
      <h1>Your orders</h1>
      {orders.length === 0 && (
        <div className="empty card">
          <p>No orders yet.</p>
          <button className="primary" onClick={() => go("/")}>Find something to eat</button>
        </div>
      )}
      {active.length > 0 && <h3>In progress</h3>}
      {active.map((o) => <OrderCard key={o.order_id} order={o} onCancel={cancel} detailed highlight={o.order_id === highlight} />)}
      {past.length > 0 && <h3>Past orders</h3>}
      {past.map((o) => <OrderCard key={o.order_id} order={o} detailed />)}
    </div>
  );
}
