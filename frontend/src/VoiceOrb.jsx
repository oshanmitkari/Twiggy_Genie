// The voice controls of Ask Genie: a round mic button with rings, and a waveform.
// state: "idle" | "listening" | "processing" | "speaking"
import { Icon, Spinner } from "./ui/index.jsx";

const BARS = [0.45, 0.7, 0.55, 0.9, 0.65, 1, 0.75, 0.5, 0.85, 0.6, 0.95, 0.7, 0.5, 0.8, 0.55, 0.4];

/** Bars that move while listening or speaking, and move more while the browser hears speech. */
export function Waveform({ hearing = false, active = true, className = "" }) {
  return (
    <span className={`waveform ${active ? "on" : ""} ${hearing ? "hearing" : ""} ${className}`} aria-hidden="true">
      {BARS.map((k, i) => <i key={i} style={{ animationDelay: `${(i % 8) * -0.11}s`, "--k": k }} />)}
    </span>
  );
}

const LABEL = {
  idle: "Speak to Genie",
  listening: "Stop listening",
  processing: "Genie is working",
  speaking: "Stop Genie speaking",
};

/** The mic button. size "lg" on the welcome screen, "md" in the composer. */
export default function VoiceOrb({ state = "idle", size = "md", disabled, onClick, label }) {
  const icon = state === "listening" ? "stop" : state === "speaking" ? "volume-off" : "mic";
  return (
    <button type="button" className={`orb orb-${size} is-${state}`} onClick={onClick}
            disabled={disabled || state === "processing"} aria-label={label || LABEL[state]}
            aria-pressed={state === "listening" ? true : undefined}>
      <span className="orb-ring r1" aria-hidden="true" />
      <span className="orb-ring r2" aria-hidden="true" />
      <span className="orb-core" aria-hidden="true">
        {state === "processing" ? <Spinner size={size === "lg" ? undefined : "sm"} label="" /> :
          <Icon name={icon} size={size === "lg" ? 34 : 20} />}
      </span>
    </button>
  );
}
