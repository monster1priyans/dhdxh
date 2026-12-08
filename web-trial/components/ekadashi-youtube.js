/*
 * Upload to YouTube straight from the browser with a short-lived access
 * token from the hosted server (YouTube Data API v3):
 *   1. resumable upload of the video with title, description, tags,
 *      privacy or a scheduled time
 *   2. the thumbnail
 *   3. a subtitle track for every language
 * The video never passes through the server, so its size isn't limited by it.
 */

export const CATEGORIES = [
  { v: "1", l: "Film & Animation" },
  { v: "24", l: "Entertainment" },
  { v: "27", l: "Education" },
  { v: "22", l: "People & Blogs" },
];

const noAngles = (t) => String(t || "").replace(/[<>]/g, "");

/** Title, description and tags within YouTube's limits. */
export function tidyMeta({ title, description, tags }) {
  let d = noAngles(description);
  const enc = new TextEncoder();
  while (enc.encode(d).length > 5000) d = d.slice(0, -50);
  const out = [];
  let len = 0;
  for (const raw of tags || []) {
    const t = noAngles(raw).replace(/,/g, " ").trim();
    if (!t) continue;
    const add = t.length + (t.includes(" ") ? 2 : 0) + (out.length ? 1 : 0);
    if (len + add > 480) break;
    out.push(t);
    len += add;
  }
  return { title: noAngles(title).replace(/\s+/g, " ").trim().slice(0, 100), description: d, tags: out };
}

async function ytError(r) {
  let d = null;
  try { d = await r.json(); } catch {}
  const e = d && d.error;
  const reason = e && e.errors && e.errors[0] && e.errors[0].reason;
  const msg = (e && e.message) || `YouTube ${r.status}`;
  if (reason === "quotaExceeded") return "YouTube's daily upload allowance for this Google project is used up — try again tomorrow.";
  if (reason === "uploadLimitExceeded") return "Your channel has reached YouTube's upload limit for now — try again later.";
  return msg + (reason ? ` (${reason})` : "");
}

function putChunk(session, blob, start, onProgress) {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", session);
    xhr.setRequestHeader("Content-Type", blob.type || "video/mp4");
    if (start > 0) xhr.setRequestHeader("Content-Range", `bytes ${start}-${blob.size - 1}/${blob.size}`);
    xhr.upload.onprogress = (e) => { if (onProgress && e.lengthComputable) onProgress((start + e.loaded) / blob.size); };
    xhr.onload = () => resolve({ status: xhr.status, body: xhr.responseText, range: xhr.getResponseHeader("Range") });
    xhr.onerror = () => resolve({ status: 0 });
    xhr.send(start > 0 ? blob.slice(start) : blob);
  });
}

/** Where an interrupted upload stopped: { done, video } or { next } (byte to resume from). */
async function whereStopped(session, size) {
  const r = await fetch(session, { method: "PUT", headers: { "Content-Range": `bytes */${size}` } }).catch(() => null);
  if (!r) return { next: 0 };
  if (r.status === 200 || r.status === 201) return { done: true, video: await r.json() };
  const range = r.headers.get("Range");
  const m = range && /bytes=0-(\d+)/.exec(range);
  return { next: m ? Number(m[1]) + 1 : 0 };
}

/**
 * meta: { title, description, tags, categoryId, privacy: "private"|"unlisted"|"public",
 *         publishAt (ISO, makes it scheduled), madeForKids, synthetic, language }
 * -> the uploaded video resource ({ id, ... })
 */
export async function uploadVideo({ token, apiBase, blob, meta, onProgress }) {
  const t = tidyMeta(meta);
  const body = {
    snippet: {
      title: t.title, description: t.description, tags: t.tags, categoryId: meta.categoryId || "1",
      defaultLanguage: meta.language || "hi", defaultAudioLanguage: meta.language || "hi",
    },
    status: {
      privacyStatus: meta.publishAt ? "private" : meta.privacy || "private",
      selfDeclaredMadeForKids: !!meta.madeForKids,
      containsSyntheticMedia: !!meta.synthetic,
      embeddable: true,
    },
  };
  if (meta.publishAt) body.status.publishAt = meta.publishAt;
  const init = await fetch(`${apiBase}/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Length": String(blob.size),
      "X-Upload-Content-Type": blob.type || "video/mp4",
    },
    body: JSON.stringify(body),
  });
  if (!init.ok) throw new Error(await ytError(init));
  const session = init.headers.get("Location");
  if (!session) throw new Error("YouTube didn't give an upload address — try again.");

  let start = 0;
  for (let attempt = 0; attempt < 5; attempt++) {
    const r = await putChunk(session, blob, start, onProgress);
    if (r.status === 200 || r.status === 201) return JSON.parse(r.body);
    if (r.status >= 400 && r.status < 500 && ![408, 429].includes(r.status)) {
      let msg = `YouTube ${r.status}`;
      try { const d = JSON.parse(r.body); msg = (d.error && d.error.message) || msg; } catch {}
      throw new Error(msg);
    }
    await new Promise((res) => setTimeout(res, 1000 * 2 ** attempt));
    const w = await whereStopped(session, blob.size);
    if (w.done) return w.video;
    start = w.next;
  }
  throw new Error("The upload kept stopping. Check your internet connection and try again.");
}

export async function setThumbnail({ token, apiBase, videoId, blob }) {
  const r = await fetch(`${apiBase}/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(videoId)}&uploadType=media`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": blob.type || "image/jpeg" },
    body: blob,
  });
  if (!r.ok) {
    const m = await ytError(r);
    throw new Error(r.status === 403 ? `${m}. Custom thumbnails need a verified channel (youtube.com/verify).` : m);
  }
}

/** One subtitle track (an .srt text) in a language. */
export async function addCaptions({ token, apiBase, videoId, language, name, srt }) {
  const boundary = "eks" + Math.random().toString(36).slice(2);
  const meta = JSON.stringify({ snippet: { videoId, language, name, isDraft: false } });
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n`,
    `--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n`, srt, `\r\n--${boundary}--`,
  ]);
  const r = await fetch(`${apiBase}/upload/youtube/v3/captions?part=snippet&uploadType=multipart`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": `multipart/related; boundary=${boundary}` },
    body,
  });
  if (!r.ok) throw new Error(await ytError(r));
}
