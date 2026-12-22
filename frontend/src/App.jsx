import { useEffect, useState } from "react";
import Auth, { ProfileFields, profilePayload } from "./Auth.jsx";
import CartPanel from "./CartPanel.jsx";
import Chat from "./Chat.jsx";
import { api, auth } from "./api.js";

function ProfileDialog({ user, onSaved, onClose }) {
  const [p, setP] = useState({ ...user, budget: user.budget ?? "", address: user.address ?? "" });
  const [err, setErr] = useState("");
  async function save() {
    try {
      const { user: u } = await api("/profile", { method: "PUT", body: profilePayload(p) });
      onSaved(u);
    } catch (e) {
      setErr(e.message);
    }
  }
  return (
    <div className="overlay" onClick={onClose}>
      <div className="card dialog" onClick={(e) => e.stopPropagation()}>
        <h3>Your profile</h3>
        <ProfileFields value={p} onChange={setP} />
        {err && <div className="error">{err}</div>}
        <div className="row end">
          <button className="secondary" onClick={onClose}>Cancel</button>
          <button className="primary" onClick={save}>Save</button>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(Boolean(auth.token));
  const [cart, setCart] = useState(null);
  const [ordersKey, setOrdersKey] = useState(0);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!auth.token) return;
    api("/profile")
      .then((d) => setUser(d.user))
      .catch(() => auth.clear())
      .finally(() => setChecking(false));
  }, []);

  useEffect(() => {
    if (user) api("/cart").then(setCart).catch(() => {});
  }, [user]);

  if (checking) return <div className="center muted">Loading…</div>;
  if (!user) return <Auth onAuthed={(token, u) => { auth.set(token); setUser(u); }} />;

  return (
    <div className="app">
      <header>
        <div className="brand">🧞 Twiggy <span>Genie</span></div>
        <button className="profile" onClick={() => setEditing(true)} title="Edit profile">
          <strong>{user.name}</strong>
          <span className="muted small">
            {user.city} · {user.diet}
            {user.allergens?.length ? ` · no ${user.allergens.join(", ")}` : ""}
            {user.budget ? ` · ₹${user.budget}` : ""}
          </span>
        </button>
        <button className="link" onClick={() => { auth.clear(); setUser(null); setCart(null); }}>Log out</button>
      </header>
      <div className="layout">
        <Chat onCart={setCart} onOrderChange={() => setOrdersKey((k) => k + 1)} />
        <CartPanel cart={cart} refreshKey={ordersKey} />
      </div>
      {editing && <ProfileDialog user={user} onClose={() => setEditing(false)}
                                 onSaved={(u) => { setUser(u); setEditing(false); }} />}
    </div>
  );
}
