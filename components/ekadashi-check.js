/*
 * Claude looks at the clips. One frame from the middle of each clip goes to
 * Claude together with the storyboard and the character sheet; the answer
 * says which scene the frame shows and what (if anything) looks wrong.
 * Frames are small JPEGs made in the browser; the clips themselves never
 * leave the device.
 */
import { askClaudeJson, claudeCanSee } from "./ekadashi-ai";
import { once, srcSize } from "./ekadashi-render";

/** The problems Claude may report, with the words the studio shows for each. */
export const ISSUES = {
  scene: "doesn't match its scene",
  face: "a character looks different",
  body: "distorted face or hands",
  text: "words or a logo in the picture",
  broken: "blurry or broken picture",
  modern: "something modern in an ancient story",
};

const MAX_SIDE = 640;
const PER_CALL = 6;

/** A small JPEG of one moment of a clip (or the picture itself). */
export async function grabFrame(clip, video, at = 0.5) {
  let src = clip.img;
  if (clip.kind !== "image") {
    if (video.src !== clip.url) {
      video.src = clip.url;
      if (!(await once(video, "loadedmetadata", 10000))) throw new Error(`couldn't open ${clip.name}`);
    }
    video.currentTime = clip.trimIn + (clip.trimOut - clip.trimIn) * at;
    await once(video, "seeked", 10000);
    src = video;
  }
  const [w, h] = srcSize(src);
  if (!w || !h) throw new Error(`couldn't read a frame of ${clip.name}`);
  const k = Math.min(1, MAX_SIDE / Math.max(w, h));
  const c = document.createElement("canvas");
  c.width = Math.round(w * k); c.height = Math.round(h * k);
  c.getContext("2d").drawImage(src, 0, 0, c.width, c.height);
  return await new Promise((r) => c.toBlob(r, "image/jpeg", 0.82));
}

function checkPrompt(batch, board, chars, ek) {
  const sb = board.length
    ? board.map((b, i) => `Scene ${i + 1}: ${b.title || ""} — ${(b.scene || b.english || "").slice(0, 260)}`).join("\n")
    : "(no storyboard: judge the pictures on their own and give scene 0)";
  const cs = chars && chars.length ? chars.map((c) => `${c.name} — ${(c.desc || "").slice(0, 240)}`).join("\n") : "(none given)";
  const list = batch.map((c, i) => `Image ${i + 1} is the clip placed as scene ${c.scene}.`).join("\n");
  return `You are checking the clips of an AI-made devotional video, the ${ek.en} Ekadashi vrat katha, before it is uploaded to YouTube. Each attached image is one frame from the middle of one clip, in the order listed below.

STORYBOARD (what each scene should show):
${sb}

CHARACTER SHEET:
${cs}

IMAGES:
${list}

For every image, decide which storyboard scene it shows best (its number, or 0 if none fits), how sure you are (0 to 1), and list any problems, using only these codes:
"scene" - it does not show the scene it is placed as
"face" - a character's look clearly differs from the character sheet (face, clothes, colours)
"body" - a distorted face or hands, extra fingers or limbs
"text" - words, letters, subtitles or a logo inside the picture
"broken" - blurry, smeared, glitchy or mostly black
"modern" - modern objects or clothes that don't fit an ancient Puranic story
Judge from this one frame only and be fair: the pictures are stylised 3D animation, so flag only clear problems.

Reply with only a JSON array, one object per image, in order, like:
[{"image":1,"scene":5,"sure":0.8,"issues":[],"note":""}]
"note" is at most 12 plain English words about the main problem, or "".`;
}

function clean(raw, batch, scenes) {
  const arr = Array.isArray(raw) ? raw : raw && Array.isArray(raw.images) ? raw.images : raw && Array.isArray(raw.results) ? raw.results : [];
  const out = {};
  batch.forEach((c, i) => {
    const r = arr.find((x) => x && Number(x.image) === i + 1) || arr[i];
    if (!r || typeof r !== "object") return;
    let scene = Math.round(Number(r.scene) || 0);
    if (scene < 0 || scene > scenes) scene = 0;
    const sure = Math.max(0, Math.min(1, Number(r.sure ?? r.confidence) || 0));
    const issues = (Array.isArray(r.issues) ? r.issues : []).map((x) => String(x).toLowerCase().trim()).filter((x) => ISSUES[x]);
    const uniq = [...new Set(issues)];
    out[c.id] = { scene, sure, issues: uniq, note: String(r.note || "").slice(0, 120), url: c.url };
  });
  return out;
}

/**
 * Checks clips in small groups. onBatch(resultsById, done, total) after each
 * group, so results show as they arrive. Throws (with the results so far
 * already delivered) when Claude can't be asked.
 */
export async function checkClips({ clips, board, chars, ek, onBatch, signal }) {
  const max = await claudeCanSee();
  if (!max) throw new Error("Claude can't look at pictures in this view. Open the studio in the Claude app to use the check");
  const per = Math.max(1, Math.min(PER_CALL, max));
  const video = document.createElement("video");
  video.muted = true; video.playsInline = true; video.preload = "auto";
  let done = 0;
  try {
    for (let i = 0; i < clips.length; i += per) {
      if (signal && signal.aborted) return;
      const batch = clips.slice(i, i + per);
      const images = [];
      for (const c of batch) images.push(await grabFrame(c, video));
      if (signal && signal.aborted) return;
      const raw = await askClaudeJson(checkPrompt(batch, board, chars, ek), { images, signal });
      done += batch.length;
      onBatch(clean(raw, batch, board.length), done, clips.length);
    }
  } finally {
    video.removeAttribute("src");
    try { video.load(); } catch {}
  }
}

/** What a clip's check result means for the list: a move to suggest, and the problems to show. */
export function readCheck(c) {
  const k = c.check;
  if (!k || k.url !== c.url) return null;
  const move = k.scene > 0 && k.scene !== c.scene && k.sure >= 0.6 ? k.scene : 0;
  // "doesn't match its scene" stays only while the clip sits on a scene Claude didn't recognise
  const issues = k.issues.filter((x) => x !== "scene" || (!move && k.scene !== c.scene));
  return { move, issues, note: k.note, ok: !move && !issues.length };
}
