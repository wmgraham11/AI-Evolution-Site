import { getStore } from "@netlify/blobs";

function csvCell(val) {
  const str = String(val ?? "");
  return /[",\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

function toCsv(columns, rows) {
  const lines = [columns.join(",")];
  for (const row of rows) {
    lines.push(columns.map((c) => csvCell(row[c])).join(","));
  }
  return "\ufeff" + lines.join("\r\n") + "\r\n";
}

export async function handler(event) {
  const type = event.queryStringParameters?.type === "reflections" ? "reflections" : "discussions";
  const store = getStore("documentary-logs");

  try {
    if (type === "reflections") {
      const items = (await store.get("reflections", { type: "json" })) || [];
      const rows = items.map((r) => ({
        timestamp_utc: r.created_at || "",
        name: r.name || "",
        role: r.role || "",
        message: r.message || "",
      }));
      const csv = toCsv(["timestamp_utc", "name", "role", "message"], rows);
      return {
        statusCode: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="reflections_log.csv"',
          "Cache-Control": "no-store",
        },
        body: csv,
      };
    }

    const items = (await store.get("discussions", { type: "json" })) || [];
    const cols = [
      "timestamp_utc",
      "session_id",
      "input_mode",
      "persona",
      "scene_number",
      "visitor_message",
      "guide_reply",
      "model",
    ];
    const csv = toCsv(cols, items);
    return {
      statusCode: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="discussions_log.csv"',
        "Cache-Control": "no-store",
      },
      body: csv,
    };
  } catch (err) {
    return { statusCode: 500, body: JSON.stringify({ error: err?.message || "Export failed" }) };
  }
}
