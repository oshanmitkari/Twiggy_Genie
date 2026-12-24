// Thin client for the Twiggy REST API + the Genie SSE stream.
const TOKEN_KEY = "twiggy_token";

export const auth = {
  get token() {
    return localStorage.getItem(TOKEN_KEY);
  },
  set(token) {
    localStorage.setItem(TOKEN_KEY, token);
  },
  clear() {
    localStorage.removeItem(TOKEN_KEY);
  },
};

export class ApiError extends Error {
  constructor(status, body) {
    super(body?.message || body?.detail || `HTTP ${status}`);
    this.status = status;
    this.body = body;
  }
}

export async function api(path, { method = "GET", body } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (auth.token) headers.Authorization = `Bearer ${auth.token}`;
  const res = await fetch(`/api${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}

// POST /api/chat and parse the Server-Sent Events stream (EventSource can't POST or send headers).
export async function streamChat({ message, conversationId, onEvent, signal }) {
  const res = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${auth.token}` },
    body: JSON.stringify({ message, conversation_id: conversationId }),
    signal,
  });
  if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => ({})));
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buffer.indexOf("\n\n")) !== -1) {
      const chunk = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      const data = chunk
        .split("\n")
        .filter((l) => l.startsWith("data: "))
        .map((l) => l.slice(6))
        .join("\n");
      if (data) onEvent(JSON.parse(data));
    }
  }
}

export const DIETS = ["veg", "jain", "eggetarian", "nonveg"];
export const ALLERGENS = ["peanut", "shellfish", "dairy", "gluten", "soy", "tree_nut", "egg"];
export const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
export const rupees = (n) => `₹${Number(n || 0).toLocaleString("en-IN")}`;
export const CUISINES = ["South Indian", "North Indian", "Chinese", "Biryani", "Street Food", "Healthy", "Seafood", "Desserts"];
export const ALLERGEN_LABEL = (a) => a.replace("_", " ");

// Tiny hash router: #/ (restaurants), #/r/R001, #/cart, #/orders, #/genie, #/profile
export function currentRoute() {
  const parts = (location.hash.replace(/^#\/?/, "") || "").split("/").filter(Boolean);
  return { page: parts[0] || "home", id: parts[1] || null };
}
export const go = (path) => { location.hash = path; };

// One stock photo per cuisine (Unsplash licence, credits in README). The dataset has no dish photos,
// so a dish or restaurant shows its cuisine's photo.
const CUISINE_SLUG = {
  "South Indian": "south-indian", "North Indian": "north-indian", Chinese: "chinese", Biryani: "biryani",
  "Street Food": "street-food", Healthy: "healthy", Seafood: "seafood", Desserts: "desserts",
};
export const cuisineImg = (c) => (CUISINE_SLUG[c] ? `/img/cuisine/${CUISINE_SLUG[c]}.webp` : "/img/hero-thali.webp");
