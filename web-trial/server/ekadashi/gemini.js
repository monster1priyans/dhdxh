/*
 * Gemini API calls (Interactions API): video with Gemini Omni Flash, speech
 * with Gemini TTS. Shapes follow Google's docs as of December 2026:
 *   POST {base}/v1beta/interactions          create (optionally "background": true)
 *   GET  {base}/v1beta/interactions/{id}     read back a stored interaction
 * Media comes back inline: steps[type=model_output].content[type=video|audio].data (base64).
 */
import { config } from "./config";

function headers() {
  const h = { "Content-Type": "application/json", "x-goog-api-key": config.geminiKey() };
  const rev = config.geminiRevision();
  if (rev) h["Api-Revision"] = rev;
  return h;
}

/** A readable message from a Gemini error body. */
export function errorText(data, status) {
  const e = data && (data.error || (Array.isArray(data.errors) && data.errors[0]));
  const msg = (e && (e.message || e.code || e.status)) || (typeof data === "string" ? data : "") || `Gemini API ${status}`;
  return String(msg).slice(0, 400);
}

async function call(method, path, body) {
  const res = await fetch(config.geminiBase() + path, { method, headers: headers(), body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { ok: res.ok, status: res.status, data };
}

export const createInteraction = (body) => call("POST", "/v1beta/interactions", body);
export const getInteraction = (id) => call("GET", "/v1beta/interactions/" + encodeURIComponent(id));

/** The last media item of a kind ("video" | "audio") in a finished interaction. */
export function mediaOf(inter, kind) {
  const steps = (inter && inter.steps) || [];
  let found = null;
  for (const st of steps) {
    if (st && st.type === "model_output") {
      for (const c of st.content || []) if (c && c.type === kind && (c.data || c.uri)) found = c;
    }
  }
  if (!found && inter && inter.output_video && kind === "video") found = inter.output_video;
  if (!found && inter && inter.output_audio && kind === "audio") found = inter.output_audio;
  return found;
}

/** A failed interaction's reason, if any. */
export function failureOf(inter) {
  if (!inter) return "no reply";
  if (inter.status === "failed" || inter.status === "cancelled") {
    const e = Array.isArray(inter.errors) && inter.errors[0];
    return (e && (e.message || e.code || e.status)) || `the job ${inter.status}`;
  }
  return null;
}

/** Stream a Buffer back in chunks (streamed responses aren't held to small size limits on hosts like Vercel). */
export function streamBuffer(buf, type, extra = {}) {
  let i = 0;
  const CH = 256 * 1024;
  const stream = new ReadableStream({
    pull(ctrl) {
      if (i >= buf.length) { ctrl.close(); return; }
      ctrl.enqueue(new Uint8Array(buf.buffer, buf.byteOffset + i, Math.min(CH, buf.length - i)));
      i += CH;
    },
  });
  return new Response(stream, { status: 200, headers: { "Content-Type": type, "Content-Length": String(buf.length), "Cache-Control": "no-store", ...extra } });
}

/** Raw 16-bit PCM (audio/l16) -> a playable WAV file. */
export function pcmToWav(pcm, rate = 24000, channels = 1) {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + pcm.length, 4); h.write("WAVE", 8);
  h.write("fmt ", 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(channels, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * channels * 2, 28); h.writeUInt16LE(channels * 2, 32); h.writeUInt16LE(16, 34);
  h.write("data", 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}
