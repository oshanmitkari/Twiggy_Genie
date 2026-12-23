// Development-only reference sheet for the design foundation (#/styleguide).
// Not bundled into production builds; see App.jsx.
import { useState } from "react";
import {
  Alert, Badge, Button, Dialog, EmptyState, Icon, ICON_NAMES, Loading, Skeleton, Spinner, StatusDot, VegMark,
} from "./ui/index.jsx";

const SWATCHES = [
  ["bg", "--color-bg"], ["surface", "--color-surface"], ["surface-raised", "--color-surface-raised"],
  ["surface-sunken", "--color-surface-sunken"], ["text", "--color-text"], ["text-secondary", "--color-text-secondary"],
  ["text-muted", "--color-text-muted"], ["brand", "--color-brand"], ["brand-soft", "--color-brand-soft"],
  ["secondary", "--color-secondary"], ["accent", "--color-accent"], ["success", "--color-success"],
  ["danger", "--color-danger"], ["warning", "--color-warning"], ["info", "--color-info"],
];

function Section({ title, children }) {
  return (
    <section className="card" style={{ marginBottom: "var(--space-6)" }}>
      <h2 style={{ marginBottom: "var(--space-4)" }}>{title}</h2>
      {children}
    </section>
  );
}

export default function Styleguide() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [chip, setChip] = useState("All");

  return (
    <div className="page">
      <h1 className="t-title">Design foundation</h1>
      <p className="muted" style={{ marginBottom: "var(--space-6)" }}>Tokens and reusable parts. Development only.</p>

      <Section title="Colour">
        <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: "var(--space-3)" }}>
          {SWATCHES.map(([name, v]) => (
            <div key={v} className="stack" style={{ gap: "var(--space-1)" }}>
              <span style={{ height: 48, borderRadius: "var(--radius-md)", background: `var(${v})`, border: "1px solid var(--color-border)" }} />
              <span className="t-caption t-mono">{name}</span>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Type">
        <div className="stack">
          <span className="t-display">Dinner, sorted in one sentence</span>
          <span className="t-title">Page title</span>
          <span className="t-heading">Section heading</span>
          <span className="t-subhead">Subhead · card title</span>
          <span className="t-body">Body text. Genie checks your diet and allergies on every dish before anything reaches your cart.</span>
          <span className="t-label">Label</span>
          <span className="t-caption">Caption · 12 min · ₹249</span>
        </div>
      </Section>

      <Section title="Buttons">
        <div className="cluster">
          <Button variant="primary">Place order</Button>
          <Button variant="secondary">Add to cart</Button>
          <Button>Neutral</Button>
          <Button variant="ghost" icon="filter">Filters</Button>
          <Button variant="danger" icon="trash">Clear cart</Button>
          <Button variant="link">Text link</Button>
          <Button variant="primary" disabled>Disabled</Button>
          <Button variant="primary" loading={busy} onClick={() => { setBusy(true); setTimeout(() => setBusy(false), 1500); }}>Click to load</Button>
        </div>
        <div className="cluster" style={{ marginTop: "var(--space-4)" }}>
          <Button variant="primary" size="sm">Small</Button>
          <Button variant="primary" size="lg" iconRight="chevron-right">Large</Button>
          <Button icon="x" aria-label="Close" />
          <Button size="sm" icon="plus" aria-label="Add one" />
        </div>
        <div className="chips" style={{ marginTop: "var(--space-4)" }}>
          {["All", "South Indian", "Biryani", "Healthy"].map((c) => (
            <button key={c} className={`chip ${chip === c ? "on" : ""}`} aria-pressed={chip === c} onClick={() => setChip(c)}>{c}</button>
          ))}
        </div>
      </Section>

      <Section title="Forms">
        <div className="row" style={{ flexWrap: "wrap" }}>
          <label>Name<input placeholder="Your name" /></label>
          <label>City<select defaultValue="Bengaluru"><option>Bengaluru</option><option>Delhi</option></select></label>
        </div>
        <label>
          Delivery address
          <input aria-invalid="true" defaultValue="" placeholder="Flat, street, area" />
          <span className="field-error">Add an address to place an order</span>
        </label>
        <label className="check"><input type="checkbox" defaultChecked /> Veg only</label>
        <div className="tabs" style={{ marginTop: "var(--space-4)", maxWidth: 320 }}>
          <button className="active">Log in</button><button>Sign up</button>
        </div>
      </Section>

      <Section title="Badges and status">
        <div className="cluster">
          <Badge>Neutral</Badge><Badge tone="primary">Primary</Badge><Badge tone="ok" icon="check">Delivered</Badge>
          <Badge tone="warn">gate</Badge><Badge tone="danger">refused</Badge><Badge tone="info">Info</Badge>
          <span className="cluster"><StatusDot tone="ok" label="Open" /> Open</span>
          <span className="cluster"><StatusDot tone="danger" label="Closed" /> Closed</span>
          <VegMark type="veg" /><VegMark type="nonveg" /><VegMark type="egg" />
          <span className="rating-pill"><Icon name="star" size={12} /> 4.3</span>
          <kbd>Enter</kbd>
        </div>
      </Section>

      <Section title="Feedback">
        <Alert tone="info">Orders above ₹2,000 need one more confirmation.</Alert>
        <Alert tone="success" title="Order placed">Arriving in about 28 minutes.</Alert>
        <Alert tone="warning">This restaurant is closed right now, so it can't take orders.</Alert>
        <Alert tone="danger" title="Couldn't place the order">The confirmation expired. Review the cart again.</Alert>
        <div className="error"><Icon name="alert-circle" size={16} />Inline form error</div>
      </Section>

      <Section title="Loading and empty">
        <div className="cluster"><Spinner size="sm" /><Spinner /><Spinner size="lg" /></div>
        <Loading>Loading menu…</Loading>
        <div style={{ maxWidth: 320 }}><Skeleton kind="title" /><Skeleton /><Skeleton width="70%" /><Skeleton kind="block" /></div>
        <EmptyState icon="cart" title="Your cart is empty" actions={<Button variant="primary">Browse restaurants</Button>}>
          Add dishes from a menu, or ask Genie.
        </EmptyState>
      </Section>

      <Section title="Dialog">
        <Button variant="primary" onClick={() => setOpen(true)}>Open dialog</Button>
        <Dialog
          open={open}
          title="Start a new cart?"
          onClose={() => setOpen(false)}
          actions={<><Button onClick={() => setOpen(false)}>Keep current cart</Button><Button variant="primary" onClick={() => setOpen(false)}>Start new cart</Button></>}
        >
          <p className="secondary-text">Your cart has dishes from another restaurant. Starting a new cart removes them.</p>
        </Dialog>
      </Section>

      <Section title="Icons">
        <div className="cluster" style={{ gap: "var(--space-4)" }}>
          {ICON_NAMES.map((n) => (
            <span key={n} className="stack" style={{ alignItems: "center", gap: "var(--space-1)", width: 72 }}>
              <Icon name={n} /><span className="t-caption">{n}</span>
            </span>
          ))}
        </div>
      </Section>
    </div>
  );
}
