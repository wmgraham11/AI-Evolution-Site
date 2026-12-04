import { getStore } from "@netlify/blobs";

const SEED = [
  {
    id: "seed-1",
    name: "Documentary Team",
    role: "Host",
    message:
      "Welcome! After watching, join the voice discussion above or share your thoughts below to spark conversations with families, schools, and communities.",
    created_at: new Date().toISOString(),
  },
];

export async function handler(event) {
  const store = getStore("documentary-logs");

  if (event.httpMethod === "GET") {
    try {
      const items = (await store.get("reflections", { type: "json" })) || SEED;
      return {
        statusCode: 200,
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
        body: JSON.stringify({ reflections: items }),
      };
    } catch {
      return {
        statusCode: 200,
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify({ reflections: SEED }),
      };
    }
  }

  if (event.httpMethod === "POST") {
    try {
      const body = JSON.parse(event.body || "{}");
      const message = String(body.message || "").trim().slice(0, 1200);
      if (!message) {
        return { statusCode: 400, body: JSON.stringify({ error: "Reflection cannot be empty." }) };
      }
      const entry = {
        id: `r-${Date.now()}`,
        name: String(body.name || "Visitor").trim().slice(0, 60) || "Visitor",
        role: String(body.role || "Viewer").trim().slice(0, 40) || "Viewer",
        message,
        created_at: new Date().toISOString(),
      };
      const existing = (await store.get("reflections", { type: "json" })) || [];
      existing.unshift(entry);
      await store.setJSON("reflections", existing.slice(0, 1000));
      return {
        statusCode: 201,
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify({ ok: true, entry }),
      };
    } catch (err) {
      return { statusCode: 500, body: JSON.stringify({ error: err?.message || "Save failed" }) };
    }
  }

  return { statusCode: 405, body: JSON.stringify({ error: "Method not allowed" }) };
}
