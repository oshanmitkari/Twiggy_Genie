import { useState } from "react";
import { ProfileFields, profilePayload } from "./Auth.jsx";
import { api } from "./api.js";

export default function Profile({ user, onSaved, onLogout }) {
  const [p, setP] = useState({ ...user, budget: user.budget ?? "", address: user.address ?? "" });
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    setMsg("");
    try {
      const { user: u } = await api("/profile", { method: "PUT", body: { name: p.name, ...profilePayload(p) } });
      onSaved(u);
      setMsg("Saved. Menus and Genie now use these settings.");
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page narrow">
      <h1>Your profile</h1>
      <form className="card" onSubmit={save}>
        <label>Name<input required maxLength={120} value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} /></label>
        <label>Email<input value={user.email} disabled /></label>
        <ProfileFields value={p} onChange={setP} />
        <p className="muted small">
          Your diet and allergies are hard limits: unsafe dishes can't be added to the cart, by you or by Genie.
        </p>
        {err && <div className="error">{err}</div>}
        {msg && <div className="ok small">{msg}</div>}
        <div className="row end">
          <button type="button" className="link" onClick={onLogout}>Log out</button>
          <button className="primary" disabled={busy}>Save</button>
        </div>
      </form>
    </div>
  );
}
