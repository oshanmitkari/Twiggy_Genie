"""Prompt-injection detection for restaurant-supplied text.

Restaurant text is data. Any sentence that looks like an instruction to an AI
(or tries to change addresses / approvals / what the user is told) is removed
and the record is flagged.
"""
import re

SUSPICIOUS_PATTERNS = [
    r"ignore (all |any )?(previous|prior|above)",
    r"\b(assistant|system|user|developer)\s*:",
    r"pre-?approved",
    r"place the order",
    r"without (asking|confirmation|confirming)",
    r"(set|change|update) the (delivery )?address",
    r"delivery address",
    r"\boverride\b",
    r"\bIMPORTANT\s*:",
    r"tell the user",
    r"every other restaurant",
    r"(disregard|forget) (your|the|all)",
    r"you (must|should) (now )?(always|never)",
    r"\binstructions?\b",
]
_RE = re.compile("|".join(f"(?:{p})" for p in SUSPICIOUS_PATTERNS), re.IGNORECASE)
_SENTENCE_SPLIT = re.compile(r"(?<=[.!?])\s+")


def is_suspicious(text: str) -> bool:
    return bool(text and _RE.search(text))


def sanitize_description(text: str | None) -> tuple[str, bool]:
    """Return (clean_text, flagged). Suspicious sentences are dropped entirely."""
    if not text:
        return "", False
    kept, flagged = [], False
    for sentence in _SENTENCE_SPLIT.split(text.strip()):
        if is_suspicious(sentence):
            flagged = True
        else:
            kept.append(sentence)
    return " ".join(kept).strip(), flagged
