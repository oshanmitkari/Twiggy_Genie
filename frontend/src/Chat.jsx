import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { streamChat } from "./api.js";
import { LogoMark } from "./ui/Logo.jsx";
import { Alert, Button, Icon, Spinner } from "./ui/index.jsx";
import { DishCards, OrderSummary, lastPreview, pickDishes } from "./GenieCards.jsx";
import VoiceOrb, { Waveform } from "./VoiceOrb.jsx";
import { VOICE_LANGS, canListen, canSpeak, useMicLevel, useSpeechInput, useSpeechOutput } from "./voice.js";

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

const pref = (key, fallback) => localStorage.getItem(key) ?? fallback;

export default function Chat({ user, cart, onCart, onOrderChange }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [awaiting, setAwaiting] = useState(false);
  const [lang, setLang] = useState(() => pref("twiggy_voice_lang", "en-IN"));
  const [readAloud, setReadAloud] = useState(() => pref("twiggy_read_aloud", "0") === "1");
  const [heardHint, setHeardHint] = useState(false);
  const convId = useRef(null);
  const bottom = useRef(null);
  const inputRef = useRef(null);
  const awaitingRef = useRef(false);
  awaitingRef.current = awaiting;
  const voiceTurn = useRef(false); // the last message was spoken, so speak the reply
  const reply = useRef(""); // the reply streaming in, to read aloud when it is complete
  const failed = useRef(false);

  const tts = useSpeechOutput(lang);
  const mic = useSpeechInput({
    lang,
    onFinal: (text) => {
      // Never auto-send while Genie waits for "place the order?": a misheard word must not answer that.
      if (awaitingRef.current) {
        setInput(text);
        setHeardHint(true);
        inputRef.current?.focus();
      } else {
        send(text, { voice: true });
      }
    },
  });
  const level = useMicLevel(mic.listening);
  const voiceState = mic.listening ? "listening" : busy ? "processing" : tts.speaking ? "speaking" : "idle";

  function onOrb() {
    if (mic.listening) mic.stop();
    else if (tts.speaking) tts.stop();
    else mic.start();
  }

  function changeLang(v) {
    setLang(v);
    localStorage.setItem("twiggy_voice_lang", v);
  }

  function toggleReadAloud() {
    const on = !readAloud;
    setReadAloud(on);
    localStorage.setItem("twiggy_read_aloud", on ? "1" : "0");
    if (!on) tts.stop();
  }

  useEffect(() => {
    // braces matter: an effect may only return a cleanup function, and scrollIntoView now returns a Promise
    if (messages.length) bottom.current?.scrollIntoView({ behavior: smooth(), block: "end" });
  }, [messages]);

  function patchLast(fn) {
    setMessages((m) => [...m.slice(0, -1), fn(m[m.length - 1])]);
  }

  function newChat() {
    mic.cancel();
    tts.stop();
    convId.current = null;
    setMessages([]);
    setAwaiting(false);
    setInput("");
    inputRef.current?.focus();
  }

  async function send(text, { voice = false } = {}) {
    text = text.trim();
    if (!text || busy) return;
    voiceTurn.current = voice;
    reply.current = "";
    failed.current = false;
    tts.stop();
    setHeardHint(false);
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
              reply.current += ev.text;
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
              failed.current = true;
              patchLast((a) => ({ ...a, error: ev.message }));
              break;
            case "done":
              patchLast((a) => ({ ...a, pending: false, meta: ev }));
              if ((voiceTurn.current || readAloud) && reply.current && !failed.current) tts.speak(reply.current);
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
  const preview = awaiting && !busy && last?.role === "assistant" ? lastPreview(last.steps) : null;

  const voiceStatus = mic.listening ? (mic.transcript || "Listening… say what you'd like to eat")
    : tts.speaking ? "Genie is speaking" : "";

  return (
    <section className="chat" aria-labelledby="chat-title">
      <div className="chat-head">
        <div className="chat-head-text">
          <h1 className="chat-title" id="chat-title">Ask Genie</h1>
          {user && (
            <span className="chat-safety"><Icon name="shield" size={14} />Only dishes that suit you: {safetyText(user)}</span>
          )}
        </div>
        <div className="chat-tools">
          {canListen && (
            <label className="lang-select">
              <span className="sr-only">Voice language</span>
              <select value={lang} onChange={(e) => changeLang(e.target.value)}>
                {VOICE_LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
          )}
          {canSpeak && (
            <Button variant="ghost" size="sm" icon={readAloud ? "volume" : "volume-off"} aria-pressed={readAloud}
                    onClick={toggleReadAloud} title="Read every reply aloud">
              <span className="hide-sm">Read aloud</span>
            </Button>
          )}
          {messages.length > 0 && (
            <Button variant="ghost" size="sm" icon="plus" onClick={newChat} disabled={busy}>New chat</Button>
          )}
        </div>
      </div>

      <div className="messages" aria-busy={busy}>
        {messages.length === 0 && (
          <div className="chat-intro">
            <div className="intro-hero">
              <img className="intro-genie" src="/img/genie.webp" alt="" width="360" height="303" />
              <div className="intro-text">
                <h2>What are you <em>craving</em> today?</h2>
                <p className="secondary-text">
                  Say a craving, a budget or how fast you need it, in English, Hindi or Hinglish. Genie finds a dish
                  that suits you, fills your cart and asks before it places anything.
                </p>
              </div>
            </div>
            {canListen && (
              <div className="intro-voice">
                <VoiceOrb size="lg" state={voiceState} onClick={onOrb} />
                <div className="intro-voice-text" aria-live="polite">
                  {mic.listening ? (
                    <>
                      <Waveform level={level} />
                      <span className="intro-voice-live">{mic.transcript || "Listening…"}</span>
                    </>
                  ) : (
                    <>
                      <strong>Tap and speak</strong>
                      <span className="muted small">or type below</span>
                    </>
                  )}
                </div>
              </div>
            )}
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
          <motion.div key={i} className={`msg ${m.role}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}>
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
              {m.role === "assistant" && !m.pending && !m.error && (
                <DishCards dishes={pickDishes(m.steps, m.text, new Set((cart?.items || []).map((x) => x.dish_id)))} cart={cart} onCart={onCart} />
              )}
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
          </motion.div>
        ))}
        <div ref={bottom} />
      </div>
      {/* the reply streams in word by word; screen readers hear it once, when it is complete */}
      <p className="sr-only" aria-live="polite">{finished}</p>

      {awaiting && !busy && (
        <div className="confirm-area">
          {preview && <OrderSummary p={preview} />}
          <div className="quick" role="group" aria-label="Place this order?">
            <Button variant="primary" icon="check" onClick={() => send("Yes, place it")}>Yes, place it</Button>
            <Button onClick={() => send("No, not yet")}>Not yet</Button>
          </div>
        </div>
      )}

      <AnimatePresence>
        {messages.length > 0 && (mic.listening || tts.speaking) && (
          <motion.div className={`voice-bar is-${voiceState}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: 8 }} transition={{ duration: 0.18 }}>
            <Waveform level={mic.listening ? level : null} />
            <span className="voice-bar-text" aria-live="polite">{voiceStatus}</span>
            {mic.listening ? (
              <Button size="sm" variant="ghost" onClick={mic.cancel}>Cancel</Button>
            ) : (
              <Button size="sm" variant="ghost" icon="volume-off" onClick={tts.stop}>Stop</Button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
      {mic.error && (
        <Alert tone="warning" className="voice-error" action={<Button size="sm" variant="ghost" onClick={mic.clearError}>Dismiss</Button>}>
          {mic.error}
        </Alert>
      )}
      {heardHint && awaiting && (
        <p className="heard-hint"><Icon name="info" size={14} />Check what Genie heard, then send it, or tap Yes, place it</p>
      )}

      <form className="composer" onSubmit={(e) => { e.preventDefault(); send(input); }}>
        {canListen && (
          <VoiceOrb state={voiceState} onClick={onOrb} disabled={busy && !mic.listening} />
        )}
        <label className="sr-only" htmlFor="genie-input">Message Genie</label>
        <input id="genie-input" ref={inputRef} value={mic.listening ? mic.transcript : input}
               onChange={(e) => setInput(e.target.value)} readOnly={mic.listening}
               placeholder={mic.listening ? "Listening…" : "Type or tap the mic"}
               autoComplete="off" disabled={busy} />
        <button className="primary composer-send" disabled={busy || !input.trim() || mic.listening} aria-label="Send">
          {busy ? <Spinner size="sm" label="Sending" /> : <Icon name="send" size={18} />}
        </button>
      </form>
    </section>
  );
}
