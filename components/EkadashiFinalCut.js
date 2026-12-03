'use client';

/*
 * Final Cut — step 2 of the Ekadashi Studio.
 *
 * Takes the clips generated from the storyboard prompts, puts them in
 * order (scene numbers in file names, else download time), lets the
 * user trim / mute / swap takes, then records one finished video in
 * the browser (canvas + MediaRecorder, real time) with transitions,
 * title/end cards, optional burned-in subtitles and background music.
 * Also builds the YouTube upload kit: title, description with chapters,
 * tags, .srt subtitles timed to the final cut, and a thumbnail.
 *
 * Everything runs locally: clips never leave the device.
 */

import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  Copy, Check, Download, Film, Upload, ArrowUp, ArrowDown, Volume2, VolumeX,
  Eye, EyeOff, Scissors, ImageIcon, Music, Trash, Package, Square, Play,
  Clapperboard, Youtube, AlertTriangle, RefreshCw, X,
} from "./ekadashi-icons";
import { saveFile, makeZip, utf8 } from "./ekadashi-save";
import { unzipVideos, isZip, videoType } from "./ekadashi-unzip";

/* ================================================================== */
/*  Settings                                                           */
/* ================================================================== */
const SET_KEY = "eks_cut";
const EDIT_KEY = "eks_cut_edits";

const DEFAULTS = {
  order: "auto",
  transition: "fade",
  transDur: 0.5,
  res: "1080",
  fit: "contain",
  subs: "off",
  intro: true, introTitle: null, introSub: null, introDur: 3,
  outro: true, outroTitle: "जय श्री हरि", outroSub: "Like · Share · Subscribe", outroDur: 4,
  musicVol: 0.15,
  leveler: true,
  bulkIn: 0, bulkOut: 0,
  markOn: false, markCorner: "br", markMethod: "zoom", markSize: 0.12,
};

const FORMATS = {
  "1080": { w: 1920, h: 1080, vbps: 6000000, label: "1080p" },
  "720": { w: 1280, h: 720, vbps: 3500000, label: "720p" },
  short: { w: 1080, h: 1920, vbps: 6000000, label: "Shorts 9:16" },
};

const MIME_CANDIDATES = [
  "video/mp4;codecs=avc1.640028,mp4a.40.2",
  "video/mp4;codecs=avc1.4d002a,mp4a.40.2",
  "video/mp4;codecs=avc1,mp4a.40.2",
  "video/mp4",
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm",
];

const FONT_HI = `"Noto Sans Devanagari", "Tiro Devanagari Hindi", "Mukta", system-ui, sans-serif`;

/* ================================================================== */
/*  Small helpers                                                      */
/* ================================================================== */
function lsGet(k) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
const pad2 = (n) => String(n).padStart(2, "0");
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const r1 = (x) => Math.round(x * 10) / 10;
const uid = () => Math.random().toString(36).slice(2, 10);
const natCmp = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
const byTime = (a, b) => (a.lastModified - b.lastModified) || natCmp(a.name, b.name);
const fmtSec = (x) => r1(x).toFixed(1) + "s";
function fmtClock(sec) {
  const s = Math.max(0, Math.round(sec || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}:${pad2(m)}:${pad2(r)}` : `${m}:${pad2(r)}`;
}
function fmtSrtTime(t) {
  const ms = Math.max(0, Math.round(t * 1000));
  return `${pad2(Math.floor(ms / 3600000))}:${pad2(Math.floor((ms % 3600000) / 60000))}:${pad2(Math.floor((ms % 60000) / 1000))},${String(ms % 1000).padStart(3, "0")}`;
}
function fmtMB(b) { const mb = b / 1048576; return (mb >= 100 ? mb.toFixed(0) : mb.toFixed(1)) + " MB"; }
function fileSlug(ek) { return ((ek && ek.en) || "Ekadashi").replace(/[^\w]+/g, "-").replace(/^-+|-+$/g, "") + "-Ekadashi"; }

function once(el, ev, ms) {
  return new Promise((res) => {
    let timer;
    const f = () => { clearTimeout(timer); el.removeEventListener(ev, f); res(true); };
    el.addEventListener(ev, f);
    timer = setTimeout(() => { el.removeEventListener(ev, f); res(false); }, ms);
  });
}

/** Scene number written in a file name: "scene 12", "S07", "12.mp4", "clip_12". */
function detectScene(name) {
  const base = String(name).replace(/\.[a-z0-9]{2,4}$/i, "");
  let m = base.match(/(?<![a-z])(?:scene|scn|sc|shot|clip|part|s)[\s._#-]*0*(\d{1,3})(?!\d)/i);
  if (!m) m = base.match(/^\s*0*(\d{1,3})(?![\da-z])/i);
  if (!m) m = base.match(/(?:^|[\s_.-])0*(\d{1,3})\s*$/);
  const n = m ? parseInt(m[1], 10) : 0;
  return n >= 1 && n <= 999 ? n : null;
}

/** Opens a file in a hidden <video>: duration, size and a small thumbnail. */
function probeFile(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement("video");
    v.muted = true; v.playsInline = true; v.preload = "auto";
    let duration = 0, w = 0, h = 0, stage = "meta", done = false;
    const finish = (extra) => {
      if (done) return;
      done = true; clearTimeout(timer);
      v.removeAttribute("src"); try { v.load(); } catch {}
      resolve({ url, duration, width: w, height: h, ...extra });
    };
    const timer = setTimeout(() => finish({ bad: "Took too long to open" }), 20000);
    v.onerror = () => finish({ bad: "This browser can't play this file" });
    v.onloadedmetadata = () => {
      w = v.videoWidth; h = v.videoHeight;
      if (!w || !h) return finish({ bad: "No picture in this file" });
      if (isFinite(v.duration) && v.duration > 0) { duration = v.duration; stage = "thumb"; v.currentTime = Math.min(0.8, duration / 2); }
      else { stage = "len"; v.currentTime = 1e7; }
    };
    v.onseeked = () => {
      if (stage === "len") {
        duration = isFinite(v.duration) && v.duration > 0 ? v.duration : v.currentTime;
        stage = "thumb"; v.currentTime = Math.min(0.8, duration / 2);
        return;
      }
      if (stage !== "thumb") return;
      let thumb = null;
      try {
        const c = document.createElement("canvas");
        c.width = 192; c.height = 108;
        drawCover(c.getContext("2d"), v, 192, 108);
        thumb = c.toDataURL("image/jpeg", 0.72);
      } catch {}
      finish({ thumb });
    };
    v.src = url;
  });
}

/* ---- clip edges: black, frozen or glitchy frames at the start / end ---- */
const EDGE_STEP = 0.1;
function frameLuma(d) { let s = 0; for (let i = 0; i < d.length; i += 4) s += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; return s / (d.length / 4); }
function frameDiff(a, b) { let s = 0; for (let i = 0; i < a.length; i += 4) s += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]); return s / (a.length / 4) / 3; }

/**
 * Reads small frames from the first and last second (and a few from the
 * middle, to learn how much the clip normally moves) and suggests a trim:
 * -> { trimIn, trimOut, why[] } or null when the edges look fine.
 */
async function scanEdges(url, duration) {
  const v = document.createElement("video");
  v.muted = true; v.playsInline = true; v.preload = "auto";
  v.src = url;
  try {
    if (!(await once(v, "loadedmetadata", 8000))) return null;
    const dur = duration || v.duration;
    if (!isFinite(dur) || dur < 2.5) return null;
    const W = 64, H = 36;
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const g = c.getContext("2d", { willReadFrequently: true });
    const grab = async (t) => { v.currentTime = t; await once(v, "seeked", 4000); g.drawImage(v, 0, 0, W, H); return g.getImageData(0, 0, W, H).data; };
    const span = Math.min(1, dur / 4);
    const head = [], tail = [];
    for (let t = 0; t <= span + 1e-6; t += EDGE_STEP) head.push(r1(t));
    for (let t = dur - span; t < dur - 0.02; t += EDGE_STEP) tail.push(Math.min(t, dur - 0.04));
    const F = [];
    for (const t of head) F.push(await grab(t));
    const T = [];
    for (const t of tail) T.push(await grab(t));
    const M = [];
    for (const t of [dur / 2 - 0.1, dur / 2, dur / 2 + 0.1]) M.push(await grab(t));
    const moving = (frameDiff(M[0], M[1]) + frameDiff(M[1], M[2])) / 2;
    const still = Math.max(0.8, moving * 0.15);
    const why = [];

    // start: black frames, then frozen frames (only when the clip normally moves), else a one-frame glitch
    let k = 0;
    while (k < F.length - 1 && frameLuma(F[k]) < 14) k++;
    let tin = k ? head[k] : 0;
    if (k) why.push("black start");
    if (moving > 2) {
      let f = k;
      while (f < F.length - 1 && frameDiff(F[f], F[f + 1]) < still) f++;
      if (f - k >= 3) { tin = head[f]; why.push("frozen start"); }
    }
    if (!tin && F.length > 2) {
      const d0 = frameDiff(F[0], F[1]), d1 = frameDiff(F[1], F[2]);
      if (d0 > 25 && d0 > 4 * Math.max(d1, moving)) { tin = head[1]; why.push("glitch at the start"); }
    }

    // end: the same, walking back from the last frame
    let e = T.length - 1;
    while (e > 0 && frameLuma(T[e]) < 14) e--;
    let tout = dur;
    if (e < T.length - 1) { tout = tail[e] + EDGE_STEP; why.push("black end"); }
    if (moving > 2) {
      let f = e;
      while (f > 0 && frameDiff(T[f], T[f - 1]) < still) f--;
      if (e - f >= 3) { tout = tail[f] + 0.05; why.push("frozen end"); }
    }
    if (tout === dur && T.length > 2) {
      const n = T.length - 1, dl = frameDiff(T[n], T[n - 1]), dp = frameDiff(T[n - 1], T[n - 2]);
      if (dl > 25 && dl > 4 * Math.max(dp, moving)) { tout = tail[n - 1] + 0.02; why.push("glitch at the end"); }
    }

    // a one-frame glitch only needs 0.1 s cut, so anything from 0.1 s counts
    tin = tin >= 0.09 ? r1(tin) : 0;
    tout = dur - tout >= 0.09 ? r1(Math.min(dur, tout)) : dur;
    if (!tin && tout === dur) return null;
    if (tout - tin < dur * 0.5) return null; // never suggest cutting away half a clip
    return { trimIn: tin, trimOut: tout, why };
  } catch {
    return null;
  } finally {
    v.removeAttribute("src");
    try { v.load(); } catch {}
  }
}

function describeFix(c) {
  const parts = [];
  if (c.suggest.trimIn > 0) parts.push(`${fmtSec(c.suggest.trimIn)} from the start`);
  if (c.suggest.trimOut < c.duration - 0.05) parts.push(`${fmtSec(c.duration - c.suggest.trimOut)} from the end`);
  return parts.join(" and ");
}

/** Order clips: by the scene numbers in their names when most have one, else by download time. */
function arrange(list, order) {
  const items = list.map((c) => ({ ...c }));
  const ok = items.filter((c) => !c.bad);
  const numbered = ok.filter((c) => c.detected != null);
  const distinct = new Set(numbered.map((c) => c.detected)).size;
  const byName = order === "name" ||
    (order === "auto" && numbered.length >= 2 && numbered.length >= ok.length * 0.6 && distinct >= numbered.length * 0.6);

  if (byName) {
    let next = numbered.reduce((m, c) => Math.max(m, c.detected), 0);
    items.forEach((c) => { c.scene = c.bad ? 0 : (c.detected || 0); c.alt = false; c.include = !c.bad; });
    items.filter((c) => !c.bad && !c.scene).sort(byTime).forEach((c) => { c.scene = ++next; });
    // two files for one scene: use the newest take, keep the other as an alternate
    const groups = {};
    items.forEach((c) => { if (!c.bad) (groups[c.scene] = groups[c.scene] || []).push(c); });
    Object.values(groups).forEach((g) => {
      if (g.length < 2) return;
      g.sort((a, b) => b.lastModified - a.lastModified);
      g.slice(1).forEach((c) => { c.include = false; c.alt = true; });
    });
    return { list: sortClips(items), method: "name" };
  }
  let n = 0;
  const sorted = [...items].sort(byTime);
  sorted.forEach((c) => { c.alt = false; c.include = !c.bad; c.scene = c.bad ? 0 : ++n; });
  return { list: sortClips(sorted), method: "time" };
}

function sortClips(list) {
  return [...list].sort((a, b) =>
    (!!a.bad - !!b.bad) || (a.scene - b.scene) || (!!b.include - !!a.include) || (a.lastModified - b.lastModified));
}

function pickMime() {
  if (typeof MediaRecorder === "undefined" || !MediaRecorder.isTypeSupported) return null;
  for (const m of MIME_CANDIDATES) { try { if (MediaRecorder.isTypeSupported(m)) return m; } catch {} }
  return null;
}

async function loadFonts() {
  if (typeof document === "undefined" || !document.fonts || !document.fonts.load) return;
  const faces = ["500", "600", "700", "800"].map((w) => `${w} 40px "Noto Sans Devanagari"`);
  await Promise.race([
    Promise.all(faces.map((f) => document.fonts.load(f, "अआकथा Aa").catch(() => {}))),
    new Promise((r) => setTimeout(r, 2500)),
  ]);
}

/* ================================================================== */
/*  Timeline                                                           */
/* ================================================================== */
/**
 * parts: intro card → clips → end card, each with start/len on the final
 * timeline plus fade lengths. Crossfades overlap neighbours; dips don't.
 */
function buildTimeline(clips, s, texts) {
  const parts = [];
  if (s.intro && (s.introTitle || "").trim()) parts.push({ kind: "card", len: s.introDur, title: s.introTitle, sub: s.introSub });
  clips.forEach((c) => {
    const tx = texts(c.scene);
    parts.push({
      kind: "clip", clip: c, len: Math.max(0.5, c.trimOut - c.trimIn),
      title: tx.title, hi: tx.hi, en: tx.en,
      sub: s.subs === "hi" ? tx.hi : s.subs === "en" ? tx.en : "",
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

function visAlpha(p, t) {
  const a = p.fi > 0 ? clamp((t - p.start) / p.fi, 0, 1) : 1;
  const b = p.fo > 0 ? clamp((p.start + p.len - t) / p.fo, 0, 1) : 1;
  return Math.min(a, b);
}
function audAlpha(p, t) {
  const a = p.fi > 0 ? clamp((t - p.start) / p.fi, 0, 1) : 1;
  const b = p.afo > 0 ? clamp((p.start + p.len - t) / p.afo, 0, 1) : 1;
  return Math.min(a, b);
}
/** When a clip's subtitle is on screen: switches at the middle of a crossfade. */
function subWindow(parts, i) {
  const p = parts[i], next = parts[i + 1];
  return [p.start + (p.ov || 0) / 2, p.start + p.len - (next ? (next.ov || 0) / 2 : 0)];
}

function makeSrt(parts, lang) {
  const rows = [];
  parts.forEach((p, i) => {
    if (p.kind !== "clip") return;
    const text = lang === "hi" ? p.hi : p.en;
    if (!text) return;
    const [a, b] = subWindow(parts, i);
    rows.push(`${rows.length + 1}\n${fmtSrtTime(a)} --> ${fmtSrtTime(Math.max(a + 0.3, b - 0.05))}\n${text}\n`);
  });
  return rows.join("\n");
}

/** YouTube chapters: first at 0:00, at least 3, each 10 s or longer. */
function makeChapters(parts, total) {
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
function srcRect(vw, vh, mark) {
  if (!mark || mark.method !== "zoom") return [0, 0, vw, vh];
  const px = mark.size * Math.min(vw, vh);
  const fx = px / vw, fy = px / vh;
  const right = mark.corner[1] === "r", bottom = mark.corner[0] === "b";
  if (fx <= fy) return [right ? 0 : vw * fx, (vh * fx) / 2, vw * (1 - fx), vh * (1 - fx)];
  return [(vw * fy) / 2, bottom ? 0 : vh * fy, vw * (1 - fy), vh * (1 - fy)];
}

/** The corner box (in canvas pixels) for a clip drawn at dx,dy,dw,dh, clipped to the canvas. */
function markBox(dx, dy, dw, dh, mark, W, H) {
  const px = mark.size * Math.min(dw, dh);
  const right = mark.corner[1] === "r", bottom = mark.corner[0] === "b";
  const x = right ? dx + dw - px : dx, y = bottom ? dy + dh - px : dy;
  const x0 = Math.max(0, x), y0 = Math.max(0, y), x1 = Math.min(W, x + px), y1 = Math.min(H, y + px);
  return x1 - x0 < 2 || y1 - y0 < 2 ? null : { x: x0, y: y0, w: x1 - x0, h: y1 - y0, right, bottom };
}

let _tiny = null, _patch = null;
function blurMark(g, dx, dy, dw, dh, mark, W, H) {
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

function drawCover(g, src, W, H, mark) {
  const vw = src.videoWidth || src.naturalWidth || src.width, vh = src.videoHeight || src.naturalHeight || src.height;
  if (!vw || !vh) return null;
  const [sx, sy, sw, sh] = srcRect(vw, vh, mark);
  const s = Math.max(W / sw, H / sh), dw = sw * s, dh = sh * s, dx = (W - dw) / 2, dy = (H - dh) / 2;
  g.drawImage(src, sx, sy, sw, sh, dx, dy, dw, dh);
  blurMark(g, dx, dy, dw, dh, mark, W, H);
  return { dx, dy, dw, dh };
}

let _soft = null;
/** Draws a clip frame; returns where it landed on the canvas. */
function drawVideo(g, v, W, H, fit, mark) {
  const vw = v.videoWidth, vh = v.videoHeight;
  if (!vw || !vh) return null;
  if (fit === "cover") return drawCover(g, v, W, H, mark);
  const [sx, sy, sw, sh] = srcRect(vw, vh, mark);
  if (Math.abs(sw / sh - W / H) / (W / H) > 0.03) {
    // soft edges: shrink to a few pixels and stretch back up (a cheap blur)
    if (!_soft) { _soft = document.createElement("canvas"); _soft.width = 32; _soft.height = 18; }
    _soft.getContext("2d").drawImage(v, 0, 0, 32, 18);
    g.imageSmoothingEnabled = true;
    g.drawImage(_soft, 0, 0, W, H);
    g.fillStyle = "rgba(0,0,0,.45)";
    g.fillRect(0, 0, W, H);
  }
  const s = Math.min(W / sw, H / sh), dw = sw * s, dh = sh * s, dx = (W - dw) / 2, dy = (H - dh) / 2;
  g.drawImage(v, sx, sy, sw, sh, dx, dy, dw, dh);
  blurMark(g, dx, dy, dw, dh, mark, W, H);
  return { dx, dy, dw, dh };
}

function wrapLines(g, text, maxW) {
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
function fitText(g, text, maxW, size, weight, maxLines, minSize) {
  let s = size;
  for (;;) {
    g.font = `${weight} ${Math.round(s)}px ${FONT_HI}`;
    const lines = wrapLines(g, text, maxW);
    if (lines.length <= maxLines || s <= minSize) return { lines: lines.slice(0, maxLines), size: Math.round(s) };
    s *= 0.9;
  }
}

function drawCard(g, p, W, H, local) {
  const u = Math.min(W, H);
  const bg = g.createRadialGradient(W / 2, H * 0.4, 0, W / 2, H * 0.4, Math.max(W, H) * 0.75);
  bg.addColorStop(0, "#3A2860"); bg.addColorStop(0.55, "#1E1436"); bg.addColorStop(1, "#0E0819");
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  const glow = g.createRadialGradient(W / 2, H * 0.44, 0, W / 2, H * 0.44, u * 0.5);
  glow.addColorStop(0, "rgba(230,174,55,0.26)"); glow.addColorStop(1, "rgba(230,174,55,0)");
  g.fillStyle = glow; g.fillRect(0, 0, W, H);

  const zoom = 1 + 0.035 * clamp(local / Math.max(1, p.len), 0, 1);
  g.save();
  g.translate(W / 2, H / 2); g.scale(zoom, zoom); g.translate(-W / 2, -H / 2);
  g.textAlign = "center"; g.textBaseline = "middle";
  const t = fitText(g, p.title, W * 0.84, u * 0.11, 700, 2, u * 0.05);
  const lh = t.size * 1.3;
  const subSize = Math.round(u * 0.045);
  const blockH = t.lines.length * lh + subSize * 2.4;
  const y0 = H / 2 - blockH / 2 + lh / 2;
  g.font = `700 ${t.size}px ${FONT_HI}`;
  g.fillStyle = "#F1D08A"; g.shadowColor = "rgba(230,174,55,0.55)"; g.shadowBlur = u * 0.03;
  t.lines.forEach((ln, i) => g.fillText(ln, W / 2, y0 + i * lh));
  g.shadowBlur = 0;
  const yl = y0 + (t.lines.length - 1) * lh + lh * 0.72;
  g.strokeStyle = "rgba(230,174,55,0.7)"; g.lineWidth = Math.max(1, u * 0.003);
  g.beginPath();
  g.moveTo(W / 2 - u * 0.17, yl); g.lineTo(W / 2 - u * 0.025, yl);
  g.moveTo(W / 2 + u * 0.025, yl); g.lineTo(W / 2 + u * 0.17, yl);
  g.stroke();
  g.fillStyle = "#DB5B22"; g.beginPath(); g.arc(W / 2, yl, u * 0.008, 0, Math.PI * 2); g.fill();
  if (p.sub) {
    g.font = `500 ${subSize}px ${FONT_HI}`; g.fillStyle = "#EFE6D2";
    g.fillText(p.sub, W / 2, yl + subSize * 1.35, W * 0.9);
  }
  g.restore();
}

function drawSubtitle(g, text, W, H, alpha) {
  const u = Math.min(W, H);
  const portrait = H > W;
  const t = fitText(g, text, W * 0.86, u * (portrait ? 0.058 : 0.05), 600, 3, u * 0.03);
  const lh = t.size * 1.32;
  const bottom = H - (portrait ? H * 0.2 : H * 0.075);
  g.save();
  g.globalAlpha = alpha;
  g.textAlign = "center"; g.textBaseline = "alphabetic";
  g.font = `600 ${t.size}px ${FONT_HI}`;
  g.lineJoin = "round"; g.lineWidth = Math.max(2, t.size * 0.16);
  g.strokeStyle = "rgba(0,0,0,0.85)"; g.fillStyle = "#FFFFFF";
  t.lines.forEach((ln, i) => {
    const y = bottom - (t.lines.length - 1 - i) * lh;
    g.strokeText(ln, W / 2, y);
    g.fillText(ln, W / 2, y);
  });
  g.restore();
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function drawThumb(g, v, W, H, title, sub, mark) {
  g.fillStyle = "#150D28"; g.fillRect(0, 0, W, H);
  if (v && v.videoWidth) drawCover(g, v, W, H, mark);
  const shade = g.createLinearGradient(0, 0, W, 0);
  shade.addColorStop(0, "rgba(12,6,24,0.92)"); shade.addColorStop(0.55, "rgba(12,6,24,0.5)"); shade.addColorStop(1, "rgba(12,6,24,0)");
  g.fillStyle = shade; g.fillRect(0, 0, W, H);
  const x = W * 0.055;
  g.textAlign = "left"; g.textBaseline = "middle";
  g.font = `700 ${Math.round(H * 0.045)}px ${FONT_HI}`;
  const pill = "एकादशी व्रत कथा";
  const pw = g.measureText(pill).width + H * 0.06;
  g.fillStyle = "#DB5B22"; roundRect(g, x, H * 0.1, pw, H * 0.085, H * 0.042); g.fill();
  g.fillStyle = "#FFF5E6"; g.fillText(pill, x + H * 0.03, H * 0.1 + H * 0.0435);

  const t = fitText(g, title, W * 0.6, H * 0.15, 800, 3, H * 0.07);
  const lh = t.size * 1.2;
  const y0 = H * 0.27 + lh / 2;
  g.font = `800 ${t.size}px ${FONT_HI}`;
  g.lineJoin = "round"; g.lineWidth = t.size * 0.14; g.strokeStyle = "rgba(20,8,0,0.9)";
  t.lines.forEach((ln, i) => {
    const y = y0 + i * lh;
    g.strokeText(ln, x, y);
    const gold = g.createLinearGradient(0, y - t.size / 2, 0, y + t.size / 2);
    gold.addColorStop(0, "#FFF1C4"); gold.addColorStop(1, "#E6AE37");
    g.fillStyle = gold; g.fillText(ln, x, y);
  });
  if (sub) {
    const ys = y0 + t.lines.length * lh + H * 0.01;
    g.font = `600 ${Math.round(H * 0.055)}px ${FONT_HI}`;
    g.lineWidth = H * 0.012;
    g.strokeText(sub, x, ys, W * 0.6);
    g.fillStyle = "#FFFFFF"; g.fillText(sub, x, ys, W * 0.6);
  }
}

/* ================================================================== */
/*  Playback engine (preview + export share it)                        */
/* ================================================================== */
/** ~30 fps ticks; a worker timer keeps going if the tab is hidden, rAF as fallback. */
function makeTicker(fn) {
  let stopped = false, worker = null, raf = 0, ticks = 0, watchdog = 0;
  const tick = () => { if (!stopped) { ticks++; fn(); } };
  const useRaf = () => {
    if (stopped || raf) return;
    const loop = () => { if (stopped) return; tick(); raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
  };
  try {
    const src = "const i=setInterval(()=>postMessage(0),33);onmessage=()=>clearInterval(i);";
    worker = new Worker(URL.createObjectURL(new Blob([src], { type: "text/javascript" })));
    worker.onmessage = tick;
    worker.onerror = () => { try { worker.terminate(); } catch {} worker = null; useRaf(); };
    watchdog = setTimeout(() => { if (!ticks) { try { worker.terminate(); } catch {} worker = null; useRaf(); } }, 600);
  } catch { worker = null; useRaf(); }
  return () => {
    stopped = true;
    clearTimeout(watchdog);
    if (worker) { try { worker.postMessage(0); worker.terminate(); } catch {} }
    if (raf) cancelAnimationFrame(raf);
  };
}

async function playTimeline(o) {
  const { canvas, parts, total, from = 0, ctx, out, music, musicVol, leveler, subs, fit, mark, onTick, ctl } = o;
  const g = canvas.getContext("2d");
  const W = canvas.width, H = canvas.height;

  const bus = ctx.createGain();
  if (leveler) {
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -26; comp.knee.value = 10; comp.ratio.value = 4;
    comp.attack.value = 0.005; comp.release.value = 0.3;
    const makeup = ctx.createGain(); makeup.gain.value = 1.5;
    bus.connect(comp); comp.connect(makeup); makeup.connect(out);
  } else bus.connect(out);

  // three players in rotation: outgoing, current, next (preloaded)
  const holder = document.createElement("div");
  holder.style.cssText = "position:fixed;left:0;top:0;width:2px;height:2px;overflow:hidden;opacity:0;pointer-events:none;";
  document.body.appendChild(holder);
  const pool = [0, 1, 2].map(() => {
    const v = document.createElement("video");
    v.playsInline = true; v.preload = "auto";
    holder.appendChild(v);
    const src = ctx.createMediaElementSource(v);
    const gain = ctx.createGain(); gain.gain.value = 0;
    src.connect(gain); gain.connect(bus);
    return { v, gain, part: -1, started: false, ready: null };
  });
  let mus = null;
  if (music) {
    const a = document.createElement("audio");
    a.loop = true; a.src = music.url;
    holder.appendChild(a);
    const s = ctx.createMediaElementSource(a);
    const mg = ctx.createGain(); mg.gain.value = 0;
    s.connect(mg); mg.connect(out);
    mus = { a, g: mg };
  }

  const slot = (i) => pool[i % 3];
  const prepare = (i) => {
    const p = parts[i];
    if (!p || p.kind !== "clip") return Promise.resolve();
    const s = slot(i);
    if (s.part === i && s.ready) return s.ready;
    s.part = i; s.started = false;
    s.ready = (async () => {
      const v = s.v;
      if (v.src !== p.clip.url) { v.src = p.clip.url; await once(v, "loadedmetadata", 10000); }
      v.pause(); v.playbackRate = 1;
      v.currentTime = p.clip.trimIn;
      await once(v, "seeked", 10000);
    })();
    return s.ready;
  };

  await prepare(from);
  await prepare(from + 1);
  if (mus) { try { mus.a.currentTime = 0; await mus.a.play(); } catch {} }
  const runT0 = performance.now();
  let t0 = runT0;
  const tStart = parts[from] ? parts[from].start : 0;

  const draw = (t) => {
    g.globalAlpha = 1; g.fillStyle = "#000"; g.fillRect(0, 0, W, H);
    let subTxt = "", subA = 0;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (p.start > t) break;
      if (t >= p.start + p.len) continue;
      const a = visAlpha(p, t);
      if (p.kind === "clip") {
        const s = slot(i);
        if (s.part === i) {
          if (s.v.readyState >= 2 && a > 0) { g.globalAlpha = a; drawVideo(g, s.v, W, H, fit, mark); }
          const vol = p.clip.mute ? 0 : (p.clip.vol ?? 1);
          s.gain.gain.setTargetAtTime(vol * audAlpha(p, t), ctx.currentTime, 0.015);
        }
        if (subs && p.sub) {
          const [sa, sb] = subWindow(parts, i);
          if (t >= sa && t < sb) { subTxt = p.sub; subA = a; }
        }
      } else if (a > 0) {
        g.globalAlpha = a;
        drawCard(g, p, W, H, t - p.start);
      }
    }
    g.globalAlpha = 1;
    if (subTxt) drawSubtitle(g, subTxt, W, H, subA);
    if (mus) {
      const fin = clamp((performance.now() - runT0) / 1500, 0, 1), fout = clamp((total - t) / 2.5, 0, 1);
      mus.g.gain.setTargetAtTime(musicVol * Math.min(fin, fout), ctx.currentTime, 0.05);
    }
  };

  return new Promise((resolve) => {
    let finished = false;
    let stopTick = null;
    const end = (why) => {
      if (finished) return;
      finished = true;
      if (stopTick) stopTick();
      pool.forEach((s) => { try { s.v.pause(); s.v.removeAttribute("src"); s.v.load(); } catch {} });
      if (mus) { try { mus.a.pause(); } catch {} }
      holder.remove();
      resolve(why);
    };
    stopTick = makeTicker(() => {
      if (ctl.stopped) return end("stopped");
      if (ctl.seekBy) {
        // jump the timeline clock; clips already loaded move to the new spot, others load as needed
        const cur = tStart + (performance.now() - t0) / 1000;
        const target = clamp(cur + ctl.seekBy, 0, Math.max(0, total - 0.1));
        ctl.seekBy = 0;
        t0 = performance.now() - (target - tStart) * 1000;
        pool.forEach((s) => {
          try { s.v.pause(); } catch {}
          s.started = false;
          s.gain.gain.cancelScheduledValues(ctx.currentTime);
          s.gain.gain.setValueAtTime(0, ctx.currentTime);
        });
        parts.forEach((p, i) => {
          if (p.kind !== "clip" || p.start > target || target >= p.start + p.len) return;
          const s = slot(i);
          if (s.part === i) { try { s.v.currentTime = p.clip.trimIn + (target - p.start); } catch {} }
        });
        if (mus && isFinite(mus.a.duration) && mus.a.duration > 0) {
          const d = mus.a.duration;
          try { mus.a.currentTime = (((target - tStart) % d) + d) % d; } catch {}
        }
      }
      const t = tStart + (performance.now() - t0) / 1000;
      if (t >= total) { draw(total); return end("done"); }
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        if (p.start > t) break;
        const pend = p.start + p.len;
        if (p.kind !== "clip") { if (t < pend) prepare(i + 1); continue; }
        const s = slot(i);
        if (t >= pend) {
          if (s.part === i && !s.v.paused) { s.v.pause(); s.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.01); }
          continue;
        }
        if (s.part !== i) { prepare(i); continue; }
        if (!s.started) {
          s.started = true;
          s.v.play().catch(() => {});
          prepare(i + 1);
        } else if (!s.v.seeking && !s.v.ended) {
          if (s.v.paused && performance.now() > (s.retryAt || 0)) { s.retryAt = performance.now() + 500; s.v.play().catch(() => {}); }
          // keep each clip in step with the timeline clock
          const want = p.clip.trimIn + (t - p.start), diff = s.v.currentTime - want;
          if (Math.abs(diff) > 0.75) s.v.currentTime = want + 0.05;
          else s.v.playbackRate = diff > 0.06 ? 0.94 : diff < -0.06 ? 1.06 : 1;
        }
      }
      draw(t);
      if (onTick) onTick(t);
    });
  });
}

/* ================================================================== */
/*  Small UI pieces                                                    */
/* ================================================================== */
function Seg({ value, onChange, options, label, disabled }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.v} className={"seg-btn" + (value === o.v ? " is-on" : "")} aria-pressed={value === o.v}
          disabled={disabled || o.disabled} onClick={() => onChange(o.v)}>{o.l}</button>
      ))}
    </div>
  );
}

function CopyMini({ text, label, children }) {
  const [done, setDone] = useState(false);
  return (
    <button className="fc-btn" aria-label={label} onClick={async () => {
      try { await navigator.clipboard.writeText(text); }
      catch {
        const ta = document.createElement("textarea");
        ta.value = text; document.body.appendChild(ta); ta.select();
        try { document.execCommand("copy"); } catch {}
        ta.remove();
      }
      setDone(true); setTimeout(() => setDone(false), 1400);
    }}>
      {done ? <Check size={13} /> : <Copy size={13} />} {done ? "Copied" : children || "Copy"}
    </button>
  );
}

function SceneNum({ id, value, onCommit, disabled }) {
  const [v, setV] = useState(String(value || ""));
  useEffect(() => setV(String(value || "")), [value]);
  const commit = () => {
    const n = parseInt(v, 10);
    if (n >= 1 && n <= 999 && n !== value) onCommit(n);
    else setV(String(value || ""));
  };
  return (
    <label className="fc-scene" htmlFor={id}>Scene
      <input id={id} type="number" inputMode="numeric" min="1" max="999" value={v} disabled={disabled}
        onChange={(e) => setV(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
    </label>
  );
}

function NumField({ id, label, value, min, max, onChange }) {
  const [v, setV] = useState(r1(value).toFixed(1));
  useEffect(() => setV(r1(value).toFixed(1)), [value]);
  const commit = () => {
    const n = parseFloat(v);
    if (!isFinite(n)) { setV(r1(value).toFixed(1)); return; }
    const c = r1(clamp(n, min, max));
    setV(c.toFixed(1));
    if (c !== value) onChange(c);
  };
  return (
    <label className="fc-num" htmlFor={id}>{label}
      <input id={id} type="number" step="0.1" inputMode="decimal" value={v}
        onChange={(e) => setV(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />s
    </label>
  );
}

function Range({ id, label, value, min, max, step, onChange, fmt }) {
  return (
    <label className="fc-range" htmlFor={id}>{label}
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(parseFloat(e.target.value))} />
      <output htmlFor={id}>{fmt ? fmt(value) : value}</output>
    </label>
  );
}

const SKIPS = [
  [-10, "−10s", "Back 10 seconds"],
  [-5, "−5s", "Back 5 seconds"],
  [5, "+5s", "Forward 5 seconds"],
  [10, "+10s", "Forward 10 seconds"],
];
function Skips({ label, onSkip }) {
  return (
    <div className="fc-skip" role="group" aria-label={label}>
      {SKIPS.map(([d, l, a]) => (
        <button key={d} className="fc-btn" aria-label={a} onClick={() => onSkip(d)}>{l}</button>
      ))}
    </div>
  );
}

/** Live time readout that re-renders only itself while a preview/export runs. */
function RunClock({ infoRef, running }) {
  const [, force] = useState(0);
  useEffect(() => {
    if (!running) return;
    const i = setInterval(() => force((n) => n + 1), 250);
    return () => clearInterval(i);
  }, [running]);
  const { t = 0, total = 0 } = infoRef.current || {};
  const pct = total > 0 ? clamp((t / total) * 100, 0, 100) : 0;
  return (
    <>
      <span className="fc-time">{fmtClock(t)} / {fmtClock(total)}{running && total > t ? ` · ${fmtClock(total - t)} left` : ""}</span>
      <div className="fc-prog" aria-hidden="true"><span style={{ width: pct + "%" }} /></div>
    </>
  );
}

/* ---- one clip in the list ---------------------------------------- */
function ClipEditor({ c, onPatch, onRemove, onReplace, onPreviewFrom, prompt }) {
  const vRef = useRef(null);
  const repRef = useRef(null);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    const v = vRef.current;
    if (!v) return;
    const f = () => { if (playing && v.currentTime >= c.trimOut) { v.pause(); setPlaying(false); } };
    v.addEventListener("timeupdate", f);
    return () => v.removeEventListener("timeupdate", f);
  }, [playing, c.trimOut]);

  if (c.bad) {
    return (
      <div className="fc-ed">
        <p className="fc-note">{c.bad}. Clips made by AI video tools are usually .mp4 — download the scene again, or replace it with another file.</p>
        <div className="fc-ed-row">
          <button className="fc-btn" onClick={() => repRef.current.click()}><Upload size={13} /> Replace clip</button>
          <button className="fc-btn danger" onClick={onRemove}><Trash size={13} /> Remove</button>
          <input ref={repRef} type="file" accept="video/*" hidden onChange={(e) => { const f = e.target.files[0]; e.target.value = ""; if (f) onReplace(f); }} />
        </div>
      </div>
    );
  }
  const left = (c.trimIn / c.duration) * 100, width = ((c.trimOut - c.trimIn) / c.duration) * 100;
  return (
    <div className="fc-ed">
      <video ref={vRef} src={c.url} controls playsInline preload="metadata" className="fc-ed-video" onPause={() => setPlaying(false)} />
      <div className="fc-track" aria-hidden="true"><span style={{ left: left + "%", width: width + "%" }} /></div>
      <div className="fc-ed-row">
        <button className="fc-btn" onClick={() => onPatch({ trimIn: r1(clamp(vRef.current.currentTime, 0, c.trimOut - 0.5)) })}>Start here</button>
        <NumField id={"fc-in-" + c.id} label="Start" value={c.trimIn} min={0} max={Math.max(0, c.trimOut - 0.5)} onChange={(v) => onPatch({ trimIn: v })} />
        <NumField id={"fc-out-" + c.id} label="End" value={c.trimOut} min={Math.min(c.duration, c.trimIn + 0.5)} max={c.duration} onChange={(v) => onPatch({ trimOut: v })} />
        <button className="fc-btn" onClick={() => onPatch({ trimOut: r1(clamp(vRef.current.currentTime, c.trimIn + 0.5, c.duration)) })}>End here</button>
      </div>
      <div className="fc-ed-row">
        <button className="fc-btn gold" onClick={() => { const v = vRef.current; v.currentTime = c.trimIn; v.play().catch(() => {}); setPlaying(true); }}><Play size={13} /> Play trimmed part</button>
        <button className="fc-btn" onClick={() => onPatch({ trimIn: 0, trimOut: c.duration })}><RefreshCw size={13} /> Reset trim</button>
        {c.include && <button className="fc-btn" onClick={onPreviewFrom}><Film size={13} /> Preview video from here</button>}
      </div>
      <div className="fc-ed-row">
        <Range id={"fc-vol-" + c.id} label="Volume" value={c.vol} min={0} max={2} step={0.05} onChange={(v) => onPatch({ vol: v })} fmt={(v) => Math.round(v * 100) + "%"} />
      </div>
      <div className="fc-ed-row">
        {prompt && <CopyMini text={prompt} label="Copy this scene's video prompt">Copy prompt to remake</CopyMini>}
        <button className="fc-btn" onClick={() => repRef.current.click()}><Upload size={13} /> Replace clip</button>
        <button className="fc-btn danger" onClick={onRemove}><Trash size={13} /> Remove</button>
        <input ref={repRef} type="file" accept="video/*" hidden onChange={(e) => { const f = e.target.files[0]; e.target.value = ""; if (f) onReplace(f); }} />
      </div>
    </div>
  );
}

function ClipRow({ c, pos, info, open, onToggle, onPatch, onMove, onRemove, onReplace, onPreviewFrom, prompt, canUp, canDown }) {
  const used = c.include && !c.bad;
  const dur = c.bad ? 0 : Math.max(0, c.trimOut - c.trimIn);
  const trimmed = !c.bad && (c.trimIn > 0.05 || c.trimOut < c.duration - 0.05);
  return (
    <div className={"fc-row" + (used ? "" : " is-off") + (c.bad ? " is-bad" : "")}>
      <div className="fc-row-main">
        <button className="fc-thumb" onClick={onToggle} aria-expanded={open} aria-label={`Open scene ${c.scene || ""} to trim`}>
          {c.thumb ? <img src={c.thumb} alt="" /> : <Film size={18} />}
          <span className="fc-thumb-pos">{used ? String(pos).padStart(2, "0") : "—"}</span>
          {trimmed && <span className="fc-thumb-cut"><Scissors size={10} /></span>}
          <span className="fc-thumb-dur">{c.bad ? "—" : fmtSec(dur)}</span>
        </button>
        <div className="fc-info">
          <div className="fc-l1">
            <SceneNum id={"fc-scene-" + c.id} value={c.scene} disabled={!!c.bad} onCommit={(n) => onPatch({ scene: n })} />
            <span className="fc-title">{c.bad ? "" : info.title}</span>
            {c.alt && <span className="fc-badge">other take</span>}
            {c.mute && <span className="fc-badge">muted</span>}
            {c.bad && <span className="fc-badge bad">{c.bad}</span>}
          </div>
          {c.suggest && !c.bad && (
            <button className="fc-fix-btn" onClick={() => onPatch({ trimIn: c.suggest.trimIn, trimOut: c.suggest.trimOut, suggest: null })}
              title={c.suggest.why.join(", ")}>
              <Scissors size={11} /> Fix edges: cut {describeFix(c)} ({c.suggest.why.join(", ")})
            </button>
          )}
          {info.hi && !c.bad && <div className="fc-l2">{info.hi}</div>}
          <div className="fc-file">{c.name}</div>
        </div>
        <div className="fc-acts">
          <button aria-label="Move earlier" disabled={!canUp} onClick={() => onMove(-1)}><ArrowUp size={15} /></button>
          <button aria-label="Move later" disabled={!canDown} onClick={() => onMove(1)}><ArrowDown size={15} /></button>
          <button aria-label={c.mute ? "Unmute clip" : "Mute clip"} aria-pressed={c.mute} disabled={!!c.bad} onClick={() => onPatch({ mute: !c.mute })}>{c.mute ? <VolumeX size={15} /> : <Volume2 size={15} />}</button>
          <button aria-label={c.include ? "Leave out of the video" : "Use in the video"} aria-pressed={!c.include} disabled={!!c.bad} onClick={() => onPatch({ include: !c.include })}>{c.include ? <Eye size={15} /> : <EyeOff size={15} />}</button>
          <button aria-label="Trim and edit" aria-expanded={open} onClick={onToggle}><Scissors size={15} /></button>
        </div>
      </div>
      {open && <ClipEditor c={c} onPatch={onPatch} onRemove={onRemove} onReplace={onReplace} onPreviewFrom={onPreviewFrom} prompt={prompt} />}
    </div>
  );
}

/* ---- corner-mark before/after -------------------------------------- */
function MarkPreview({ timeline, corner, size, method }) {
  const [clipId, setClipId] = useState("");
  const beforeRef = useRef(null), afterRef = useRef(null), vRef = useRef(null);
  const clip = timeline.find((c) => c.id === clipId) || timeline[0] || null;
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const v = vRef.current, bc = beforeRef.current, ac = afterRef.current;
      if (!bc || !ac) return;
      const bg = bc.getContext("2d"), ag = ac.getContext("2d");
      [bg, ag].forEach((g) => { g.fillStyle = "#0D0818"; g.fillRect(0, 0, 480, 270); });
      if (!clip || !v) return;
      if (v.src !== clip.url) { v.src = clip.url; await once(v, "loadedmetadata", 8000); }
      v.currentTime = clip.trimIn + (clip.trimOut - clip.trimIn) / 2;
      await once(v, "seeked", 8000);
      if (cancelled) return;
      const m = { corner, size, method };
      const r = drawVideo(bg, v, 480, 270, "contain", null);
      const b = r && markBox(r.dx, r.dy, r.dw, r.dh, m, 480, 270);
      if (b) {
        bg.save();
        bg.strokeStyle = "#F3D07E"; bg.lineWidth = 2; bg.setLineDash([6, 4]);
        bg.strokeRect(b.x + 1, b.y + 1, b.w - 2, b.h - 2);
        bg.restore();
      }
      drawVideo(ag, v, 480, 270, "contain", m);
    })();
    return () => { cancelled = true; };
  }, [clip && clip.id, clip && clip.url, corner, size, method]);

  if (!timeline.length) return <span className="hint">Add your clips to see the corner before and after.</span>;
  return (
    <div className="fc-markprev">
      {timeline.length > 1 && (
        <label className="fc-range" htmlFor="fc-mark-clip">Check on
          <select id="fc-mark-clip" className="fc-select" value={clip ? clip.id : ""} onChange={(e) => setClipId(e.target.value)}>
            {timeline.map((c) => <option key={c.id} value={c.id}>Scene {c.scene}</option>)}
          </select>
        </label>
      )}
      <div className="fc-markprev-pair">
        <figure><canvas ref={beforeRef} width="480" height="270" aria-label="Clip before" /><figcaption>Before: the dashed box should sit over the mark</figcaption></figure>
        <figure><canvas ref={afterRef} width="480" height="270" aria-label="Clip after" /><figcaption>After</figcaption></figure>
      </div>
      <video ref={vRef} muted playsInline preload="auto" hidden />
    </div>
  );
}

/* ---- thumbnail maker ---------------------------------------------- */
function Thumbnailer({ timeline, ek, mark, apiRef, onSaved, onError }) {
  const [clipId, setClipId] = useState("");
  const [at, setAt] = useState(0.5);
  const [title, setTitle] = useState(null);
  const [sub, setSub] = useState(null);
  const cRef = useRef(null), vRef = useRef(null);
  const clip = timeline.find((c) => c.id === clipId) || timeline[Math.floor(timeline.length / 3)] || null;
  const tTitle = title ?? (ek.hi || "");
  const tSub = sub ?? `${ek.en} Ekadashi Vrat Katha`;

  useEffect(() => {
    apiRef.current = { blob: () => new Promise((r) => cRef.current ? cRef.current.toBlob(r, "image/jpeg", 0.9) : r(null)) };
  }, [apiRef]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      await loadFonts();
      const v = vRef.current, c = cRef.current;
      if (!c) return;
      if (clip && v) {
        if (v.src !== clip.url) { v.src = clip.url; await once(v, "loadedmetadata", 8000); }
        v.currentTime = clip.trimIn + (clip.trimOut - clip.trimIn) * at;
        await once(v, "seeked", 8000);
      }
      if (!cancelled) drawThumb(c.getContext("2d"), clip ? v : null, 1280, 720, tTitle, tSub, mark);
    })();
    return () => { cancelled = true; };
  }, [clip && clip.id, clip && clip.url, clip && clip.trimIn, clip && clip.trimOut, at, tTitle, tSub, JSON.stringify(mark)]);

  async function save() {
    const blob = await apiRef.current.blob();
    if (!blob) return;
    try {
      const r = await saveFile(`${fileSlug(ek)}-thumbnail.jpg`, blob);
      if (r === "saved") onSaved();
    } catch (e) { onError(e.message); }
  }

  return (
    <div className="fc-thumbmaker">
      <canvas ref={cRef} width="1280" height="720" aria-label="Thumbnail preview" />
      <video ref={vRef} muted playsInline preload="auto" hidden />
      <div className="fc-tm-ctrls">
        <label className="cfg-field" htmlFor="fc-tm-clip"><span className="fc-lbl">Picture from</span>
          <select id="fc-tm-clip" value={clip ? clip.id : ""} onChange={(e) => setClipId(e.target.value)} disabled={!timeline.length}>
            {!timeline.length && <option value="">Add clips first</option>}
            {timeline.map((c) => <option key={c.id} value={c.id}>Scene {c.scene}</option>)}
          </select>
        </label>
        <Range id="fc-tm-at" label="Moment" value={at} min={0} max={1} step={0.01} onChange={setAt} fmt={(v) => clip ? fmtSec(clip.trimIn + (clip.trimOut - clip.trimIn) * v) : "—"} />
        <label className="cfg-field" htmlFor="fc-tm-title"><span className="fc-lbl">Big title</span>
          <input id="fc-tm-title" className="fc-in deva" value={tTitle} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="cfg-field" htmlFor="fc-tm-sub"><span className="fc-lbl">Line under it</span>
          <input id="fc-tm-sub" className="fc-in" value={tSub} onChange={(e) => setSub(e.target.value)} />
        </label>
        <button className="fc-btn gold" onClick={save}><ImageIcon size={14} /> Save thumbnail (.jpg)</button>
      </div>
    </div>
  );
}

/* ================================================================== */
/*  Final Cut                                                          */
/* ================================================================== */
export default function FinalCut({ board = [], ek, ytMeta, promptFor }) {
  const [clips, setClips] = useState([]);
  const [s, setS] = useState(DEFAULTS);
  const [loaded, setLoaded] = useState(false);
  const [method, setMethod] = useState("");
  const [importing, setImporting] = useState(null);
  const [importMsg, setImportMsg] = useState(null);
  const [over, setOver] = useState(false);
  const [openId, setOpenId] = useState(null);
  const [run, setRun] = useState(null);
  const [result, setResult] = useState(null);
  const [msg, setMsg] = useState(null);
  const [kitMsg, setKitMsg] = useState(null);
  const [music, setMusic] = useState(null);
  const [thumbSaved, setThumbSaved] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [scan, setScan] = useState(null);
  const scanRun = useRef(0);

  const canvasRef = useRef(null);
  const monitorRef = useRef(null);
  const ctlRef = useRef(null);
  const runInfo = useRef({});
  const fileRef = useRef(null);
  const musicRef = useRef(null);
  const thumbApi = useRef(null);
  const resultRef = useRef(null);
  const clipsRef = useRef(clips);
  clipsRef.current = clips;
  const editsRef = useRef(null);
  const edits = () => (editsRef.current = editsRef.current || lsGet(EDIT_KEY) || {});

  // settings: load once, then remember
  useEffect(() => {
    const saved = lsGet(SET_KEY);
    if (saved) setS((d) => ({ ...d, ...saved }));
    setLoaded(true);
  }, []);
  useEffect(() => { if (loaded) lsSet(SET_KEY, s); }, [loaded, s]);
  const set = (k, v) => setS((o) => ({ ...o, [k]: v }));

  // remember trims per file, so adding the same files again restores them
  useEffect(() => {
    if (!clips.length) return;
    const t = setTimeout(() => {
      const e = edits();
      clips.forEach((c) => { if (!c.bad) e[c.name + "|" + c.size] = { trimIn: c.trimIn, trimOut: c.trimOut, mute: c.mute, vol: c.vol, at: Date.now() }; });
      const keys = Object.keys(e);
      if (keys.length > 400) keys.sort((a, b) => (e[a].at || 0) - (e[b].at || 0)).slice(0, keys.length - 400).forEach((k) => delete e[k]);
      lsSet(EDIT_KEY, e);
    }, 600);
    return () => clearTimeout(t);
  }, [clips]);

  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url); }, [result]);
  useEffect(() => () => { if (music) URL.revokeObjectURL(music.url); }, [music]);
  useEffect(() => () => { clipsRef.current.forEach((c) => URL.revokeObjectURL(c.url)); if (ctlRef.current) ctlRef.current.stopped = true; scanRun.current++; }, []);

  /** Look for black, frozen or glitchy frames at each clip's start and end; offer a trim. */
  async function checkEdges(list) {
    const run = ++scanRun.current;
    const todo = list.filter((c) => !c.bad);
    const total = todo.length;
    if (!total) { setScan(null); return; }
    let done = 0;
    setScan({ done, total });
    const worker = async () => {
      while (todo.length && scanRun.current === run) {
        const c = todo.shift();
        const fix = await scanEdges(c.url, c.duration);
        if (scanRun.current !== run) return;
        setClips((all) => all.map((x) => (x.id === c.id && x.url === c.url ? { ...x, suggest: fix } : x)));
        done++;
        setScan({ done, total });
      }
    };
    await Promise.all([worker(), worker()]);
    if (scanRun.current === run) setScan(null);
  }

  const texts = (n) => {
    const b = board[n - 1];
    return b ? { title: b.title || `Scene ${n}`, hi: b.hindi || "", en: b.english || "" } : { title: `Scene ${n}`, hi: "", en: "" };
  };
  const sett = useMemo(() => ({
    ...s,
    introTitle: s.introTitle ?? (ek.hi || ""),
    introSub: s.introSub ?? `${ek.en} Ekadashi · व्रत कथा`,
  }), [s, ek]);

  const ordered = useMemo(() => sortClips(clips), [clips]);
  const usable = useMemo(() => ordered.filter((c) => !c.bad), [ordered]);
  const timeline = useMemo(() => usable.filter((c) => c.include), [usable]);
  const tl = useMemo(() => buildTimeline(timeline, sett, texts), [timeline, sett, board]);
  const chapters = useMemo(() => makeChapters(tl.parts, tl.total), [tl]);
  const hasText = board.length > 0;
  const hasSubs = tl.parts.some((p) => p.kind === "clip" && (p.hi || p.en));
  const fmt = FORMATS[s.res] || FORMATS["1080"];
  const mark = s.markOn ? { corner: s.markCorner, size: s.markSize, method: s.markMethod } : null;

  // scene checks
  const used = timeline.map((c) => c.scene);
  const counts = {};
  used.forEach((n) => { counts[n] = (counts[n] || 0) + 1; });
  const conflicts = Object.keys(counts).filter((n) => counts[n] > 1).map(Number);
  const expected = Math.max(board.length, used.length ? Math.max(...used) : 0);
  const missing = timeline.length ? Array.from({ length: expected }, (_, i) => i + 1).filter((n) => !counts[n]) : [];
  const badCount = clips.filter((c) => c.bad).length;
  const fixable = clips.filter((c) => c.suggest && !c.bad);

  /* ---- clips ------------------------------------------------------ */
  async function addFiles(fileList) {
    setImportMsg(null);
    const all = [...(fileList || [])];
    const files = all.filter((f) => !isZip(f) && ((f.type || "").startsWith("video/") || videoType(f.name)));
    // a .zip of clips: take the videos out of it
    const zipNotes = [];
    for (const z of all.filter(isZip)) {
      setImporting({ label: `Unpacking ${z.name}…` });
      try {
        const r = await unzipVideos(z);
        files.push(...r.files);
        if (!r.files.length && !r.skipped.length) zipNotes.push(`no videos inside ${z.name}`);
        if (r.skipped.length) zipNotes.push(`couldn't unpack ${r.skipped.length} from ${z.name}: ${r.skipped.slice(0, 3).join(", ")}${r.skipped.length > 3 ? "…" : ""}`);
      } catch (e) {
        zipNotes.push(`couldn't open ${z.name}: ${e.message}`);
      }
    }
    setImporting(null);
    if (!files.length) {
      setImportMsg(zipNotes.length
        ? `No clips added — ${zipNotes.join("; ")}.`
        : "Those files aren't videos. Choose the .mp4 clips you downloaded from your video tool, or a .zip of them.");
      return;
    }
    const have = new Set(clipsRef.current.map((c) => c.name + "|" + c.size));
    const fresh = files.filter((f) => !have.has(f.name + "|" + f.size));
    const skipped = files.length - fresh.length;
    if (!fresh.length) { setImportMsg("Those clips are already in the list." + (zipNotes.length ? ` (${zipNotes.join("; ")})` : "")); return; }
    setImporting({ done: 0, total: fresh.length });
    const out = [];
    let idx = 0, done = 0;
    const worker = async () => {
      while (idx < fresh.length) {
        const f = fresh[idx++];
        const info = await probeFile(f);
        const saved = edits()[f.name + "|" + f.size];
        const dur = info.duration || 0;
        const tin = saved ? clamp(saved.trimIn || 0, 0, Math.max(0, dur - 0.5)) : 0;
        const tout = saved ? clamp(saved.trimOut || dur, tin + 0.5, dur) : dur;
        out.push({
          id: uid(), name: f.name, size: f.size, lastModified: f.lastModified || 0,
          url: info.url, duration: dur, width: info.width, height: info.height, thumb: info.thumb || null,
          bad: info.bad || false, detected: detectScene(f.name), scene: 0,
          trimIn: info.bad ? 0 : tin, trimOut: info.bad ? 0 : tout,
          mute: !!(saved && saved.mute), vol: saved && typeof saved.vol === "number" ? saved.vol : 1,
          include: !info.bad, alt: false,
        });
        done++;
        setImporting({ done, total: fresh.length });
      }
    };
    await Promise.all([worker(), worker()]);
    let r;
    if (!clipsRef.current.length) r = arrange(out, s.order);
    else {
      // keep the order already set up; new files slot in by their number, or go at the end
      const useNames = method === "name" || s.order === "name";
      const added = [...out].sort(byTime);
      let next = clipsRef.current.reduce((m, c) => Math.max(m, c.scene || 0), 0);
      added.forEach((c) => { if (!c.bad && useNames && c.detected) next = Math.max(next, c.detected); });
      added.forEach((c) => { c.scene = c.bad ? 0 : useNames && c.detected ? c.detected : ++next; });
      let list = [...clipsRef.current, ...added];
      added.forEach((c) => {
        if (c.bad) return;
        list = list.map((x) => (x.id !== c.id && x.include && !x.bad && x.scene === c.scene ? { ...x, include: false, alt: true } : x));
      });
      r = { list: sortClips(list), method: method || (useNames ? "name" : "time") };
    }
    setClips(r.list);
    setMethod(r.method);
    setImporting(null);
    const bad = out.filter((c) => c.bad).length;
    const notes = [];
    if (skipped) notes.push(`${skipped} already in the list`);
    notes.push(...zipNotes);
    if (bad) notes.push(`${bad} can't be played in this browser`);
    if (notes.length) setImportMsg(`Added ${out.length - bad} clip${out.length - bad === 1 ? "" : "s"} (${notes.join("; ")}).`);
    // new clips with no trims yet: check their edges in the background
    checkEdges(out.filter((c) => !c.bad && c.trimIn === 0 && c.trimOut >= c.duration - 0.05));
  }

  function reorder(order) {
    set("order", order);
    if (!clipsRef.current.length) return;
    const r = arrange(clipsRef.current, order);
    setClips(r.list);
    setMethod(r.method);
  }

  function patch(id, obj) {
    setClips((list) => {
      let next = list.map((c) => (c.id === id ? { ...c, ...obj } : c));
      const me = next.find((c) => c.id === id);
      if (me && me.include && (obj.scene != null || obj.include === true)) {
        // one take per scene: the clip you just placed or switched on wins
        next = next.map((c) => (c.id !== id && c.include && !c.bad && c.scene === me.scene ? { ...c, include: false, alt: true } : c.id === id ? { ...c, alt: false } : c));
      }
      return next;
    });
  }

  function move(id, dir) {
    const list = sortClips(clipsRef.current).filter((c) => !c.bad);
    const i = list.findIndex((c) => c.id === id), j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return;
    const a = list[i], b = list[j];
    if (a.scene === b.scene) return;
    setClips((all) => all.map((c) => (c.id === a.id ? { ...c, scene: b.scene } : c.id === b.id ? { ...c, scene: a.scene } : c)));
  }

  function remove(id) {
    const c = clipsRef.current.find((x) => x.id === id);
    if (c) URL.revokeObjectURL(c.url);
    setClips((all) => all.filter((x) => x.id !== id));
    setOpenId(null);
  }

  async function replace(id, f) {
    const info = await probeFile(f);
    setClips((all) => all.map((c) => {
      if (c.id !== id) return c;
      URL.revokeObjectURL(c.url);
      return {
        ...c, name: f.name, size: f.size, lastModified: f.lastModified || 0, url: info.url,
        duration: info.duration || 0, width: info.width, height: info.height, thumb: info.thumb || null,
        bad: info.bad || false, trimIn: 0, trimOut: info.duration || 0, include: !info.bad, alt: false,
      };
    }));
  }

  function clearAll() {
    if (!confirmClear) { setConfirmClear(true); setTimeout(() => setConfirmClear(false), 4000); return; }
    clipsRef.current.forEach((c) => URL.revokeObjectURL(c.url));
    setClips([]); setMethod(""); setOpenId(null); setConfirmClear(false); setImportMsg(null);
  }

  function applyBulk() {
    const a = Math.max(0, s.bulkIn || 0), b = Math.max(0, s.bulkOut || 0);
    setClips((all) => all.map((c) => {
      if (c.bad) return c;
      const tin = r1(clamp(a, 0, Math.max(0, c.duration - 1)));
      const tout = r1(clamp(c.duration - b, tin + 0.5, c.duration));
      return { ...c, trimIn: tin, trimOut: tout };
    }));
  }

  /* ---- preview / export ------------------------------------------- */
  async function startRun(kind, fromPart = 0) {
    if (run) return;
    if (!timeline.length) { setMsg({ kind: "err", text: "Add your clips first (step 1 above)." }); return; }
    const canvas = canvasRef.current;
    canvas.width = fmt.w; canvas.height = fmt.h;
    let mime = null;
    if (kind === "export") {
      mime = pickMime();
      if (!mime || !canvas.captureStream) { setMsg({ kind: "err", text: "This browser can't record video. Open the studio in Chrome on a computer or an Android phone." }); return; }
    }
    if (monitorRef.current && fromPart > 0) monitorRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
    const ctl = { stopped: false, seekBy: 0 };
    ctlRef.current = ctl;
    setMsg(null);
    const start = tl.parts[fromPart] ? tl.parts[fromPart].start : 0;
    runInfo.current = { t: start, total: tl.total, start };
    setRun({ kind });
    let ctx = null, rec = null, wake = null, vStream = null;
    try {
      await loadFonts();
      const AC = window.AudioContext || window.webkitAudioContext;
      ctx = new AC();
      await ctx.resume();
      const out = ctx.createGain();
      const chunks = [];
      let stopped = null;
      if (kind === "export") {
        const dest = ctx.createMediaStreamDestination();
        out.connect(dest);
        vStream = canvas.captureStream(30);
        const stream = new MediaStream([...vStream.getVideoTracks(), ...dest.stream.getAudioTracks()]);
        try { rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: fmt.vbps, audioBitsPerSecond: 192000 }); }
        catch { rec = new MediaRecorder(stream, { mimeType: mime }); }
        rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
        stopped = new Promise((r) => { rec.onstop = r; });
        try { if (navigator.wakeLock) wake = await navigator.wakeLock.request("screen"); } catch {}
        rec.start(1000);
      } else {
        out.connect(ctx.destination);
      }
      const why = await playTimeline({
        canvas, parts: tl.parts, total: tl.total, from: fromPart, ctx, out,
        music, musicVol: s.musicVol, leveler: s.leveler, subs: s.subs !== "off", fit: s.fit, mark, ctl,
        onTick: (t) => { runInfo.current = { ...runInfo.current, t }; },
      });
      if (rec) {
        rec.stop();
        await stopped;
      }
      if (kind === "export" && why === "done") {
        const type = mime.split(";")[0];
        const blob = new Blob(chunks, { type });
        setResult({ url: URL.createObjectURL(blob), blob, size: blob.size, ext: type.includes("mp4") ? "mp4" : "webm", dur: tl.total, label: fmt.label });
        setMsg({ kind: "ok", text: "Your video is ready. Watch it below, then save it." });
      }
    } catch (e) {
      setMsg({ kind: "err", text: `Couldn't ${kind === "export" ? "export" : "play the preview"}: ${(e && e.message) || e}` });
      try { if (rec && rec.state !== "inactive") rec.stop(); } catch {}
    } finally {
      try { if (vStream) vStream.getTracks().forEach((t) => t.stop()); } catch {}
      try { if (wake) wake.release(); } catch {}
      try { if (ctx) ctx.close(); } catch {}
      setRun(null);
    }
  }
  function stopRun() { if (ctlRef.current) ctlRef.current.stopped = true; }
  function seekRun(d) { if (ctlRef.current && run && run.kind === "preview") ctlRef.current.seekBy += d; }
  function skipResult(d) {
    const v = resultRef.current;
    if (!v) return;
    v.currentTime = clamp(v.currentTime + d, 0, isFinite(v.duration) ? v.duration : Infinity);
  }

  // still frame in the monitor while nothing is playing
  useEffect(() => {
    if (run) return;
    const c = canvasRef.current;
    if (!c) return;
    let cancelled = false;
    c.width = fmt.w; c.height = fmt.h;
    (async () => {
      await loadFonts();
      if (cancelled) return;
      const g = c.getContext("2d");
      const first = tl.parts[0];
      if (first && first.kind === "card") { drawCard(g, first, c.width, c.height, 0); return; }
      g.fillStyle = "#000"; g.fillRect(0, 0, c.width, c.height);
      const thumb = first && first.clip && first.clip.thumb;
      if (thumb) {
        const img = new Image();
        img.onload = () => { if (!cancelled) drawCover(g, img, c.width, c.height); };
        img.src = thumb;
      } else {
        drawCard(g, { title: "Final Cut", sub: "Add clips to see your video here", len: 1 }, c.width, c.height, 0);
      }
    })();
    return () => { cancelled = true; };
  }, [run, fmt, tl]);

  async function saveVideo() {
    if (!result) return;
    try {
      const r = await saveFile(`${fileSlug(ek)}-final.${result.ext}`, result.blob);
      setMsg(r === "saved" ? { kind: "ok", text: "Video saved. Upload it on YouTube with the kit below." } : null);
    } catch (e) { setMsg({ kind: "err", text: e.message }); }
  }

  /* ---- upload kit --------------------------------------------------- */
  const ytTitle = (ytMeta && ytMeta.title) || `${ek.hi} व्रत कथा | ${ek.en} Ekadashi Vrat Katha`;
  const baseDesc = (ytMeta && ytMeta.description) ||
    `${ek.en} Ekadashi (${ek.hi}) की पावन व्रत कथा — ${ek.month} ${ek.paksha} पक्ष। The complete katha and the blessings of the fast. जय श्री हरि! Like, share and subscribe for every Ekadashi katha.`;
  const hashtags = ((ytMeta && ytMeta.hashtags && ytMeta.hashtags.length) ? ytMeta.hashtags
    : ["#Ekadashi", "#VratKatha", "#" + (ek.en || "").replace(/\s+/g, "") + "Ekadashi", "#एकादशी", "#Bhakti"]).join(" ");
  const tags = ((ytMeta && ytMeta.tags && ytMeta.tags.length) ? ytMeta.tags
    : [`${ek.en} Ekadashi`, "Ekadashi vrat katha", "एकादशी व्रत कथा", ek.hi, "Vishnu katha", "bhakti"]).join(", ");
  const chapterText = chapters.map((c) => `${fmtClock(c.t)} ${c.title}`).join("\n");
  const fullDesc = [baseDesc, chapters.length ? "Chapters\n" + chapterText : "", hashtags].filter(Boolean).join("\n\n");

  async function saveKit() {
    setKitMsg(null);
    const name = fileSlug(ek);
    const files = [
      { name: "youtube-title.txt", data: utf8(ytTitle) },
      { name: "youtube-description.txt", data: utf8(fullDesc) },
      { name: "youtube-tags.txt", data: utf8(tags) },
    ];
    if (hasSubs) {
      const hi = makeSrt(tl.parts, "hi"), en = makeSrt(tl.parts, "en");
      if (hi) files.push({ name: `${name}-hindi.srt`, data: utf8(hi) });
      if (en) files.push({ name: `${name}-english.srt`, data: utf8(en) });
    }
    try {
      const tb = thumbApi.current && (await thumbApi.current.blob());
      if (tb) files.push({ name: `${name}-thumbnail.jpg`, data: new Uint8Array(await tb.arrayBuffer()) });
    } catch {}
    try {
      const r = await saveFile(`${name}-upload-kit.zip`, makeZip(files));
      if (r === "saved") setKitMsg({ kind: "ok", text: `Saved ${files.length} files in one .zip.` });
    } catch (e) { setKitMsg({ kind: "err", text: e.message }); }
  }

  /* ---- status ------------------------------------------------------- */
  const status = [
    {
      state: !timeline.length ? "" : missing.length || conflicts.length ? "warn" : "ok",
      label: !timeline.length ? "Add your clips"
        : missing.length ? `${missing.length} scene${missing.length > 1 ? "s" : ""} missing`
        : conflicts.length ? `${conflicts.length} scene${conflicts.length > 1 ? "s" : ""} with two takes`
        : `${timeline.length} clips in order`,
    },
    { state: result ? "ok" : "", label: result ? `Video ${fmtClock(result.dur)} · ${fmtMB(result.size)}` : "Video not exported" },
    { state: thumbSaved ? "ok" : "", label: thumbSaved ? "Thumbnail saved" : "Thumbnail" },
    { state: ytMeta ? "ok" : "warn", label: ytMeta ? "Title & description" : "Basic title (make a better one in step 1)" },
    { state: hasSubs ? "ok" : "", label: hasSubs ? "Hindi & English subtitles" : "Subtitles need the storyboard" },
  ];

  const nonBad = ordered.filter((c) => !c.bad);
  const introIdx = tl.parts.length && tl.parts[0].kind === "card" ? 1 : 0;
  let pos = 0;

  return (
    <div className="fc">
      <style>{FC_CSS}</style>

      <section className="card fc-status" aria-label="Upload checklist">
        <div className="fc-status-h">
          <span className="section-h"><Clapperboard size={18} /><span>Ready to upload?</span></span>
          <span className="sb-meta">{timeline.length ? `${timeline.length} clips · ${fmtClock(tl.total)} · ${fmt.label}` : "Bring in the scenes you generated"}</span>
        </div>
        {status.map((x, i) => <span key={i} className={"fc-pill" + (x.state ? " " + x.state : "")}><i />{x.label}</span>)}
      </section>

      {/* 1 — clips */}
      <section className="card" aria-labelledby="fc-h1">
        <div className="section-h" id="fc-h1"><Film size={18} /><span>1 · Your clips</span><span className="section-sub">ordered for you · trim · swap takes</span></div>

        <label
          className={"fc-drop" + (over ? " over" : "") + (clips.length ? " compact" : "")}
          htmlFor="fc-files"
          onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); addFiles(e.dataTransfer.files); }}
        >
          <Upload size={clips.length ? 18 : 26} />
          <b>{importing ? (importing.label || `Opening clips… ${importing.done} of ${importing.total}`) : clips.length ? "Add more clips" : "Choose all your scene clips"}</b>
          {!clips.length && <span>Select every video at once, or one .zip that holds them (or drop them here). Files named with a scene number, like “scene 12.mp4”, go straight to their place; otherwise they're ordered by when you downloaded them.</span>}
        </label>
        <input id="fc-files" ref={fileRef} type="file" accept="video/*,.mp4,.mov,.webm,.m4v,.mkv,.zip,application/zip,application/x-zip-compressed" multiple hidden
          onChange={(e) => { const f = e.target.files; addFiles(f); e.target.value = ""; }} />
        {importMsg && <p className="fc-note">{importMsg}</p>}

        {clips.length > 0 && (
          <>
            <div className="fc-bar">
              <Seg label="Order clips by" value={s.order} onChange={reorder}
                options={[{ v: "auto", l: "Auto" }, { v: "name", l: "Number in name" }, { v: "time", l: "Download time" }]} />
              <button className={"fc-btn" + (confirmClear ? " danger" : "")} onClick={clearAll}><X size={13} /> {confirmClear ? "Tap again to remove all" : "Remove all"}</button>
            </div>
            <p className="fc-note">
              {method === "name"
                ? <>Ordered by the <b>scene numbers in the file names</b>. Where two files have the same number, the newest one is used.</>
                : <>No scene numbers in the file names, so clips are in the <b>order you downloaded them</b>. Check the pictures, then fix any with the arrows or the scene box.</>}
            </p>

            {(missing.length > 0 || conflicts.length > 0 || badCount > 0) && (
              <div className="fc-alerts">
                {missing.length > 0 && (
                  <div className="fc-alert"><AlertTriangle size={15} />
                    <div>
                      <div>{missing.length === 1 ? "Scene missing:" : `${missing.length} scenes missing:`} the video will jump past {missing.length === 1 ? "it" : "them"}. Remake {missing.length === 1 ? "it" : "them"} with the prompt, then add the clip.</div>
                      <div className="fc-miss">
                        {missing.slice(0, 24).map((n) => (
                          <span key={n} className="fc-miss-chip">Scene {n}
                            {promptFor && promptFor(n) ? <CopyMini text={promptFor(n)} label={`Copy prompt for scene ${n}`}>prompt</CopyMini> : null}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
                {conflicts.length > 0 && (
                  <div className="fc-alert"><AlertTriangle size={15} /><div>Two clips are switched on for scene {conflicts.join(", ")}. Switch one off with the eye button.</div></div>
                )}
                {badCount > 0 && (
                  <div className="fc-alert"><AlertTriangle size={15} /><div>{badCount} file{badCount > 1 ? "s" : ""} can't be played here and {badCount > 1 ? "are" : "is"} left out. Open {badCount > 1 ? "them" : "it"} below to replace or remove.</div></div>
                )}
              </div>
            )}

            {scan && <p className="fc-note"><b>Checking clip edges…</b> {scan.done} of {scan.total} — looking for frozen, black or glitchy frames at the start and end.</p>}
            {fixable.length > 0 && (
              <div className="fc-alert fc-fix">
                <Scissors size={15} />
                <div>
                  <div>{fixable.length} clip{fixable.length > 1 ? "s start or end" : " starts or ends"} with frozen, black or glitchy frames. Each is marked below with the cut it needs.</div>
                  <div className="fc-ed-row fc-fix-acts">
                    <button className="fc-btn gold" onClick={() => setClips((all) => all.map((c) => (c.suggest && !c.bad ? { ...c, trimIn: c.suggest.trimIn, trimOut: c.suggest.trimOut, suggest: null } : c)))}>Fix all {fixable.length}</button>
                    <button className="fc-btn" onClick={() => setClips((all) => all.map((c) => (c.suggest ? { ...c, suggest: null } : c)))}>Ignore</button>
                  </div>
                </div>
              </div>
            )}

            <div className="fc-bulk">
              <span className="fc-bulk-t"><Scissors size={12} /> Cut the same amount from every clip — handy when AI clips start or end with a frozen or glitchy moment.</span>
              <NumField id="fc-bulk-in" label="From start" value={s.bulkIn} min={0} max={3} onChange={(v) => set("bulkIn", v)} />
              <NumField id="fc-bulk-out" label="From end" value={s.bulkOut} min={0} max={3} onChange={(v) => set("bulkOut", v)} />
              <button className="fc-btn" onClick={applyBulk}>Apply to all clips</button>
              <button className="fc-btn" onClick={() => checkEdges(usable)} disabled={!!scan}><RefreshCw size={13} /> Check edges again</button>
            </div>

            <div className="fc-list">
              {ordered.map((c) => {
                const i = nonBad.indexOf(c);
                if (c.include && !c.bad) pos++;
                const p = pos;
                return (
                  <ClipRow key={c.id} c={c} pos={p} info={texts(c.scene)} open={openId === c.id}
                    onToggle={() => setOpenId(openId === c.id ? null : c.id)}
                    onPatch={(o) => patch(c.id, o)} onMove={(d) => move(c.id, d)}
                    onRemove={() => remove(c.id)} onReplace={(f) => replace(c.id, f)}
                    onPreviewFrom={() => startRun("preview", introIdx + timeline.indexOf(c))}
                    prompt={promptFor ? promptFor(c.scene) : ""}
                    canUp={!c.bad && i > 0} canDown={!c.bad && i >= 0 && i < nonBad.length - 1} />
                );
              })}
            </div>
          </>
        )}
      </section>

      {/* 2 — look & sound */}
      <section className="card" aria-labelledby="fc-h2">
        <div className="section-h" id="fc-h2"><Clapperboard size={18} /><span>2 · Look &amp; sound</span></div>
        <div className="fc-opts">
          <div className="field">
            <span className="lbl">Between clips</span>
            <Seg label="Transition" value={s.transition} onChange={(v) => set("transition", v)}
              options={[{ v: "cut", l: "Cut" }, { v: "fade", l: "Crossfade" }, { v: "dip", l: "Dip to black" }]} />
            {s.transition !== "cut" && <Range id="fc-trans" label="Length" value={s.transDur} min={0.2} max={1.5} step={0.1} onChange={(v) => set("transDur", v)} fmt={fmtSec} />}
          </div>
          <div className="field">
            <span className="lbl">Video size</span>
            <Seg label="Video size" value={s.res} onChange={(v) => set("res", v)} disabled={!!run}
              options={[{ v: "1080", l: "1080p" }, { v: "720", l: "720p" }, { v: "short", l: "Shorts 9:16" }]} />
            <span className="hint">720p makes a smaller file and suits phones.</span>
          </div>
          <div className="field">
            <span className="lbl">Clips that don't fit the frame</span>
            <Seg label="Framing" value={s.fit} onChange={(v) => set("fit", v)}
              options={[{ v: "contain", l: "Fit, soft edges" }, { v: "cover", l: "Fill & crop" }]} />
          </div>
          <div className="field">
            <span className="lbl">Subtitles on the video</span>
            <Seg label="Subtitles" value={s.subs} onChange={(v) => set("subs", v)}
              options={[{ v: "off", l: "Off" }, { v: "hi", l: "हिन्दी", disabled: !hasText }, { v: "en", l: "English", disabled: !hasText }]} />
            <span className="hint">{hasText ? "Burned into the picture. The upload kit also has .srt files you can add on YouTube instead." : "Needs the storyboard from step 1 (it holds each scene's line)."}</span>
          </div>
        </div>

        <div className="fc-opts">
          <div className="fc-card-opt">
            <label className="fc-check" htmlFor="fc-intro"><input id="fc-intro" type="checkbox" checked={s.intro} onChange={(e) => set("intro", e.target.checked)} /> Title card at the start</label>
            {s.intro && (
              <>
                <input id="fc-intro-t" className="fc-in deva" aria-label="Title card title" value={sett.introTitle} onChange={(e) => set("introTitle", e.target.value)} />
                <input id="fc-intro-s" className="fc-in" aria-label="Title card subtitle" value={sett.introSub} onChange={(e) => set("introSub", e.target.value)} />
                <Range id="fc-intro-d" label="Shows for" value={s.introDur} min={2} max={6} step={0.5} onChange={(v) => set("introDur", v)} fmt={fmtSec} />
              </>
            )}
          </div>
          <div className="fc-card-opt">
            <label className="fc-check" htmlFor="fc-outro"><input id="fc-outro" type="checkbox" checked={s.outro} onChange={(e) => set("outro", e.target.checked)} /> End card</label>
            {s.outro && (
              <>
                <input id="fc-outro-t" className="fc-in deva" aria-label="End card title" value={s.outroTitle} onChange={(e) => set("outroTitle", e.target.value)} />
                <input id="fc-outro-s" className="fc-in" aria-label="End card subtitle" value={s.outroSub} onChange={(e) => set("outroSub", e.target.value)} />
                <Range id="fc-outro-d" label="Shows for" value={s.outroDur} min={2} max={8} step={0.5} onChange={(v) => set("outroDur", v)} fmt={fmtSec} />
              </>
            )}
          </div>
          <div className="fc-card-opt">
            <span className="fc-check"><Music size={15} /> Background music</span>
            {music ? (
              <>
                <span className="fc-file">{music.name}</span>
                <Range id="fc-music-v" label="Volume" value={s.musicVol} min={0} max={0.6} step={0.01} onChange={(v) => set("musicVol", v)} fmt={(v) => Math.round(v * 100) + "%"} />
                <button className="fc-btn" onClick={() => setMusic(null)}><X size={13} /> Remove music</button>
              </>
            ) : (
              <>
                <span className="hint">Plays softly under the whole video and loops if it's shorter.</span>
                <button className="fc-btn" onClick={() => musicRef.current.click()}><Upload size={13} /> Choose a music file</button>
              </>
            )}
            <input ref={musicRef} type="file" accept="audio/*" hidden onChange={(e) => { const f = e.target.files[0]; e.target.value = ""; if (f) setMusic({ name: f.name, url: URL.createObjectURL(f) }); }} />
          </div>
          <div className="fc-card-opt">
            <label className="fc-check" htmlFor="fc-level"><input id="fc-level" type="checkbox" checked={s.leveler} onChange={(e) => set("leveler", e.target.checked)} /> Even out loudness</label>
            <span className="hint">AI clips come out louder or softer from scene to scene. This keeps the voice at one level.</span>
          </div>
          <div className="fc-card-opt fc-wide">
            <label className="fc-check" htmlFor="fc-mark"><input id="fc-mark" type="checkbox" checked={s.markOn} onChange={(e) => set("markOn", e.target.checked)} /> Hide a logo in the corner</label>
            <span className="hint">For a mark your video tool puts on every clip, like the Gemini mark. Applies to the exported video and the thumbnail.</span>
            {s.markOn && (
              <>
                <div className="fc-corners" role="group" aria-label="Which corner">
                  {[["tl", "Top left"], ["tr", "Top right"], ["bl", "Bottom left"], ["br", "Bottom right"]].map(([v, l]) => (
                    <button key={v} className={"seg-btn" + (s.markCorner === v ? " is-on" : "")} aria-pressed={s.markCorner === v} onClick={() => set("markCorner", v)}>{l}</button>
                  ))}
                </div>
                <Seg label="How to hide it" value={s.markMethod} onChange={(v) => set("markMethod", v)}
                  options={[{ v: "zoom", l: "Zoom past it" }, { v: "blur", l: "Blur it" }]} />
                <Range id="fc-mark-size" label="Size" value={s.markSize} min={0.04} max={0.3} step={0.01} onChange={(v) => set("markSize", v)} fmt={(v) => Math.round(v * 100) + "%"} />
                <span className="hint">{s.markMethod === "zoom" ? "Zoom past it crops a thin strip on that side, so the mark is cleanly gone." : "Blur it keeps the whole picture and paints over the corner with the colours around it."} Make the size just big enough to cover the mark.</span>
                <MarkPreview timeline={timeline} corner={s.markCorner} size={s.markSize} method={s.markMethod} />
              </>
            )}
          </div>
        </div>
      </section>

      {/* 3 — preview & export */}
      <section className="card" aria-labelledby="fc-h3">
        <div className="section-h" id="fc-h3"><Play size={17} /><span>3 · Preview &amp; export</span>
          <span className="section-sub">{timeline.length ? `${fmtClock(tl.total)} · about ${Math.max(1, Math.round((tl.total * (fmt.vbps + 192000)) / 8 / 1048576))} MB` : ""}</span></div>
        <div ref={monitorRef} className={"fc-monitor" + (s.res === "short" ? " portrait" : "")} style={{ aspectRatio: `${fmt.w} / ${fmt.h}` }}>
          <canvas ref={canvasRef} width={fmt.w} height={fmt.h} aria-label="Video monitor" />
        </div>
        <div className="fc-runrow">
          {!run && <button className="fc-btn" onClick={() => startRun("preview")} disabled={!timeline.length}><Play size={13} /> Preview</button>}
          {!run && <button className="fc-btn gold" onClick={() => startRun("export")} disabled={!timeline.length}><Film size={14} /> Export video</button>}
          {run && <button className="fc-btn danger" onClick={stopRun}><Square size={12} /> Stop {run.kind === "export" ? "export" : "preview"}</button>}
          {run && run.kind === "preview" && <Skips label="Skip in the preview" onSkip={seekRun} />}
          {run && <RunClock infoRef={runInfo} running={!!run} />}
        </div>
        {run && run.kind === "export" && <p className="fc-note"><b>Recording…</b> The sound is recorded into the file, not played aloud. Export plays the video once in real time, so a {fmtClock(tl.total)} video takes about {Math.max(1, Math.round(tl.total / 60))} minute{tl.total >= 90 ? "s" : ""}. Keep this screen open and in front until it finishes.</p>}
        {!run && timeline.length > 0 && !result && <p className="fc-note">Export records in real time — about {Math.max(1, Math.round(tl.total / 60))} min for this video. Watch the preview first to check the order.</p>}
        {msg && <p className={msg.kind === "err" ? "err" : "fc-ok"}>{msg.text}</p>}
        {result && (
          <div className="fc-result">
            <video ref={resultRef} src={result.url} controls playsInline />
            <Skips label="Skip in your video" onSkip={skipResult} />
            <span className="fc-result-meta">{result.label} · {fmtClock(result.dur)} · {fmtMB(result.size)} · .{result.ext}{result.ext === "webm" ? " (YouTube accepts WebM)" : ""}</span>
            <div className="fc-ed-row">
              <button className="fc-btn gold" onClick={saveVideo}><Download size={14} /> Save video (.{result.ext})</button>
            </div>
          </div>
        )}
      </section>

      {/* 4 — upload kit */}
      <section className="card" aria-labelledby="fc-h4">
        <div className="section-h" id="fc-h4"><Youtube size={18} /><span>4 · Upload kit</span><span className="section-sub">title · description with chapters · tags · subtitles · thumbnail</span></div>
        <div className="fc-kit">
          <div className="yt-field">
            <div className="yt-lbl"><span>Title</span><CopyMini text={ytTitle} label="Copy title" /></div>
            <p className="yt-title">{ytTitle}</p>
          </div>
          <div className="yt-field">
            <div className="yt-lbl"><span>Description · chapters timed to your video</span><CopyMini text={fullDesc} label="Copy description" /></div>
            <pre className="fc-chapters">{fullDesc}</pre>
            {!chapters.length && timeline.length > 0 && <span className="hint">Chapters show up when the video is long enough: YouTube needs at least 3 chapters of 10 seconds or more.</span>}
          </div>
          <div className="yt-field">
            <div className="yt-lbl"><span>Tags</span><CopyMini text={tags} label="Copy tags" /></div>
            <p className="yt-alt">{tags}</p>
          </div>

          <h3 className="fc-sub-h"><ImageIcon size={15} /> Thumbnail</h3>
          <Thumbnailer timeline={timeline} ek={ek} mark={mark} apiRef={thumbApi} onSaved={() => setThumbSaved(true)} onError={(t) => setKitMsg({ kind: "err", text: t })} />

          <div className="fc-ed-row">
            <button className="fc-btn gold" onClick={saveKit}><Package size={14} /> Save upload kit (.zip)</button>
            <span className="hint">Title, description, tags{hasSubs ? ", Hindi + English .srt" : ""} and the thumbnail in one file.</span>
          </div>
          {kitMsg && <p className={kitMsg.kind === "err" ? "err" : "fc-ok"}>{kitMsg.text}</p>}
          <ol className="fc-steps">
            <li>On YouTube Studio, choose <b>Create → Upload video</b> and pick the saved video.</li>
            <li>Paste the title and the description (the chapters are already inside it).</li>
            <li>Add the thumbnail under <b>Thumbnail → Upload file</b>.</li>
            {hasSubs && <li>Under <b>Subtitles → Add language → Upload file</b>, add the Hindi and English .srt files.</li>}
            <li>Paste the tags under <b>Show more → Tags</b>, then publish.</li>
          </ol>
        </div>
      </section>
    </div>
  );
}

/* ================================================================== */
/*  Styles (inherits the studio's tokens from .eks-app)                */
/* ================================================================== */
const FC_CSS = `
.fc{max-width:820px; margin:0 auto; display:flex; flex-direction:column; gap:18px;}
.fc .seg-btn:disabled{opacity:.38; cursor:not-allowed;}
.fc-lbl{font-size:11px; letter-spacing:1px; text-transform:uppercase; color:var(--gold-2); font-weight:600;}
.fc-status{display:flex; flex-wrap:wrap; gap:8px; align-items:center;}
.fc-status-h{width:100%; display:flex; align-items:baseline; justify-content:space-between; gap:6px 12px; flex-wrap:wrap; margin-bottom:2px;}
.fc-status-h .section-h{margin:0;}
.fc-pill{display:inline-flex; align-items:center; gap:7px; font-size:12.5px; padding:5px 11px; border-radius:20px; border:1px solid rgba(255,255,255,.1); color:#BFB297; background:rgba(255,255,255,.04);}
.fc-pill i{width:8px; height:8px; border-radius:50%; background:#6E6252; flex:none;}
.fc-pill.ok{color:#BFE8C9; border-color:rgba(127,227,164,.35); background:rgba(63,163,91,.12);}
.fc-pill.ok i{background:#7FE3A4;}
.fc-pill.warn{color:#F6D59A; border-color:rgba(230,174,55,.45); background:rgba(230,174,55,.12);}
.fc-pill.warn i{background:var(--gold);}

.fc-drop{display:flex; flex-direction:column; align-items:center; justify-content:center; gap:8px; text-align:center; margin-top:10px; padding:28px 16px; border:1.5px dashed rgba(230,174,55,.4); border-radius:14px; background:rgba(230,174,55,.05); color:#D9CDAF; cursor:pointer; transition:background .15s, border-color .15s;}
.fc-drop.compact{flex-direction:row; padding:12px 14px;}
.fc-drop.over, .fc-drop:hover{background:rgba(230,174,55,.11); border-color:var(--gold);}
.fc-drop svg{color:var(--gold);}
.fc-drop b{font-size:15px; color:var(--gold-soft); font-weight:600;}
.fc-drop span{font-size:12.5px; color:#A99B7E; max-width:480px; line-height:1.55;}
.fc-bar{display:flex; flex-wrap:wrap; gap:10px; align-items:center; margin:14px 0 4px;}
.fc-bar .seg{flex:1 1 260px; min-width:0;}
.fc-note{font-size:12.5px; color:#A99B7E; margin:8px 0 10px; line-height:1.55;}
.fc-note b{color:var(--gold-soft); font-weight:600;}
.fc-alerts{display:flex; flex-direction:column; gap:8px; margin:4px 0 12px;}
.fc-alert{display:flex; gap:9px; align-items:flex-start; background:rgba(230,174,55,.09); border:1px solid rgba(230,174,55,.3); border-radius:11px; padding:9px 11px; font-size:12.5px; color:#EBDDBB; line-height:1.5;}
.fc-alert > svg{color:var(--gold); flex:none; margin-top:2px;}
.fc-miss{display:flex; flex-wrap:wrap; gap:6px; margin-top:7px;}
.fc-miss-chip{display:inline-flex; align-items:center; gap:6px; font-size:12px; padding:2px 3px 2px 10px; border-radius:16px; background:rgba(21,13,40,.6); border:1px solid rgba(230,174,55,.3); color:var(--gold-soft); font-variant-numeric:tabular-nums;}
.fc-miss-chip .fc-btn{min-height:26px; padding:2px 8px; font-size:11.5px; border-radius:12px;}
.fc-bulk{display:flex; flex-wrap:wrap; align-items:center; gap:10px; margin:0 0 12px; padding:10px 12px; border-radius:11px; background:rgba(15,9,28,.4); border:1px solid rgba(230,174,55,.14);}
.fc-bulk-t{width:100%; display:flex; align-items:center; gap:6px; font-size:12.5px; color:#CFC2A6;}
.fc-bulk-t svg{color:var(--gold); flex:none;}

.fc-list{display:flex; flex-direction:column; gap:8px;}
.fc-row{background:rgba(15,9,28,.45); border:1px solid rgba(230,174,55,.14); border-radius:12px; padding:8px;}
.fc-row.is-off{opacity:.58;}
.fc-row.is-bad{border-color:rgba(198,64,44,.45);}
.fc-row-main{display:grid; grid-template-columns:auto minmax(0,1fr) auto; align-items:center; gap:11px;}
.fc-thumb{position:relative; width:118px; aspect-ratio:16/9; max-width:100%; border-radius:8px; overflow:hidden; border:1px solid rgba(230,174,55,.22); background:#0D0818; padding:0; display:flex; align-items:center; justify-content:center; color:var(--gold);}
.fc-thumb img{width:100%; height:100%; object-fit:cover; display:block;}
.fc-thumb-pos{position:absolute; left:4px; top:4px; font-family:var(--f-display); font-size:12px; line-height:1; color:#2A1B08; background:var(--gold); border-radius:5px; padding:3px 5px 2px; font-variant-numeric:tabular-nums;}
.fc-thumb-cut{position:absolute; right:4px; top:4px; background:rgba(0,0,0,.7); color:var(--gold-soft); border-radius:4px; padding:2px 3px; display:flex;}
.fc-thumb-dur{position:absolute; right:4px; bottom:4px; font-size:10.5px; background:rgba(0,0,0,.72); color:#fff; padding:1px 5px; border-radius:5px; font-variant-numeric:tabular-nums;}
.fc-info{min-width:0; display:flex; flex-direction:column; gap:2px;}
.fc-l1{display:flex; align-items:center; gap:7px; flex-wrap:wrap;}
.fc-scene{display:inline-flex; align-items:center; gap:5px; font-size:10.5px; letter-spacing:.8px; text-transform:uppercase; color:var(--gold-2); font-weight:700;}
.fc-scene input{width:3.6em; background:rgba(21,13,40,.75); border:1px solid rgba(230,174,55,.32); border-radius:7px; color:#F3E9D0; font-size:13px; padding:3px 4px; text-align:center; font-variant-numeric:tabular-nums;}
.fc-title{font-size:13.5px; font-weight:600; color:#F3E9D0; min-width:0; overflow-wrap:anywhere;}
.fc-l2{font-family:var(--f-hi); font-size:13px; color:#CDBF9F; line-height:1.45; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden;}
.fc-file{font-size:11px; color:#8F815F; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; min-width:0;}
.fc-fix-btn{align-self:flex-start; display:inline-flex; align-items:center; gap:6px; margin-top:3px; font-size:11.5px; padding:3px 9px; border-radius:12px; border:1px solid rgba(219,91,34,.5); background:rgba(219,91,34,.14); color:#F6D2BC; text-align:left;}
.fc-fix-btn:hover{background:rgba(219,91,34,.26);}
.fc-fix > svg{color:var(--saffron);}
.fc-fix-acts{margin-top:8px;}
.fc-badge{font-size:10px; letter-spacing:.4px; text-transform:uppercase; padding:2px 7px; border-radius:12px; background:rgba(138,92,192,.18); border:1px solid rgba(138,92,192,.35); color:var(--plum-soft); font-weight:600;}
.fc-badge.bad{background:rgba(198,64,44,.16); border-color:rgba(198,64,44,.4); color:#F0B3A5; text-transform:none; letter-spacing:0;}
.fc-acts{display:flex; gap:4px;}
.fc-acts button{width:36px; height:36px; border-radius:8px; border:1px solid rgba(230,174,55,.2); background:rgba(21,13,40,.5); color:#D9CDAF; display:flex; align-items:center; justify-content:center; transition:background .15s;}
.fc-acts button:hover:not(:disabled){background:rgba(230,174,55,.15); color:var(--gold-soft);}
.fc-acts button:disabled{opacity:.28; cursor:not-allowed;}
.fc-acts button[aria-pressed="true"]{color:var(--saffron); border-color:rgba(219,91,34,.55);}
.fc-acts button[aria-expanded="true"]{background:rgba(230,174,55,.2); color:var(--gold-soft);}

.fc-ed{margin-top:10px; padding-top:10px; border-top:1px solid rgba(230,174,55,.14); display:flex; flex-direction:column; gap:10px;}
.fc-ed-video{width:100%; max-height:360px; border-radius:10px; background:#000;}
.fc-track{position:relative; height:8px; border-radius:6px; background:rgba(255,255,255,.08);}
.fc-track span{position:absolute; top:0; bottom:0; border-radius:6px; background:linear-gradient(90deg,#E6AE37,#C98A1B);}
.fc-ed-row{display:flex; flex-wrap:wrap; gap:8px; align-items:center;}
.fc-btn{display:inline-flex; align-items:center; gap:6px; min-height:36px; padding:6px 12px; border-radius:9px; border:1px solid rgba(230,174,55,.3); background:rgba(230,174,55,.08); color:var(--gold-soft); font-size:13px; transition:background .15s;}
.fc-btn:hover:not(:disabled){background:rgba(230,174,55,.18);}
.fc-btn:disabled{opacity:.45; cursor:not-allowed;}
.fc-btn.gold{background:linear-gradient(180deg,#E6AE37,#C98A1B); color:#2A1B08; border-color:transparent; font-weight:600;}
.fc-btn.gold:hover:not(:disabled){background:linear-gradient(180deg,#F0BC4C,#D4952A);}
.fc-btn.danger{border-color:rgba(198,64,44,.5); background:rgba(198,64,44,.14); color:#F0B3A5;}
.fc-num{display:inline-flex; align-items:center; gap:6px; font-size:12.5px; color:#BFB297;}
.fc-num input{width:4.8em; background:rgba(15,9,28,.65); border:1px solid rgba(230,174,55,.25); border-radius:8px; color:#EDE2C8; padding:6px; font-size:13px; font-variant-numeric:tabular-nums;}
.fc-range{display:inline-flex; align-items:center; gap:8px; font-size:12.5px; color:#BFB297; flex-wrap:wrap;}
.fc-range input{accent-color:var(--gold); width:140px; max-width:100%;}
.fc-range output{min-width:3.2em; font-variant-numeric:tabular-nums; color:#EDE2C8;}

.fc-opts{display:grid; grid-template-columns:1fr 1fr; gap:14px; margin-top:12px;}
.fc-opts .field{margin-bottom:0;}
.fc-card-opt{background:rgba(15,9,28,.4); border:1px solid rgba(230,174,55,.14); border-radius:11px; padding:11px 12px; display:flex; flex-direction:column; gap:9px; min-width:0;}
.fc-check{display:flex; align-items:center; gap:8px; font-size:13.5px; color:#EDE2C8; cursor:pointer;}
.fc-check svg{color:var(--gold);}
.fc-check input{accent-color:var(--gold); width:17px; height:17px;}
.fc-wide{grid-column:1 / -1;}
.fc-corners{display:grid; grid-template-columns:1fr 1fr; gap:6px; background:rgba(21,13,40,.55); padding:4px; border-radius:12px; border:1px solid rgba(230,174,55,.14);}
.fc-markprev{display:flex; flex-direction:column; gap:8px;}
.fc-markprev-pair{display:grid; grid-template-columns:1fr 1fr; gap:10px;}
.fc-markprev figure{margin:0; display:flex; flex-direction:column; gap:4px; min-width:0;}
.fc-markprev canvas{width:100%; height:auto; aspect-ratio:16/9; border-radius:8px; border:1px solid rgba(230,174,55,.25); display:block; background:#0D0818;}
.fc-markprev figcaption{font-size:11.5px; color:#A99B7E;}
.fc-select{background:rgba(15,9,28,.6); border:1px solid rgba(230,174,55,.2); border-radius:9px; color:#EDE2C8; font-size:13px; padding:6px 8px;}
.fc-in{background:rgba(15,9,28,.6); border:1px solid rgba(230,174,55,.2); border-radius:9px; color:#EDE2C8; font-size:13.5px; padding:8px 10px; width:100%; min-width:0; outline:none;}
.fc-in:focus{border-color:var(--gold);}
.fc-in.deva{font-family:var(--f-hi); font-size:15px;}

.fc-monitor{position:relative; width:100%; max-width:100%; background:#000; border-radius:12px; overflow:hidden; border:1px solid rgba(230,174,55,.25); margin:12px auto 0;}
.fc-monitor canvas{display:block; width:100%; height:100%;}
.fc-monitor.portrait{max-width:320px;}
.fc-runrow{display:flex; flex-wrap:wrap; gap:10px; align-items:center; margin-top:12px;}
.fc-skip{display:flex; flex-wrap:wrap; gap:6px;}
.fc-skip .fc-btn{min-width:58px; justify-content:center; font-variant-numeric:tabular-nums; font-weight:600;}
.fc-time{font-size:13px; color:var(--gold-soft); font-variant-numeric:tabular-nums; margin-left:auto;}
.fc-prog{flex-basis:100%; height:6px; border-radius:4px; background:rgba(255,255,255,.08); overflow:hidden;}
.fc-prog span{display:block; height:100%; background:linear-gradient(90deg,#F3D07E,#E6AE37); transition:width .25s linear;}
.fc-result{margin-top:12px; display:flex; flex-direction:column; gap:10px; background:rgba(63,163,91,.08); border:1px solid rgba(127,227,164,.3); border-radius:12px; padding:12px;}
.fc-result video{width:100%; border-radius:10px; background:#000; max-height:420px;}
.fc-result-meta{font-size:12.5px; color:#BFE8C9; font-variant-numeric:tabular-nums;}
.fc-ok{margin:10px 0 0; background:rgba(63,163,91,.12); border:1px solid rgba(127,227,164,.35); color:#CFEFD8; padding:9px 12px; border-radius:11px; font-size:13px;}

.fc-kit{display:flex; flex-direction:column; gap:12px; margin-top:10px;}
.fc-kit .yt-lbl{flex-wrap:wrap;}
.fc-chapters{margin:0; padding:10px 12px; background:rgba(12,7,22,.55); border:1px solid rgba(230,174,55,.16); border-radius:10px; font-size:12.5px; line-height:1.7; color:#E3D8BC; font-family:var(--f-hi); white-space:pre-wrap; word-break:break-word; max-height:300px; overflow-y:auto;}
.fc-sub-h{font-family:var(--f-display); font-weight:400; font-size:17px; color:var(--gold-soft); margin:8px 0 0; display:flex; align-items:center; gap:8px;}
.fc-sub-h svg{color:var(--gold);}
.fc-thumbmaker{display:grid; grid-template-columns:minmax(0,1.35fr) minmax(0,1fr); gap:14px; align-items:start;}
.fc-thumbmaker canvas{width:100%; height:auto; aspect-ratio:16/9; border-radius:10px; border:1px solid rgba(230,174,55,.25); display:block; background:#150D28;}
.fc-tm-ctrls{display:flex; flex-direction:column; gap:10px; min-width:0;}
.fc-tm-ctrls .cfg-field{margin:0;}
.fc-tm-ctrls select{background:rgba(15,9,28,.6); border:1px solid rgba(230,174,55,.2); border-radius:9px; color:#EDE2C8; font-size:13px; padding:8px 10px; width:100%;}
.fc-steps{margin:4px 0 0; padding-left:20px; font-size:13px; color:#CFC2A6; line-height:1.7;}
.fc-steps b{color:var(--gold-soft); font-weight:600;}

@media (max-width:600px){
  .fc-row-main{grid-template-columns:auto minmax(0,1fr);}
  .fc-acts{grid-column:1 / -1; justify-content:flex-end;}
  .fc-thumb{width:100px;}
  .fc-opts{grid-template-columns:1fr;}
  .fc-thumbmaker{grid-template-columns:1fr;}
  .fc-markprev-pair{grid-template-columns:1fr;}
  .fc-drop.compact{flex-direction:column;}
}
@media (prefers-reduced-motion: reduce){
  .fc-prog span{transition:none;}
}
`;
