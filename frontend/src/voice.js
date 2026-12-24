// Voice in and out, using only what the browser provides (no backend, no extra quota).
//   Speech to text: Web Speech API SpeechRecognition (Chrome, Edge, Safari; not Firefox).
//     Chrome sends the audio to Google's speech service to turn it into text.
//   One recognition language for everyone: en-IN (Indian English), which also writes Hinglish in Roman letters;
//   the agent understands English, Hinglish and Hindi alike.
//   We don't open a second microphone stream for the waveform: on Android Chrome that can stop recognition
//   from hearing anything. The waveform reacts to the recogniser's own "speech started/ended" events instead.
//   Text to speech: speechSynthesis; a reply in Devanagari gets a Hindi voice, anything else an Indian English one.
import { useCallback, useEffect, useRef, useState } from "react";

const Recognition = typeof window !== "undefined" ? window.SpeechRecognition || window.webkitSpeechRecognition : null;
export const canListen = Boolean(Recognition);
export const canSpeak = typeof window !== "undefined" && "speechSynthesis" in window;

const LISTEN_LANG = "en-IN";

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
 * Returns { listening, hearing (speech detected right now), transcript (live words), error, start, stop, cancel }.
 */
export function useSpeechInput({ onFinal } = {}) {
  const [listening, setListening] = useState(false);
  const [hearing, setHearing] = useState(false);
  const lastHeard = useRef("");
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
    r.lang = LISTEN_LANG;
    r.interimResults = true;
    r.continuous = false; // ends by itself after a pause
    r.maxAlternatives = 1;
    finalText.current = "";
    lastHeard.current = "";
    cancelled.current = false;
    setTranscript("");
    setError("");
    r.onstart = () => setListening(true);
    r.onspeechstart = () => setHearing(true);
    r.onspeechend = () => setHearing(false);
    r.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) finalText.current += t;
        else interim += t;
      }
      lastHeard.current = (finalText.current + interim).trim();
      setTranscript(lastHeard.current);
    };
    r.onerror = (e) => {
      if (e.error !== "aborted") setError(MESSAGES[e.error] || "Voice input stopped. You can type instead.");
    };
    r.onend = () => {
      setListening(false);
      setHearing(false);
      rec.current = null;
      // mobile Chrome can end without marking anything final: use the last words it showed
      const text = finalText.current.trim() || lastHeard.current;
      if (text && !cancelled.current) onFinalRef.current?.(text);
    };
    rec.current = r;
    try {
      r.start();
    } catch {
      setError("Voice input couldn't start. Try again.");
    }
  }, []);

  useEffect(() => () => rec.current?.abort(), []);
  return { listening, hearing, transcript, error, start, stop, cancel, clearError: () => setError("") };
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
export function useSpeechOutput() {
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
    const l = /[\u0900-\u097F]/.test(text) ? "hi-IN" : "en-IN";
    const u = new SpeechSynthesisUtterance(forSpeech(text));
    u.lang = l;
    const v = pickVoice(l);
    if (v) u.voice = v;
    u.rate = 1.02;
    u.onstart = () => setSpeaking(true);
    u.onend = () => setSpeaking(false);
    u.onerror = () => setSpeaking(false);
    window.speechSynthesis.speak(u);
  }, []);
  return { speaking, speak, stop };
}
