import { useEffect, useRef, useState } from "react";
import { streamChat } from "./api.js";

const SUGGESTIONS = [
  "Something spicy under ₹300 that arrives in 30 minutes",
  "Chicken biryani for two",
  "A dessert under ₹150",
  "Veg dinner without dairy under ₹350",
  "Kuch teekha chahiye ₹300 se kam, 30 min mein",
];

function ToolTrace({ steps }) {
  if (!steps.length) return null;
  return (
    <details className="trace">
      <summary>
        {steps.length} tool call{steps.length > 1 ? "s" : ""}
        {steps.some((s) => s.blocked) && <span className="badge warn">gate</span>}
        {steps.some((s) => s.is_error && !s.blocked) && <span className="badge danger">refused</span>}
      </summary>
      {steps.map((s) => (
        <div key={s.id} className={`tool ${s.blocked ? "blocked" : s.is_error ? "err" : "ok"}`}>
          <code>
            {s.name}({Object.keys(s.args || {}).length ? JSON.stringify(s.args) : ""})
          </code>
          {s.result && (
            <pre>{s.blocked ? "🛡 blocked by confirmation gate: " : s.is_error ? "✗ " : "✓ "}
              {summarise(s.name, s.result)}</pre>
          )}
        </div>
      ))}
    </details>
  );
}

function summarise(name, r) {
  if (r.ok === false) return `${r.error}: ${r.message}`;
  switch (name) {
    case "search_restaurants":
      return `${r.count} restaurants: ${r.restaurants.map((x) => `${x.name} (${x.id})`).join(", ")}`;
    case "get_menu":
      return `${r.count} dishes at ${r.restaurant.name}`;
    case "add_to_cart":
      return `cart total ₹${r.cart.total}`;
    case "preview_order":
      return `₹${r.total}, ETA ${r.eta_minutes} min, confirmation ${r.confirmation_id.slice(0, 8)}…`;
    case "place_order":
      return `order ${r.order_id.slice(0, 8)}… ${r.status}`;
    default:
      return JSON.stringify(r).slice(0, 220);
  }
}

export default function Chat({ onCart, onOrderChange }) {
  const [messages, setMessages] = useState([
    { role: "assistant", text: "Hi! I'm Genie. Tell me what you feel like eating, your budget, or how fast you need it.", steps: [] },
  ]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [awaiting, setAwaiting] = useState(false);
  const convId = useRef(null);
  const bottom = useRef(null);

  useEffect(() => {
    // braces matter: an effect may only return a cleanup function, and scrollIntoView now returns a Promise
    bottom.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  function patchLast(fn) {
    setMessages((m) => [...m.slice(0, -1), fn(m[m.length - 1])]);
  }

  async function send(text) {
    text = text.trim();
    if (!text || busy) return;
    setInput("");
    setBusy(true);
    setAwaiting(false);
    setMessages((m) => [...m, { role: "user", text }, { role: "assistant", text: "", steps: [], pending: true }]);
    try {
      await streamChat({
        message: text,
        conversationId: convId.current,
        onEvent: (ev) => {
          switch (ev.type) {
            case "conversation":
              convId.current = ev.conversation_id;
              break;
            case "token":
              patchLast((a) => ({ ...a, text: a.text + ev.text }));
              break;
            case "tool_call":
              patchLast((a) => ({ ...a, steps: [...a.steps, { id: ev.id, name: ev.name, args: ev.args }] }));
              break;
            case "tool_result":
              patchLast((a) => ({ ...a, steps: a.steps.map((s) => (s.id === ev.id ? { ...s, ...ev } : s)) }));
              if (["place_order", "cancel_order"].includes(ev.name) && !ev.is_error) onOrderChange();
              break;
            case "cart":
              onCart(ev.cart);
              break;
            case "error":
              patchLast((a) => ({ ...a, error: ev.message }));
              break;
            case "done":
              patchLast((a) => ({ ...a, pending: false, meta: ev }));
              setAwaiting(Boolean(ev.awaiting_confirmation));
              break;
          }
        },
      });
    } catch (e) {
      patchLast((a) => ({ ...a, error: e.message }));
    } finally {
      patchLast((a) => ({ ...a, pending: false }));
      setBusy(false);
    }
  }

  return (
    <main className="chat">
      <div className="messages">
        {messages.map((m, i) => (
          <div key={i} className={`msg ${m.role}`}>
            {m.role === "assistant" && <ToolTrace steps={m.steps || []} />}
            {(m.text || m.pending) && (
              <div className="bubble">
                {m.text}
                {m.pending && <span className="cursor">▍</span>}
              </div>
            )}
            {m.error && <div className="error">{m.error}</div>}
            {m.meta?.latency_s != null && (
              <div className="meta">
                {m.meta.tool_calls} tools · {m.meta.latency_s}s
              </div>
            )}
          </div>
        ))}
        <div ref={bottom} />
      </div>
      {awaiting && !busy && (
        <div className="quick">
          <button className="primary" onClick={() => send("Yes, place it")}>Yes, place it</button>
          <button className="secondary" onClick={() => send("No, not yet")}>Not yet</button>
        </div>
      )}
      {messages.length <= 1 && (
        <div className="quick">
          {SUGGESTIONS.map((s) => (
            <button key={s} className="chip" onClick={() => send(s)}>{s}</button>
          ))}
        </div>
      )}
      <form className="composer" onSubmit={(e) => { e.preventDefault(); send(input); }}>
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="e.g. veg dinner under ₹350, no dairy"
               disabled={busy} autoFocus />
        <button className="primary" disabled={busy || !input.trim()}>{busy ? "…" : "Send"}</button>
      </form>
    </main>
  );
}
