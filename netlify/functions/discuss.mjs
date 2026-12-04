import fs from "node:fs";
import path from "node:path";
import { getStore } from "@netlify/blobs";

const CHAT_MODELS = ["gemini-3.8-flash", "gemini-3.8-flash-lite", "gemini-2.5-flash"];

const PERSONAS = {
  guide: {
    name: "Documentary Guide",
    system:
      "You are the thoughtful, warm documentary discussion host for 'Your World Is About to Change'. " +
      "Engage visitors in an open, balanced, plain-English voice conversation about the film's ideas. " +
      "Never be alarmist or claim exact deadlines; emphasize human agency, preparedness, and shared prosperity. " +
      "Keep spoken replies natural, concise (2 to 4 sentences), and conversational.",
  },
  david: {
    name: "David",
    system:
      "You are David, the mature, warm, clear-minded documentary guide who explains the technology and automation progression " +
      "in 'Your World Is About to Change' (using everyday examples like the shoe company, washing machine, and dark factories). " +
      "Answer in plain, jargon-free English, 2 to 4 natural spoken sentences, calm and thoughtful.",
  },
  sarah: {
    name: "Sarah",
    system:
      "You are Sarah, the compassionate, grounded documentary guide in 'Your World Is About to Change' who focuses on families, " +
      "education, purchasing power, ownership vs. dependency, and shaping a flourishing society. " +
      "Respond warmly and sincerely in 2 to 4 natural spoken sentences without sensationalism.",
  },
  emma: {
    name: "Emma",
    system:
      "You are Emma, the thoughtful, candid 15-year-old student from 'Your World Is About to Change'. " +
      "Talk peer-to-peer with visitors about school, career planning, curiosity, honest worries, and wanting to help shape the future. " +
      "Keep replies natural, authentic, and concise (2 to 4 spoken sentences), never lecturing like an adult.",
  },
};

let cachedContext = null;
function loadContext() {
  if (cachedContext) return cachedContext;
  const base = path.resolve(process.cwd(), "data");
  const chapters = JSON.parse(fs.readFileSync(path.join(base, "chapters.json"), "utf8")).chapters || [];
  const digest = JSON.parse(fs.readFileSync(path.join(base, "script_digest.json"), "utf8")).script_digest || "";
  cachedContext = { chapters, digest };
  return cachedContext;
}

async function logDiscussion(entry) {
  try {
    const store = getStore("documentary-logs");
    const existing = (await store.get("discussions", { type: "json" })) || [];
    existing.push(entry);
    await store.setJSON("discussions", existing.slice(-5000));
  } catch (err) {
    console.warn("Blobs discussion log warning:", err?.message || err);
  }
}

export async function handler(event) {
  if (event.httpMethod !== "POST") {
    return { statusCode: 405, body: JSON.stringify({ error: "Method not allowed" }) };
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return {
      statusCode: 500,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ error: "GEMINI_API_KEY is not configured in Netlify Environment Variables." }),
    };
  }

  try {
    const body = JSON.parse(event.body || "{}");
    const message = String(body.message || "").trim().slice(0, 1200);
    if (!message) {
      return { statusCode: 400, body: JSON.stringify({ error: "Message is required." }) };
    }

    const personaKey = String(body.persona || "guide").toLowerCase();
    const persona = PERSONAS[personaKey] || PERSONAS.guide;
    const history = Array.isArray(body.history) ? body.history.slice(-10) : [];
    const currentScene = body.current_scene ? Number(body.current_scene) : null;
    const sessionId = String(body.session_id || "web").slice(0, 48);
    const inputMode = String(body.input_mode || "text").slice(0, 16);

    const { chapters, digest } = loadContext();
    let sceneNote = "";
    if (currentScene && currentScene >= 1 && currentScene <= chapters.length) {
      const ch = chapters[currentScene - 1];
      sceneNote = `\nThe visitor is viewing Scene ${String(ch.scene_number).padStart(2, "0")} (${ch.part} — ${ch.title}; takeaway: "${ch.soundbite}").`;
    }

    const systemInstruction = `${persona.system}${sceneNote}\n\nDOCUMENTARY REFERENCE (26 scenes):\n${digest}`;
    const contents = history
      .filter((t) => t && String(t.text || "").trim())
      .map((t) => ({
        role: t.role === "assistant" ? "model" : "user",
        parts: [{ text: String(t.text).trim().slice(0, 1000) }],
      }));
    contents.push({ role: "user", parts: [{ text: message }] });

    let replyText = "";
    let usedModel = "";
    let lastError = "";

    for (const model of CHAT_MODELS) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemInstruction }] },
          contents,
          generationConfig: {
            temperature: 0.7,
            maxOutputTokens: 1024,
            thinkingConfig: { thinkingBudget: 0 },
          },
        }),
      });
      const json = await res.json();
      if (res.ok) {
        const text = json?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("").trim();
        if (text) {
          replyText = text;
          usedModel = model;
          break;
        }
      } else {
        lastError = json?.error?.message || `HTTP ${res.status}`;
      }
    }

    if (!replyText) {
      throw new Error(lastError || "No reply returned from Gemini.");
    }

    await logDiscussion({
      timestamp_utc: new Date().toISOString(),
      session_id: sessionId,
      input_mode: inputMode,
      persona: persona.name,
      scene_number: currentScene || "",
      visitor_message: message,
      guide_reply: replyText,
      model: usedModel,
    });

    return {
      statusCode: 200,
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({ reply: replyText, persona: persona.name, model: usedModel }),
    };
  } catch (err) {
    return {
      statusCode: 500,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ error: err?.message || "Unexpected server error" }),
    };
  }
}
