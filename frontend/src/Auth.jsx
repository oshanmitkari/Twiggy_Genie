import { useState } from "react";
import { ALLERGENS, CITIES, DIETS, api } from "./api.js";

const blankProfile = { city: "Bengaluru", address: "", diet: "veg", allergens: [], budget: "" };

export function ProfileFields({ value, onChange }) {
  const set = (k, v) => onChange({ ...value, [k]: v });
  const toggle = (a) =>
    set("allergens", value.allergens.includes(a) ? value.allergens.filter((x) => x !== a) : [...value.allergens, a]);
  return (
    <>
      <div className="row">
        <label>
          City
          <select value={value.city} onChange={(e) => set("city", e.target.value)}>
            {CITIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        <label>
          Diet
          <select value={value.diet} onChange={(e) => set("diet", e.target.value)}>
            {DIETS.map((d) => <option key={d}>{d}</option>)}
          </select>
        </label>
        <label>
          Budget (₹)
          <input type="number" min="0" value={value.budget ?? ""} placeholder="optional"
                 onChange={(e) => set("budget", e.target.value)} />
        </label>
      </div>
      <label>
        Delivery address
        <input value={value.address ?? ""} placeholder="Flat, street, area"
               onChange={(e) => set("address", e.target.value)} />
      </label>
      <fieldset>
        <legend>Allergies</legend>
        <div className="chips">
          {ALLERGENS.map((a) => (
            <button type="button" key={a} className={`chip ${value.allergens.includes(a) ? "on" : ""}`}
                    onClick={() => toggle(a)}>
              {a.replace("_", " ")}
            </button>
          ))}
        </div>
      </fieldset>
    </>
  );
}

export const profilePayload = (p) => ({
  city: p.city, address: p.address || null, diet: p.diet, allergens: p.allergens,
  budget: p.budget === "" || p.budget == null ? null : Number(p.budget),
});

export default function Auth({ onAuthed }) {
  const [mode, setMode] = useState("login");
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [profile, setProfile] = useState(blankProfile);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const data = mode === "login"
        ? await api("/auth/login", { method: "POST", body: { email: form.email, password: form.password } })
        : await api("/auth/register", { method: "POST", body: { ...form, ...profilePayload(profile) } });
      onAuthed(data.token, data.user);
    } catch (err) {
      setError(err.status === 401 ? "Wrong email or password." : err.status === 409 ? "That email is already registered." : err.message);
    } finally {
      setBusy(false);
    }
  }

  async function demo() {
    setBusy(true);
    try {
      const data = await api("/eval/token", { method: "POST", body: profilePayload(profile) });
      onAuthed(data.token, data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth">
      <div className="brand big">🧞 Twiggy <span>Genie</span></div>
      <p className="muted">Order food in plain words. Genie checks your diet and allergies on every dish.</p>
      <div className="tabs">
        <button className={mode === "login" ? "active" : ""} onClick={() => setMode("login")}>Log in</button>
        <button className={mode === "signup" ? "active" : ""} onClick={() => setMode("signup")}>Sign up</button>
      </div>
      <form onSubmit={submit} className="card">
        {mode === "signup" && (
          <label>Name<input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
        )}
        <label>Email<input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
        <label>Password<input required type="password" minLength={6} value={form.password}
                              onChange={(e) => setForm({ ...form, password: e.target.value })} /></label>
        {mode === "signup" && <ProfileFields value={profile} onChange={setProfile} />}
        {error && <div className="error">{error}</div>}
        <button className="primary" disabled={busy}>{mode === "login" ? "Log in" : "Create account"}</button>
      </form>
      <details className="card demo">
        <summary>Just trying it out? Start a demo session</summary>
        <p className="muted small">Creates a throwaway user with this profile (same as <code>POST /api/eval/token</code>).</p>
        <ProfileFields value={profile} onChange={setProfile} />
        <button className="secondary" onClick={demo} disabled={busy}>Start demo</button>
      </details>
    </div>
  );
}
