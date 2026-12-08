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
  Clapperboard, Youtube, AlertTriangle, RefreshCw, X, Mic, ScrollText, Sparkles, Megaphone,
} from "./ekadashi-icons";
import { saveFile, makeZip, utf8 } from "./ekadashi-save";
import { unzipVideos, isZip, videoType } from "./ekadashi-unzip";
import { fastExport, fastExportReady } from "./ekadashi-fastexport";
import { Seg, CopyMini, NumField, Range, Skips, RunClock } from "./ekadashi-fcui";
import { checkClips, readCheck, ISSUES } from "./ekadashi-check";
import { claudeCanSee, askClaudeJson } from "./ekadashi-ai";
import { langNative, langName, langsWithLines, ensureFonts } from "./ekadashi-langs";
import { PROMO_KEYS, promoTemplates, promoPrompt, cleanPromo } from "./ekadashi-promo";
import ShortMaker from "./EkadashiShorts";
import { VoiceMaker, YouTubeUpload } from "./EkadashiAuto";
import { loadClips } from "./ekadashi-media";
import {
  composeFrame, drawPicture, srcSize, THUMB_STYLES, FONT_HI, FORMATS, audAlpha, blurMark, buildTimeline, clamp, drawCard, drawCover, drawSubtitle, drawThumb, drawVideo, fitText, fmtClock, fmtSec, fmtSrtTime, loadFonts, makeChapters, makeSrt, markBox, once, pad2, r1, roundRect, srcRect, subWindow, visAlpha, wrapLines,
} from "./ekadashi-render";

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
  stillDur: 5,
  duck: true, underVoice: 0.3, narrOffset: 0, narrVol: 1,
  mantraOn: false, mantraText: "ॐ नमो भगवते वासुदेवाय", mantraPos: "top",
  chapterTitles: false, chapLang: "hi",
  shlokaOn: false, shlokaText: "", shlokaMeaning: "", shlokaDur: 6,
  exportMode: "fast",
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

/* ================================================================== */
/*  Small helpers                                                      */
/* ================================================================== */
function lsGet(k) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
const uid = () => Math.random().toString(36).slice(2, 10);
const natCmp = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
const byTime = (a, b) => (a.lastModified - b.lastModified) || natCmp(a.name, b.name);
function fmtMB(b) { const mb = b / 1048576; return (mb >= 100 ? mb.toFixed(0) : mb.toFixed(1)) + " MB"; }
function fileSlug(ek) { return ((ek && ek.en) || "Ekadashi").replace(/[^\w]+/g, "-").replace(/^-+|-+$/g, "") + "-Ekadashi"; }

/** Scene number written in a file name: "scene 12", "S07", "12.mp4", "clip_12". */
function detectScene(name) {
  const base = String(name).replace(/\.[a-z0-9]{2,4}$/i, "");
  let m = base.match(/(?<![a-z])(?:scene|scn|sc|shot|clip|part|s)[\s._#-]*0*(\d{1,3})(?!\d)/i);
  if (!m) m = base.match(/^\s*0*(\d{1,3})(?![\da-z])/i);
  if (!m) m = base.match(/(?:^|[\s_.-])0*(\d{1,3})\s*$/);
  const n = m ? parseInt(m[1], 10) : 0;
  return n >= 1 && n <= 999 ? n : null;
}

const isPicture = (f) => /^image\/(jpeg|png|webp)$/.test(f.type || "") || /\.(jpe?g|png|webp)$/i.test(f.name || "");

/** Opens a picture: size, a small thumbnail, and the loaded image for drawing. */
function probeImage(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      let thumb = null;
      try {
        const c = document.createElement("canvas");
        c.width = 192; c.height = 108;
        drawCover(c.getContext("2d"), img, 192, 108);
        thumb = c.toDataURL("image/jpeg", 0.72);
      } catch {}
      resolve({ url, img, kind: "image", width: img.naturalWidth, height: img.naturalHeight, thumb });
    };
    img.onerror = () => resolve({ url, bad: "This picture can't be opened" });
    img.src = url;
  });
}

/** A voice or narration file: its length, ready to play and to mix. */
function probeAudio(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const a = document.createElement("audio");
    a.preload = "metadata";
    a.onloadedmetadata = () => resolve({ name: file.name, url, file, duration: isFinite(a.duration) ? a.duration : 0, vol: 1 });
    a.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
    a.src = url;
  });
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
  const { canvas, parts, total, from = 0, ctx, out, music, musicVol, leveler, subs, fit, mark, overlays,
    narration, duck, underVoice = 0.3, onTick, ctl } = o;
  const g = canvas.getContext("2d");
  const W = canvas.width, H = canvas.height;

  // sound: clips -> clipBus (lowered under a voice) -> bus; voices -> voiceBus -> bus;
  // bus -> loudness leveler -> out; music -> fades -> duck -> out
  const bus = ctx.createGain();
  if (leveler) {
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -26; comp.knee.value = 10; comp.ratio.value = 4;
    comp.attack.value = 0.005; comp.release.value = 0.3;
    const makeup = ctx.createGain(); makeup.gain.value = 1.5;
    bus.connect(comp); comp.connect(makeup); makeup.connect(out);
  } else bus.connect(out);
  const clipBus = ctx.createGain(); clipBus.connect(bus);
  const voiceBus = ctx.createGain(); voiceBus.connect(bus);
  const meter = ctx.createAnalyser(); meter.fftSize = 1024; voiceBus.connect(meter);
  const meterBuf = new Float32Array(meter.fftSize);
  let voiceAt = -1e9;

  // three players in rotation: outgoing, current, next (preloaded) — each with its scene's voice
  const holder = document.createElement("div");
  holder.style.cssText = "position:fixed;left:0;top:0;width:2px;height:2px;overflow:hidden;opacity:0;pointer-events:none;";
  document.body.appendChild(holder);
  const pool = [0, 1, 2].map(() => {
    const v = document.createElement("video");
    v.playsInline = true; v.preload = "auto";
    holder.appendChild(v);
    const vs = ctx.createMediaElementSource(v);
    const gain = ctx.createGain(); gain.gain.value = 0;
    vs.connect(gain); gain.connect(clipBus);
    const a = document.createElement("audio");
    a.preload = "auto";
    holder.appendChild(a);
    const as = ctx.createMediaElementSource(a);
    const vgain = ctx.createGain(); vgain.gain.value = 0;
    as.connect(vgain); vgain.connect(voiceBus);
    return { v, gain, a, vgain, part: -1, started: false, ready: null };
  });
  let mus = null;
  if (music) {
    const a = document.createElement("audio");
    a.loop = true; a.src = music.url;
    holder.appendChild(a);
    const s = ctx.createMediaElementSource(a);
    const mg = ctx.createGain(); mg.gain.value = 0;
    const md = ctx.createGain();
    s.connect(mg); mg.connect(md); md.connect(out);
    mus = { a, g: mg, d: md };
  }
  let narr = null;
  if (narration) {
    const a = document.createElement("audio");
    a.preload = "auto"; a.src = narration.url;
    holder.appendChild(a);
    const s = ctx.createMediaElementSource(a);
    const ng = ctx.createGain(); ng.gain.value = narration.vol ?? 1;
    s.connect(ng); ng.connect(voiceBus);
    narr = { a, offset: Math.max(0, narration.offset || 0), started: false };
  }

  const isPic = (p) => p.clip.kind === "image";
  const slot = (i) => pool[i % 3];
  const prepare = (i) => {
    const p = parts[i];
    if (!p || p.kind !== "clip") return Promise.resolve();
    const s = slot(i);
    if (s.part === i && s.ready) return s.ready;
    s.part = i; s.started = false;
    s.ready = (async () => {
      if (p.voice) { if (s.a.src !== p.voice.url) s.a.src = p.voice.url; s.a.pause(); }
      if (isPic(p)) return;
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

  const placeNarration = (t) => {
    if (!narr) return;
    if (t >= narr.offset) {
      try { narr.a.currentTime = t - narr.offset; } catch {}
      narr.a.play().catch(() => {});
      narr.started = true;
    } else { narr.a.pause(); narr.started = false; }
  };
  const sourceFor = (i, p) => {
    if (isPic(p)) return p.clip.img || null;
    const s = slot(i);
    return s.part === i && s.v.readyState >= 2 ? s.v : null;
  };

  return new Promise((resolve) => {
    let finished = false;
    let stopTick = null;
    const end = (why) => {
      if (finished) return;
      finished = true;
      if (stopTick) stopTick();
      pool.forEach((s) => { try { s.v.pause(); s.v.removeAttribute("src"); s.v.load(); s.a.pause(); s.a.removeAttribute("src"); } catch {} });
      if (mus) { try { mus.a.pause(); } catch {} }
      if (narr) { try { narr.a.pause(); } catch {} }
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
          try { s.v.pause(); s.a.pause(); } catch {}
          s.started = false;
          [s.gain, s.vgain].forEach((n) => { n.gain.cancelScheduledValues(ctx.currentTime); n.gain.setValueAtTime(0, ctx.currentTime); });
        });
        parts.forEach((p, i) => {
          if (p.kind !== "clip" || isPic(p) || p.start > target || target >= p.start + p.len) return;
          const s = slot(i);
          if (s.part === i) { try { s.v.currentTime = p.clip.trimIn + (target - p.start); } catch {} }
        });
        if (mus && isFinite(mus.a.duration) && mus.a.duration > 0) {
          const d = mus.a.duration;
          try { mus.a.currentTime = (((target - tStart) % d) + d) % d; } catch {}
        }
        placeNarration(target);
      }
      const t = tStart + (performance.now() - t0) / 1000;
      if (t >= total) {
        composeFrame(g, W, H, parts, total, { fit, mark, subs, overlays }, sourceFor);
        return end("done");
      }
      if (narr && !narr.started && t >= narr.offset) placeNarration(t);

      for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        if (p.start > t) break;
        const pend = p.start + p.len;
        if (p.kind !== "clip") { if (t < pend) prepare(i + 1); continue; }
        const s = slot(i);
        if (t >= pend) {
          if (s.part === i) {
            if (!s.v.paused) s.v.pause();
            if (!s.a.paused) s.a.pause();
            s.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.01);
            s.vgain.gain.setTargetAtTime(0, ctx.currentTime, 0.01);
          }
          continue;
        }
        if (s.part !== i) { prepare(i); continue; }
        if (!s.started) {
          s.started = true;
          if (!isPic(p)) s.v.play().catch(() => {});
          if (p.voice) { try { s.a.currentTime = Math.max(0, t - p.start); } catch {} s.a.play().catch(() => {}); }
          prepare(i + 1);
        } else {
          if (!isPic(p) && !s.v.seeking && !s.v.ended) {
            if (s.v.paused && performance.now() > (s.retryAt || 0)) { s.retryAt = performance.now() + 500; s.v.play().catch(() => {}); }
            // keep each clip in step with the timeline clock
            const want = p.clip.trimIn + (t - p.start), diff = s.v.currentTime - want;
            if (Math.abs(diff) > 0.75) s.v.currentTime = want + 0.05;
            else s.v.playbackRate = diff > 0.06 ? 0.94 : diff < -0.06 ? 1.06 : 1;
          }
          if (p.voice && !s.a.paused && Math.abs(s.a.currentTime - (t - p.start)) > 0.35) {
            try { s.a.currentTime = t - p.start; } catch {}
          }
        }
        const vol = isPic(p) || p.clip.mute ? 0 : (p.clip.vol ?? 1);
        s.gain.gain.setTargetAtTime(vol * audAlpha(p, t), ctx.currentTime, 0.015);
        s.vgain.gain.setTargetAtTime(p.voice ? (p.voice.vol ?? 1) : 0, ctx.currentTime, 0.015);
      }

      // a voice is speaking: lower the music and the clips' own sound
      meter.getFloatTimeDomainData(meterBuf);
      let sum = 0;
      for (let k = 0; k < meterBuf.length; k++) sum += meterBuf[k] * meterBuf[k];
      if (Math.sqrt(sum / meterBuf.length) > 0.012) voiceAt = performance.now();
      const speaking = duck && performance.now() - voiceAt < 350;
      clipBus.gain.setTargetAtTime(speaking ? underVoice : 1, ctx.currentTime, 0.12);
      if (mus) {
        const fin = clamp((performance.now() - runT0) / 1500, 0, 1), fout = clamp((total - t) / 2.5, 0, 1);
        mus.g.gain.setTargetAtTime(musicVol * Math.min(fin, fout), ctx.currentTime, 0.05);
        mus.d.gain.setTargetAtTime(speaking ? 0.3 : 1, ctx.currentTime, 0.15);
      }

      composeFrame(g, W, H, parts, t, { fit, mark, subs, overlays }, sourceFor);
      if (onTick) onTick(t);
    });
  });
}

/* ================================================================== */
/*  Small UI pieces                                                    */
/* ================================================================== */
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

/* ---- one clip in the list ---------------------------------------- */
function ClipEditor({ c, onPatch, onRemove, onReplace, onPreviewFrom, prompt }) {
  const vRef = useRef(null);
  const repRef = useRef(null);
  const voiceRef = useRef(null);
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
          <input ref={repRef} type="file" accept="video/*,image/*" hidden onChange={(e) => { const f = e.target.files[0]; e.target.value = ""; if (f) onReplace(f); }} />
        </div>
      </div>
    );
  }
  const len = c.trimOut - c.trimIn;
  const voice = (
    <div className="fc-voice">
      <span className="fc-lbl"><Mic size={12} /> Voice for this scene</span>
      {c.voice ? (
        <>
          <span className="fc-file">{c.voice.name} · {fmtSec(c.voice.duration)}{c.voice.duration > len + 0.05 ? " — longer than the scene, so the end is cut" : ""}</span>
          <audio src={c.voice.url} controls preload="metadata" className="fc-voice-player" />
          <div className="fc-ed-row">
            <Range id={"fc-vv-" + c.id} label="Voice volume" value={c.voice.vol ?? 1} min={0} max={2} step={0.05} onChange={(v) => onPatch({ voice: { ...c.voice, vol: v } })} fmt={(v) => Math.round(v * 100) + "%"} />
            <button className="fc-btn" onClick={() => onPatch({ voice: null })}><X size={13} /> Remove voice</button>
          </div>
        </>
      ) : (
        <div className="fc-ed-row">
          <span className="hint">Your own recording of this scene's line, or one from a voice tool. It starts with the scene.</span>
          <button className="fc-btn" onClick={() => voiceRef.current.click()}><Upload size={13} /> Add a voice file</button>
        </div>
      )}
      <input ref={voiceRef} type="file" accept="audio/*" hidden onChange={async (e) => {
        const f = e.target.files[0]; e.target.value = "";
        if (!f) return;
        const v = await probeAudio(f);
        if (v) onPatch({ voice: v });
      }} />
    </div>
  );
  const lastRow = (
    <div className="fc-ed-row">
      {prompt && <CopyMini text={prompt} label="Copy this scene's video prompt">Copy prompt to remake</CopyMini>}
      <button className="fc-btn" onClick={() => repRef.current.click()}><Upload size={13} /> Replace</button>
      <button className="fc-btn danger" onClick={onRemove}><Trash size={13} /> Remove</button>
      <input ref={repRef} type="file" accept="video/*,image/*" hidden onChange={(e) => { const f = e.target.files[0]; e.target.value = ""; if (f) onReplace(f); }} />
    </div>
  );
  if (c.kind === "image") {
    return (
      <div className="fc-ed">
        <img src={c.url} alt={"Picture for scene " + c.scene} className="fc-ed-video fc-ed-pic" />
        <div className="fc-ed-row">
          <NumField id={"fc-dur-" + c.id} label="Show for" value={c.trimOut} min={1} max={30} onChange={(v) => onPatch({ duration: v, trimIn: 0, trimOut: v })} />
          <span className="hint">Pictures get a slow zoom so they feel alive.</span>
          {c.include && <button className="fc-btn" onClick={onPreviewFrom}><Film size={13} /> Preview video from here</button>}
        </div>
        {voice}
        {lastRow}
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
        <Range id={"fc-vol-" + c.id} label="Clip sound" value={c.vol} min={0} max={2} step={0.05} onChange={(v) => onPatch({ vol: v })} fmt={(v) => Math.round(v * 100) + "%"} />
      </div>
      {voice}
      {lastRow}
    </div>
  );
}

function ClipRow({ c, pos, info, open, onToggle, onPatch, onMove, onMoveTo, onRemove, onReplace, onPreviewFrom, prompt, canUp, canDown }) {
  const used = c.include && !c.bad;
  const chk = used ? readCheck(c) : null;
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
            {c.kind === "image" && <span className="fc-badge">picture</span>}
            {c.voice && <span className="fc-badge">voice</span>}
            {c.bad && <span className="fc-badge bad">{c.bad}</span>}
            {chk && chk.ok && <span className="fc-badge ok"><Check size={10} /> Claude: looks right</span>}
          </div>
          {chk && !chk.ok && (
            <div className="fc-check">
              {chk.move > 0 && (
                <button className="fc-fix-btn claude" onClick={() => onMoveTo(chk.move)}>
                  <Sparkles size={11} /> Claude: this looks like scene {chk.move} — move it there
                </button>
              )}
              {chk.issues.map((x) => <span key={x} className="fc-badge warn">{ISSUES[x]}</span>)}
              {chk.note && <span className="fc-check-note">“{chk.note}”</span>}
            </div>
          )}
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
          <button aria-label={c.mute ? "Unmute clip" : "Mute clip"} aria-pressed={c.mute} disabled={!!c.bad || c.kind === "image"} onClick={() => onPatch({ mute: !c.mute })}>{c.mute ? <VolumeX size={15} /> : <Volume2 size={15} />}</button>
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
      let src = clip.img;
      if (clip.kind !== "image") {
        if (v.src !== clip.url) { v.src = clip.url; await once(v, "loadedmetadata", 8000); }
        v.currentTime = clip.trimIn + (clip.trimOut - clip.trimIn) / 2;
        await once(v, "seeked", 8000);
        src = v;
      }
      if (cancelled || !src) return;
      const m = { corner, size, method };
      const r = drawVideo(bg, src, 480, 270, "contain", null);
      const b = r && markBox(r.dx, r.dy, r.dw, r.dh, m, 480, 270);
      if (b) {
        bg.save();
        bg.strokeStyle = "#F3D07E"; bg.lineWidth = 2; bg.setLineDash([6, 4]);
        bg.strokeRect(b.x + 1, b.y + 1, b.w - 2, b.h - 2);
        bg.restore();
      }
      drawVideo(ag, src, 480, 270, "contain", m);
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

/* ---- thumbnail maker: two versions side by side ------------------------- */
function ThumbVersion({ id, label, timeline, mark, title, sub, init, chosen, onChoose, canvasRef }) {
  const [clipId, setClipId] = useState("");
  const [at, setAt] = useState(init.at);
  const [style, setStyle] = useState(init.style);
  const vRef = useRef(null);
  const clip = timeline.find((c) => c.id === clipId) || timeline[Math.min(timeline.length - 1, Math.floor(timeline.length * init.pos))] || null;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      await loadFonts();
      const v = vRef.current, c = canvasRef.current;
      if (!c) return;
      let src = null;
      if (clip && clip.kind === "image") src = clip.img;
      else if (clip && v) {
        if (v.src !== clip.url) { v.src = clip.url; await once(v, "loadedmetadata", 8000); }
        v.currentTime = clip.trimIn + (clip.trimOut - clip.trimIn) * at;
        await once(v, "seeked", 8000);
        src = v;
      }
      if (!cancelled) drawThumb(c.getContext("2d"), src, 1280, 720, title, sub, mark, style);
    })();
    return () => { cancelled = true; };
  }, [clip && clip.id, clip && clip.url, clip && clip.trimIn, clip && clip.trimOut, at, title, sub, style, JSON.stringify(mark)]);

  return (
    <div className={"fc-tv" + (chosen ? " chosen" : "")}>
      <div className="fc-tv-h">
        <span className="fc-lbl">{label}</span>
        <button className={"fc-btn" + (chosen ? " gold" : "")} aria-pressed={chosen} onClick={onChoose}>
          {chosen ? <><Check size={13} /> Using this one</> : "Use this one"}
        </button>
      </div>
      <canvas ref={canvasRef} width="1280" height="720" aria-label={`Thumbnail ${label}`} onClick={onChoose} />
      <video ref={vRef} muted playsInline preload="auto" hidden />
      <Seg label={`${label} look`} value={style} onChange={setStyle} options={THUMB_STYLES} />
      <div className="fc-tv-row">
        <label className="cfg-field" htmlFor={`fc-tm-clip-${id}`}><span className="fc-lbl">Picture from</span>
          <select id={`fc-tm-clip-${id}`} value={clip ? clip.id : ""} onChange={(e) => setClipId(e.target.value)} disabled={!timeline.length}>
            {!timeline.length && <option value="">Add clips first</option>}
            {timeline.map((c) => <option key={c.id} value={c.id}>Scene {c.scene}</option>)}
          </select>
        </label>
        <Range id={`fc-tm-at-${id}`} label="Moment" value={at} min={0} max={1} step={0.01} onChange={setAt}
          fmt={(v) => clip ? fmtSec(clip.trimIn + (clip.trimOut - clip.trimIn) * v) : "—"} />
      </div>
    </div>
  );
}

function Thumbnailer({ timeline, ek, mark, apiRef, onSaved, onError }) {
  const [title, setTitle] = useState(null);
  const [sub, setSub] = useState(null);
  const [pick, setPick] = useState("a");
  const aRef = useRef(null), bRef = useRef(null);
  const tTitle = title ?? (ek.hi || "");
  const tSub = sub ?? `${ek.en} Ekadashi Vrat Katha`;
  const blobOf = (ref) => new Promise((r) => (ref.current ? ref.current.toBlob(r, "image/jpeg", 0.9) : r(null)));

  useEffect(() => {
    apiRef.current = {
      blob: () => blobOf(pick === "a" ? aRef : bRef),
      other: () => blobOf(pick === "a" ? bRef : aRef),
    };
  }, [apiRef, pick]);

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
      <div className="fc-tv-pair">
        <ThumbVersion id="a" label="Version A" timeline={timeline} mark={mark} title={tTitle} sub={tSub}
          init={{ style: "side", pos: 1 / 3, at: 0.5 }} chosen={pick === "a"} onChoose={() => setPick("a")} canvasRef={aRef} />
        <ThumbVersion id="b" label="Version B" timeline={timeline} mark={mark} title={tTitle} sub={tSub}
          init={{ style: "center", pos: 2 / 3, at: 0.5 }} chosen={pick === "b"} onChoose={() => setPick("b")} canvasRef={bRef} />
      </div>
      <div className="fc-tm-ctrls">
        <label className="cfg-field" htmlFor="fc-tm-title"><span className="fc-lbl">Big title</span>
          <input id="fc-tm-title" className="fc-in deva" value={tTitle} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="cfg-field" htmlFor="fc-tm-sub"><span className="fc-lbl">Line under it</span>
          <input id="fc-tm-sub" className="fc-in" value={tSub} onChange={(e) => setSub(e.target.value)} />
        </label>
        <div className="fc-ed-row">
          <button className="fc-btn gold" onClick={save}><ImageIcon size={14} /> Save version {pick.toUpperCase()} (.jpg)</button>
          <span className="hint">The upload kit holds both: upload the one you chose, or both under YouTube Studio's <b>Test &amp; compare</b> to let YouTube pick the one people click most.</span>
        </div>
      </div>
    </div>
  );
}

/* ================================================================== */
/*  Final Cut                                                          */
/* ================================================================== */
export default function FinalCut({ board = [], ek, ytMeta, promptFor, characters = [], nextEk = null, storyText = "", promo = null, onPromo = () => {}, onTitlesHi = () => {}, cloud = { hosted: false }, pid = null, madeTick = 0 }) {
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
  const [narration, setNarration] = useState(null);
  const [thumbSaved, setThumbSaved] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [scan, setScan] = useState(null);
  const scanRun = useRef(0);
  const [canSee, setCanSee] = useState(0);
  const [checking, setChecking] = useState(null);
  const [checkMsg, setCheckMsg] = useState(null);
  const checkCtl = useRef(null);

  const canvasRef = useRef(null);
  const monitorRef = useRef(null);
  const ctlRef = useRef(null);
  const runInfo = useRef({});
  const fileRef = useRef(null);
  const musicRef = useRef(null);
  const narrRef = useRef(null);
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
  useEffect(() => () => {
    clipsRef.current.forEach((c) => URL.revokeObjectURL(c.url));
    if (ctlRef.current) ctlRef.current.stopped = true;
    scanRun.current++;
    if (checkCtl.current) checkCtl.current.abort();
  }, []);
  useEffect(() => { let on = true; claudeCanSee().then((n) => { if (on) setCanSee(n); }); return () => { on = false; }; }, []);

  // clips made automatically (hosted studio) come in by themselves
  const importedRef = useRef(new Set());
  useEffect(() => {
    if (!cloud.hosted || !pid) return;
    let on = true;
    (async () => {
      let list = [];
      try { list = await loadClips(pid); } catch { return; }
      const have = new Set(clipsRef.current.map((c) => c.name + "|" + c.size));
      const fresh = list.filter((m) => m.blob && !importedRef.current.has(m.key + "|" + m.made) && !have.has(m.name + "|" + m.blob.size));
      if (!on || !fresh.length) return;
      fresh.forEach((m) => importedRef.current.add(m.key + "|" + m.made));
      await addFiles(fresh.map((m) => new File([m.blob], m.name, { type: m.blob.type || "video/mp4", lastModified: m.made })));
    })();
    return () => { on = false; };
  }, [pid, madeTick, cloud.hosted]);

  /** An AI voice for one clip (hosted studio). */
  async function attachVoice(id, file, mute) {
    const a = await probeAudio(file);
    if (!a) throw new Error("the voice file couldn't be played");
    setClips((all) => all.map((c) => {
      if (c.id !== id) return c;
      if (c.voice && c.voice.url) URL.revokeObjectURL(c.voice.url);
      return { ...c, voice: a, ...(mute ? { mute: true } : {}) };
    }));
  }

  /** Claude looks at a frame of every clip: is it the scene it's placed as, and does anything look wrong? */
  async function runCheck() {
    const list = timeline.slice();
    if (!list.length || checking) return;
    const ctl = new AbortController();
    checkCtl.current = ctl;
    setCheckMsg(null);
    setChecking({ done: 0, total: list.length });
    try {
      await checkClips({
        clips: list, board, chars: characters, ek, signal: ctl.signal,
        onBatch: (res, done, total) => {
          setClips((all) => all.map((c) => (res[c.id] && res[c.id].url === c.url ? { ...c, check: res[c.id] } : c)));
          setChecking({ done, total });
        },
      });
    } catch (e) {
      if (!ctl.signal.aborted) setCheckMsg({ kind: "err", text: `Claude's check stopped: ${e.message}.` });
    } finally {
      if (checkCtl.current === ctl) checkCtl.current = null;
      setChecking(null);
    }
  }
  function stopCheck() { if (checkCtl.current) checkCtl.current.abort(); }

  /** Put a clip on scene n; the clip that was there takes this clip's old place. */
  function moveTo(id, n) {
    setClips((all) => {
      const me = all.find((c) => c.id === id);
      if (!me || me.scene === n) return all;
      const other = all.find((c) => c.id !== id && c.include && !c.bad && c.scene === n);
      return all.map((c) => (c.id === id ? { ...c, scene: n } : other && c.id === other.id ? { ...c, scene: me.scene } : c));
    });
  }
  /** Every move Claude suggests, one after another (swaps settle chains and cycles). */
  function applyMoves() {
    setClips((all) => {
      let list = all;
      for (const c0 of all) {
        const c = list.find((x) => x.id === c0.id);
        const k = c && c.include && !c.bad ? readCheck(c) : null;
        if (!k || !k.move) continue;
        const other = list.find((x) => x.id !== c.id && x.include && !x.bad && x.scene === k.move);
        list = list.map((x) => (x.id === c.id ? { ...x, scene: k.move } : other && x.id === other.id ? { ...x, scene: c.scene } : x));
      }
      return list;
    });
  }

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

  // Hindi chapter titles are used only when every scene has one, so chapters never mix languages
  const hiTitlesReady = board.length > 0 && board.every((b) => b.titleHi);
  const chapHi = s.chapLang === "hi" && hiTitlesReady;
  const texts = (n) => {
    const b = board[n - 1];
    if (!b) return { title: `Scene ${n}`, chapter: `Scene ${n}`, hi: "", en: "", lines: {} };
    const title = b.title || `Scene ${n}`;
    return {
      title, chapter: chapHi ? b.titleHi : title, hi: b.hindi || "", en: b.english || "",
      lines: { ...(b.tr || {}), hi: b.hindi || "", en: b.english || "" },
    };
  };
  const sett = useMemo(() => ({
    ...s,
    introTitle: s.introTitle ?? (ek.hi || ""),
    introSub: s.introSub ?? `${ek.en} Ekadashi · व्रत कथा`,
  }), [s, ek]);

  const ordered = useMemo(() => sortClips(clips), [clips]);
  const usable = useMemo(() => ordered.filter((c) => !c.bad), [ordered]);
  const timeline = useMemo(() => usable.filter((c) => c.include), [usable]);
  const tl = useMemo(() => buildTimeline(timeline, sett, texts), [timeline, sett, board, chapHi]);
  const chapters = useMemo(() => makeChapters(tl.parts, tl.total), [tl]);
  const hasText = board.length > 0;
  const hasSubs = tl.parts.some((p) => p.kind === "clip" && (p.hi || p.en));
  const subLangs = langsWithLines(board);
  const srtLangs = ["hi", "en", ...subLangs];
  useEffect(() => { if (subLangs.length) ensureFonts(subLangs); }, [subLangs.join(",")]);
  const fmt = FORMATS[s.res] || FORMATS["1080"];
  const mark = s.markOn ? { corner: s.markCorner, size: s.markSize, method: s.markMethod } : null;
  const narr = narration ? { ...narration, offset: s.narrOffset, vol: s.narrVol } : null;
  const overlays = {
    mantra: s.mantraOn && (s.mantraText || "").trim() ? { text: s.mantraText.trim(), pos: s.mantraPos } : null,
    chapters: s.chapterTitles && chapters.length ? chapters : null,
  };
  const [fastOk, setFastOk] = useState(null);
  useEffect(() => { let on = true; fastExportReady(fmt).then((ok) => { if (on) setFastOk(ok); }); return () => { on = false; }; }, [fmt]);
  const [fastShortOk, setFastShortOk] = useState(null);
  useEffect(() => { let on = true; fastExportReady(FORMATS.short).then((ok) => { if (on) setFastShortOk(ok); }); return () => { on = false; }; }, []);

  // Claude's check, summed up
  const checked = timeline.map((c) => ({ c, k: readCheck(c) })).filter((x) => x.k);
  const toMove = checked.filter((x) => x.k.move);
  const flawed = checked.filter((x) => x.k.issues.length);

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
    const files = all.filter((f) => !isZip(f) && ((f.type || "").startsWith("video/") || videoType(f.name) || isPicture(f)));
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
        : "Those files aren't videos or pictures. Choose the .mp4 clips you downloaded from your video tool, or a .zip of them.");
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
        const pic = isPicture(f);
        const info = pic ? await probeImage(f) : await probeFile(f);
        const saved = pic ? null : edits()[f.name + "|" + f.size];
        const dur = pic ? s.stillDur : info.duration || 0;
        const tin = saved ? clamp(saved.trimIn || 0, 0, Math.max(0, dur - 0.5)) : 0;
        const tout = saved ? clamp(saved.trimOut || dur, tin + 0.5, dur) : dur;
        out.push({
          id: uid(), name: f.name, size: f.size, lastModified: f.lastModified || 0, file: f,
          kind: pic ? "image" : "video", img: info.img || null, voice: null,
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
    checkEdges(out.filter((c) => !c.bad && c.kind !== "image" && c.trimIn === 0 && c.trimOut >= c.duration - 0.05));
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
    const pic = isPicture(f);
    const info = pic ? await probeImage(f) : await probeFile(f);
    const dur = pic ? s.stillDur : info.duration || 0;
    setClips((all) => all.map((c) => {
      if (c.id !== id) return c;
      URL.revokeObjectURL(c.url);
      return {
        ...c, name: f.name, size: f.size, lastModified: f.lastModified || 0, url: info.url, file: f,
        kind: pic ? "image" : "video", img: info.img || null, suggest: null, check: null,
        duration: dur, width: info.width, height: info.height, thumb: info.thumb || null,
        bad: info.bad || false, trimIn: 0, trimOut: dur, include: !info.bad, alt: false,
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
  /** What to play or export: the main video, or a Short (its own clips, size, canvas and result). */
  function mainPlan() {
    return {
      who: "main", canvas: canvasRef.current, monitor: monitorRef.current, parts: tl.parts, total: tl.total, f: fmt,
      ov: overlays, subs: s.subs !== "off", subsLang: s.subs, fit: s.fit, onResult: setResult, onMsg: setMsg, what: "video", fastOk,
    };
  }

  async function startRun(kind, fromPart = 0, plan = mainPlan()) {
    if (run) return;
    const say = plan.onMsg;
    if (!plan.parts.some((p) => p.kind === "clip")) { say({ kind: "err", text: plan.who === "main" ? "Add your clips first (step 1 above)." : "Pick some scenes for the Short first." }); return; }
    const canvas = plan.canvas;
    canvas.width = plan.f.w; canvas.height = plan.f.h;
    if (kind === "export" && s.exportMode !== "realtime" && plan.fastOk) {
      plan.onResult(null);
      return runFast(plan);
    }
    let mime = null;
    if (kind === "export") {
      mime = pickMime();
      if (!mime || !canvas.captureStream) { say({ kind: "err", text: "This browser can't record video. Open the studio in Chrome on a computer or an Android phone." }); return; }
    }
    if (plan.monitor && fromPart > 0) plan.monitor.scrollIntoView({ behavior: "smooth", block: "center" });
    const ctl = { stopped: false, seekBy: 0 };
    ctlRef.current = ctl;
    say(null);
    const start = plan.parts[fromPart] ? plan.parts[fromPart].start : 0;
    runInfo.current = { t: start, total: plan.total, start };
    setRun({ kind, who: plan.who });
    let ctx = null, rec = null, wake = null, vStream = null;
    try {
      await readyFonts(plan);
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
        try { rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: plan.f.vbps, audioBitsPerSecond: 192000 }); }
        catch { rec = new MediaRecorder(stream, { mimeType: mime }); }
        rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
        stopped = new Promise((r) => { rec.onstop = r; });
        try { if (navigator.wakeLock) wake = await navigator.wakeLock.request("screen"); } catch {}
        rec.start(1000);
      } else {
        out.connect(ctx.destination);
      }
      const why = await playTimeline({
        canvas, parts: plan.parts, total: plan.total, from: fromPart, ctx, out,
        music, musicVol: s.musicVol, leveler: s.leveler, subs: plan.subs, fit: plan.fit, mark, ctl,
        overlays: plan.ov, narration: plan.who === "main" ? narr : null, duck: s.duck, underVoice: s.underVoice,
        onTick: (t) => { runInfo.current = { ...runInfo.current, t }; },
      });
      if (rec) {
        rec.stop();
        await stopped;
      }
      if (kind === "export" && why === "done") {
        const type = mime.split(";")[0];
        const blob = new Blob(chunks, { type });
        plan.onResult({ url: URL.createObjectURL(blob), blob, size: blob.size, ext: type.includes("mp4") ? "mp4" : "webm", dur: plan.total, label: plan.f.label });
        say({ kind: "ok", text: `Your ${plan.what} is ready. Watch it below, then save it.` });
      }
    } catch (e) {
      say({ kind: "err", text: `Couldn't ${kind === "export" ? "export" : "play the preview"}: ${(e && e.message) || e}` });
      try { if (rec && rec.state !== "inactive") rec.stop(); } catch {}
    } finally {
      try { if (vStream) vStream.getTracks().forEach((t) => t.stop()); } catch {}
      try { if (wake) wake.release(); } catch {}
      try { if (ctx) ctx.close(); } catch {}
      setRun(null);
    }
  }
  /** Fast export (WebCodecs): the finished file, several times faster than playing it through. */
  async function runFast(plan) {
    const { parts, total, f, ov, onResult, what } = plan;
    const say = plan.onMsg;
    const ctl = { stopped: false, seekBy: 0 };
    ctlRef.current = ctl;
    say(null);
    runInfo.current = { t: 0, total, start: 0, stage: "sound" };
    setRun({ kind: "export", fast: true, who: plan.who });
    const started = performance.now();
    const mon = plan.canvas;
    if (mon) { mon.width = f.w; mon.height = f.h; }
    let wake = null;
    try {
      try { if (navigator.wakeLock) wake = await navigator.wakeLock.request("screen"); } catch {}
      await readyFonts(plan);
      const res = await fastExport({
        parts, total, fmt: f, fit: plan.fit, mark, subs: plan.subs, overlays: ov,
        sound: { music, musicVol: s.musicVol, leveler: s.leveler, narration: plan.who === "main" ? narr : null, duck: s.duck, underVoice: s.underVoice },
        ctl,
        onProgress: ({ stage, t, frame }) => {
          const secs = (performance.now() - started) / 1000;
          runInfo.current = { ...runInfo.current, stage, t, speed: stage === "video" && secs > 1 ? t / secs : 0 };
          if (frame && mon) { try { mon.getContext("2d").drawImage(frame, 0, 0, mon.width, mon.height); } catch {} }
        },
      });
      if (!res) return;
      const secs = (performance.now() - started) / 1000;
      onResult({ url: URL.createObjectURL(res.blob), blob: res.blob, size: res.blob.size, ext: "mp4", dur: total, label: f.label, secs, codec: res.codec });
      say({ kind: "ok", text: `Your ${what} is ready, made in ${fmtClock(secs)}. Watch it below, then save it.` });
    } catch (e) {
      say({ kind: "err", text: `The fast export stopped (${(e && e.message) || e}). Try again, or set Export to Real-time.` });
    } finally {
      try { if (wake) wake.release(); } catch {}
      setRun(null);
    }
  }
  /** The fonts this video draws with, including another script's when the subtitles use one. */
  async function readyFonts(plan) {
    if (plan.subsLang && plan.subsLang !== "hi" && plan.subsLang !== "en") await ensureFonts([plan.subsLang]);
    await loadFonts(plan.parts.map((p) => p.sub || "").join(" ").slice(0, 600));
  }
  function stopRun() { if (ctlRef.current) ctlRef.current.stopped = true; }
  function seekRun(d) { if (ctlRef.current && run && run.kind === "preview") ctlRef.current.seekBy += d; }
  const mainRun = !!run && run.who !== "short";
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
  const share = { ...promoTemplates(ek, nextEk), ...(promo || {}) };
  const [promoBusy, setPromoBusy] = useState(false);
  const [promoMsg, setPromoMsg] = useState(null);
  /** Claude writes the sharing texts for this katha, and a Hindi chapter title for every scene. */
  async function writePromo() {
    setPromoBusy(true); setPromoMsg(null);
    try {
      const raw = await askClaudeJson(promoPrompt({ ek, nextEk, title: ytTitle, story: storyText, board }), { fresh: true });
      const r = cleanPromo(raw, board.length);
      if (!r.promo) throw new Error("Claude's answer couldn't be read — try again");
      onPromo({ ...(promo || {}), ...r.promo, by: "claude" });
      const full = r.titles.length === board.length && r.titles.every(Boolean);
      if (r.titles.some(Boolean)) onTitlesHi(r.titles);
      setPromoMsg({ kind: "ok", text: `Claude wrote the sharing texts${full ? ` and ${r.titles.length} Hindi chapter titles` : ""}. Change anything you like.` });
    } catch (e) {
      setPromoMsg({ kind: "err", text: `Couldn't ask Claude: ${e.message}` });
    } finally {
      setPromoBusy(false);
    }
  }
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
      srtLangs.forEach((c) => {
        const t = makeSrt(tl.parts, c);
        if (t) files.push({ name: `${name}-${langName(c).toLowerCase()}.srt`, data: utf8(t) });
      });
    }
    PROMO_KEYS.forEach(({ k, file }) => { if (share[k]) files.push({ name: file, data: utf8(share[k]) }); });
    try {
      const tb = thumbApi.current && (await thumbApi.current.blob());
      if (tb) files.push({ name: `${name}-thumbnail.jpg`, data: new Uint8Array(await tb.arrayBuffer()) });
      const t2 = thumbApi.current && (await thumbApi.current.other());
      if (t2) files.push({ name: `${name}-thumbnail-2.jpg`, data: new Uint8Array(await t2.arrayBuffer()) });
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
          {!clips.length && <span>Select every video at once (pictures work too), or one .zip that holds them (or drop them here). Files named with a scene number, like “scene 12.mp4”, go straight to their place; otherwise they're ordered by when you downloaded them.</span>}
        </label>
        <input id="fc-files" ref={fileRef} type="file" accept="video/*,.mp4,.mov,.webm,.m4v,.mkv,image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp,.zip,application/zip,application/x-zip-compressed" multiple hidden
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
              {clips.some((c) => c.kind === "image") && (
                <>
                  <NumField id="fc-still" label="Pictures show for" value={s.stillDur} min={1} max={30} onChange={(v) => set("stillDur", v)} />
                  <button className="fc-btn" onClick={() => setClips((all) => all.map((c) => (c.kind === "image" ? { ...c, duration: s.stillDur, trimIn: 0, trimOut: s.stillDur } : c)))}>Apply to all pictures</button>
                </>
              )}
              <button className="fc-btn" onClick={() => checkEdges(usable.filter((c) => c.kind !== "image"))} disabled={!!scan}><RefreshCw size={13} /> Check edges again</button>
            </div>

            {canSee > 0 && timeline.length > 0 && (
              <div className={"fc-alert fc-claude" + (toMove.length || flawed.length ? "" : " calm")}>
                <Sparkles size={15} />
                <div>
                  {checking
                    ? <div><b>Claude is looking at your clips…</b> {checking.done} of {checking.total}. One picture from each clip is sent to Claude with the storyboard{characters.length ? " and the character sheet" : ""}; the clips stay on your device.</div>
                    : checked.length
                      ? <div>Claude looked at {checked.length} clip{checked.length > 1 ? "s" : ""}: {toMove.length ? <b>{toMove.length} may be in the wrong place</b> : "all match their scenes"}{flawed.length ? <>, <b>{flawed.length} {flawed.length > 1 ? "have" : "has"} something to fix</b> (marked below)</> : ""}.</div>
                      : <div>Let Claude check that every clip shows its scene{characters.length ? ", that the characters look the same as on the character sheet," : ""} and that nothing looks broken. It looks at one picture from each clip.</div>}
                  {checkMsg && <div className="err">{checkMsg.text}</div>}
                  <div className="fc-ed-row fc-fix-acts">
                    {checking
                      ? <button className="fc-btn" onClick={stopCheck}><Square size={11} /> Stop</button>
                      : <button className="fc-btn gold" onClick={runCheck}><Sparkles size={13} /> {checked.length ? "Check again" : "Claude checks the clips"}</button>}
                    {!checking && toMove.length > 0 && <button className="fc-btn" onClick={applyMoves}>Move all {toMove.length} to their scenes</button>}
                  </div>
                </div>
              </div>
            )}

            <div className="fc-list">
              {ordered.map((c) => {
                const i = nonBad.indexOf(c);
                if (c.include && !c.bad) pos++;
                const p = pos;
                return (
                  <ClipRow key={c.id} c={c} pos={p} info={texts(c.scene)} open={openId === c.id}
                    onToggle={() => setOpenId(openId === c.id ? null : c.id)}
                    onPatch={(o) => patch(c.id, o)} onMove={(d) => move(c.id, d)} onMoveTo={(n) => moveTo(c.id, n)}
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
              options={[{ v: "off", l: "Off" }, { v: "hi", l: "हिन्दी", disabled: !hasText }, { v: "en", l: "English", disabled: !hasText }, ...subLangs.map((c) => ({ v: c, l: langNative(c) }))]} />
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
            <input ref={musicRef} type="file" accept="audio/*" hidden onChange={(e) => { const f = e.target.files[0]; e.target.value = ""; if (f) setMusic({ name: f.name, url: URL.createObjectURL(f), file: f }); }} />
          </div>
          <div className="fc-card-opt">
            <label className="fc-check" htmlFor="fc-level"><input id="fc-level" type="checkbox" checked={s.leveler} onChange={(e) => set("leveler", e.target.checked)} /> Even out loudness</label>
            <span className="hint">AI clips come out louder or softer from scene to scene. This keeps the voice at one level.</span>
          </div>
          <div className="fc-card-opt">
            <span className="fc-check"><Mic size={15} /> Voiceover</span>
            {narration ? (
              <>
                <span className="fc-file">{narration.name} · {fmtClock(narration.duration)}</span>
                <Range id="fc-narr-off" label="Starts at" value={s.narrOffset} min={0} max={Math.max(10, Math.round(tl.total))} step={0.5} onChange={(v) => set("narrOffset", v)} fmt={fmtSec} />
                <Range id="fc-narr-vol" label="Volume" value={s.narrVol} min={0} max={2} step={0.05} onChange={(v) => set("narrVol", v)} fmt={(v) => Math.round(v * 100) + "%"} />
                <button className="fc-btn" onClick={() => setNarration(null)}><X size={13} /> Remove voiceover</button>
              </>
            ) : (
              <>
                <span className="hint">One recording for the whole video, for example you reading the dub script. A single scene can also get its own voice: open the clip and add a voice file.</span>
                <button className="fc-btn" onClick={() => narrRef.current.click()}><Upload size={13} /> Choose a voiceover file</button>
              </>
            )}
            {cloud.hosted && !cloud.voice && <span className="hint">For AI voices, add a GEMINI_API_KEY (or ELEVENLABS_API_KEY) to this site's settings.</span>}
            {cloud.hosted && cloud.voice && hasText && (
              <VoiceMaker cloud={cloud} clips={timeline}
                lineFor={(c, code) => (texts(c.scene).lines || {})[code] || ""}
                isDialogue={(c) => !!(board[c.scene - 1] && board[c.scene - 1].type === "dialogue")}
                langs={srtLangs} langLabel={langNative} onVoice={attachVoice} />
            )}
            <label className="fc-check" htmlFor="fc-duck"><input id="fc-duck" type="checkbox" checked={s.duck} onChange={(e) => set("duck", e.target.checked)} /> Lower music and clip sound while a voice speaks</label>
            {s.duck && <Range id="fc-under" label="Clip sound under a voice" value={s.underVoice} min={0} max={1} step={0.05} onChange={(v) => set("underVoice", v)} fmt={(v) => Math.round(v * 100) + "%"} />}
            <input ref={narrRef} type="file" accept="audio/*" hidden onChange={async (e) => {
              const f = e.target.files[0]; e.target.value = "";
              if (!f) return;
              const a = await probeAudio(f);
              if (a) setNarration(a); else setMsg({ kind: "err", text: "That sound file can't be played here. Try an .mp3, .m4a or .wav file." });
            }} />
          </div>
          <div className="fc-card-opt">
            <span className="fc-check"><ScrollText size={15} /> Words on screen</span>
            <label className="fc-check" htmlFor="fc-mantra"><input id="fc-mantra" type="checkbox" checked={s.mantraOn} onChange={(e) => set("mantraOn", e.target.checked)} /> Mantra line</label>
            {s.mantraOn && (
              <>
                <input id="fc-mantra-t" className="fc-in deva" aria-label="Mantra text" value={s.mantraText} onChange={(e) => set("mantraText", e.target.value)} />
                <Seg label="Mantra position" value={s.mantraPos} onChange={(v) => set("mantraPos", v)} options={[{ v: "top", l: "Top" }, { v: "bottom", l: "Bottom" }]} />
              </>
            )}
            <label className="fc-check" htmlFor="fc-chap"><input id="fc-chap" type="checkbox" checked={s.chapterTitles} onChange={(e) => set("chapterTitles", e.target.checked)} /> Chapter titles as each chapter starts</label>
            <label className="fc-check" htmlFor="fc-shloka"><input id="fc-shloka" type="checkbox" checked={s.shlokaOn} onChange={(e) => set("shlokaOn", e.target.checked)} /> Shloka card after the title card</label>
            {s.shlokaOn && (
              <>
                <textarea id="fc-shloka-t" className="fc-in deva" rows={3} aria-label="Shloka" placeholder="The shloka, one line per row" value={s.shlokaText} onChange={(e) => set("shlokaText", e.target.value)} />
                <input id="fc-shloka-m" className="fc-in" aria-label="Meaning" placeholder="Its meaning (shown smaller)" value={s.shlokaMeaning} onChange={(e) => set("shlokaMeaning", e.target.value)} />
                <Range id="fc-shloka-d" label="Shows for" value={s.shlokaDur} min={3} max={12} step={0.5} onChange={(v) => set("shlokaDur", v)} fmt={fmtSec} />
              </>
            )}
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
          {mainRun && <button className="fc-btn danger" onClick={stopRun}><Square size={12} /> Stop {run.kind === "export" ? "export" : "preview"}</button>}
          {mainRun && run.kind === "preview" && <Skips label="Skip in the preview" onSkip={seekRun} />}
          {mainRun && <RunClock infoRef={runInfo} running={!!run} />}
          {run && !mainRun && <span className="hint">Making the Short below…</span>}
        </div>
        {!run && (
          <div className="fc-export-mode">
            <span className="fc-lbl">Export</span>
            <Seg label="Export method" value={fastOk === false ? "realtime" : s.exportMode} onChange={(v) => set("exportMode", v)}
              options={[{ v: "fast", l: "Fast", disabled: fastOk === false }, { v: "realtime", l: "Real-time" }]} />
          </div>
        )}
        {mainRun && run.fast && <p className="fc-note"><b>Exporting…</b> The video is being built frame by frame, faster than playing it. You can keep using the page; keep it open until it finishes.</p>}
        {mainRun && run.kind === "export" && !run.fast && <p className="fc-note"><b>Recording…</b> The sound is recorded into the file, not played aloud. Export plays the video once in real time, so a {fmtClock(tl.total)} video takes about {Math.max(1, Math.round(tl.total / 60))} minute{tl.total >= 90 ? "s" : ""}. Keep this screen open and in front until it finishes.</p>}
        {!run && timeline.length > 0 && !result && (
          <p className="fc-note">
            {fastOk === false
              ? <>This browser can't use fast export, so the video is recorded in real time — about {Math.max(1, Math.round(tl.total / 60))} min for this video. Chrome or Edge can export much faster.</>
              : s.exportMode === "fast"
                ? <>Fast export builds the file several times faster than real time, as an .mp4 that plays everywhere. Watch the preview first to check the order.</>
                : <>Real-time export plays the video once while recording — about {Math.max(1, Math.round(tl.total / 60))} min for this video.</>}
          </p>
        )}
        {msg && <p className={msg.kind === "err" ? "err" : "fc-ok"}>{msg.text}</p>}
        {result && (
          <div className="fc-result">
            <video ref={resultRef} src={result.url} controls playsInline />
            <Skips label="Skip in your video" onSkip={skipResult} />
            <span className="fc-result-meta">{result.label} · {fmtClock(result.dur)} · {fmtMB(result.size)} · .{result.ext}{result.ext === "webm" ? " (YouTube accepts WebM)" : ""}{result.secs ? ` · made in ${fmtClock(result.secs)}` : ""}</span>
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
            {hasText && (
              <div className="fc-chap-lang">
                <span className="fc-lbl">Chapter titles</span>
                <Seg label="Chapter title language" value={chapHi ? "hi" : "en"} onChange={(v) => set("chapLang", v)}
                  options={[{ v: "hi", l: "हिन्दी", disabled: !hiTitlesReady }, { v: "en", l: "English" }]} />
                {!hiTitlesReady && <span className="hint">{board.some((b) => b.titleHi) ? `${board.filter((b) => !b.titleHi).length} scene${board.filter((b) => !b.titleHi).length > 1 ? "s" : ""} changed since the Hindi titles were written — ` : "For Hindi chapter titles, "}tap <b>Write these with Claude</b> below.</span>}
              </div>
            )}
          </div>
          <div className="yt-field">
            <div className="yt-lbl"><span>Tags</span><CopyMini text={tags} label="Copy tags" /></div>
            <p className="yt-alt">{tags}</p>
          </div>

          <h3 className="fc-sub-h"><Megaphone size={15} /> Share it</h3>
          <div className="fc-promo-top">
            <button className="fc-btn gold" onClick={writePromo} disabled={promoBusy || !hasText}>
              <Sparkles size={13} /> {promoBusy ? "Claude is writing…" : promo && promo.by === "claude" ? "Write them again with Claude" : "Write these with Claude"}
            </button>
            <span className="hint">{promo && promo.by === "claude" ? "Written for this katha. Edit them freely." : hasText ? "Below are basic versions. Claude writes ones made for this katha, plus Hindi chapter titles." : "Basic versions. Make the storyboard in step 1 to have Claude write them for this katha."}</span>
          </div>
          {promoMsg && <p className={promoMsg.kind === "err" ? "err" : "fc-ok"}>{promoMsg.text}</p>}
          <div className="fc-promo">
            {PROMO_KEYS.map(({ k, label, hint }) => (
              <div className="yt-field" key={k}>
                <div className="yt-lbl"><span>{label}</span><CopyMini text={share[k]} label={`Copy ${label.toLowerCase()}`} /></div>
                <textarea className="fc-in deva fc-promo-t" rows={5} aria-label={label} value={share[k]} onChange={(e) => onPromo({ ...share, by: (promo && promo.by) || "you", [k]: e.target.value })} />
                <span className="hint">{hint}</span>
              </div>
            ))}
          </div>

          <h3 className="fc-sub-h"><ImageIcon size={15} /> Thumbnail</h3>
          <Thumbnailer timeline={timeline} ek={ek} mark={mark} apiRef={thumbApi} onSaved={() => setThumbSaved(true)} onError={(t) => setKitMsg({ kind: "err", text: t })} />

          <div className="fc-ed-row">
            <button className="fc-btn gold" onClick={saveKit}><Package size={14} /> Save upload kit (.zip)</button>
            <span className="hint">Title, description, tags{hasSubs ? `, subtitles (${srtLangs.map((c) => langName(c)).join(", ")})` : ""}, the sharing texts and both thumbnails (yours first) in one file.</span>
          </div>
          {kitMsg && <p className={kitMsg.kind === "err" ? "err" : "fc-ok"}>{kitMsg.text}</p>}
          <ol className="fc-steps">
            <li>On YouTube Studio, choose <b>Create → Upload video</b> and pick the saved video.</li>
            <li>Paste the title and the description (the chapters are already inside it).</li>
            <li>Add the thumbnail under <b>Thumbnail → Upload file</b>.</li>
            {hasSubs && <li>Under <b>Subtitles → Add language → Upload file</b>, add each .srt file ({srtLangs.map((c) => langName(c)).join(", ")}).</li>}
            <li>After publishing, post the pinned comment and pin it, then share the community post and the WhatsApp message.</li>
            <li>Paste the tags under <b>Show more → Tags</b>, then publish.</li>
          </ol>
        </div>
      </section>

      {/* 5 — a Short from the same clips */}
      <section className="card" aria-labelledby="fc-h5">
        <div className="section-h" id="fc-h5"><Film size={18} /><span>5 · YouTube Short</span><span className="section-sub">a vertical teaser from the same clips · hook line · end card</span></div>
        <ShortMaker timeline={timeline} texts={texts} sett={sett} ek={ek} board={board} hasText={hasText} overlays={overlays} subLangs={subLangs}
          slug={fileSlug(ek)}
          engine={{ run, start: startRun, stop: stopRun, seek: seekRun, runInfo, fastOk: fastShortOk, mark }} />
      </section>

      {/* 6 — upload to YouTube (hosted studio) */}
      {cloud.hosted && !cloud.youtube && (
        <p className="hint fc-setup">Upload to YouTube from here needs <b>GOOGLE_CLIENT_ID</b> and <b>GOOGLE_CLIENT_SECRET</b> in this site's environment settings (see the setup guide).</p>
      )}
      {cloud.hosted && cloud.youtube && (
        <section className="card" aria-labelledby="fc-h6">
          <div className="section-h" id="fc-h6"><Youtube size={18} /><span>6 · Upload to YouTube</span><span className="section-sub">schedule · thumbnail · subtitles</span></div>
          <YouTubeUpload cloud={cloud} video={result} ekDate={ek.date}
            kit={{
              title: ytTitle, description: fullDesc,
              tags: tags.split(",").map((t) => t.trim()).filter(Boolean),
              srts: hasSubs ? srtLangs.map((c) => ({ code: c, name: langName(c), text: makeSrt(tl.parts, c) })).filter((x) => x.text) : [],
            }}
            thumb={() => (thumbApi.current ? thumbApi.current.blob() : Promise.resolve(null))} />
        </section>
      )}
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
.fc-voice{display:flex; flex-direction:column; gap:6px; padding:9px 10px; border-radius:10px; background:rgba(15,9,28,.4); border:1px solid rgba(230,174,55,.14);}
.fc-voice .fc-lbl{display:inline-flex; align-items:center; gap:6px;}
.fc-voice-player{width:100%; max-width:420px; height:36px;}
.fc-ed-pic{object-fit:contain;}
.fc-export-mode{display:flex; align-items:center; gap:10px; margin-top:10px; max-width:360px;}
.fc-export-mode .seg{flex:1;}
textarea.fc-in{resize:vertical; line-height:1.5;}
.fc-result-meta{font-size:12.5px; color:#BFE8C9; font-variant-numeric:tabular-nums;}
.fc-ok{margin:10px 0 0; background:rgba(63,163,91,.12); border:1px solid rgba(127,227,164,.35); color:#CFEFD8; padding:9px 12px; border-radius:11px; font-size:13px;}

.fc-kit{display:flex; flex-direction:column; gap:12px; margin-top:10px;}
.fc-kit .yt-lbl{flex-wrap:wrap;}
.fc-chapters{margin:0; padding:10px 12px; background:rgba(12,7,22,.55); border:1px solid rgba(230,174,55,.16); border-radius:10px; font-size:12.5px; line-height:1.7; color:#E3D8BC; font-family:var(--f-hi); white-space:pre-wrap; word-break:break-word; max-height:300px; overflow-y:auto;}
.fc-sub-h{font-family:var(--f-display); font-weight:400; font-size:17px; color:var(--gold-soft); margin:8px 0 0; display:flex; align-items:center; gap:8px;}
.fc-sub-h svg{color:var(--gold);}
.fc-thumbmaker{display:flex; flex-direction:column; gap:12px;}
.fc-thumbmaker .fc-tm-ctrls{display:grid; grid-template-columns:1fr 1fr; gap:10px;}
.fc-thumbmaker .fc-tm-ctrls .fc-ed-row{grid-column:1 / -1;}
.fc-thumbmaker canvas{width:100%; height:auto; aspect-ratio:16/9; border-radius:10px; border:1px solid rgba(230,174,55,.25); display:block; background:#150D28; cursor:pointer;}
.fc-tv-pair{display:grid; grid-template-columns:1fr 1fr; gap:12px; min-width:0;}
.fc-tv{display:flex; flex-direction:column; gap:8px; min-width:0; padding:10px; border-radius:12px; border:1px solid rgba(230,174,55,.14); background:rgba(15,9,28,.35);}
.fc-tv.chosen{border-color:var(--gold); box-shadow:0 0 0 1px rgba(230,174,55,.35);}
.fc-tv-h{display:flex; align-items:center; justify-content:space-between; gap:8px;}
.fc-tv-row{display:grid; grid-template-columns:auto minmax(0,1fr); gap:10px; align-items:end;}
.fc-tv .cfg-field{margin:0;}
.fc-tv select{background:rgba(15,9,28,.6); border:1px solid rgba(230,174,55,.2); border-radius:9px; color:#EDE2C8; font-size:13px; padding:8px 10px;}
.fc-tv .seg{flex-wrap:wrap;}
.fc-tm-ctrls{display:flex; flex-direction:column; gap:10px; min-width:0;}
.fc-tm-ctrls .cfg-field{margin:0;}
.fc-tm-ctrls select{background:rgba(15,9,28,.6); border:1px solid rgba(230,174,55,.2); border-radius:9px; color:#EDE2C8; font-size:13px; padding:8px 10px; width:100%;}
.fc-steps{margin:4px 0 0; padding-left:20px; font-size:13px; color:#CFC2A6; line-height:1.7;}
.fc-steps b{color:var(--gold-soft); font-weight:600;}

.fc-setup{max-width:100%; margin:0; padding:10px 12px; border:1px dashed rgba(230,174,55,.3); border-radius:12px;}
/* sharing texts, chapter language */
.fc-chap-lang{display:flex; align-items:center; gap:8px 10px; flex-wrap:wrap; margin-top:6px;}
.fc-promo-top{display:flex; align-items:center; gap:8px 12px; flex-wrap:wrap;}
.fc-promo{display:grid; grid-template-columns:1fr 1fr; gap:12px;}
.fc-promo-t{width:100%; min-height:110px; max-height:380px; field-sizing:content; resize:vertical; font-size:14px; line-height:1.6;}

/* Claude's clip check */
.fc-claude{margin:10px 0 4px; background:rgba(138,92,192,.1); border-color:rgba(138,92,192,.38);}
.fc-claude > svg{color:var(--plum-soft);}
.fc-claude.calm{background:rgba(15,9,28,.4); border-color:rgba(138,92,192,.25);}
.fc-claude .err{margin:6px 0 0;}
.fc-check{display:flex; flex-wrap:wrap; align-items:center; gap:5px; margin-top:4px;}
.fc-check .fc-fix-btn{margin-top:0;}
.fc-fix-btn.claude{border-color:rgba(138,92,192,.55); background:rgba(138,92,192,.18); color:#E5D4FA;}
.fc-fix-btn.claude:hover{background:rgba(138,92,192,.3);}
.fc-badge.warn{background:rgba(219,91,34,.14); border-color:rgba(219,91,34,.42); color:#F6D2BC; text-transform:none; letter-spacing:0;}
.fc-badge.ok{display:inline-flex; align-items:center; gap:3px; background:rgba(63,163,91,.14); border-color:rgba(127,227,164,.38); color:#BFE8C9; text-transform:none; letter-spacing:0;}
.fc-check-note{font-size:11.5px; color:#A99B7E; font-style:italic;}

/* Shorts maker */
.fc-short{display:grid; grid-template-columns:minmax(0,260px) minmax(0,1fr); gap:18px; align-items:start; margin-top:6px;}
.fc-short-view{display:flex; flex-direction:column; align-items:center; gap:8px; position:sticky; top:12px;}
.fc-monitor.fc-short-mon{margin:0; max-width:260px;}
.fc-short-len{font-size:12px; color:#CFC2A6; font-variant-numeric:tabular-nums;}
.fc-short-side{display:flex; flex-direction:column; gap:10px; min-width:0;}
.fc-short-side .cfg-field{margin:0;}
.fc-short-side .fc-runrow{margin-top:2px;}
.fc-short-acts{display:flex; flex-wrap:wrap; gap:8px;}
.fc-short-picks{display:grid; grid-template-columns:repeat(auto-fill, minmax(64px, 1fr)); gap:6px; max-height:236px; overflow:auto; padding:2px;}
.fc-pick{position:relative; aspect-ratio:16/9; border-radius:8px; overflow:hidden; border:1px solid rgba(230,174,55,.16); background:#0D0818; padding:0; color:#CFC2A6; display:flex; align-items:center; justify-content:center; opacity:.55; transition:opacity .15s, border-color .15s;}
.fc-pick img{position:absolute; inset:0; width:100%; height:100%; object-fit:cover;}
.fc-pick span{position:absolute; left:3px; bottom:2px; font-size:10.5px; font-weight:700; color:#fff; text-shadow:0 1px 2px #000; font-variant-numeric:tabular-nums;}
.fc-pick i{position:absolute; right:3px; top:3px; width:15px; height:15px; border-radius:50%; background:var(--gold); color:#1A0F05; display:flex; align-items:center; justify-content:center;}
.fc-pick:hover{opacity:.85;}
.fc-pick.on{opacity:1; border:2px solid var(--gold);}
.fc-pick:focus-visible{outline:2px solid var(--gold-soft); outline-offset:2px;}
.fc-short-opts{display:grid; grid-template-columns:1fr 1fr; gap:10px;}
.fc-short-result video{max-height:520px; aspect-ratio:9/16; width:auto; max-width:100%; align-self:center;}
.fc-short-kit{margin-top:4px;}
.fc-short-kit .yt-lbl span{display:inline-flex; align-items:center; gap:6px;}

@media (max-width:600px){
  .fc-short{grid-template-columns:1fr;}
  .fc-short-view{position:static;}
  .fc-monitor.fc-short-mon{max-width:230px;}
  .fc-short-opts{grid-template-columns:1fr;}
  .fc-row-main{grid-template-columns:auto minmax(0,1fr);}
  .fc-acts{grid-column:1 / -1; justify-content:flex-end;}
  .fc-thumb{width:100px;}
  .fc-opts{grid-template-columns:1fr;}
  .fc-promo{grid-template-columns:1fr;}
  .fc-tv-pair{grid-template-columns:1fr;}
  .fc-thumbmaker .fc-tm-ctrls{grid-template-columns:1fr;}
  .fc-markprev-pair{grid-template-columns:1fr;}
  .fc-drop.compact{flex-direction:column;}
}
@media (prefers-reduced-motion: reduce){
  .fc-prog span{transition:none;}
}
`;
