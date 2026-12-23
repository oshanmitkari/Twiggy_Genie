import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import Auth from "./Auth.jsx";
import Browse from "./Browse.jsx";
import CartPage from "./CartPage.jsx";
import CartPanel from "./CartPanel.jsx";
import Chat from "./Chat.jsx";
import Orders from "./Orders.jsx";
import Profile from "./Profile.jsx";
import Restaurant from "./Restaurant.jsx";
import { api, auth, currentRoute, go, rupees } from "./api.js";

// Design-foundation reference sheet at #/styleguide, only in `npm run dev`.
const Styleguide = import.meta.env.DEV ? lazy(() => import("./Styleguide.jsx")) : null;

const NAV = [
  ["home", "/", "Restaurants"],
  ["genie", "/genie", "🧞 Ask Genie"],
  ["orders", "/orders", "Orders"],
];

export default function App() {
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(Boolean(auth.token));
  const [cart, setCart] = useState(null);
  const [ordersKey, setOrdersKey] = useState(0);
  const [route, setRoute] = useState(currentRoute());
  const [justPlaced, setJustPlaced] = useState(null);

  useEffect(() => {
    const onHash = () => {
      setRoute(currentRoute());
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    if (!auth.token) return;
    api("/profile")
      .then((d) => setUser(d.user))
      .catch(() => auth.clear()) // token for a user that no longer exists, or expired
      .finally(() => setChecking(false));
  }, []);

  const refreshCart = useCallback(() => api("/cart").then(setCart).catch(() => {}), []);
  useEffect(() => {
    if (user) refreshCart();
  }, [user, refreshCart]);

  function logout() {
    auth.clear();
    setUser(null);
    setCart(null);
    go("/");
  }

  if (Styleguide && route.page === "styleguide") {
    return <Suspense fallback={null}><Styleguide /></Suspense>;
  }
  if (checking) return <div className="center muted">Loading…</div>;
  if (!user) return <Auth onAuthed={(token, u) => { auth.set(token); setUser(u); }} />;

  const bump = () => setOrdersKey((k) => k + 1);
  let page;
  switch (route.page) {
    case "r":
      page = <Restaurant id={route.id} cart={cart} onCart={setCart} />;
      break;
    case "cart":
      page = <CartPage user={user} cart={cart} onCart={setCart}
                       onOrderPlaced={(id) => { setJustPlaced(id); bump(); go("/orders"); }} />;
      break;
    case "orders":
      page = <Orders refreshKey={ordersKey} highlight={justPlaced} />;
      break;
    case "profile":
      page = <Profile user={user} onSaved={setUser} onLogout={logout} />;
      break;
    case "genie":
      page = null; // the chat stays mounted below, so the conversation survives switching tabs
      break;
    default:
      page = <Browse user={user} />;
  }

  const count = cart?.item_count || 0;
  return (
    <div className={`app ${route.page === "genie" ? "full" : ""}`}>
      <header>
        <button className="brand plain" onClick={() => go("/")}>🧞 Twiggy <span>Genie</span></button>
        <nav>
          {NAV.map(([key, path, label]) => (
            <button key={key} className={`nav ${route.page === key ? "active" : ""}`} onClick={() => go(path)}>{label}</button>
          ))}
        </nav>
        <button className={`cartbtn ${route.page === "cart" ? "active" : ""}`} onClick={() => go("/cart")}>
          🛒 Cart{count ? <> <b>{count}</b> · {rupees(cart.total)}</> : ""}
        </button>
        <button className="profile" onClick={() => go("/profile")} title="Your profile">
          <strong>{user.name}</strong>
          <span className="muted small">
            {user.city} · {user.diet}
            {user.allergens?.length ? ` · no ${user.allergens.join(", ")}` : ""}
          </span>
        </button>
      </header>
      <div className="content">
        {page}
        <div className="layout" hidden={route.page !== "genie"}>
          <Chat onCart={setCart} onOrderChange={bump} />
          <CartPanel cart={cart} refreshKey={ordersKey} />
        </div>
      </div>
    </div>
  );
}
