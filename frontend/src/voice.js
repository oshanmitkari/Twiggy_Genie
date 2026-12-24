// Voice in and out, using only what the browser provides (no backend, no extra quota).
//   Speech to text: Web Speech API SpeechRecognition (Chrome, Edge, Safari; not Firefox).
//     Chrome sends the audio to Google's speech service to turn it into text.
//   Microphone level: getUserMedia + AnalyserNode, only to drive the waveform; nothing is recorded or sent.
//   Text to speech: speechSynthesis with an Indian English or Hindi voice when the device has one.
import { useCallback, useEffect, useRef, useState } from "react";

const Recognition = typeof window !== "undefined" ? window.SpeechRecognition || window.webkitSpeechRecognition : null;
export const canListen = Boolean(Recognition);
export const canSpeak = typeof window !== "undefined" && "speechSynthesis" in window;

export const VOICE_LANGS = [
  ["en-IN", "English"],
  ["hi-IN", "हिन्दी"],
];

const MESSAGES = {
  "not-allowed": "Microphone access is blocked. Allow it in the browser's site settings, or type instead.",
  "service-not-allowed": "Speech recognition isn't available in this browser. You can type instead.",
  "audio-capture": "No microphone was found. You can type instead.",
  network: "Speech recognition needs an internet connection. You can type instead.",
  "no-speech": "Didn't catch that. Tap the mic and try again.",
};

/**
 * Speech to text.
 *   onFinal(text)  called once when the user stops speaking (after a short pause)
 * Returns { listening, transcript (live words), error, start, stop, cancel }.
 */
export function useSpeechInput({ lang = "en-IN", onFinal } = {}) {
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [error, setError] = useState("");
  const rec = useRef(null);
  const finalText = useRef("");
  const cancelled = useRef(false);
  const onFinalRef = useRef(onFinal);
  onFinalRef.current = onFinal;

  const stop = useCallback(() => rec.current?.stop(), []);
  const cancel = useCallback(() => {
    cancelled.current = true;
    rec.current?.abort();
  }, []);

  const start = useCallback(() => {
    if (!Recognition) {
      setError(MESSAGES["service-not-allowed"]);
      return;
    }
    if (canSpeak) window.speechSynthesis.cancel(); // don't transcribe Genie's own voice
    rec.current?.abort();
    const r = new Recognition();
    r.lang = lang;
    r.interimResults = true;
    r.continuous = false; // ends by itself after a pause
    r.maxAlternatives = 1;
    finalText.current = "";
    cancelled.current = false;
    setTranscript("");
    setError("");
    r.onstart = () => setListening(true);
    r.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) finalText.current += t;
        else interim += t;
      }
      setTranscript((finalText.current + interim).trim());
    };
    r.onerror = (e) => {
      if (e.error !== "aborted") setError(MESSAGES[e.error] || "Voice input stopped. You can type instead.");
    };
    r.onend = () => {
      setListening(false);
      rec.current = null;
      const text = finalText.current.trim();
      if (text && !cancelled.current) onFinalRef.current?.(text);
    };
    rec.current = r;
    try {
      r.start();
    } catch {
      setError("Voice input couldn't start. Try again.");
    }
  }, [lang]);

  useEffect(() => () => rec.current?.abort(), []);
  return { listening, transcript, error, start, stop, cancel, clearError: () => setError("") };
}

/**
 * Live microphone level (0..1) while `active`, for the waveform.
 * Returns null when the level isn't available (permission, no device); callers then animate gently instead.
 */
export function useMicLevel(active) {
  const [level, setLevel] = useState(null);
  useEffect(() => {
    if (!active || !navigator.mediaDevices?.getUserMedia) return undefined;
    let stream, ctx, raf, stopped = false;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (stopped) return stream.getTracks().forEach((t) => t.stop());
        ctx = new (window.AudioContext || window.webkitAudioContext)();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        ctx.createMediaStreamSource(stream).connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        const tick = () => {
          analyser.getByteTimeDomainData(data);
          let sum = 0;
          for (const v of data) sum += ((v - 128) / 128) ** 2;
          setLevel(Math.min(1, Math.sqrt(sum / data.length) * 4));
          raf = requestAnimationFrame(tick);
        };
        tick();
      } catch {
        setLevel(null);
      }
    })();
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
      ctx?.close();
      setLevel(null);
    };
  }, [active]);
  return level;
}

// Text that reads badly aloud: markdown marks, ids like (R092) / D1234, the ₹ sign.
function forSpeech(text) {
  return text
    .replace(/[*_`#>]+/g, "")
    .replace(/\((?:R|D)\d+\)/g, "")
    .replace(/₹\s?(\d[\d,]*)/g, "$1 rupees")
    .replace(/\s+/g, " ")
    .trim();
}

function pickVoice(lang) {
  const voices = window.speechSynthesis.getVoices();
  const base = lang.split("-")[0];
  return voices.find((v) => v.lang === lang) || voices.find((v) => v.lang?.startsWith(base + "-IN"))
    || voices.find((v) => v.lang?.startsWith(base)) || null;
}

/** Text to speech. Returns { speaking, speak(text), stop }. */
export function useSpeechOutput(lang = "en-IN") {
  const [speaking, setSpeaking] = useState(false);
  useEffect(() => {
    if (!canSpeak) return undefined;
    window.speechSynthesis.getVoices(); // some browsers load the list lazily
    return () => window.speechSynthesis.cancel();
  }, []);
  const stop = useCallback(() => {
    if (canSpeak) window.speechSynthesis.cancel();
    setSpeaking(false);
  }, []);
  const speak = useCallback((text) => {
    if (!canSpeak || !text) return;
    window.speechSynthesis.cancel();
    // Devanagari in the reply means Hindi, whatever the input language was
    const l = /[\u0900-\u097F]/.test(text) ? "hi-IN" : lang;
    const u = new SpeechSynthesisUtterance(forSpeech(text));
    u.lang = l;
    const v = pickVoice(l);
    if (v) u.voice = v;
    u.rate = 1.02;
    u.onstart = () => setSpeaking(true);
    u.onend = () => setSpeaking(false);
    u.onerror = () => setSpeaking(false);
    window.speechSynthesis.speak(u);
  }, [lang]);
  return { speaking, speak, stop };
}
