"""Reply-language detection for Genie (M8 bonus: Hinglish replies).

Deterministic and cheap: we look at the user's own words, never at tool data, and pick
"en" (English), "hinglish" (Hindi in Roman letters mixed with English) or "hi" (Devanagari Hindi).
Short neutral messages ("yes", "2", "ok") keep the conversation's current language.
"""
from __future__ import annotations

import re

_DEVANAGARI = re.compile(r"[\u0900-\u097F]")

# Romanised Hindi words that are unambiguous in a food-ordering chat. English look-alikes such as
# "do", "me", "hi", "ho", "ya" and "main" are left out on purpose.
_HINDI_WORDS = {
    "mujhe", "muje", "mjhe", "humko", "hume", "hamein", "mera", "meri", "mere", "apna", "apni", "hum", "tum", "aap",
    "chahiye", "chaiye", "chahie", "chahta", "chahti", "kuch", "kuchh", "khana", "khaana", "khila", "khilao",
    "khilado", "bhook", "bhukh", "lagi", "hai", "hain", "kya", "kaise", "kitna", "kitne", "kitni", "kaun", "kab",
    "wala", "wali", "wale", "waala", "waali", "thoda", "thodi", "bahut", "bohot", "bahot", "accha", "acha", "achha",
    "theek", "thik", "nahi", "nahin", "nai", "haan", "haanji", "bhai", "yaar", "kar", "karo", "kardo", "karna", "karde",
    "dena", "dedo", "dijiye", "mangao", "mangwa", "mangwao", "mangwado", "bhejo", "bhej", "se", "kam", "zyada",
    "jyada", "mein", "ke", "ka", "ki", "liye", "andar", "jaldi", "abhi", "aaj", "raat", "subah", "teekha", "tikha",
    "teekhi", "mirchi", "meetha", "mitha", "sasta", "sasti", "rupaye", "rupay", "log", "logon", "aur", "bas",
    "sirf", "wahi", "dono", "ek", "teen", "chaar", "paanch", "chalega", "bilkul", "pakka", "mat", "ruko", "batao",
    "dikhao", "dekho", "bina", "agar", "lekin", "par", "toh", "matlab", "sabse", "naya", "pehle",
}
_STRONG = {"haan", "haanji", "nahi", "nahin", "chahiye", "chaiye", "chalega", "bilkul", "theek", "thik", "kardo",
           "dedo", "mangao", "mangwao", "bhejo", "ruko", "mujhe", "khilao", "accha", "acha", "achha", "teekha"}

LANGS = ("en", "hinglish", "hi")


def detect(text: str) -> str | None:
    """Return "hi", "hinglish", "en", or None when the message gives no clear signal."""
    if _DEVANAGARI.search(text):
        return "hi"
    words = re.findall(r"[a-z]+", text.lower())
    if not words:
        return None
    hits = [w for w in words if w in _HINDI_WORDS]
    if len(set(hits)) >= 2 or any(w in _STRONG for w in hits):
        return "hinglish"
    if hits and len(words) <= 3:
        return "hinglish"
    if len(words) >= 4 and not hits:
        return "en"
    return None


def update(current: str, text: str) -> str:
    """Language for this turn: switch on a clear signal, otherwise keep the conversation's language."""
    return detect(text) or current


INSTRUCTIONS = {
    "en": "LANGUAGE: reply in English.",
    "hinglish": (
        "LANGUAGE: the user is writing in Hinglish (Hindi in Roman letters mixed with English). Reply in natural, "
        "friendly Hinglish in Roman script, the way a friend in Mumbai or Delhi would text, e.g. "
        "\"Mil gaya! Spice Kitchen 15 ka Paneer Biryani, ₹286, 25 min mein aa jayega. Order place kar doon?\" "
        "Keep restaurant and dish names exactly as the tools return them, prices as ₹123, ETA in minutes. "
        "No Devanagari. Ask for confirmation in Hinglish too (\"Order place kar doon?\"; above ₹2,000: "
        "\"Ye ₹X ka hai, ₹2,000 se zyada. Ek baar aur confirm karoge?\")."
    ),
    "hi": (
        "LANGUAGE: the user is writing in Hindi (Devanagari). Reply in simple Hindi in Devanagari. Write restaurant "
        "and dish names in English letters exactly as the tools return them (do not translate them), prices as ₹123, "
        "ETA in minutes. Ask for confirmation as \"क्या मैं ये ऑर्डर कर दूँ?\""
    ),
}

# Fixed replies the agent sends without calling the model.
CLARIFY_VAGUE = {
    "en": "Happy to help! What are you in the mood for: a dish or cuisine (e.g. biryani, dosa, Chinese), and roughly what budget?",
    "hinglish": "Bilkul! Kya khane ka mann hai: koi dish ya cuisine (jaise biryani, dosa, Chinese), aur budget kitna rakhein?",
    "hi": "ज़रूर! क्या खाने का मन है: कोई डिश या cuisine (जैसे बिरयानी, डोसा, Chinese), और बजट कितना रखें?",
}
CLARIFY_EMPTY_CART = {
    "en": "Your cart is empty, so I'm not sure what to make two of. Which dish would you like?",
    "hinglish": "Aapka cart abhi khaali hai, toh samajh nahi aaya kiske do karne hain. Kaunsi dish chahiye?",
    "hi": "आपका cart अभी खाली है, तो समझ नहीं आया किसके दो करने हैं। कौन सी डिश चाहिए?",
}
