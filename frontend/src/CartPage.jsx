import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { QtyStepper } from "./Restaurant.jsx";
import { api, cuisineImg, go, rupees } from "./api.js";
import { Alert, Button, Dialog, EmptyState, Icon, VegMark } from "./ui/index.jsx";

// When the summary went stale the server refuses the order; say why in plain words and show a fresh one.
const RETRY_PREVIEW = {
  cart_changed: "Your cart changed after this summary was made.",
  expired_confirmation: "That summary expired after 5 minutes.",
  confirmation_used: "That summary was already used.",
  invalid_confirmation: "That summary is no longer valid.",
};
const EXTRA_CONFIRMATION_ABOVE = 2000;

// Seconds left on the order summary (the server's 5-minute confirmation window).
function useSecondsLeft(expiresAt) {
  const [left, setLeft] = useState(null);
  useEffect(() => {
    if (!expiresAt) return setLeft(null);
    const end = new Date(expiresAt).getTime();
    const tick = () => setLeft(Math.max(0, Math.round((end - Date.now()) / 1000)));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [expiresAt]);
  return left;
}
const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

export default function CartPage({ user, cart, onCart, onOrderPlaced }) {
  const [busy, setBusy] = useState(null); // dish id | "clear" | "review" | "place"
  const [error, setError] = useState("");
  const [preview, setPreview] = useState(null);
  const [ack, setAck] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const secondsLeft = useSecondsLeft(preview?.expires_at);
  const expired = preview && secondsLeft === 0;

  const items = cart?.items || [];
  const restId = cart?.restaurant_id;
  const [cuisine, setCuisine] = useState(null);
  useEffect(() => {
    if (!restId) return undefined;
    let live = true;
    api(`/restaurants/${restId}`).then((r) => live && setCuisine((r.restaurant || r).cuisine)).catch(() => {});
    return () => { live = false; };
  }, [restId]);

  async function setQty(dishId, qty) {
    setBusy(dishId);
    setError("");
    try {
      onCart(await api(`/cart/items/${dishId}`, { method: "PATCH", body: { quantity: Math.max(0, qty) } }));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  }

  async function clear() {
    setBusy("clear");
    setError("");
    try {
      await api("/cart", { method: "DELETE" });
      onCart(await api("/cart"));
      setConfirmClear(false);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  }

  async function review() {
    setBusy("review");
    setError("");
    setAck(false);
    try {
      setPreview(await api("/orders/preview", { method: "POST" }));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  }

  async function place() {
    setBusy("place");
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
      if (RETRY_PREVIEW[e.body?.error]) {
        setError(`${RETRY_PREVIEW[e.body.error]} Here is an updated summary; check it and place the order again.`);
        setAck(false);
        try { setPreview(await api("/orders/preview", { method: "POST" })); } catch { setPreview(null); }
      } else {
        setError(e.message);
      }
    } finally {
      setBusy(null);
    }
  }

  if (!items.length) {
    return (
      <div className="page narrow cartpage">
        <h1 className="t-title">Your cart</h1>
        <div className="card">
          <EmptyState icon="cart" title="Your cart is empty"
                      actions={<>
                        <Button variant="primary" icon="store" onClick={() => go("/")}>Browse restaurants</Button>
                        <Button icon="wand" onClick={() => go("/genie")}>Ask Genie</Button>
                      </>}>
            Add dishes from a menu, or tell Genie what you feel like.
          </EmptyState>
        </div>
      </div>
    );
  }

  const overBudget = user.budget && cart.total > user.budget;
  const bigOrder = cart.total > EXTRA_CONFIRMATION_ABOVE;
  const anyBusy = busy !== null;

  return (
    <div className="page cartpage">
      <h1 className="t-title">Your cart</h1>
      <div className="cart-layout">
        <section className="card cart-items" aria-labelledby="cart-rest">
          <div className="cart-rest">
            {cuisine && <img className="cart-rest-photo" src={cuisineImg(cuisine)} alt="" />}
            <div>
              <strong id="cart-rest">{cart.restaurant_name}</strong>
              <span className="muted small">{cart.item_count} item{cart.item_count > 1 ? "s" : ""}</span>
            </div>
            <Button variant="link" icon="plus" onClick={() => go(`/r/${cart.restaurant_id}`)}>Add more items</Button>
          </div>
          <ul className="cart-lines">
            <AnimatePresence initial={false}>
            {items.map((i) => (
              <motion.li key={i.dish_id} className="cart-line" layout
                         initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }}
                         exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}>
                <VegMark type={i.veg_type} />
                <span className="cart-line-name">
                  {i.name}
                  <span className="muted small">{rupees(i.price)} each</span>
                </span>
                <QtyStepper qty={i.quantity} busy={busy === i.dish_id} name={i.name} onChange={(n) => setQty(i.dish_id, n)} />
                <motion.span key={i.line_total} className="amount" initial={{ opacity: 0.3, y: -4 }} animate={{ opacity: 1, y: 0 }}>
                  {rupees(i.line_total)}
                </motion.span>
              </motion.li>
            ))}
            </AnimatePresence>
          </ul>
          {error && !preview && <Alert tone="danger">{error}</Alert>}
        </section>

        <aside className="card cart-summary" aria-label="Order summary">
          <h2 className="cart-summary-title">Summary</h2>
          <dl className="cart-sums">
            <div><dt>Items ({cart.item_count})</dt><dd>{rupees(cart.total)}</dd></div>
            <div className="cart-sum-total"><dt>Total</dt>
              <dd><motion.span key={cart.total} initial={{ opacity: 0.3, y: -4 }} animate={{ opacity: 1, y: 0 }}>{rupees(cart.total)}</motion.span></dd>
            </div>
          </dl>
          <ul className="cart-facts">
            {cart.eta_minutes != null && <li><Icon name="clock" size={16} />Arrives in about {cart.eta_minutes} min</li>}
            <li>
              <Icon name="pin" size={16} />
              <span>
                {user.address ? user.address : <>No delivery address yet. <button className="link inline" onClick={() => go("/profile")}>Add one</button></>}
              </span>
            </li>
            {user.lat == null && (
              <li>
                <Icon name="pin" size={16} />
                <span>No delivery pin yet. <button className="link inline" onClick={() => go("/profile")}>Set one</button> for exact delivery times and live rider tracking</span>
              </li>
            )}
            <li><Icon name="shield" size={16} />Every dish checked against your diet and allergies</li>
          </ul>
          {overBudget && <Alert tone="warning">This is above your budget of {rupees(user.budget)}.</Alert>}
          {bigOrder && <Alert tone="info">Orders above ₹2,000 need one extra confirmation.</Alert>}
          <Button variant="primary" size="lg" block loading={busy === "review"} disabled={anyBusy && busy !== "review"} onClick={review}>
            Review order
          </Button>
          <Button variant="link" className="cart-clear" icon="trash" disabled={anyBusy} onClick={() => setConfirmClear(true)}>Clear cart</Button>
        </aside>
      </div>

      <Dialog
        open={!!preview}
        title="Confirm your order"
        onClose={() => setPreview(null)}
        dismissible={busy !== "place"}
        className="confirm-dialog"
        actions={<>
          <Button onClick={() => setPreview(null)} disabled={busy === "place"}>Back</Button>
          {expired ? (
            <Button variant="primary" icon="clock" loading={busy === "review"} onClick={review}>Refresh summary</Button>
          ) : (
            <Button variant="primary" loading={busy === "place"}
                    disabled={preview?.needs_extra_confirmation && !ack} onClick={place}>
              Place order · {rupees(preview?.total)}
            </Button>
          )}
        </>}
      >
        {preview && (
          <>
            <p className="muted small confirm-rest">{preview.restaurant.name}, {preview.restaurant.city}</p>
            <ul className="confirm-lines">
              {preview.items.map((i) => (
                <li key={i.dish_id} className="cart-line">
                  <span>{i.quantity}× {i.name}</span>
                  <span className="amount">{rupees(i.line_total)}</span>
                </li>
              ))}
            </ul>
            <div className="total"><span>Total</span><strong>{rupees(preview.total)}</strong></div>
            <ul className="cart-facts">
              <li><Icon name="pin" size={16} /><span>Delivery to <strong>{preview.delivery_address}</strong></span></li>
              <li><Icon name="clock" size={16} />In about {preview.eta_minutes} min</li>
            </ul>
            {!user.address && (
              <Alert tone="warning">
                No delivery address saved. <button className="link inline" onClick={() => go("/profile")}>Add one in your profile</button>
              </Alert>
            )}
            {preview.over_budget && <Alert tone="warning">Above your budget of {rupees(preview.budget)}.</Alert>}
            {preview.needs_extra_confirmation && (
              <label className="confirm-big">
                <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
                <span>Yes, I want to place this order of <strong>{rupees(preview.total)}</strong> (above ₹2,000)</span>
              </label>
            )}
            {error && <Alert tone="danger">{error}</Alert>}
            <p className={`confirm-timer ${expired ? "expired" : ""}`} aria-live="polite">
              <Icon name="clock" size={14} />
              {expired ? "This summary has expired. Refresh it to place the order"
                : secondsLeft != null ? `This summary is valid for ${mmss(secondsLeft)}` : "This summary is valid for 5 minutes"}
            </p>
          </>
        )}
      </Dialog>

      <Dialog
        open={confirmClear}
        title="Clear your cart?"
        onClose={() => setConfirmClear(false)}
        dismissible={busy !== "clear"}
        actions={<>
          <Button onClick={() => setConfirmClear(false)} disabled={busy === "clear"}>Keep items</Button>
          <Button variant="danger" className="solid" loading={busy === "clear"} onClick={clear}>Clear cart</Button>
        </>}
      >
        <p className="secondary-text">This removes all {cart.item_count} item{cart.item_count > 1 ? "s" : ""} from {cart.restaurant_name}.</p>
      </Dialog>
    </div>
  );
}
