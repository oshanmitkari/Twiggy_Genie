import { OrderCard, useOrders } from "./Orders.jsx";
import { go, rupees } from "./api.js";

// Side panel next to the Genie chat: live cart + latest orders.
export default function CartPanel({ cart, refreshKey }) {
  const { orders, cancel, cancelDialog } = useOrders(refreshKey, 5);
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
            {cart.total > 2000 && <p className="warn small">Above ₹2,000: you'll be asked twice.</p>}
            <button className="link" onClick={() => go("/cart")}>Checkout yourself →</button>
          </>
        )}
      </section>
      <section className="card">
        <h3>Orders</h3>
        {!orders?.length ? <p className="muted">No orders yet.</p> : orders.map((o) => (
          <OrderCard key={o.order_id} order={o} onCancel={cancel} />
        ))}
        {orders?.length > 0 && <button className="link" onClick={() => go("/orders")}>All orders →</button>}
      </section>
      {cancelDialog}
    </aside>
  );
}
