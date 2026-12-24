import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { api, go, rupees } from "./api.js";
import { Alert, Button, Dialog, EmptyState, Icon, Skeleton } from "./ui/index.jsx";
const DeliveryMap = lazy(() => import("./DeliveryMap.jsx")); // Leaflet loads only when a map is shown

const STEPS = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
const LABEL = { PLACED: "Placed", ACCEPTED: "Accepted", PREPARING: "Preparing", OUT_FOR_DELIVERY: "On the way", DELIVERED: "Delivered", CANCELLED: "Cancelled" };
const STEP_ICON = { PLACED: "receipt", ACCEPTED: "store", PREPARING: "flame", OUT_FOR_DELIVERY: "bike", DELIVERED: "check" };
const TONE = { DELIVERED: "ok", CANCELLED: "danger", OUT_FOR_DELIVERY: "primary" };
const FINISHED = ["DELIVERED", "CANCELLED"];

const time = (iso) => (iso ? new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "");
const dateTime = (iso) => new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });

function Tracker({ order }) {
  const idx = STEPS.indexOf(order.status);
  const at = Object.fromEntries((order.timeline || []).map((t) => [t.status, t.at]));
  return (
    <ol className="tracker" aria-label={`Order status: ${LABEL[order.status]}`}>
      {STEPS.map((s, i) => {
        const state = i < idx || order.status === "DELIVERED" ? "done" : i === idx ? "current" : "todo";
        return (
          <li key={s} className={`tracker-step ${state}`} aria-current={state === "current" ? "step" : undefined}>
            <span className="tracker-dot"><Icon name={STEP_ICON[s]} size={14} /></span>
            <span className="tracker-label">{LABEL[s]}</span>
            <span className="tracker-time">{at[s] ? time(at[s]) : ""}</span>
          </li>
        );
      })}
    </ol>
  );
}

export function OrderCard({ order, onCancel, detailed = false, highlight = false }) {
  const finished = FINISHED.includes(order.status);
  const summary = order.items.map((i) => `${i.quantity}× ${i.name}`).join(", ");
  return (
    <article className={`order ${order.status.toLowerCase()} ${detailed ? "detailed" : "compact"} ${highlight ? "highlight" : ""}`}
             aria-label={`Order from ${order.restaurant_name || "restaurant"}, ${LABEL[order.status]}`}>
      <div className="order-head">
        <div className="order-title">
          {order.restaurant_name && (
            detailed
              ? <button className="link inline order-rest" onClick={() => go(`/r/${order.restaurant_id}`)}>{order.restaurant_name}</button>
              : <span className="order-rest">{order.restaurant_name}</span>
          )}
          <span className={`badge ${TONE[order.status] || ""}`}>{LABEL[order.status]}</span>
        </div>
        <span className="order-total">{rupees(order.total)}</span>
      </div>

      {detailed ? (
        <ul className="order-items">
          {order.items.map((i) => (
            <li key={i.dish_id}><span>{i.quantity}× {i.name}</span><span className="amount">{rupees(i.line_total)}</span></li>
          ))}
        </ul>
      ) : (
        <p className="order-summary">{summary}</p>
      )}

      {order.status === "CANCELLED" ? (
        <p className="status cancelled"><Icon name="x" size={14} />Cancelled{order.timeline?.at?.(-1)?.at ? ` at ${time(order.timeline.at(-1).at)}` : ""}</p>
      ) : detailed ? (
        <>
          {!finished && order.expected_delivery_at && (
            <p className="order-eta"><Icon name="clock" size={16} />Arriving by <strong>{time(order.expected_delivery_at)}</strong></p>
          )}
          <Tracker order={order} />
          {!finished && order.map && (
            <Suspense fallback={<div className="dmap-map locpick-loading" aria-hidden="true" />}>
              <DeliveryMap order={order} />
            </Suspense>
          )}
        </>
      ) : (
        <div className="progress" aria-hidden="true">
          {STEPS.map((s, i) => <span key={s} className={`step ${i <= STEPS.indexOf(order.status) ? "done" : ""}`} />)}
        </div>
      )}

      <div className="order-foot">
        <span className="order-meta">
          <span className="t-mono">#{order.order_id.slice(0, 8)}</span>
          {detailed ? <> · {dateTime(order.placed_at)}{order.delivery_address && <> · {order.delivery_address}</>}</>
            : !finished && order.expected_delivery_at && <> · by {time(order.expected_delivery_at)}</>}
        </span>
        <span className="order-actions">
          {order.can_cancel && onCancel && (
            <Button variant="danger" size="sm" onClick={() => onCancel(order)}>Cancel</Button>
          )}
          {detailed && finished && order.restaurant_id && (
            <Button size="sm" icon="store" onClick={() => go(`/r/${order.restaurant_id}`)}>View menu</Button>
          )}
        </span>
      </div>
    </article>
  );
}

// Loads the user's orders and keeps them fresh while any order is still moving.
// Returns a cancel dialog element that the caller renders once.
export function useOrders(refreshKey, limit) {
  const [orders, setOrders] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [pending, setPending] = useState(null); // order waiting for "cancel?"
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const limitRef = useRef(limit);

  async function load() {
    try {
      const all = (await api("/orders")).orders;
      setOrders(limitRef.current ? all.slice(0, limitRef.current) : all);
      setLoadError("");
    } catch (e) {
      setLoadError(e.message); // keep the last list if there was one
    }
  }

  useEffect(() => {
    load();
  }, [refreshKey]);

  useEffect(() => {
    const active = (orders || []).some((o) => !FINISHED.includes(o.status));
    if (!active) return undefined;
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [orders]);

  async function confirmCancel() {
    setBusy(true);
    setError("");
    try {
      await api(`/orders/${pending.order_id}/cancel`, { method: "POST" });
      setPending(null);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
      load();
    }
  }

  const cancelDialog = (
    <Dialog
      open={!!pending}
      title="Cancel this order?"
      onClose={() => { setPending(null); setError(""); }}
      dismissible={!busy}
      actions={<>
        <Button onClick={() => { setPending(null); setError(""); }} disabled={busy}>Keep order</Button>
        <Button variant="danger" className="solid" loading={busy} onClick={confirmCancel}>Cancel order</Button>
      </>}
    >
      {pending && (
        <p className="secondary-text">
          {pending.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")} from <strong>{pending.restaurant_name}</strong>,{" "}
          {rupees(pending.total)}. Orders can be cancelled until they leave the restaurant.
        </p>
      )}
      {error && <Alert tone="danger">{error}</Alert>}
    </Dialog>
  );

  return { orders, cancel: (order) => { setError(""); setPending(order); }, cancelDialog, loadError, reload: load };
}

export default function Orders({ refreshKey, highlight }) {
  const { orders, cancel, cancelDialog, loadError, reload } = useOrders(refreshKey);

  if (orders === null) {
    return (
      <div className="page narrow orders-page">
        <h1 className="t-title">Your orders</h1>
        {loadError ? (
          <Alert tone="danger" title="Couldn't load your orders" action={<Button size="sm" onClick={reload}>Try again</Button>}>{loadError}</Alert>
        ) : (
          <div className="card" aria-busy="true"><Skeleton kind="title" width="45%" /><Skeleton width="70%" /><Skeleton kind="block" /></div>
        )}
      </div>
    );
  }

  const active = orders.filter((o) => !FINISHED.includes(o.status));
  const past = orders.filter((o) => FINISHED.includes(o.status));
  const placed = highlight && active.find((o) => o.order_id === highlight);

  return (
    <div className="page narrow orders-page">
      <h1 className="t-title">Your orders</h1>
      {placed && (
        <Alert tone="success" title="Order placed">
          {placed.restaurant_name} has your order. It should arrive by {time(placed.expected_delivery_at)}.
        </Alert>
      )}
      {loadError && <Alert tone="warning">Couldn't refresh just now. Showing the last update.</Alert>}

      {orders.length === 0 && (
        <div className="card">
          <EmptyState icon="receipt" title="No orders yet"
                      actions={<>
                        <Button variant="primary" icon="store" onClick={() => go("/")}>Find something to eat</Button>
                        <Button icon="wand" onClick={() => go("/genie")}>Ask Genie</Button>
                      </>}>
            Orders you place from a menu or through Genie show up here, with live status.
          </EmptyState>
        </div>
      )}

      {active.length > 0 && (
        <section aria-labelledby="active-h">
          <h2 id="active-h" className="orders-section">In progress <span className="muted small">Updates every few seconds</span></h2>
          <div className="orders-list">
            {active.map((o) => <OrderCard key={o.order_id} order={o} onCancel={cancel} detailed highlight={o.order_id === highlight} />)}
          </div>
        </section>
      )}
      {past.length > 0 && (
        <section aria-labelledby="past-h">
          <h2 id="past-h" className="orders-section">Past orders</h2>
          <div className="orders-list">
            {past.map((o) => <OrderCard key={o.order_id} order={o} detailed />)}
          </div>
        </section>
      )}
      {cancelDialog}
    </div>
  );
}
