/*
 * AI voices for scene lines.
 *   GET  -> { gemini: [{id,label}], elevenlabs: [{id,label}] }
 *   POST { provider:"gemini"|"elevenlabs", text, voice, style } -> audio (wav or mp3)
 * Gemini TTS through the Interactions API (language is detected from the text);
 * ElevenLabs when ELEVENLABS_API_KEY is set.
 */
import { config } from "../../../../server/ekadashi/config";
import { hasAccess, denied, json } from "../../../../server/ekadashi/session";
import { createInteraction, mediaOf, failureOf, errorText, pcmToWav } from "../../../../server/ekadashi/gemini";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const GEMINI_VOICES = [
  ["Charon", "Informative"], ["Sadaltager", "Knowledgeable"], ["Gacrux", "Mature"], ["Iapetus", "Clear"], ["Orus", "Firm"],
  ["Algenib", "Gravelly"], ["Rasalgethi", "Informative"], ["Alnilam", "Firm"], ["Schedar", "Even"], ["Achird", "Friendly"],
  ["Sulafat", "Warm"], ["Vindemiatrix", "Gentle"], ["Achernar", "Soft"], ["Kore", "Firm"], ["Aoede", "Breezy"],
  ["Leda", "Youthful"], ["Despina", "Smooth"], ["Algieba", "Smooth"], ["Erinome", "Clear"], ["Umbriel", "Easy-going"],
  ["Callirrhoe", "Easy-going"], ["Enceladus", "Breathy"], ["Zephyr", "Bright"], ["Autonoe", "Bright"], ["Puck", "Upbeat"],
  ["Laomedeia", "Upbeat"], ["Pulcherrima", "Forward"], ["Zubenelgenubi", "Casual"], ["Sadachbia", "Lively"], ["Fenrir", "Excitable"],
];

export async function GET(request) {
  if (!hasAccess(request)) return denied();
  const out = { gemini: [], elevenlabs: [] };
  if (config.geminiKey()) out.gemini = GEMINI_VOICES.map(([id, d]) => ({ id, label: `${id} — ${d}` }));
  if (config.elevenKey()) {
    try {
      const r = await fetch(config.elevenBase() + "/v1/voices", { headers: { "xi-api-key": config.elevenKey() } });
      const d = await r.json();
      out.elevenlabs = (d.voices || []).map((v) => ({ id: v.voice_id, label: v.name + (v.labels && v.labels.accent ? ` — ${v.labels.accent}` : "") })).slice(0, 100);
    } catch {}
  }
  return json(out);
}

export async function POST(request) {
  if (!hasAccess(request)) return denied();
  let b = {};
  try { b = await request.json(); } catch { return json({ error: "Invalid JSON body" }, 400); }
  const text = String(b.text || "").trim().slice(0, 1500);
  if (!text) return json({ error: "Missing text" }, 400);
  const style = String(b.style || "").trim().slice(0, 300);

  if (b.provider === "elevenlabs") {
    if (!config.elevenKey()) return json({ error: "No ELEVENLABS_API_KEY on the server." }, 501);
    const voice = String(b.voice || "").replace(/[^\w-]/g, "");
    if (!voice) return json({ error: "Pick an ElevenLabs voice" }, 400);
    const r = await fetch(`${config.elevenBase()}/v1/text-to-speech/${voice}?output_format=mp3_44100_128`, {
      method: "POST",
      headers: { "xi-api-key": config.elevenKey(), "Content-Type": "application/json", Accept: "audio/mpeg" },
      body: JSON.stringify({ text, model_id: config.elevenModel(), voice_settings: { stability: 0.5, similarity_boost: 0.75 } }),
    });
    if (!r.ok) { let d = null; try { d = await r.json(); } catch {} return json({ error: (d && d.detail && (d.detail.message || d.detail)) || `ElevenLabs ${r.status}` }, r.status === 429 ? 429 : 502); }
    return new Response(r.body, { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store" } });
  }

  if (!config.geminiKey()) return json({ error: "No GEMINI_API_KEY on the server." }, 501);
  const voice = GEMINI_VOICES.some(([id]) => id === b.voice) ? b.voice : "Charon";
  const item = { type: "text", text };
  if (style) item.annotations = [{ type: "speech_metadata", style }];
  const r = await createInteraction({
    model: config.ttsModel(),
    input: [{ type: "user_input", content: [item] }],
    response_format: { type: "audio", mime_type: "audio/wav" },
    generation_config: { speech_config: [{ voice }] },
  });
  if (!r.ok) return json({ error: errorText(r.data, r.status) }, r.status === 429 ? 429 : 502);
  const fail = failureOf(r.data);
  if (fail) return json({ error: String(fail) }, 502);
  const media = mediaOf(r.data, "audio");
  if (!media || !media.data) return json({ error: "the reply had no audio" }, 502);
  let buf = Buffer.from(media.data, "base64");
  let type = media.mime_type || "audio/wav";
  if (/^audio\/(l16|pcm)/i.test(type) || (buf.subarray(0, 4).toString() !== "RIFF" && !/mpeg|ogg|mp3/i.test(type))) {
    const m = /rate=(\d+)/i.exec(type);
    buf = pcmToWav(buf, m ? Number(m[1]) : 24000); // headerless PCM: wrap it so browsers can play it
    type = "audio/wav";
  }
  return new Response(buf, { headers: { "Content-Type": type, "Content-Length": String(buf.length), "Cache-Control": "no-store" } });
}
