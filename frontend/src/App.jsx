import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import Auth from "./Auth.jsx";
import Browse from "./Browse.jsx";
import CartPage from "./CartPage.jsx";
import CartPanel from "./CartPanel.jsx";
import Chat from "./Chat.jsx";
import Orders from "./Orders.jsx";
import Profile from "./Profile.jsx";
import Restaurant from "./Restaurant.jsx";
import { api, auth, currentRoute, go, rupees } from "./api.js";
import { Icon, Spinner } from "./ui/index.jsx";
import Logo from "./ui/Logo.jsx";

// Design-foundation reference sheet at #/styleguide, only in `npm run dev`.
const Styleguide = import.meta.env.DEV ? lazy(() => import("./Styleguide.jsx")) : null;

// [key, path, label, icon, routes that count as this section]
const NAV = [
  ["home", "/", "Restaurants", "store", ["home", "r"]],
  ["genie", "/genie", "Ask Genie", "wand", ["genie"]],
  ["orders", "/orders", "Orders", "receipt", ["orders"]],
];
// Phones get a bottom tab bar with the profile as a fourth tab.
const TABS = [...NAV, ["profile", "/profile", "Profile", "user", ["profile"]]];

// spring used by the sliding nav indicators
const PILL = { type: "spring", stiffness: 460, damping: 36 };

const initials = (name = "") =>
  name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() || "").join("") || "?";

function safetyLine(user) {
  const parts = [user.city, user.diet];
  if (user.allergens?.length) parts.push(`no ${user.allergens.join(", ")}`);
  return parts.filter(Boolean).join(" · ");
}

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
  if (checking) {
    return (
      <div className="boot" role="status">
        <Logo size={40} />
        <Spinner label="Loading your account" />
      </div>
    );
  }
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
  const isCurrent = (routes) => routes.includes(route.page);
  return (
    <MotionConfig reducedMotion="user">
    <div className={`app ${route.page === "genie" ? "full" : ""}`}>
      <a className="skip-link" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById("main")?.focus(); }}>
        Skip to content
      </a>
      <header className="topbar">
        <div className="topbar-inner">
          <button className="logo-btn plain" onClick={() => go("/")} aria-label="Twiggy Genie, restaurants">
            <Logo size={32} />
          </button>
          <nav className="mainnav" aria-label="Main">
            {NAV.map(([key, path, label, icon, routes]) => (
              <button key={key} className={`nav ${isCurrent(routes) ? "active" : ""}`}
                      aria-current={isCurrent(routes) ? "page" : undefined} onClick={() => go(path)}>
                {isCurrent(routes) && <motion.span layoutId="nav-pill" className="nav-pill" transition={PILL} aria-hidden="true" />}
                <Icon name={icon} size={18} />
                {label}
              </button>
            ))}
          </nav>
          <div className="topbar-actions">
            <button className={`cartbtn ${route.page === "cart" ? "active" : ""}`} onClick={() => go("/cart")}
                    aria-current={route.page === "cart" ? "page" : undefined}>
              <Icon name="cart" size={18} />
              <span className="cartbtn-label">Cart</span>
              {count ? <>
                <span className="sr-only">, </span>
                <motion.b key={count} className="count-pill" initial={{ scale: 0.5 }} animate={{ scale: 1 }}
                          transition={{ type: "spring", stiffness: 600, damping: 18 }}>{count}</motion.b>
                <span className="sr-only"> item{count > 1 ? "s" : ""}, </span><span className="cartbtn-total">{rupees(cart.total)}</span>
              </> : <span className="sr-only">, empty</span>}
            </button>
            <button className={`profile ${route.page === "profile" ? "active" : ""}`} onClick={() => go("/profile")}
                    aria-current={route.page === "profile" ? "page" : undefined} title="Your profile">
              <span className="avatar" aria-hidden="true">{initials(user.name)}</span>
              <span className="profile-text">
                <strong>{user.name}</strong>
                <span className="profile-safety"><Icon name="shield" size={12} />{safetyLine(user)}</span>
              </span>
            </button>
          </div>
        </div>
      </header>
      <main id="main" className="content" tabIndex={-1}>
        <AnimatePresence mode="wait" initial={false}>
          {page && (
            <motion.div key={route.page + (route.id || "")} className="page-anim"
                        initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}>
              {page}
            </motion.div>
          )}
        </AnimatePresence>
        <div className="layout" hidden={route.page !== "genie"}>
          <Chat user={user} cart={cart} onCart={setCart} onOrderChange={bump} />
          <CartPanel cart={cart} refreshKey={ordersKey} />
        </div>
      </main>
      <nav className="tabbar" aria-label="Main">
        {TABS.map(([key, path, label, icon, routes]) => (
          <button key={key} className={`tab ${isCurrent(routes) ? "active" : ""}`}
                  aria-current={isCurrent(routes) ? "page" : undefined} onClick={() => go(path)}>
            {isCurrent(routes) && <motion.span layoutId="tab-pill" className="tab-pill" transition={PILL} aria-hidden="true" />}
            <Icon name={icon} size={20} />
            <span>{label}</span>
          </button>
        ))}
      </nav>
    </div>
    </MotionConfig>
  );
}
