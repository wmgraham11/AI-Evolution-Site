const VOICES = {
  guide: { voice: "Vindemiatrix", style: "Warm, thoughtful, grounded American documentary host in conversation." },
  david: { voice: "Charon", style: "Mature 55-year-old American male documentary narrator, warm and conversational." },
  sarah: { voice: "Vindemiatrix", style: "Mature 55-year-old American woman, warm alto, compassionate and grounded." },
  emma: { voice: "Zephyr", style: "Bright, thoughtful 15-year-old American teenage girl, natural and authentic." },
};

function pcm16ToWav(pcmBuffer, sampleRate = 24000) {
  const header = Buffer.alloc(44);
  const dataLen = pcmBuffer.length;
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + dataLen, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(dataLen, 40);
  return Buffer.concat([header, pcmBuffer]);
}

export async function handler(event) {
  if (event.httpMethod !== "POST") {
    return { statusCode: 405, body: JSON.stringify({ error: "Method not allowed" }) };
  }
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return { statusCode: 500, body: JSON.stringify({ error: "GEMINI_API_KEY is not configured." }) };
  }

  try {
    const body = JSON.parse(event.body || "{}");
    const text = String(body.text || "").trim().slice(0, 650);
    if (!text) return { statusCode: 400, body: JSON.stringify({ error: "Text is required." }) };

    const spec = VOICES[String(body.persona || "guide").toLowerCase()] || VOICES.guide;
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash-tts:generateContent?key=${encodeURIComponent(apiKey)}`;

    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text, speechMetadata: { style: spec.style } }] }],
        generationConfig: {
          responseModalities: ["AUDIO"],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: spec.voice } } },
        },
      }),
    });

    const json = await res.json();
    if (!res.ok) throw new Error(json?.error?.message || `HTTP ${res.status}`);

    const b64 = json?.candidates?.[0]?.content?.parts?.find((p) => p?.inlineData?.data)?.inlineData?.data;
    if (!b64) throw new Error("No audio payload returned.");

    let buf = Buffer.from(b64, "base64");
    if (buf.subarray(0, 4).toString("ascii") !== "RIFF") {
      buf = pcm16ToWav(buf, 24000);
    }

    return {
      statusCode: 200,
      headers: { "Content-Type": "audio/wav", "Cache-Control": "no-store" },
      body: buf.toString("base64"),
      isBase64Encoded: true,
    };
  } catch (err) {
    return {
      statusCode: 500,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ error: err?.message || "TTS error" }),
    };
  }
}
