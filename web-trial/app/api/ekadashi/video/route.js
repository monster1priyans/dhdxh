/*
 * Make one clip with Gemini Omni Flash (Gemini API, Interactions API).
 *   POST { prompt, seconds, aspect, resolution, refs:[{mime,data}] }
 *        -> { id, status:"in_progress" }  (background job), or the finished video itself
 *   GET  ?id=...  -> 202 { status:"in_progress" } | the video (video/mp4) | { status:"failed", error }
 * The API key stays here; the browser only sees job ids and video bytes.
 */
import { config } from "../../../../server/ekadashi/config";
import { hasAccess, denied, json } from "../../../../server/ekadashi/session";
import { createInteraction, getInteraction, mediaOf, failureOf, errorText, streamBuffer } from "../../../../server/ekadashi/gemini";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300; // a direct (non-background) call waits for the whole clip

const RES = ["360p", "720p", "1080p"];

async function sendVideo(media, id) {
  if (media.data) {
    return streamBuffer(Buffer.from(media.data, "base64"), media.mime_type || "video/mp4", { "X-Eks-Id": String(id || "") });
  }
  // URI delivery: fetch it here with the key and pass it on
  const r = await fetch(media.uri, { headers: { "x-goog-api-key": config.geminiKey() } });
  if (!r.ok) return json({ status: "failed", error: `couldn't download the clip (${r.status})` }, 502);
  return new Response(r.body, { headers: { "Content-Type": media.mime_type || r.headers.get("content-type") || "video/mp4", "Cache-Control": "no-store", "X-Eks-Id": String(id || "") } });
}

export async function POST(request) {
  if (!hasAccess(request)) return denied();
  if (!config.geminiKey()) return json({ error: "No GEMINI_API_KEY on the server." }, 501);
  let b = {};
  try { b = await request.json(); } catch { return json({ error: "Invalid JSON body" }, 400); }
  const prompt = String(b.prompt || "").trim().slice(0, 20000);
  if (!prompt) return json({ error: "Missing prompt" }, 400);
  const seconds = Math.max(3, Math.min(15, Math.round(Number(b.seconds) || 10)));
  const refs = (Array.isArray(b.refs) ? b.refs : []).filter((r) => r && r.data && /^image\/(png|jpeg|webp)$/.test(r.mime || "")).slice(0, 6);
  const body = {
    model: config.videoModel(),
    input: refs.length ? [...refs.map((r) => ({ type: "image", data: r.data, mime_type: r.mime })), { type: "text", text: prompt }] : prompt,
    response_format: {
      type: "video",
      aspect_ratio: b.aspect === "9:16" ? "9:16" : "16:9",
      duration: `${seconds}s`,
      resolution: RES.includes(b.resolution) ? b.resolution : "720p",
    },
    background: true,
  };
  let r = await createInteraction(body);
  if (!r.ok && r.status === 400 && /background/i.test(errorText(r.data, r.status))) {
    delete body.background; // this model only runs directly: wait for it here
    r = await createInteraction(body);
  }
  if (!r.ok) return json({ error: errorText(r.data, r.status) }, r.status === 429 ? 429 : r.status >= 500 ? 502 : r.status);
  const inter = r.data || {};
  const fail = failureOf(inter);
  if (fail) return json({ status: "failed", error: String(fail) }, 200);
  if (inter.status === "completed") {
    const media = mediaOf(inter, "video");
    if (!media) return json({ status: "failed", error: "the reply had no video (it may have been blocked by a safety filter)" }, 200);
    return sendVideo(media, inter.id);
  }
  if (!inter.id) return json({ error: "the reply had no job id" }, 502);
  return json({ id: inter.id, status: inter.status || "in_progress" }, 200);
}

export async function GET(request) {
  if (!hasAccess(request)) return denied();
  if (!config.geminiKey()) return json({ error: "No GEMINI_API_KEY on the server." }, 501);
  const id = new URL(request.url).searchParams.get("id");
  if (!id || !/^[\w./-]{1,200}$/.test(id)) return json({ error: "Missing or bad id" }, 400);
  const r = await getInteraction(id);
  if (r.status === 404) return json({ status: "failed", error: "this job is no longer kept by Google — make the clip again" }, 200);
  if (!r.ok) return json({ error: errorText(r.data, r.status) }, r.status === 429 ? 429 : 502);
  const inter = r.data || {};
  const fail = failureOf(inter);
  if (fail) return json({ status: "failed", error: String(fail) }, 200);
  if (inter.status !== "completed") return json({ status: inter.status || "in_progress" }, 202);
  const media = mediaOf(inter, "video");
  if (!media) return json({ status: "failed", error: "the reply had no video (it may have been blocked by a safety filter)" }, 200);
  return sendVideo(media, id);
}
