/*
 * Shared by Final Cut (preview, real-time export) and the fast exporter:
 * video sizes, the timeline (cards, transitions, subtitles, chapters) and
 * every drawing routine, so a frame looks the same however it is made.
 */

/* ---- sizes, fonts, small helpers ------------------------------------ */
export const FORMATS = {
  "1080": { w: 1920, h: 1080, vbps: 6000000, label: "1080p" },
  "720": { w: 1280, h: 720, vbps: 3500000, label: "720p" },
  short: { w: 1080, h: 1920, vbps: 6000000, label: "Shorts 9:16" },
};

// Devanagari first, then the other Indian scripts (each font only covers its own script)
export const FONT_HI = `"Noto Sans Devanagari", "Noto Sans Bengali", "Noto Sans Gujarati", "Noto Sans Gurmukhi", "Noto Sans Tamil", "Noto Sans Telugu", "Noto Sans Kannada", "Noto Sans Malayalam", "Noto Sans Oriya", "Tiro Devanagari Hindi", "Mukta", system-ui, sans-serif`;

export const pad2 = (n) => String(n).padStart(2, "0");
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const r1 = (x) => Math.round(x * 10) / 10;
export const fmtSec = (x) => r1(x).toFixed(1) + "s";
export function fmtClock(sec) {
  const s = Math.max(0, Math.round(sec || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}:${pad2(m)}:${pad2(r)}` : `${m}:${pad2(r)}`;
}
export function fmtSrtTime(t) {
  const ms = Math.max(0, Math.round(t * 1000));
  return `${pad2(Math.floor(ms / 3600000))}:${pad2(Math.floor((ms % 3600000) / 60000))}:${pad2(Math.floor((ms % 60000) / 1000))},${String(ms % 1000).padStart(3, "0")}`;
}

export function once(el, ev, ms) {
  return new Promise((res) => {
    let timer;
    const f = () => { clearTimeout(timer); el.removeEventListener(ev, f); res(true); };
    el.addEventListener(ev, f);
    timer = setTimeout(() => { el.removeEventListener(ev, f); res(false); }, ms);
  });
}

/** Wait for the fonts drawn on the video; `sample` (the subtitles, say) also loads other scripts' fonts. */
export async function loadFonts(sample) {
  if (typeof document === "undefined" || !document.fonts || !document.fonts.load) return;
  const faces = ["500", "600", "700", "800"].map((w) => `${w} 40px "Noto Sans Devanagari"`);
  const jobs = faces.map((f) => document.fonts.load(f, "अआकथा Aa").catch(() => {}));
  if (sample && /[\u0980-\u0DFF]/.test(sample)) {
    ["600", "800"].forEach((w) => jobs.push(document.fonts.load(`${w} 40px ${FONT_HI}`, sample).catch(() => {})));
  }
  await Promise.race([Promise.all(jobs), new Promise((r) => setTimeout(r, 3500))]);
}

/* ================================================================== */
/*  Timeline                                                           */
/* ================================================================== */
/**
 * parts: intro card → clips → end card, each with start/len on the final
 * timeline plus fade lengths. Crossfades overlap neighbours; dips don't.
 */
export function buildTimeline(clips, s, texts) {
  const parts = [];
  if (s.intro && (s.introTitle || "").trim()) parts.push({ kind: "card", len: s.introDur, title: s.introTitle, sub: s.introSub });
  if (s.shlokaOn && (s.shlokaText || "").trim()) parts.push({ kind: "card", variant: "shloka", len: s.shlokaDur || 6, title: s.shlokaText, sub: s.shlokaMeaning || "" });
  clips.forEach((c) => {
    const tx = texts(c.scene);
    const lines = tx.lines || { hi: tx.hi, en: tx.en };
    parts.push({
      kind: "clip", clip: c, len: Math.max(0.5, c.trimOut - c.trimIn),
      title: tx.chapter || tx.title, hi: tx.hi, en: tx.en, lines,
      sub: s.subs && s.subs !== "off" ? lines[s.subs] || "" : "",
      voice: c.voice || null,
    });
  });
  if (s.outro && (s.outroTitle || "").trim()) parts.push({ kind: "card", len: s.outroDur, title: s.outroTitle, sub: s.outroSub });

  const mode = s.transition;
  const d = mode === "cut" ? 0 : s.transDur;
  let t = 0;
  parts.forEach((p, i) => {
    const prev = parts[i - 1];
    const ov = i > 0 && d > 0 ? Math.min(mode === "fade" ? d : d / 2, p.len / 3, prev.len / 3) : 0;
    p.fi = i === 0 ? Math.min(0.5, p.len / 3) : ov; // the first part rises from black
    p.ov = mode === "fade" ? ov : 0;
    t -= p.ov;
    p.start = t;
    t += p.len;
  });
  parts.forEach((p, i) => {
    const next = parts[i + 1];
    p.fo = !next ? Math.min(0.8, p.len / 3) : mode === "dip" ? next.fi : 0; // picture fade-out
    p.afo = !next ? p.fo : mode === "fade" ? next.ov : p.fo; // sound fade-out
  });
  return { parts, total: Math.max(0, t) };
}

export function visAlpha(p, t) {
  const a = p.fi > 0 ? clamp((t - p.start) / p.fi, 0, 1) : 1;
  const b = p.fo > 0 ? clamp((p.start + p.len - t) / p.fo, 0, 1) : 1;
  return Math.min(a, b);
}
export function audAlpha(p, t) {
  const a = p.fi > 0 ? clamp((t - p.start) / p.fi, 0, 1) : 1;
  const b = p.afo > 0 ? clamp((p.start + p.len - t) / p.afo, 0, 1) : 1;
  return Math.min(a, b);
}
/** When a clip's subtitle is on screen: switches at the middle of a crossfade. */
export function subWindow(parts, i) {
  const p = parts[i], next = parts[i + 1];
  return [p.start + (p.ov || 0) / 2, p.start + p.len - (next ? (next.ov || 0) / 2 : 0)];
}

export function makeSrt(parts, lang) {
  const rows = [];
  parts.forEach((p, i) => {
    if (p.kind !== "clip") return;
    const text = (p.lines && p.lines[lang]) || (lang === "hi" ? p.hi : lang === "en" ? p.en : "");
    if (!text) return;
    const [a, b] = subWindow(parts, i);
    rows.push(`${rows.length + 1}\n${fmtSrtTime(a)} --> ${fmtSrtTime(Math.max(a + 0.3, b - 0.05))}\n${text}\n`);
  });
  return rows.join("\n");
}

/** YouTube chapters: first at 0:00, at least 3, each 10 s or longer. */
export function makeChapters(parts, total) {
  const cps = parts.filter((p) => p.kind === "clip");
  const n = cps.length;
  const k = Math.min(clamp(Math.round(total / 50), 3, 10), Math.floor(n / 2));
  if (k < 3) return [];
  const raw = [];
  for (let i = 0; i < k; i++) {
    const p = cps[Math.floor((i * n) / k)];
    raw.push({ t: i === 0 ? 0 : p.start, title: p.title || "Scene " + p.clip.scene });
  }
  const ok = [raw[0]];
  for (let i = 1; i < raw.length; i++) {
    if (raw[i].t - ok[ok.length - 1].t >= 10 && total - raw[i].t >= 10) ok.push(raw[i]);
  }
  return ok.length >= 3 ? ok : [];
}

/* ================================================================== */
/*  Drawing                                                            */
/* ================================================================== */
/*
 * Corner mark (a logo the video tool stamps on every clip). `mark` is
 * { corner: "br"|"bl"|"tr"|"tl", size: fraction of the clip's shorter
 * side, method: "zoom"|"blur" } or null.
 * zoom: crop a thin strip on the mark's side (the smaller of the two that
 *       removes it), keeping the aspect ratio, so the mark is simply gone.
 * blur: draw the full frame, then soften the corner with a feathered blur.
 */
export function srcRect(vw, vh, mark) {
  if (!mark || mark.method !== "zoom") return [0, 0, vw, vh];
  const px = mark.size * Math.min(vw, vh);
  const fx = px / vw, fy = px / vh;
  const right = mark.corner[1] === "r", bottom = mark.corner[0] === "b";
  if (fx <= fy) return [right ? 0 : vw * fx, (vh * fx) / 2, vw * (1 - fx), vh * (1 - fx)];
  return [(vw * fy) / 2, bottom ? 0 : vh * fy, vw * (1 - fy), vh * (1 - fy)];
}

/** The corner box (in canvas pixels) for a clip drawn at dx,dy,dw,dh, clipped to the canvas. */
export function markBox(dx, dy, dw, dh, mark, W, H) {
  const px = mark.size * Math.min(dw, dh);
  const right = mark.corner[1] === "r", bottom = mark.corner[0] === "b";
  const x = right ? dx + dw - px : dx, y = bottom ? dy + dh - px : dy;
  const x0 = Math.max(0, x), y0 = Math.max(0, y), x1 = Math.min(W, x + px), y1 = Math.min(H, y + px);
  return x1 - x0 < 2 || y1 - y0 < 2 ? null : { x: x0, y: y0, w: x1 - x0, h: y1 - y0, right, bottom };
}

let _tiny = null, _patch = null;
export function blurMark(g, dx, dy, dw, dh, mark, W, H) {
  if (!mark || mark.method !== "blur") return;
  const b = markBox(dx, dy, dw, dh, mark, W, H);
  if (!b) return;
  if (!_tiny) { _tiny = document.createElement("canvas"); _patch = document.createElement("canvas"); }
  const bw = Math.ceil(b.w), bh = Math.ceil(b.h);
  _patch.width = bw; _patch.height = bh;
  const pg = _patch.getContext("2d");
  pg.imageSmoothingEnabled = true;
  // fill the box only from the picture around it, never from the mark itself:
  // the strip beside it stretched across, blended with the strip above (or below) it
  const sw = Math.max(2, Math.round(b.w * 0.25)), sh = Math.max(2, Math.round(b.h * 0.25));
  const sx = clamp(b.right ? b.x - sw : b.x + b.w, 0, W - sw);
  const sy = clamp(b.bottom ? b.y - sh : b.y + b.h, 0, H - sh);
  pg.drawImage(g.canvas, sx, b.y, sw, b.h, 0, 0, bw, bh);
  pg.globalAlpha = 0.5;
  pg.drawImage(g.canvas, b.x, sy, b.w, sh, 0, 0, bw, bh);
  pg.globalAlpha = 1;
  // soften the streaks: shrink to a few pixels and stretch back
  _tiny.width = 8; _tiny.height = Math.max(2, Math.round((8 * bh) / bw));
  _tiny.getContext("2d").drawImage(_patch, 0, 0, _tiny.width, _tiny.height);
  pg.clearRect(0, 0, bw, bh);
  pg.drawImage(_tiny, 0, 0, _tiny.width, _tiny.height, 0, 0, bw, bh);
  // feather the two sides that face the middle of the picture
  pg.globalCompositeOperation = "destination-in";
  const fade = (grad) => { grad.addColorStop(0, "rgba(0,0,0,0)"); grad.addColorStop(0.25, "rgba(0,0,0,1)"); grad.addColorStop(1, "rgba(0,0,0,1)"); return grad; };
  pg.fillStyle = fade(pg.createLinearGradient(b.right ? 0 : bw, 0, b.right ? bw : 0, 0));
  pg.fillRect(0, 0, bw, bh);
  pg.fillStyle = fade(pg.createLinearGradient(0, b.bottom ? 0 : bh, 0, b.bottom ? bh : 0));
  pg.fillRect(0, 0, bw, bh);
  pg.globalCompositeOperation = "source-over";
  const a = g.globalAlpha;
  g.globalAlpha = 1;
  g.drawImage(_patch, b.x, b.y, b.w, b.h);
  g.globalAlpha = a;
}

/** Pixel size of anything drawable: a <video>, a decoded VideoFrame, a picture or a canvas. */
export function srcSize(src) {
  return [src.videoWidth || src.displayWidth || src.naturalWidth || src.width || 0, src.videoHeight || src.displayHeight || src.naturalHeight || src.height || 0];
}

export function drawCover(g, src, W, H, mark) {
  const [vw, vh] = srcSize(src);
  if (!vw || !vh) return null;
  const [sx, sy, sw, sh] = srcRect(vw, vh, mark);
  const s = Math.max(W / sw, H / sh), dw = sw * s, dh = sh * s, dx = (W - dw) / 2, dy = (H - dh) / 2;
  g.drawImage(src, sx, sy, sw, sh, dx, dy, dw, dh);
  blurMark(g, dx, dy, dw, dh, mark, W, H);
  return { dx, dy, dw, dh };
}

let _soft = null;
/** Fill the frame with a soft, darkened copy of the picture (for clips that don't fill the frame). */
function softBackdrop(g, src, W, H) {
  if (!_soft) { _soft = document.createElement("canvas"); _soft.width = 32; _soft.height = 18; }
  _soft.getContext("2d").drawImage(src, 0, 0, 32, 18);
  g.imageSmoothingEnabled = true;
  g.drawImage(_soft, 0, 0, W, H);
  g.fillStyle = "rgba(0,0,0,.45)";
  g.fillRect(0, 0, W, H);
}
/** Draws a clip frame; returns where it landed on the canvas. */
export function drawVideo(g, v, W, H, fit, mark) {
  const [vw, vh] = srcSize(v);
  if (!vw || !vh) return null;
  if (fit === "cover") return drawCover(g, v, W, H, mark);
  const [sx, sy, sw, sh] = srcRect(vw, vh, mark);
  if (Math.abs(sw / sh - W / H) / (W / H) > 0.03) softBackdrop(g, v, W, H);
  const s = Math.min(W / sw, H / sh), dw = sw * s, dh = sh * s, dx = (W - dw) / 2, dy = (H - dh) / 2;
  g.drawImage(v, sx, sy, sw, sh, dx, dy, dw, dh);
  blurMark(g, dx, dy, dw, dh, mark, W, H);
  return { dx, dy, dw, dh };
}

export function wrapLines(g, text, maxW) {
  const words = String(text || "").trim().split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = "";
  for (const w of words) {
    const t = cur ? cur + " " + w : w;
    if (!cur || g.measureText(t).width <= maxW) cur = t;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  return lines;
}
export function fitText(g, text, maxW, size, weight, maxLines, minSize) {
  let s = size;
  for (;;) {
    g.font = `${weight} ${Math.round(s)}px ${FONT_HI}`;
    const lines = wrapLines(g, text, maxW);
    if (lines.length <= maxLines || s <= minSize) return { lines: lines.slice(0, maxLines), size: Math.round(s) };
    s *= 0.9;
  }
}

/* ---- cached drawings: text and cards are painted once, then pasted ---- */
// Shaping Hindi text and painting gradients every frame is slow (very slow without
// graphics hardware), so each subtitle, card and overlay is drawn once into its own
// canvas and reused while it is on screen.
const _cache = new Map();
function cachedCanvas(key, w, h, paint, max = 32) {
  let c = _cache.get(key);
  if (c) { _cache.delete(key); _cache.set(key, c); return c; }
  c = document.createElement("canvas");
  c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h));
  paint(c.getContext("2d"));
  _cache.set(key, c);
  while (_cache.size > max) _cache.delete(_cache.keys().next().value);
  return c;
}
let _scratch = null;
function scratch() {
  if (!_scratch) _scratch = document.createElement("canvas").getContext("2d");
  return _scratch;
}

export function drawCard(g, p, W, H, local) {
  if (p.variant === "shloka") return drawShlokaCard(g, p, W, H, local);
  const u = Math.min(W, H);
  const bg = cachedCanvas(`card-bg|${W}x${H}`, W, H, (x) => {
    const grd = x.createRadialGradient(W / 2, H * 0.4, 0, W / 2, H * 0.4, Math.max(W, H) * 0.75);
    grd.addColorStop(0, "#3A2860"); grd.addColorStop(0.55, "#1E1436"); grd.addColorStop(1, "#0E0819");
    x.fillStyle = grd; x.fillRect(0, 0, W, H);
    const glow = x.createRadialGradient(W / 2, H * 0.44, 0, W / 2, H * 0.44, u * 0.5);
    glow.addColorStop(0, "rgba(230,174,55,0.26)"); glow.addColorStop(1, "rgba(230,174,55,0)");
    x.fillStyle = glow; x.fillRect(0, 0, W, H);
  });
  const fg = cachedCanvas(`card-fg|${W}x${H}|${p.title}|${p.sub || ""}`, W, H, (x) => {
    x.textAlign = "center"; x.textBaseline = "middle";
    const t = fitText(x, p.title, W * 0.84, u * 0.11, 700, 2, u * 0.05);
    const lh = t.size * 1.3;
    const subSize = Math.round(u * 0.045);
    const blockH = t.lines.length * lh + subSize * 2.4;
    const y0 = H / 2 - blockH / 2 + lh / 2;
    x.font = `700 ${t.size}px ${FONT_HI}`;
    x.fillStyle = "#F1D08A"; x.shadowColor = "rgba(230,174,55,0.55)"; x.shadowBlur = u * 0.03;
    t.lines.forEach((ln, i) => x.fillText(ln, W / 2, y0 + i * lh));
    x.shadowBlur = 0;
    const yl = y0 + (t.lines.length - 1) * lh + lh * 0.72;
    x.strokeStyle = "rgba(230,174,55,0.7)"; x.lineWidth = Math.max(1, u * 0.003);
    x.beginPath();
    x.moveTo(W / 2 - u * 0.17, yl); x.lineTo(W / 2 - u * 0.025, yl);
    x.moveTo(W / 2 + u * 0.025, yl); x.lineTo(W / 2 + u * 0.17, yl);
    x.stroke();
    x.fillStyle = "#DB5B22"; x.beginPath(); x.arc(W / 2, yl, u * 0.008, 0, Math.PI * 2); x.fill();
    if (p.sub) {
      x.font = `500 ${subSize}px ${FONT_HI}`; x.fillStyle = "#EFE6D2";
      x.fillText(p.sub, W / 2, yl + subSize * 1.35, W * 0.9);
    }
  }, 32);
  g.drawImage(bg, 0, 0, W, H);
  // the words drift a little closer while the card is on screen
  const zoom = 1 + 0.035 * clamp(local / Math.max(1, p.len), 0, 1);
  g.drawImage(fg, (W - W * zoom) / 2, (H - H * zoom) / 2, W * zoom, H * zoom);
}

export function drawSubtitle(g, text, W, H, alpha) {
  const u = Math.min(W, H);
  const portrait = H > W;
  const m = scratch();
  const t = fitText(m, text, W * 0.86, u * (portrait ? 0.058 : 0.05), 600, 3, u * 0.03);
  const lh = t.size * 1.32;
  const pad = t.size * 0.45;
  const blockH = pad + t.size * 1.15 + (t.lines.length - 1) * lh + pad;
  const block = cachedCanvas(`sub|${W}x${H}|${text}`, W, blockH, (x) => {
    x.textAlign = "center"; x.textBaseline = "alphabetic";
    x.font = `600 ${t.size}px ${FONT_HI}`;
    x.lineJoin = "round"; x.lineWidth = Math.max(2, t.size * 0.16);
    x.strokeStyle = "rgba(0,0,0,0.85)"; x.fillStyle = "#FFFFFF";
    t.lines.forEach((ln, i) => {
      const y = blockH - pad - (t.lines.length - 1 - i) * lh;
      x.strokeText(ln, W / 2, y);
      x.fillText(ln, W / 2, y);
    });
  });
  const bottom = H - (portrait ? H * 0.2 : H * 0.075);
  g.save();
  g.globalAlpha = alpha;
  g.drawImage(block, 0, bottom - (blockH - pad));
  g.restore();
}

export function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/* ---- thumbnails: four looks ------------------------------------------ */
export const THUMB_STYLES = [
  { v: "side", l: "Side title" },
  { v: "center", l: "Big centre" },
  { v: "frame", l: "Framed" },
  { v: "band", l: "Bottom band" },
];
const PILL = "एकादशी व्रत कथा";

function thumbPill(g, H, x, y, align) {
  g.font = `700 ${Math.round(H * 0.045)}px ${FONT_HI}`;
  g.textBaseline = "middle"; g.textAlign = "left";
  const pw = g.measureText(PILL).width + H * 0.06, ph = H * 0.085;
  const px = align === "center" ? x - pw / 2 : align === "right" ? x - pw : x;
  g.fillStyle = "#DB5B22"; roundRect(g, px, y, pw, ph, ph / 2); g.fill();
  g.fillStyle = "#FFF5E6"; g.fillText(PILL, px + H * 0.03, y + ph * 0.51);
}

/** Big gold title lines with a dark outline; returns the y just under the last line. */
function thumbTitle(g, t, x, yMid, align) {
  const lh = t.size * 1.18;
  const y0 = yMid - ((t.lines.length - 1) * lh) / 2;
  g.font = `800 ${t.size}px ${FONT_HI}`;
  g.textAlign = align; g.textBaseline = "middle";
  g.lineJoin = "round"; g.lineWidth = t.size * 0.14; g.strokeStyle = "rgba(20,8,0,0.92)";
  t.lines.forEach((ln, i) => {
    const y = y0 + i * lh;
    g.strokeText(ln, x, y);
    const gold = g.createLinearGradient(0, y - t.size / 2, 0, y + t.size / 2);
    gold.addColorStop(0, "#FFF1C4"); gold.addColorStop(1, "#E6AE37");
    g.fillStyle = gold; g.fillText(ln, x, y);
  });
  return y0 + (t.lines.length - 1) * lh + t.size / 2;
}

function thumbSub(g, H, sub, x, y, align, maxW, color = "#FFFFFF") {
  if (!sub) return;
  g.font = `600 ${Math.round(H * 0.055)}px ${FONT_HI}`;
  g.textAlign = align; g.textBaseline = "middle";
  g.lineJoin = "round"; g.lineWidth = H * 0.012; g.strokeStyle = "rgba(20,8,0,0.9)";
  g.strokeText(sub, x, y, maxW);
  g.fillStyle = color; g.fillText(sub, x, y, maxW);
}

/**
 * A YouTube thumbnail: a frame of the video with the title on it.
 * style: "side" (title on the left over a shade), "center" (huge title in the middle),
 * "frame" (gold border, title at the bottom), "band" (saffron band along the bottom).
 */
export function drawThumb(g, v, W, H, title, sub, mark, style = "side") {
  g.globalAlpha = 1;
  g.fillStyle = "#150D28"; g.fillRect(0, 0, W, H);
  if (v && srcSize(v)[0]) drawCover(g, v, W, H, mark);
  title = title || "";

  if (style === "center") {
    const vig = g.createRadialGradient(W / 2, H / 2, H * 0.2, W / 2, H / 2, W * 0.62);
    vig.addColorStop(0, "rgba(12,6,24,0.25)"); vig.addColorStop(1, "rgba(12,6,24,0.85)");
    g.fillStyle = vig; g.fillRect(0, 0, W, H);
    thumbPill(g, H, W / 2, H * 0.07, "center");
    const t = fitText(g, title, W * 0.9, H * 0.2, 800, 2, H * 0.08);
    const end = thumbTitle(g, t, W / 2, H * 0.52, "center");
    thumbSub(g, H, sub, W / 2, Math.min(H * 0.92, end + H * 0.08), "center", W * 0.86);
    return;
  }

  if (style === "frame") {
    const fade = g.createLinearGradient(0, H * 0.4, 0, H);
    fade.addColorStop(0, "rgba(12,6,24,0)"); fade.addColorStop(1, "rgba(12,6,24,0.92)");
    g.fillStyle = fade; g.fillRect(0, 0, W, H);
    const m = H * 0.035, m2 = m + H * 0.018;
    g.strokeStyle = "#E6AE37"; g.lineWidth = H * 0.012; g.strokeRect(m, m, W - 2 * m, H - 2 * m);
    g.strokeStyle = "rgba(243,208,126,0.7)"; g.lineWidth = H * 0.004; g.strokeRect(m2, m2, W - 2 * m2, H - 2 * m2);
    g.fillStyle = "#E6AE37";
    [[m, m], [W - m, m], [m, H - m], [W - m, H - m]].forEach(([x, y]) => {
      const d = H * 0.03;
      g.beginPath(); g.moveTo(x, y - d); g.lineTo(x + d, y); g.lineTo(x, y + d); g.lineTo(x - d, y); g.closePath(); g.fill();
    });
    thumbPill(g, H, W / 2, m2 + H * 0.04, "center");
    const t = fitText(g, title, W * 0.84, H * 0.15, 800, 2, H * 0.07);
    const lh = t.size * 1.18;
    const yMid = H - m2 - H * (sub ? 0.15 : 0.08) - ((t.lines.length - 1) * lh) / 2 - t.size / 2;
    const end = thumbTitle(g, t, W / 2, yMid, "center");
    thumbSub(g, H, sub, W / 2, end + H * 0.06, "center", W * 0.8, "#F7E7C0");
    return;
  }

  if (style === "band") {
    const bandH = H * 0.34, by = H - bandH;
    const top = g.createLinearGradient(0, by - H * 0.12, 0, by);
    top.addColorStop(0, "rgba(12,6,24,0)"); top.addColorStop(1, "rgba(12,6,24,0.55)");
    g.fillStyle = top; g.fillRect(0, by - H * 0.12, W, H * 0.12);
    const band = g.createLinearGradient(0, by, 0, H);
    band.addColorStop(0, "#9A2A12"); band.addColorStop(1, "#5E170A");
    g.fillStyle = band; g.fillRect(0, by, W, bandH);
    g.fillStyle = "#E6AE37"; g.fillRect(0, by, W, H * 0.012);
    thumbPill(g, H, W - W * 0.04, H * 0.06, "right");
    const t = fitText(g, title, W * 0.9, H * 0.13, 800, sub ? 1 : 2, H * 0.07);
    const end = thumbTitle(g, t, W / 2, by + bandH * (sub ? 0.38 : 0.5), "center");
    thumbSub(g, H, sub, W / 2, Math.min(H - H * 0.06, end + H * 0.06), "center", W * 0.86, "#FFE7C2");
    return;
  }

  // "side"
  const shade = g.createLinearGradient(0, 0, W, 0);
  shade.addColorStop(0, "rgba(12,6,24,0.92)"); shade.addColorStop(0.55, "rgba(12,6,24,0.5)"); shade.addColorStop(1, "rgba(12,6,24,0)");
  g.fillStyle = shade; g.fillRect(0, 0, W, H);
  const x = W * 0.055;
  thumbPill(g, H, x, H * 0.1, "left");
  const t = fitText(g, title, W * 0.6, H * 0.15, 800, 3, H * 0.07);
  const lh = t.size * 1.2;
  const end = thumbTitle(g, t, x, H * 0.27 + t.size / 2 + ((t.lines.length - 1) * lh) / 2, "left");
  thumbSub(g, H, sub, x, end + H * 0.06, "left", W * 0.6);
}

/* ---- pictures as scenes: a slow zoom (Ken Burns) ---------------------- */
export function drawPicture(g, img, W, H, progress, fit, seed, mark) {
  const [iw, ih] = srcSize(img);
  if (!iw || !ih) return;
  const [sx0, sy0, sw0, sh0] = srcRect(iw, ih, mark && mark.method === "zoom" ? mark : null);
  const zoom = 1 + 0.1 * clamp(progress, 0, 1);
  const sw = sw0 / zoom, sh = sh0 / zoom;
  // drift gently toward one side; alternate the side from scene to scene
  const dir = seed % 2 ? 1 : -1;
  const sx = sx0 + (sw0 - sw) * (0.5 + 0.5 * dir * clamp(progress, 0, 1));
  const sy = sy0 + (sh0 - sh) / 2;
  const s = fit === "cover" ? Math.max(W / sw, H / sh) : Math.min(W / sw, H / sh);
  const dw = sw * s, dh = sh * s, dx = (W - dw) / 2, dy = (H - dh) / 2;
  if (fit !== "cover" && (dw < W - 2 || dh < H - 2)) softBackdrop(g, img, W, H);
  g.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
  if (mark && mark.method === "blur") blurMark(g, dx, dy, dw, dh, mark, W, H);
}

/* ---- shloka card: Sanskrit lines with their meaning -------------------- */
function drawShlokaCard(g, p, W, H, local) {
  const u = Math.min(W, H);
  const bg = cachedCanvas(`shloka-bg|${W}x${H}`, W, H, (x) => {
    const grd = x.createLinearGradient(0, 0, 0, H);
    grd.addColorStop(0, "#1B1030"); grd.addColorStop(1, "#2A1A12");
    x.fillStyle = grd; x.fillRect(0, 0, W, H);
    const glow = x.createRadialGradient(W / 2, H * 0.42, 0, W / 2, H * 0.42, u * 0.55);
    glow.addColorStop(0, "rgba(219,91,34,0.20)"); glow.addColorStop(1, "rgba(219,91,34,0)");
    x.fillStyle = glow; x.fillRect(0, 0, W, H);
    x.strokeStyle = "rgba(230,174,55,0.55)"; x.lineWidth = Math.max(2, u * 0.004);
    x.strokeRect(u * 0.05, u * 0.05, W - u * 0.1, H - u * 0.1);
  });
  const fg = cachedCanvas(`shloka-fg|${W}x${H}|${p.title}|${p.sub || ""}`, W, H, (x) => {
    x.textAlign = "center"; x.textBaseline = "middle";
    const verses = String(p.title || "").split(/\n+/).map((v) => v.trim()).filter(Boolean);
    let lines = [], size = u * 0.062;
    for (;;) {
      x.font = `700 ${Math.round(size)}px ${FONT_HI}`;
      lines = verses.flatMap((v) => wrapLines(x, v, W * 0.8));
      if (lines.length <= 5 || size < u * 0.035) break;
      size *= 0.9;
    }
    lines = lines.slice(0, 5);
    const lh = size * 1.45;
    const subSize = Math.round(u * 0.036);
    x.font = `500 ${subSize}px ${FONT_HI}`;
    const subLines = p.sub ? wrapLines(x, p.sub, W * 0.78).slice(0, 3) : [];
    const blockH = lines.length * lh + (subLines.length ? u * 0.06 + subLines.length * subSize * 1.45 : 0);
    let y = H / 2 - blockH / 2 + lh / 2;
    x.font = `700 ${Math.round(size)}px ${FONT_HI}`;
    x.fillStyle = "#F3D38A"; x.shadowColor = "rgba(230,174,55,0.5)"; x.shadowBlur = u * 0.025;
    lines.forEach((ln) => { x.fillText(ln, W / 2, y); y += lh; });
    x.shadowBlur = 0;
    if (subLines.length) {
      y += u * 0.06 - lh / 2 + subSize * 0.7;
      x.font = `500 ${subSize}px ${FONT_HI}`;
      x.fillStyle = "#EFE6D2";
      subLines.forEach((ln) => { x.fillText(ln, W / 2, y); y += subSize * 1.45; });
    }
  }, 32);
  g.drawImage(bg, 0, 0, W, H);
  const a = g.globalAlpha;
  g.globalAlpha = a * clamp(local / 0.8, 0, 1); // the verse fades in
  g.drawImage(fg, 0, 0, W, H);
  g.globalAlpha = a;
}

/* ---- words on screen: mantra line, chapter titles, Shorts hook ------- */
export function drawOverlays(g, W, H, t, ov, inClip) {
  if (!ov) return;
  const u = Math.min(W, H);
  const portrait = H > W;
  if (ov.mantra && ov.mantra.text && inClip) {
    const size = Math.round(u * (portrait ? 0.036 : 0.032));
    const bh = size * 1.7;
    const band = cachedCanvas(`mantra|${W}x${H}|${ov.mantra.text}`, W, bh, (x) => {
      x.font = `600 ${size}px ${FONT_HI}`;
      x.textAlign = "center"; x.textBaseline = "middle";
      const bw = Math.min(W * 0.9, x.measureText(ov.mantra.text).width + size * 2);
      x.fillStyle = "rgba(12,6,24,0.5)";
      roundRect(x, W / 2 - bw / 2, 0, bw, bh, bh / 2); x.fill();
      x.fillStyle = "#F1D08A";
      x.fillText(ov.mantra.text, W / 2, bh / 2 + size * 0.04, W * 0.86);
    });
    const y = ov.mantra.pos === "bottom" ? H - bh - H * (portrait ? 0.08 : 0.025) : H * (portrait ? 0.07 : 0.025);
    g.drawImage(band, 0, y);
  }
  if (ov.chapters && inClip) {
    const c = ov.chapters.find((x) => t >= x.t + 0.6 && t < x.t + 4.2);
    if (c) {
      const a = Math.min(clamp((t - c.t - 0.6) / 0.4, 0, 1), clamp((c.t + 4.2 - t) / 0.4, 0, 1));
      const size = Math.round(u * 0.04);
      const tag = cachedCanvas(`chapter|${W}x${H}|${c.title}`, W * 0.82, size * 2, (x) => {
        x.font = `700 ${size}px ${FONT_HI}`;
        x.textAlign = "left"; x.textBaseline = "middle";
        const tw = Math.min(W * 0.7, x.measureText(c.title).width);
        x.fillStyle = "rgba(12,6,24,0.62)"; x.fillRect(0, 0, tw + size * 1.6, size * 2);
        x.fillStyle = "#E6AE37"; x.fillRect(0, 0, Math.max(4, size * 0.16), size * 2);
        x.fillStyle = "#FFF3D6"; x.fillText(c.title, size * 0.7, size * 1.05, W * 0.7);
      });
      const a0 = g.globalAlpha;
      g.globalAlpha = a;
      g.drawImage(tag, W * 0.05, H * (portrait ? 0.68 : 0.72) - size);
      g.globalAlpha = a0;
    }
  }
  if (ov.hook && ov.hook.text && t < ov.hook.until) {
    const f = fitText(scratch(), ov.hook.text, W * 0.86, u * 0.085, 800, 3, u * 0.05);
    const lh = f.size * 1.25;
    const bandH = f.lines.length * lh + f.size * 0.9;
    const band = cachedCanvas(`hook|${W}x${H}|${ov.hook.text}`, W, bandH, (x) => {
      x.fillStyle = "rgba(12,6,24,0.66)"; x.fillRect(0, 0, W, bandH);
      x.textAlign = "center"; x.textBaseline = "middle";
      x.font = `800 ${f.size}px ${FONT_HI}`;
      x.lineJoin = "round"; x.lineWidth = f.size * 0.12; x.strokeStyle = "rgba(20,8,0,0.9)";
      f.lines.forEach((ln, i) => {
        const y = f.size * 0.9 + i * lh;
        x.strokeText(ln, W / 2, y);
        x.fillStyle = "#FFE08A"; x.fillText(ln, W / 2, y);
      });
    });
    const a0 = g.globalAlpha;
    g.globalAlpha = clamp((ov.hook.until - t) / 0.4, 0, 1);
    g.drawImage(band, 0, H * (portrait ? 0.14 : 0.1) - f.size * 0.45);
    g.globalAlpha = a0;
  }
}

export function composeFrame(g, W, H, parts, t, o, sourceFor) {
  g.globalAlpha = 1; g.fillStyle = "#000"; g.fillRect(0, 0, W, H);
  let subTxt = "", subA = 0, inClip = false;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (p.start > t) break;
    if (t >= p.start + p.len) continue;
    const a = visAlpha(p, t);
    if (p.kind === "clip") {
      inClip = true;
      const src = a > 0 ? sourceFor(i, p) : null;
      if (src) {
        g.globalAlpha = a;
        if (p.clip.kind === "image") drawPicture(g, src, W, H, (t - p.start) / p.len, o.fit, i, o.mark);
        else drawVideo(g, src, W, H, o.fit, o.mark);
      }
      if (o.subs && p.sub) {
        const [sa, sb] = subWindow(parts, i);
        if (t >= sa && t < sb) { subTxt = p.sub; subA = a; }
      }
    } else if (a > 0) {
      g.globalAlpha = a;
      drawCard(g, p, W, H, t - p.start);
    }
  }
  g.globalAlpha = 1;
  drawOverlays(g, W, H, t, o.overlays, inClip);
  if (subTxt) drawSubtitle(g, subTxt, W, H, subA);
}
