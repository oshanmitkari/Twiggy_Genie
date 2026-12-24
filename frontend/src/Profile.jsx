import { Suspense, lazy, useEffect, useState } from "react";
import { ALLERGEN_LABEL, DIET_LABEL, ProfileFields, profilePayload } from "./Auth.jsx";
import { api, rupees } from "./api.js";
import { Alert, Button, Icon } from "./ui/index.jsx";

const LocationPicker = lazy(() => import("./LocationPicker.jsx")); // Leaflet loads only here and on orders
const fromUser = (u) => ({ ...u, budget: u.budget ?? "", address: u.address ?? "", allergens: u.allergens || [] });
const comparable = (p) => JSON.stringify({ name: p.name.trim(), ...profilePayload(p), allergens: [...p.allergens].sort() });
const initials = (name = "") => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "?";

export default function Profile({ user, onSaved, onLogout }) {
  const [p, setP] = useState(() => fromUser(user));
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const dirty = comparable(p) !== comparable(fromUser(user));

  // a successful save message goes away as soon as anything is edited again
  useEffect(() => { if (dirty) setMsg(""); }, [dirty]);

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    setMsg("");
    try {
      const { user: u } = await api("/profile", { method: "PUT", body: { name: p.name.trim(), ...profilePayload(p) } });
      onSaved(u);
      setP(fromUser(u));
      setMsg("Saved. Menus and Genie now use these settings.");
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  }

  const allergies = user.allergens?.length ? user.allergens.map((a) => ALLERGEN_LABEL[a] || a).join(", ") : "None";

  return (
    <div className="page narrow profile-page">
      <h1 className="t-title">Your profile</h1>

      <section className="card profile-summary" aria-label="Current settings">
        <span className="avatar lg" aria-hidden="true">{initials(user.name)}</span>
        <div className="profile-who">
          <strong>{user.name}</strong>
          <span className="muted small">{user.email}</span>
        </div>
        <dl className="profile-facts">
          <div><dt>Diet</dt><dd>{DIET_LABEL[user.diet] || user.diet}</dd></div>
          <div><dt>Allergies</dt><dd>{allergies}</dd></div>
          <div><dt>City</dt><dd>{user.city}</dd></div>
          <div><dt>Budget</dt><dd>{user.budget ? rupees(user.budget) : "Not set"}</dd></div>
        </dl>
      </section>

      <form className="profile-form" onSubmit={save}>
        <section className="card profile-section" aria-labelledby="pf-account">
          <h2 id="pf-account">Account</h2>
          <label>Name<input name="name" required maxLength={120} autoComplete="name" value={p.name}
                            onChange={(e) => setP({ ...p, name: e.target.value })} /></label>
          <label>Email<input value={user.email} disabled />
            <span className="field-hint">Your email can't be changed</span></label>
        </section>

        <section className="card profile-section" aria-labelledby="pf-food">
          <h2 id="pf-food">Food profile</h2>
          <p className="profile-rule"><Icon name="shield" size={16} />
            These are hard limits. Dishes that don't fit can't be added to your cart, by you or by Genie.</p>
          <ProfileFields value={p} onChange={setP} parts="food" />
        </section>

        <section className="card profile-section" aria-labelledby="pf-delivery">
          <h2 id="pf-delivery">Delivery</h2>
          <ProfileFields value={p} onChange={setP} parts="delivery" />
          <Suspense fallback={<div className="locpick-map locpick-loading" aria-hidden="true" />}>
            <LocationPicker lat={p.lat} lng={p.lng} city={p.city} onChange={(ll) => setP((x) => ({ ...x, ...ll }))} />
          </Suspense>
        </section>

        <div className="profile-savebar" role="region" aria-label="Save changes">
          <div className="profile-status" aria-live="polite">
            {err ? <Alert tone="danger">{err}</Alert>
              : msg ? <span className="ok"><Icon name="check-circle" size={16} />{msg}</span>
              : dirty ? <span className="secondary-text">Unsaved changes</span>
              : <span className="muted">All changes saved</span>}
          </div>
          <div className="row">
            {dirty && <Button variant="ghost" onClick={() => { setP(fromUser(user)); setErr(""); }} disabled={busy}>Undo</Button>}
            <Button type="submit" variant="primary" loading={busy} disabled={!dirty || busy}>Save</Button>
          </div>
        </div>
      </form>

      <section className="card profile-section profile-session" aria-labelledby="pf-session">
        <div>
          <h2 id="pf-session">Log out</h2>
          <p className="muted small">Your cart and orders stay saved to your account.</p>
        </div>
        <Button icon="logout" onClick={onLogout}>Log out</Button>
      </section>
    </div>
  );
}
