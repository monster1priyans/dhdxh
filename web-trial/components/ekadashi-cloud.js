/*
 * The hosted studio's server services (your keys stay on the server):
 * making clips (Gemini Omni Flash), AI voices (Gemini TTS / ElevenLabs) and
 * YouTube upload sign-in. The in-Claude build swaps this file for
 * build-artifact/ekadashi-cloud.artifact.js, where none of this exists.
 */
const API = "/api/ekadashi";

async function errorOf(r) {
  try { const d = await r.json(); return d.error || `server ${r.status}`; } catch { return `server ${r.status}`; }
}

/** What this server can do: { hosted, locked, video, voice, youtube, protected } */
export async function cloudStatus() {
  try {
    const r = await fetch(API + "/status", { cache: "no-store" });
    if (!r.ok) return { hosted: false };
    const d = await r.json();
    return d && d.hosted ? d : { hosted: false };
  } catch {
    return { hosted: false };
  }
}

export async function unlock(code) {
  const r = await fetch(API + "/unlock", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) });
  if (!r.ok) throw new Error(await errorOf(r));
  return true;
}

/** Reads a clip reply: the finished video, a job still running, or a failure. */
async function clipReply(r) {
  const type = r.headers.get("content-type") || "";
  if (r.ok && type.startsWith("video/")) return { blob: await r.blob(), id: r.headers.get("x-eks-id") || null };
  let d = {};
  try { d = await r.json(); } catch {}
  if (r.status === 202 || (r.ok && d.status === "in_progress")) return { id: d.id || null, running: true };
  if (r.ok && d.status === "failed") return { error: d.error || "the clip couldn't be made" };
  const e = new Error(d.error || `server ${r.status}`);
  e.status = r.status;
  throw e;
}

/** Start one clip. -> { id, running } | { blob } | { error } */
export async function startClip({ prompt, seconds, aspect, resolution, refs }) {
  const r = await fetch(API + "/video", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt, seconds, aspect, resolution, refs }),
  });
  return clipReply(r);
}

/** Check a running clip. -> { running } | { blob } | { error } */
export async function checkClip(id) {
  const r = await fetch(`${API}/video?id=${encodeURIComponent(id)}`, { cache: "no-store" });
  return clipReply(r);
}

export async function voiceList() {
  const r = await fetch(API + "/voice", { cache: "no-store" });
  if (!r.ok) throw new Error(await errorOf(r));
  return r.json();
}

/** One spoken line -> an audio Blob. */
export async function makeVoice({ provider, text, voice, style }) {
  const r = await fetch(API + "/voice", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ provider, text, voice, style }) });
  if (!r.ok) {
    const e = new Error(await errorOf(r));
    e.status = r.status;
    throw e;
  }
  return r.blob();
}

export function ytConnectUrl(returnPath) {
  return `${API}/youtube/auth?return=${encodeURIComponent(returnPath || "/ekadashi")}`;
}

/** -> { access_token, expires_in, channel, apiBase } */
export async function ytToken() {
  const r = await fetch(API + "/youtube/token", { cache: "no-store" });
  if (!r.ok) {
    let d = {};
    try { d = await r.json(); } catch {}
    const e = new Error(d.error || `server ${r.status}`);
    e.code = d.code;
    throw e;
  }
  return r.json();
}

export async function ytDisconnect() {
  await fetch(API + "/youtube/logout", { method: "POST" });
}
