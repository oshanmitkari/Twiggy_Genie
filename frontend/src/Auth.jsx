import { motion } from "motion/react";
import { useId, useState } from "react";
import { ALLERGENS, CITIES, DIETS, api } from "./api.js";
import { Alert, Button, Icon, VegMark } from "./ui/index.jsx";
import Logo from "./ui/Logo.jsx";

const blankProfile = { city: "Bengaluru", address: "", diet: "veg", allergens: [], budget: "" };

export const DIET_LABEL = { veg: "Vegetarian", jain: "Jain", eggetarian: "Eggetarian", nonveg: "Non-veg" };
const DIET_MARK = { veg: "veg", jain: "veg", eggetarian: "egg", nonveg: "nonveg" };
export const ALLERGEN_LABEL = {
  peanut: "Peanut", shellfish: "Shellfish", dairy: "Dairy", gluten: "Gluten", soy: "Soy", tree_nut: "Tree nuts", egg: "Egg",
};

// Shared by sign-up, the demo session and the Profile page.
// parts: "food" (diet, allergies), "delivery" (city, budget, address) or both
export function ProfileFields({ value, onChange, parts = "all" }) {
  const uid = useId();
  const set = (k, v) => onChange({ ...value, [k]: v });
  const toggle = (a) =>
    set("allergens", value.allergens.includes(a) ? value.allergens.filter((x) => x !== a) : [...value.allergens, a]);
  const food = parts !== "delivery";
  const delivery = parts !== "food";
  return (
    <>
      {food && <>
      <fieldset>
        <legend>Diet</legend>
        <div className="choices two" role="radiogroup" aria-label="Diet">
          {DIETS.map((d) => (
            <label key={d} className={`choice ${value.diet === d ? "on" : ""}`}>
              <input type="radio" name={`${uid}-diet`} value={d} checked={value.diet === d} onChange={() => set("diet", d)} />
              <VegMark type={DIET_MARK[d]} />
              {DIET_LABEL[d] || d}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>Allergies <span className="field-hint">Genie never suggests a dish that contains these</span></legend>
        <div className="chips">
          {ALLERGENS.map((a) => {
            const on = value.allergens.includes(a);
            return (
              <button type="button" key={a} className={`chip ${on ? "on" : ""}`} aria-pressed={on} onClick={() => toggle(a)}>
                {on && <Icon name="check" size={14} />}
                {ALLERGEN_LABEL[a] || a.replace("_", " ")}
              </button>
            );
          })}
        </div>
      </fieldset>
      </>}
      {delivery && <>
      <div className="row wrap">
        <label>
          City
          <select value={value.city} onChange={(e) => set("city", e.target.value)} autoComplete="address-level2">
            {CITIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        <label>
          Usual budget
          <span className="input-affix">
            <span aria-hidden="true">₹</span>
            <input type="number" min="0" inputMode="numeric" value={value.budget ?? ""} placeholder="Optional"
                   onChange={(e) => set("budget", e.target.value)} />
          </span>
        </label>
      </div>
      <label>
        Delivery address
        <input value={value.address ?? ""} placeholder="Flat, street, area" autoComplete="street-address"
               onChange={(e) => set("address", e.target.value)} />
        <span className="field-hint">Optional now; you'll need it to place an order</span>
      </label>
      </>}
    </>
  );
}

export const profilePayload = (p) => ({
  city: p.city, address: p.address || null, lat: p.lat ?? null, lng: p.lng ?? null, diet: p.diet, allergens: p.allergens,
  budget: p.budget === "" || p.budget == null ? null : Number(p.budget),
});

// A real exchange from the product, drawn in code: the request, and the dish Genie picked.
function Preview() {
  return (
    <div className="auth-preview" aria-hidden="true">
      <div className="pv-msg pv-user">Veg noodles under ₹300, no peanuts</div>
      <div className="pv-card">
        <div className="pv-head">
          <VegMark type="veg" />
          <strong>Veg Hakka Noodles</strong>
          <span className="pv-price">₹228</span>
        </div>
        <div className="pv-meta">Chaat Darbar 92 · Mumbai</div>
        <div className="pv-checks">
          <span><Icon name="check" size={14} />Vegetarian</span>
          <span><Icon name="check" size={14} />No peanut</span>
          <span><Icon name="check" size={14} />Under ₹300</span>
        </div>
        <div className="pv-ask">Add 1 to your cart and place the order?</div>
      </div>
    </div>
  );
}

export default function Auth({ onAuthed }) {
  const [mode, setMode] = useState("login");
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [profile, setProfile] = useState(blankProfile);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(null); // "form" | "demo" | null
  const [showPw, setShowPw] = useState(false);
  const signup = mode === "signup";

  function switchMode(m) {
    setMode(m);
    setError("");
  }

  async function submit(e) {
    e.preventDefault();
    setBusy("form");
    setError("");
    try {
      const data = mode === "login"
        ? await api("/auth/login", { method: "POST", body: { email: form.email, password: form.password } })
        : await api("/auth/register", { method: "POST", body: { ...form, ...profilePayload(profile) } });
      onAuthed(data.token, data.user);
    } catch (err) {
      setError(err.status === 401 ? "Wrong email or password" : err.status === 409 ? "That email is already registered. Log in instead" : err.message);
    } finally {
      setBusy(null);
    }
  }

  async function demo() {
    setBusy("demo");
    setError("");
    try {
      const data = await api("/eval/token", { method: "POST", body: profilePayload(profile) });
      onAuthed(data.token, data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="auth-page">
      <aside className="auth-side">
        <img className="auth-photo" src="/img/hero-thali.webp" alt="" />
        <div className="auth-side-inner">
          <Logo size={40} />
          <motion.div className="auth-pitch" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}>
            <h2 className="t-display">Your food partner, <em>powered by AI</em></h2>
            <p>Say what you feel like, your budget and how fast you need it. Genie checks your diet and allergies on every dish before anything reaches your cart.</p>
          </motion.div>
          <motion.div className="auth-float" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.7, delay: 0.25, ease: [0.22, 1, 0.36, 1] }}>
            <Preview />
          </motion.div>
        </div>
      </aside>

      <main className="auth-main">
        <div className="auth-panel">
          <div className="auth-mobile-brand"><Logo size={36} /></div>
          <h1 className="auth-title">{signup ? "Create your account" : "Log in to Twiggy Genie"}</h1>
          <p className="muted auth-sub">
            {signup ? "Your food profile keeps every suggestion safe for you" : "Your cart, orders and food profile are saved to your account"}
          </p>

          <div className="tabs" role="tablist" aria-label="Account">
            {[["login", "Log in"], ["signup", "Sign up"]].map(([m, label]) => (
              <button key={m} type="button" role="tab" aria-selected={mode === m} className={mode === m ? "active" : ""}
                      onClick={() => switchMode(m)}>
                {mode === m && <motion.span layoutId="auth-tab" className="tab-indicator" aria-hidden="true"
                                            transition={{ type: "spring", stiffness: 460, damping: 36 }} />}
                <span className="tab-label">{label}</span>
              </button>
            ))}
          </div>

          <form onSubmit={submit} className="auth-form">
            {signup && (
              <label>
                Name
                <input required name="name" autoComplete="name" value={form.name}
                       onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </label>
            )}
            <label>
              Email
              <span className="input-icon">
                <Icon name="mail" size={18} />
                <input required type="email" name="email" autoComplete="email" value={form.email} placeholder="you@example.com"
                       onChange={(e) => setForm({ ...form, email: e.target.value })} />
              </span>
            </label>
            <label>
              Password
              <span className="input-affix end input-icon">
                <Icon name="lock" size={18} />
                <input required type={showPw ? "text" : "password"} name="password" minLength={6}
                       autoComplete={signup ? "new-password" : "current-password"} value={form.password}
                       onChange={(e) => setForm({ ...form, password: e.target.value })} />
                <button type="button" className="plain sm pw-toggle" onClick={() => setShowPw((v) => !v)}
                        aria-label={showPw ? "Hide password" : "Show password"} aria-pressed={showPw}>
                  <Icon name={showPw ? "eye-off" : "eye"} size={18} />
                </button>
              </span>
              {signup && <span className="field-hint">At least 6 characters</span>}
            </label>

            {signup && (
              <section className="auth-profile">
                <h2>Your food profile</h2>
                <ProfileFields value={profile} onChange={setProfile} />
              </section>
            )}

            {error && <Alert tone="danger">{error}</Alert>}
            <Button type="submit" variant="primary" size="lg" block loading={busy === "form"} disabled={busy === "demo"} iconRight="arrow-right">
              {signup ? "Create account" : "Log in"}
            </Button>
          </form>

          <details className="auth-demo">
            <summary>
              <span>
                <strong>Just looking around?</strong>
                <span className="muted small">Start a demo session, no account needed</span>
              </span>
              <Icon name="chevron-down" size={18} />
            </summary>
            <div className="auth-demo-body">
              <p className="muted small">Creates a throwaway user with this profile, the same as <code>POST /api/eval/token</code>.</p>
              <ProfileFields value={profile} onChange={setProfile} />
              <Button variant="secondary" block onClick={demo} loading={busy === "demo"} disabled={busy === "form"}>Start demo</Button>
            </div>
          </details>
        </div>
      </main>
    </div>
  );
}
