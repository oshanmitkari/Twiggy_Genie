import { useEffect, useRef, useState } from "react";
import { streamChat } from "./api.js";
import { LogoMark } from "./ui/Logo.jsx";
import { Alert, Button, Icon, Spinner } from "./ui/index.jsx";

const SUGGESTIONS = [
  ["flame", "Something spicy under ₹300 that arrives in 30 minutes"],
  ["utensils", "Chicken biryani for two"],
  ["star", "A dessert under ₹150"],
  ["leaf", "Veg dinner without dairy under ₹350"],
  ["message", "Kuch teekha chahiye ₹300 se kam, 30 min mein"],
];

// What Genie is doing, in plain words, for the live status line and the trace.
const TOOL_LABEL = {
  search_restaurants: "Searching restaurants",
  get_menu: "Reading the menu",
  add_to_cart: "Adding to your cart",
  view_cart: "Checking your cart",
  update_cart_item: "Updating your cart",
  clear_cart: "Clearing your cart",
  preview_order: "Preparing your order summary",
  place_order: "Placing your order",
  track_order: "Checking your order",
  cancel_order: "Cancelling your order",
};

const smooth = () => (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");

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

function ToolTrace({ steps }) {
  if (!steps.length) return null;
  const blocked = steps.some((s) => s.blocked);
  const refused = steps.some((s) => s.is_error && !s.blocked);
  return (
    <details className="trace">
      <summary>
        <Icon name="chevron-right" size={14} className="trace-chevron" />
        Used {steps.length} tool{steps.length > 1 ? "s" : ""}
        {blocked && <span className="badge warn">waited for your OK</span>}
        {refused && <span className="badge danger">refused</span>}
      </summary>
      <ol className="trace-steps">
        {steps.map((s) => {
          const state = !s.result ? "running" : s.blocked ? "blocked" : s.is_error ? "err" : "ok";
          return (
            <li key={s.id} className={`tool is-${state}`}>
              <span className="tool-icon" aria-hidden="true">
                {state === "running" ? <Spinner size="sm" /> :
                  <Icon name={state === "ok" ? "check" : state === "blocked" ? "shield" : "x"} size={14} />}
              </span>
              <div className="tool-body">
                <span className="tool-label">{TOOL_LABEL[s.name] || s.name}</span>
                <code>{s.name}({Object.keys(s.args || {}).length ? JSON.stringify(s.args) : ""})</code>
                {s.result && (
                  <p className="tool-result">
                    {s.blocked && "Blocked by the confirmation gate: "}
                    {summarise(s.name, s.result)}
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </details>
  );
}

function safetyText(user) {
  if (!user) return "";
  const parts = [user.diet];
  if (user.allergens?.length) parts.push(`no ${user.allergens.join(", ")}`);
  return parts.join(", ");
}

export default function Chat({ user, onCart, onOrderChange }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [awaiting, setAwaiting] = useState(false);
  const convId = useRef(null);
  const bottom = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    // braces matter: an effect may only return a cleanup function, and scrollIntoView now returns a Promise
    if (messages.length) bottom.current?.scrollIntoView({ behavior: smooth(), block: "end" });
  }, [messages]);

  function patchLast(fn) {
    setMessages((m) => [...m.slice(0, -1), fn(m[m.length - 1])]);
  }

  function newChat() {
    convId.current = null;
    setMessages([]);
    setAwaiting(false);
    setInput("");
    inputRef.current?.focus();
  }

  async function send(text) {
    text = text.trim();
    if (!text || busy) return;
    setInput("");
    setBusy(true);
    setAwaiting(false);
    setMessages((m) => [...m, { role: "user", text }, { role: "assistant", text: "", steps: [], pending: true, ask: text }]);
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

  const last = messages[messages.length - 1];
  const running = last?.pending ? last.steps.filter((s) => !s.result).at(-1) : null;
  const finished = last?.role === "assistant" && !last.pending ? (last.error ? `Error: ${last.error}` : last.text) : "";

  return (
    <section className="chat" aria-labelledby="chat-title">
      <div className="chat-head">
        <div className="chat-head-text">
          <h1 className="chat-title" id="chat-title">Ask Genie</h1>
          {user && (
            <span className="chat-safety"><Icon name="shield" size={14} />Only dishes that suit you: {safetyText(user)}</span>
          )}
        </div>
        {messages.length > 0 && (
          <Button variant="ghost" size="sm" icon="plus" onClick={newChat} disabled={busy}>New chat</Button>
        )}
      </div>

      <div className="messages" aria-busy={busy}>
        {messages.length === 0 && (
          <div className="chat-intro">
            <LogoMark size={44} />
            <h2>Tell Genie what you feel like eating</h2>
            <p className="secondary-text">
              Say a craving, a budget or how fast you need it, in English or Hinglish. Genie finds a dish,
              fills your cart and asks before it places anything.
            </p>
            <div className="suggestions">
              {SUGGESTIONS.map(([icon, s]) => (
                <button key={s} type="button" className="suggestion" onClick={() => send(s)}>
                  <Icon name={icon} size={16} />
                  <span>{s}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m, i) => (
          <div key={i} className={`msg ${m.role}`}>
            {m.role === "assistant" && <span className="msg-avatar" aria-hidden="true"><LogoMark size={28} /></span>}
            <div className="msg-body">
              {m.role === "assistant" && <ToolTrace steps={m.steps || []} />}
              {m.text ? (
                <div className="bubble">{m.text}</div>
              ) : m.pending ? (
                <div className="thinking" role="status">
                  <Spinner size="sm" />
                  {running ? `${TOOL_LABEL[running.name] || running.name}…` : "Thinking…"}
                </div>
              ) : null}
              {m.error && (
                <Alert tone="danger" className="msg-error"
                       action={i === messages.length - 1 && !busy &&
                         <Button size="sm" onClick={() => send(m.ask)}>Try again</Button>}>
                  {m.error}
                </Alert>
              )}
              {m.meta?.latency_s != null && (
                <div className="meta">{m.meta.tool_calls} tool{m.meta.tool_calls === 1 ? "" : "s"} · {m.meta.latency_s} s</div>
              )}
            </div>
          </div>
        ))}
        <div ref={bottom} />
      </div>
      {/* the reply streams in word by word; screen readers hear it once, when it is complete */}
      <p className="sr-only" aria-live="polite">{finished}</p>

      {awaiting && !busy && (
        <div className="quick" role="group" aria-label="Place this order?">
          <Button variant="primary" icon="check" onClick={() => send("Yes, place it")}>Yes, place it</Button>
          <Button onClick={() => send("No, not yet")}>Not yet</Button>
        </div>
      )}

      <form className="composer" onSubmit={(e) => { e.preventDefault(); send(input); }}>
        <label className="sr-only" htmlFor="genie-input">Message Genie</label>
        <input id="genie-input" ref={inputRef} value={input} onChange={(e) => setInput(e.target.value)}
               placeholder="e.g. veg dinner under ₹350, no dairy" autoComplete="off" disabled={busy} />
        <button className="primary composer-send" disabled={busy || !input.trim()} aria-label="Send">
          {busy ? <Spinner size="sm" label="Sending" /> : <Icon name="send" size={18} />}
        </button>
      </form>
    </section>
  );
}
