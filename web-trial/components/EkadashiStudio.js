'use client';

import React, { useState, useEffect, useRef } from "react";
import {
  Copy, Check, Download, Sparkles, ChevronDown, Search, RefreshCw,
  Loader2, Film, ScrollText, Clapperboard, X, Users, Mic, Youtube, PlayCircle, Calendar, ImagePlus
} from "./ekadashi-icons";
import FinalCut from "./EkadashiFinalCut";
import { callClaude } from "./ekadashi-ai";
import { saveFile } from "./ekadashi-save";
import { PlanEditor, SceneTools, Tracker, SCENES_CSS, maxWordsFor, isTooLong, shortenNote, fileNameFor } from "./EkadashiScenes";
import { ProjectBar, PROJECT_CSS, local as projLocal, connectCloud, newProjectId } from "./EkadashiProjects";
import { TOOLS, TOOL_LIST, toolOf, nearestClip, buildPrompt, negativeFor, allPromptsText, clipListText, castOf, refPrompts, refFileName } from "./ekadashi-tools";
import { LANG_BY, langNative, langName, lineIn, langsWithLines, ensureFonts, ensureBaseFonts } from "./ekadashi-langs";
import Planner, { PLANNER_CSS } from "./EkadashiPlanner";
import LanguagesCard, { LANGS_CSS } from "./EkadashiLanguages";
import { AutoClips, CharacterPicture, CloudGate, ClipMakerCard, AUTO_CSS } from "./EkadashiAuto";
import { cloudStatus } from "./ekadashi-cloud";
import { loadRefs } from "./ekadashi-media";

/* ================================================================== */
/*  Ekadashi data — 24 of the year + 2 Adhik-maas                      */
/* ================================================================== */
const EKADASHIS = [
  { en: "Shravana Putrada", hi: "श्रावण पुत्रदा एकादशी", month: "Shravana", paksha: "Shukla", date: "2026-08-23", note: "Blessing of virtuous progeny" },
  { en: "Aja", hi: "अजा एकादशी", month: "Bhadrapada", paksha: "Krishna", date: "2026-09-07", note: "Removes sin and sorrow (Harishchandra)" },
  { en: "Parivartini", hi: "परिवर्तिनी एकादशी", month: "Bhadrapada", paksha: "Shukla", date: "2026-09-22", note: "Vishnu turns in his sleep (Vamana)" },
  { en: "Indira", hi: "इन्दिरा एकादशी", month: "Ashwina", paksha: "Krishna", date: "2026-10-06", note: "Liberates ancestors (King Mahijit)" },
  { en: "Papankusha", hi: "पापांकुशा एकादशी", month: "Ashwina", paksha: "Shukla", date: "2026-10-22", note: "The goad that destroys sins" },
  { en: "Rama", hi: "रमा एकादशी", month: "Kartika", paksha: "Krishna", date: "2026-11-05", note: "Great merit, removes even grave sin" },
  { en: "Prabodhini", hi: "देवउठनी (प्रबोधिनी) एकादशी", month: "Kartika", paksha: "Shukla", date: "2026-11-20", note: "Vishnu awakens, Chaturmas ends" },
  { en: "Utpanna", hi: "उत्पन्ना एकादशी", month: "Margashirsha", paksha: "Krishna", date: "2026-12-04", note: "The very origin of Ekadashi" },
  { en: "Mokshada", hi: "मोक्षदा एकादशी", month: "Margashirsha", paksha: "Shukla", date: "2026-12-20", note: "Liberation • Gita Jayanti / Vaikuntha" },
  { en: "Saphala", hi: "सफला एकादशी", month: "Pausha", paksha: "Krishna", date: "2027-01-02", note: "Makes all endeavours fruitful" },
  { en: "Pausha Putrada", hi: "पौष पुत्रदा एकादशी", month: "Pausha", paksha: "Shukla", date: "2027-01-18", note: "Boon of children, fulfils wishes" },
  { en: "Shattila", hi: "षटतिला एकादशी", month: "Magha", paksha: "Krishna", date: "2027-02-01", note: "Charity of sesame — abundance" },
  { en: "Jaya", hi: "जया एकादशी", month: "Magha", paksha: "Shukla", date: "2027-02-16", note: "Victory over sin, frees the cursed" },
  { en: "Vijaya", hi: "विजया एकादशी", month: "Phalguna", paksha: "Krishna", date: "2027-03-03", note: "Grants victory (Rama before Lanka)" },
  { en: "Amalaki", hi: "आमलकी एकादशी", month: "Phalguna", paksha: "Shukla", date: "2027-03-18", note: "Worship of the sacred amla tree" },
  { en: "Papmochani", hi: "पापमोचनी एकादशी", month: "Chaitra", paksha: "Krishna", date: "2027-04-02", note: "Release from every sin" },
  { en: "Kamada", hi: "कामदा एकादशी", month: "Chaitra", paksha: "Shukla", date: "2027-04-16", note: "Fulfils desires, frees from curses" },
  { en: "Varuthini", hi: "वरूथिनी एकादशी", month: "Vaishakha", paksha: "Krishna", date: "2027-05-02", note: "Protection and abundant merit" },
  { en: "Mohini", hi: "मोहिनी एकादशी", month: "Vaishakha", paksha: "Shukla", date: "2027-05-15", note: "Frees from delusion and sin" },
  { en: "Apara", hi: "अपरा एकादशी", month: "Jyeshtha", paksha: "Krishna", date: "2027-05-31", note: "Boundless merit, removes grave sin" },
  { en: "Nirjala", hi: "निर्जला एकादशी", month: "Jyeshtha", paksha: "Shukla", date: "2027-06-14", note: "The waterless fast — merit of all 24" },
  { en: "Yogini", hi: "योगिनी एकादशी", month: "Ashadha", paksha: "Krishna", date: "2027-06-30", note: "Cleanses sin, bestows liberation" },
  { en: "Devshayani", hi: "देवशयनी एकादशी", month: "Ashadha", paksha: "Shukla", date: "2027-07-13", note: "Vishnu's cosmic sleep begins" },
  { en: "Kamika", hi: "कामिका एकादशी", month: "Shravana", paksha: "Krishna", date: "2027-07-29", note: "Washes away sins, pleases Vishnu" },
  { en: "Padmini", hi: "पद्मिनी एकादशी", month: "Adhik Jyeshtha", paksha: "Shukla", date: "2026-05-27", adhik: true, note: "Rare leap-month Ekadashi, supreme merit" },
  { en: "Parama", hi: "परमा एकादशी", month: "Adhik Jyeshtha", paksha: "Krishna", date: "2026-06-11", adhik: true, note: "Leap-month — grants Vishnu's abode" },
];

const DETAIL_META = {
  short: { label: "Short", blurb: "Quick 90–140 word telling" },
  mid:   { label: "Mid",   blurb: "Balanced ~250-word retelling" },
  full:  { label: "Full",  blurb: "Rich, complete katha" },
};

/* ---- editable reference (from the sample script) ------------------- */
const DEFAULT_STYLE =
  "premium Pixar/Disney-grade cinematic 3D, 4K, ray-traced GI, soft SSS skin, warm golden divine light + volumetric god-rays, shallow DOF, smooth cinematic camera, film color grade, expressive appealing characters, identity locked to character sheet, family-friendly, wholesome, all characters are adults, native synced audio";
const DEFAULT_NEG =
  "no distortion, no extra fingers, no face-morph, no flicker, no watermark, no on-screen text, no photoreal humans, no child characters";
const DEFAULT_ENGINE = "Omni Flash";
const DEFAULT_NARRATOR = "warm, friendly male Hindi narrator";

const MON = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const MON_FULL = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const WDAY = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
function ymd(iso) { const [y, m, d] = iso.split("-").map(Number); return { y, m, d }; }
function fmtDate(iso) { const { y, m, d } = ymd(iso); return `${d} ${MON[m - 1]} ${y}`; }
function weekdayOf(iso) { const { y, m, d } = ymd(iso); return WDAY[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]; }
function monthLabel(iso) { const { y, m } = ymd(iso); return `${MON_FULL[m - 1]} ${y}`; }
function todayISO() { return new Date().toISOString().slice(0, 10); }
function sortedEkadashis() { return EKADASHIS.filter((e) => !e.adhik).slice().sort((a, b) => (a.date < b.date ? -1 : 1)); }
function nextEkadashi() { const t = todayISO(); const r = sortedEkadashis(); return r.find((e) => e.date >= t) || r[0]; }

/* ---- robust labeled-block parsing (no JSON: survives truncation, needs no escaping) ---- */
const SCENE_KEYS = { TYPE: "type", SENSITIVE: "sensitive", TITLE: "title", SCENE: "scene", CAMERA: "camera", EMOTION: "emotion", SPEAKER: "speaker", LISTENER: "listener", AUDIO: "audio", HINDI: "hindi", ENGLISH: "english" };
const CHAR_KEYS = { NAME: "name", DESC: "desc", VOICE: "voice" };
const YT_KEYS = { TITLE: "title", ALT: "titleAlt", DESC: "description", HASHTAGS: "hashtags", TAGS: "tags" };

function parseOneBlock(block, keyMap) {
  const obj = {}; let cur = null;
  for (const raw of block.split("\n")) {
    const line = raw.replace(/\s+$/, "");
    if (!line.trim()) continue;
    const m = line.match(/^\s*([A-Za-z]+)\s*:\s?(.*)$/);
    const key = m && keyMap[m[1].toUpperCase()];
    if (key) { cur = key; obj[key] = (obj[key] ? obj[key] + " " : "") + m[2]; }
    else if (cur) { obj[cur] += " " + line.trim(); }
  }
  return obj;
}
function parseRecords(text, startKey, keyMap) {
  const clean = text.replace(/```[a-z]*/gi, "").replace(/^\s*---+\s*$/gm, "\n").trim();
  const re = new RegExp("(^|\\n)\\s*(" + startKey + "\\s*:)", "gi");
  const chunks = clean.replace(re, "\n\u0000$2").split("\u0000").map((s) => s.trim()).filter(Boolean);
  return chunks.map((c) => parseOneBlock(c, keyMap)).filter((o) => Object.keys(o).length);
}
function parseScenes(text) {
  return parseRecords(text, "TYPE", SCENE_KEYS).map((o) => ({
    title: (o.title || "").trim(),
    type: /dial/i.test(o.type || "") ? "dialogue" : "narration",
    sensitive: /^(yes|true|1)/i.test((o.sensitive || "").trim()),
    scene: (o.scene || "").trim(),
    camera: (o.camera || "").trim(),
    emotion: (o.emotion || "").trim(),
    speaker: (o.speaker || "").trim(),
    listener: (o.listener || "").trim(),
    audio: (o.audio || "").trim(),
    hindi: (o.hindi || "").trim(),
    english: (o.english || "").trim(),
  })).filter((s) => s.scene && s.hindi && s.english);
}
function parseCharacters(text) {
  return parseRecords(text, "NAME", CHAR_KEYS).map((o) => ({
    name: (o.name || "").trim(), desc: (o.desc || "").trim(), voice: (o.voice || "").trim(),
  })).filter((c) => c.name && c.desc);
}
function parseYT(text) {
  const b = parseOneBlock(text.replace(/```[a-z]*/gi, "").trim(), YT_KEYS);
  const arr = (s, sep) => (s || "").split(sep).map((x) => x.trim()).filter(Boolean);
  return {
    title: (b.title || "").trim(),
    titleAlt: (b.titleAlt || "").trim(),
    description: (b.description || "").trim(),
    hashtags: arr(b.hashtags, /\s+/).map((h) => (h.startsWith("#") ? h : "#" + h)),
    tags: arr(b.tags, ","),
  };
}

const STORY_SYS = "You are a devout storyteller of the Hindu Puranic tradition, expert in Ekadashi vrat kathas as told in the Padma, Skanda, Bhavishya, Brahmavaivarta and Varaha Puranas and the Ekadashi Mahatmya. You write authentic, warm, devotional retellings meant to be read aloud.";
const SHEET_SYS = "You design locked character sheets for premium 3D-animated devotional films. You give each on-screen figure a consistent, wholesome, adult appearance and a distinct voice.";
const SCENE_SYS = "You are a film director storyboarding short devotional videos of Hindu Puranic stories for AI text-to-video generators. You return clean structured data only.";
const YT_SYS = "You are a YouTube growth specialist for a devotional (bhakti) animation channel serving Hindi-speaking audiences.";

function storyPrompt(ek, lang, detail, mode, prev) {
  const langWord = lang === "hi" ? "Hindi (Devanagari script)" : "English";
  const r = {
    hi: { short: "90–130", mid: "220–300", p1: "about 240", p2: "about 260" },
    en: { short: "110–150", mid: "260–340", p1: "about 320", p2: "about 340" },
  }[lang];
  let modeLine;
  if (mode === "single") modeLine = `Length: ${detail === "short" ? r.short : r.mid} words. Include the narrative frame (who tells it to whom), the story, and close with the phala-shruti (fruits of the fast).`;
  else if (mode === "part1") modeLine = `PART 1 of the story: ${r.p1} words covering the opening frame and first half. End mid-narrative — do NOT conclude or state the benefits yet.`;
  else modeLine = `PART 2 (conclusion): continue seamlessly from the passage below and finish, closing with the phala-shruti (fruits of the fast). Do NOT repeat earlier events.\n\n--- Story so far ---\n${prev}\n--- Continue ---`;
  return `Write the vrat katha of ${ek.en} Ekadashi (${ek.hi}), observed in ${ek.month}, ${ek.paksha} Paksha.

Language: ${langWord}.
${modeLine}

Ground it in the traditional Puranic account. Keep it devotional and vivid. Output ONLY the story prose — no title, no headings, no notes.`;
}

function sheetPrompt(ek, ctx) {
  return `From this ${ek.en} Ekadashi story, list every named person/figure that appears on screen, for a 3D-animated film's LOCKED character sheet.

STORY:
"""${ctx}"""

Format — plain text, NO JSON. One block per figure, separated by a line containing only ---. Each block:
NAME: a short ALL-CAPS label (e.g. RAJA MAHIJIT, LOMASH RISHI, PRADHAN MANTRI)
DESC: one sentence locking appearance — approx adult age, build, skin tone, hair/beard, clothing, marks (all adults, wholesome, no idols/statues)
VOICE: a short voice descriptor (e.g. deep, ancient, wise adult male voice)

Output only the blocks, no preamble.`;
}

function charLines(chars) {
  if (!chars || !chars.length) return "None provided — invent consistent ALL-CAPS names and reuse them.";
  return chars.map((c) => `${c.name} — ${c.desc}`).join("\n");
}

const BEATS_SYS = "You are a story editor who breaks Hindu Puranic kathas into shot-by-shot beats for short devotional films.";

function beatsPrompt(ek, total, story) {
  return `Break the ${ek.en} Ekadashi katha below into exactly ${total} consecutive beats, one for each scene of a short devotional video, in story order.

STORY:
"""${story}"""

Rules:
- Cover the WHOLE story evenly: the opening frame (who tells the katha to whom), every key event, the vrat itself, and the phala-shruti (fruits of the fast) at the end.
- Every beat is a NEW moment that moves the story on. Never show the same event, place or spoken line twice.
- If the story has fewer events than beats, add distinct in-between moments (an establishing view of a place, a journey, a reaction, a prayer, the ritual being done) instead of repeating.
- Each beat is one short sentence, under 20 words, naming who is on screen.

Format: exactly ${total} numbered lines and nothing else:
1. ...
2. ...`;
}

/** "12. beat" lines -> array of `total` beats; [] when too few came back to be useful. */
function parseBeats(text, total) {
  const out = new Array(total).fill("");
  for (const line of String(text).split("\n")) {
    const m = line.match(/^\s*(?:beat\s*|scene\s*)?(\d{1,3})\s*[.):\-–]\s*(.+?)\s*$/i);
    if (!m) continue;
    const n = parseInt(m[1], 10);
    if (n >= 1 && n <= total && !out[n - 1]) out[n - 1] = m[2];
  }
  return out.filter(Boolean).length >= Math.ceil(total / 2) ? out : [];
}

/* ---- repeat detection (same spoken line, or nearly the same words) ---- */
const PUNCT = /[\u0964\u0965.,!?;:'"“”‘’()\-–—…]+/g;
const lineKey = (t) => (t || "").toLowerCase().replace(PUNCT, "").replace(/\s+/g, "");
function wordSet(t) { return new Set((t || "").toLowerCase().replace(PUNCT, " ").split(/\s+/).filter((w) => w.length > 1)); }
function similar(a, b) {
  if (!a || !b) return false;
  if (lineKey(a) === lineKey(b)) return true;
  const A = wordSet(a), B = wordSet(b);
  if (A.size < 4 || B.size < 4) return false;
  let inter = 0;
  A.forEach((w) => { if (B.has(w)) inter++; });
  return inter / (A.size + B.size - inter) >= 0.7;
}
/** For each scene: the number of an earlier scene whose line it repeats, or 0. */
function findRepeats(board) {
  return board.map((s, i) => {
    for (let j = 0; j < i; j++) {
      if (similar(s.hindi, board[j].hindi) || similar(s.english, board[j].english)) return j + 1;
    }
    return 0;
  });
}

function scenePrompt(ek, clip, total, start, end, story, chars, beats, prev, retry) {
  const count = end - start + 1;
  const plan = beats && beats.length
    ? Array.from({ length: count }, (_, k) => `Scene ${start + k}: ${beats[start + k - 1] || "the next moment of the story, right after the scene before"}`).join("\n")
    : "";
  const last = prev.slice(-3);
  const recent = last.map((s, k) => `Scene ${prev.length - last.length + k + 1}: ${s.title} — ${s.scene} — "${s.hindi}"`).join("\n");
  const earlier = prev.slice(0, -3).map((s, k) => `${k + 1}. ${s.title}`).join("; ");
  return `Storyboard a devotional video (each clip ${clip}s) telling the ${ek.en} Ekadashi katha, in premium 3D-animated-film style.

STORY (reference):
"""${story}"""

CHARACTERS (use these exact ALL-CAPS names, keep them consistent):
${chars}

${plan
    ? `Write scenes ${start} to ${end} of ${total}. WHAT EACH SCENE SHOWS (one beat per scene, follow it exactly):\n${plan}`
    : `Write scenes ${start} to ${end} (${count} scene${count > 1 ? "s" : ""}) of ${total} total, in order, continuing the arc. Pace the story so scene ${total} reaches its end.`}

${recent ? `ALREADY WRITTEN — the scenes just before (continue right after them):\n${recent}` : "This is the very start of the video."}${earlier ? `\nEarlier scenes (already shown): ${earlier}` : ""}

Every scene must show a NEW moment with a NEW spoken line. Never reuse an event, wording or Hindi line from an earlier scene.${retry ? "\nYour last answer repeated earlier scenes. Write moments that have not been shown yet." : ""}

Format — plain text, NO JSON. Output ${count} block${count > 1 ? "s" : ""}, separated by a line containing only ---. Each block has these labels, each on ONE line, in this exact order:
TYPE: narration OR dialogue (dialogue only if a character speaks aloud)
SENSITIVE: yes OR no (yes if it shows wrongdoing, conflict, sorrow or tension)
TITLE: a 2-4 word English title
SCENE: one sentence UNDER 45 WORDS, characters in CAPS (a short appearance note in parentheses on first appearance is fine)
CAMERA: one sentence under 20 words; for dialogue, hold on the speaker for the whole line, drift to others only after
EMOTION: a short EMOTION/BODY note for dialogue, else leave empty
SPEAKER: Narrator (V.O.) for narration, else the speaking character's name
LISTENER: who is addressed (Audience, the visitors, a character name…)
AUDIO: short music/ambience only — do NOT mention the voice
HINDI: the spoken line in natural simple Hindi (Devanagari), 1-2 sentences, at most ${maxWordsFor(clip)} words (it must be spoken within ${clip} seconds)
ENGLISH: the same line in natural English

Keep it wholesome and family-friendly. No on-screen text. Output only the blocks — no preamble, no commentary.`;
}

function sceneBlock(s) {
  return [
    "TYPE: " + (s.type || "narration"), "SENSITIVE: " + (s.sensitive ? "yes" : "no"), "TITLE: " + (s.title || ""),
    "SCENE: " + (s.scene || ""), "CAMERA: " + (s.camera || ""), "EMOTION: " + (s.emotion || ""),
    "SPEAKER: " + (s.speaker || ""), "LISTENER: " + (s.listener || ""), "AUDIO: " + (s.audio || ""),
    "HINDI: " + (s.hindi || ""), "ENGLISH: " + (s.english || ""),
  ].join("\n");
}

function rewritePrompt(ek, clip, n, total, story, chars, beat, before, current, after, note) {
  const max = maxWordsFor(clip);
  return `Rewrite ONE scene (scene ${n} of ${total}) of a devotional video (each clip ${clip}s) telling the ${ek.en} Ekadashi katha, in premium 3D-animated-film style.

STORY (reference):
"""${story}"""

CHARACTERS (use these exact ALL-CAPS names):
${chars}
${beat ? `\nWHAT THIS SCENE SHOWS: ${beat}\n` : ""}
${before ? `THE SCENE BEFORE: ${before.title} — ${before.scene} — "${before.hindi}"` : "This is the first scene."}
${after ? `THE SCENE AFTER: ${after.title} — ${after.scene} — "${after.hindi}"` : "This is the last scene."}

CURRENT VERSION OF SCENE ${n}:
${sceneBlock(current)}

CHANGE REQUESTED: ${note && note.trim() ? note.trim() : "Make this scene better: clearer action, more feeling, natural lines."}

Keep it the same moment of the story, flowing from the scene before into the scene after without repeating them. The HINDI line must be at most ${max} words so it can be spoken within ${clip} seconds.

Format — plain text, NO JSON. Output exactly ONE block with these labels, each on ONE line, in this exact order:
TYPE: narration OR dialogue (dialogue only if a character speaks aloud)
SENSITIVE: yes OR no
TITLE: a 2-4 word English title
SCENE: one sentence UNDER 45 WORDS, characters in CAPS
CAMERA: one sentence under 20 words
EMOTION: a short EMOTION/BODY note for dialogue, else leave empty
SPEAKER: Narrator (V.O.) for narration, else the speaking character's name
LISTENER: who is addressed
AUDIO: short music/ambience only — do NOT mention the voice
HINDI: the spoken line in natural simple Hindi (Devanagari), at most ${max} words
ENGLISH: the same line in natural English

Keep it wholesome and family-friendly. No on-screen text. Output only the block.`;
}

function ytPrompt(ek, ctx) {
  return `Write YouTube metadata for a devotional animated short telling the ${ek.en} Ekadashi (${ek.hi}) vrat katha, narrated in Hindi.

STORY:
"""${ctx}"""

Format — plain text, NO JSON. Output exactly these labels, each starting a new line:
TITLE: one catchy title, mostly Hindi, under 90 characters, includes एकादशी
ALT: one alternate title
DESC: 3-4 sentences (Hindi + a little English) — what the katha is, its benefit, a soft subscribe nudge — all on one line
HASHTAGS: 12-15 hashtags separated by spaces (mix Hindi/English; include #Ekadashi #VratKatha)
TAGS: 12-15 plain search tags separated by commas (no #)

Output only these lines.`;
}

/* ---- assembly ----------------------------------------------------- */
function speakerLabel(s) {
  if (s.type !== "dialogue") return "Narrator";
  return (s.speaker || "Narrator").replace(/\s*\(V\.O\.\)\s*/i, "").trim();
}
function fmtTime(sec) {
  const m = Math.floor(sec / 60), r = sec % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}
function dubScript(board, clip, key) {
  return board.map((s, i) => `[${fmtTime(i * clip)}] ${speakerLabel(s).toUpperCase()}: ${lineIn(s, key)}`).join("\n");
}
function charSheetText(chars) {
  if (!chars.length) return "";
  return "CHARACTER SHEET — identity locked (all adults, wholesome)\n\n" +
    chars.map((c) => `${c.name} — ${c.desc}${c.voice ? "  [voice: " + c.voice + "]" : ""}`).join("\n");
}
function fmtSrt(sec) {
  const h = String(Math.floor(sec / 3600)).padStart(2, "0");
  const m = String(Math.floor((sec % 3600) / 60)).padStart(2, "0");
  const s = String(sec % 60).padStart(2, "0");
  return `${h}:${m}:${s},000`;
}
function srt(board, clip, key) {
  return board.map((s, i) => `${i + 1}\n${fmtSrt(i * clip)} --> ${fmtSrt((i + 1) * clip)}\n${lineIn(s, key)}\n`).join("\n");
}
function downloadText(name, text) {
  saveFile(name, text).catch((e) => console.warn(e));
}

// Persists across sessions: uses the Claude artifact store when present, else falls back to browser storage (standalone).
const SAVE_KEY = "eks_state";
const store = {
  async get(key) {
    try {
      if (typeof window !== "undefined" && window.storage && window.storage.get) {
        const r = await window.storage.get(key);
        return r ? r.value : null;
      }
    } catch {}
    try { if (typeof localStorage !== "undefined") return localStorage.getItem(key); } catch {}
    return null;
  },
  async set(key, value) {
    try {
      if (typeof window !== "undefined" && window.storage && window.storage.set) { await window.storage.set(key, value); return; }
    } catch {}
    try { if (typeof localStorage !== "undefined") localStorage.setItem(key, value); } catch {}
  },
  async del(key) {
    try {
      if (typeof window !== "undefined" && window.storage && window.storage.delete) { await window.storage.delete(key); return; }
    } catch {}
    try { if (typeof localStorage !== "undefined") localStorage.removeItem(key); } catch {}
  },
};

/* ================================================================== */
/*  Small UI pieces                                                    */
/* ================================================================== */
function CopyBtn({ text, label, small, gold, children }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className={"copybtn" + (small ? " copybtn--sm" : "") + (gold ? " copybtn--gold" : "")}
      aria-label={label || "Copy"}
      onClick={async () => {
        try { await navigator.clipboard.writeText(text); }
        catch {
          const ta = document.createElement("textarea");
          ta.value = text; document.body.appendChild(ta); ta.select();
          document.execCommand("copy"); ta.remove();
        }
        setDone(true); setTimeout(() => setDone(false), 1400);
      }}
    >
      {done ? <Check size={small ? 13 : 15} /> : <Copy size={small ? 13 : 15} />}
      {!small && <span>{done ? "Copied" : children || "Copy"}</span>}
    </button>
  );
}
function Segmented({ options, value, onChange, ariaLabel }) {
  return (
    <div className="seg" role="group" aria-label={ariaLabel}>
      {options.map((o) => (
        <button key={o.v} className={"seg-btn" + (value === o.v ? " is-on" : "")} aria-pressed={value === o.v} onClick={() => onChange(o.v)}>{o.l}</button>
      ))}
    </div>
  );
}
function Stepper({ value, min, max, onChange }) {
  return (
    <div className="stepper">
      <button aria-label="Fewer scenes" onClick={() => onChange(Math.max(min, value - 1))} disabled={value <= min}>−</button>
      <span className="stepper-val">{value}</span>
      <button aria-label="More scenes" onClick={() => onChange(Math.min(max, value + 1))} disabled={value >= max}>+</button>
    </div>
  );
}
function Collapsible({ title, icon, children }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="collapse">
      <button className="collapse-h" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="collapse-t">{icon}{title}</span>
        <ChevronDown size={16} className={"picker-chev" + (open ? " up" : "")} />
      </button>
      {open && <div className="collapse-b">{children}</div>}
    </div>
  );
}
function EkadashiPicker({ value, onChange }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const boxRef = useRef(null), inputRef = useRef(null);
  useEffect(() => { if (open && inputRef.current) inputRef.current.focus(); }, [open]);
  useEffect(() => {
    function onDoc(e) { if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false); }
    function onKey(e) { if (e.key === "Escape") setOpen(false); }
    document.addEventListener("mousedown", onDoc); document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDoc); document.removeEventListener("keydown", onKey); };
  }, []);

  const today = todayISO();
  const regular = sortedEkadashis();
  const adhik = EKADASHIS.filter((e) => e.adhik);
  const nextEn = (regular.find((e) => e.date >= today) || regular[0]).en;

  const ql = q.trim().toLowerCase();
  const hay = (e) => { const { m } = ymd(e.date); return `${e.en} ${e.hi} ${e.month} ${e.paksha} ${e.note} ${fmtDate(e.date)} ${MON_FULL[m - 1]} ${weekdayOf(e.date)}`.toLowerCase(); };
  const flat = [...regular, ...adhik].filter((e) => !ql || hay(e).includes(ql));

  const groups = [];
  if (!ql) {
    let cur = null;
    for (const e of regular) { const lab = monthLabel(e.date); if (!cur || cur.label !== lab) { cur = { label: lab, items: [] }; groups.push(cur); } cur.items.push(e); }
    if (adhik.length) groups.push({ label: "Adhik Maas · leap month", items: adhik, adhik: true });
  }

  const Item = (e) => {
    const { m, d } = ymd(e.date);
    const past = !e.adhik && e.date < today;
    return (
      <button key={e.en} role="option" aria-selected={e.en === value.en}
        className={"picker-item" + (e.en === value.en ? " is-sel" : "") + (past ? " is-past" : "")}
        onClick={() => { onChange(e); setOpen(false); setQ(""); }}>
        <span className="pi-date"><b>{d}</b><span>{MON[m - 1]}</span></span>
        <span className="pi-main">
          <span className="pi-hi">{e.hi}{e.en === nextEn && <span className="pi-next">NEXT</span>}</span>
          <span className="pi-meta">{e.adhik ? "Adhik Maas · " : ""}{weekdayOf(e.date)} · {e.month} {e.paksha}</span>
        </span>
      </button>
    );
  };

  return (
    <div className="picker" ref={boxRef}>
      <button className="picker-btn" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="picker-cur">
          <span className="picker-hi">{value.hi}</span>
          <span className="picker-sub">{fmtDate(value.date)} · {value.month} {value.paksha}</span>
        </span>
        <ChevronDown size={18} className={"picker-chev" + (open ? " up" : "")} />
      </button>
      {open && (
        <div className="picker-pop" role="listbox">
          <div className="picker-search">
            <Search size={15} />
            <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, month or date…" />
            {q && <button className="picker-clear" aria-label="Clear" onClick={() => setQ("")}><X size={14} /></button>}
          </div>
          <div className="picker-count">{flat.length} of {EKADASHIS.length} kathas · sorted by date</div>
          <div className="picker-list">
            {ql
              ? (flat.length ? flat.map(Item) : <div className="picker-empty">No katha matches “{q}”.</div>)
              : groups.map((g) => (
                  <div className="picker-group" key={g.label}>
                    <div className={"picker-gh" + (g.adhik ? " adhik" : "")}>{g.label}</div>
                    {g.items.map(Item)}
                  </div>
                ))}
          </div>
          <div className="picker-note">Dates for India (IST) · a day either side is possible by region/tradition — confirm with a local panchang.</div>
        </div>
      )}
    </div>
  );
}

/* ================================================================== */
/*  Main App                                                           */
/* ================================================================== */
export default function EkadashiStudio() {
  const [ek, setEk] = useState(nextEkadashi());
  const [detail, setDetail] = useState("mid");
  const [lang, setLang] = useState("both");
  const [clip, setClip] = useState(10);
  const [scenes, setScenes] = useState(42);

  // editable reference
  const [tool, setTool] = useState("omni");
  const [engine, setEngine] = useState(DEFAULT_ENGINE);
  const [narratorVoice, setNarratorVoice] = useState(DEFAULT_NARRATOR);
  const [style, setStyle] = useState(DEFAULT_STYLE);
  const [neg, setNeg] = useState(DEFAULT_NEG);

  // outputs
  const [story, setStory] = useState({ hi: "", en: "" });
  const [characters, setCharacters] = useState([]);
  const [board, setBoard] = useState([]);
  const [activeLang, setActiveLang] = useState("hi");
  const [dubLang, setDubLang] = useState("hi");
  const [sbView, setSbView] = useState("track");
  const [loaded, setLoaded] = useState(false);
  const [ytMeta, setYtMeta] = useState(null);
  const [mode, setMode] = useState("write");
  const [langs, setLangs] = useState([]);
  const [storyTr, setStoryTr] = useState({});
  const [promo, setPromo] = useState(null);

  // process
  const [loading, setLoading] = useState(false);
  const [ytLoading, setYtLoading] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState(null);
  const [resumeFrom, setResumeFrom] = useState(null);

  // generation memory (for resume / continue)
  const [genEk, setGenEk] = useState(ek);
  const [genCtx, setGenCtx] = useState("");
  const [beats, setBeats] = useState([]);
  const [confirmRebuild, setConfirmRebuild] = useState(false);
  const [planReview, setPlanReview] = useState(true);
  const [trackPos, setTrackPos] = useState(0);
  const [shortening, setShortening] = useState(null);

  // projects
  const [projectId, setProjectId] = useState(null);
  const [projectName, setProjectName] = useState("");
  const [projects, setProjects] = useState([]);
  const [sync, setSync] = useState("local");
  const metaRef = useRef({ id: null, name: "", named: false });
  const baseline = useRef("");
  const touchedRef = useRef(false);
  const cloudRef = useRef(null);
  const cloudTimer = useRef(null);
  const cloudBusy = useRef(false);
  const cloudPending = useRef(new Map()); // project id -> latest save waiting to go up

  // planner: Ekadashis being prepared one after another
  const [prepQueue, setPrepQueue] = useState([]);
  const [prepNow, setPrepNow] = useState(null);
  const [prepTick, setPrepTick] = useState(0);
  const prepRun = useRef(false);
  const [planner, setPlanner] = useState({ lead: 3, show: 6 });

  // hosted studio only: services with keys on the server (clips, voices, YouTube)
  const [cloud, setCloud] = useState({ hosted: false, pending: true }); // pending: the server hasn't answered yet
  const [refsMap, setRefsMap] = useState({});
  const [madeTick, setMadeTick] = useState(0);
  const [ytNote, setYtNote] = useState(null);

  /* ---- projects ----------------------------------------------------- */
  const snapshot = () => ({
    ekEn: ek.en, detail, lang, clip, scenes, story, characters, board, ytMeta,
    activeLang, dubLang, sbView, tool, engine, narratorVoice, style, neg,
    genEkEn: genEk ? genEk.en : null, genCtx, mode: mode === "cut" ? "cut" : "write", beats, planReview, trackPos,
    langs, storyTr, promo,
  });

  /** A project's saved data with every field filled in, in the same shape snapshot() makes. */
  function normalized(d) {
    d = d || {};
    const f = d.ekEn && EKADASHIS.find((e) => e.en === d.ekEn);
    const g = d.genEkEn && EKADASHIS.find((e) => e.en === d.genEkEn);
    const e0 = f || nextEkadashi();
    return {
      ekEn: e0.en, detail: d.detail || "mid", lang: d.lang || "both",
      clip: typeof d.clip === "number" ? d.clip : 10, scenes: typeof d.scenes === "number" ? d.scenes : 42,
      story: d.story || { hi: "", en: "" }, characters: Array.isArray(d.characters) ? d.characters : [],
      board: Array.isArray(d.board) ? d.board : [], ytMeta: d.ytMeta || null,
      activeLang: d.activeLang || "hi", dubLang: d.dubLang || "hi", sbView: d.sbView || "track",
      tool: TOOLS[d.tool] ? d.tool : (TOOL_LIST.find((t) => t.name.toLowerCase() === String(d.engine || "").toLowerCase()) || TOOLS.omni).id,
      engine: d.engine || DEFAULT_ENGINE, narratorVoice: d.narratorVoice || DEFAULT_NARRATOR,
      style: d.style || DEFAULT_STYLE, neg: d.neg || DEFAULT_NEG,
      genEkEn: (g || e0).en, genCtx: typeof d.genCtx === "string" ? d.genCtx : "",
      mode: d.mode === "cut" ? "cut" : "write", beats: Array.isArray(d.beats) ? d.beats : [],
      planReview: d.planReview !== false, trackPos: typeof d.trackPos === "number" ? d.trackPos : 0,
      langs: Array.isArray(d.langs) ? d.langs.filter((c) => LANG_BY[c]) : [],
      storyTr: d.storyTr && typeof d.storyTr === "object" ? d.storyTr : {},
      promo: d.promo && typeof d.promo === "object" ? d.promo : null,
    };
  }

  /** Load a project into the page. What it holds becomes the baseline: only real changes are saved. */
  function applySnapshot(d) {
    const n = normalized(d);
    baseline.current = JSON.stringify(n);
    touchedRef.current = false;
    const find = (en) => EKADASHIS.find((e) => e.en === en) || nextEkadashi();
    setEk(find(n.ekEn));
    setDetail(n.detail);
    setLang(n.lang);
    setClip(n.clip);
    setScenes(n.scenes);
    setStory(n.story);
    setCharacters(n.characters);
    setBoard(n.board);
    setYtMeta(n.ytMeta);
    setActiveLang(n.activeLang);
    setDubLang(n.dubLang);
    setSbView(n.sbView);
    setMode(n.mode);
    setTool(n.tool);
    setEngine(n.engine);
    setNarratorVoice(n.narratorVoice);
    setStyle(n.style);
    setNeg(n.neg);
    setGenEk(find(n.genEkEn));
    setGenCtx(n.genCtx);
    setBeats(n.beats);
    setPlanReview(n.planReview);
    setTrackPos(n.trackPos);
    setLangs(n.langs);
    setStoryTr(n.storyTr);
    setPromo(n.promo);
    setResumeFrom(null); setError(null); setStatus("");
  }

  const autoName = (d) => {
    const e = d.genEkEn || d.ekEn;
    return e && d.story && (d.story.hi || d.story.en) ? `${e} Ekadashi` : "New project";
  };
  const metaFor = (id, d, name, named) => ({
    id, name, named: !!named, ekEn: d.genEkEn || d.ekEn || "",
    hasStory: !!(d.story && (d.story.hi || d.story.en)),
    scenes: Array.isArray(d.board) ? d.board.length : 0,
    done: Array.isArray(d.board) ? d.board.filter((x) => x.status === "done").length : 0,
    updatedAt: Date.now(),
  });

  // open the last project (or bring over the single kit saved by older versions), then sync
  useEffect(() => {
    let alive = true;
    (async () => {
      let list = projLocal.list();
      let cur = projLocal.currentId();
      if (!list.length) {
        const raw = await store.get(SAVE_KEY);
        if (raw) {
          try {
            const d = JSON.parse(raw);
            const id = newProjectId();
            await projLocal.save(metaFor(id, d, autoName(d), false), d);
            cur = id;
            list = projLocal.list();
          } catch {}
        }
      }
      let meta = cur ? list.find((x) => x.id === cur) : null;
      const data = meta ? await projLocal.load(cur) : null;
      if (!meta || !data) { cur = newProjectId(); meta = null; }
      if (!alive) return;
      applySnapshot(data || {});
      metaRef.current = { id: cur, name: meta ? meta.name : "New project", named: !!(meta && meta.named) };
      setProjectId(cur);
      setProjectName(metaRef.current.name);
      projLocal.setCurrent(cur);
      setProjects(list);
      setLoaded(true);

      const cloud = await connectCloud();
      if (!alive || !cloud) return;
      cloudRef.current = cloud;
      try {
        const remote = await cloud.list();
        setProjects(projLocal.mergeIndex(remote));
        setSync("synced");
        // the open project was changed on another device: take that copy if nothing changed here yet
        const mine = remote.find((x) => x.id === metaRef.current.id);
        if (mine && mine.updatedAt > ((meta && meta.updatedAt) || 0) && !touchedRef.current) {
          const d = await cloud.load(mine.id);
          if (d && alive && !touchedRef.current && metaRef.current.id === mine.id) {
            applySnapshot(d);
            metaRef.current = { id: mine.id, name: mine.name, named: !!mine.named };
            setProjectName(mine.name);
            await projLocal.save({ ...mine, cloudNewer: false }, d);
            setProjects(projLocal.list());
          }
        }
        // projects made on this device before syncing: send them up once
        const have = new Set(remote.map((x) => x.id));
        for (const m of projLocal.list()) {
          if (have.has(m.id) || !m.hasStory || !cloudRef.current) continue;
          const d = await projLocal.load(m.id);
          if (d) await cloud.save({ ...m, cloudNewer: false }, d);
        }
      } catch (e) {
        setSync("error");
      }
    })();
    return () => { alive = false; };
  }, []);

  // every change saves to this device at once, and to the cloud a moment later
  useEffect(() => {
    if (!loaded || !projectId) return;
    const t = setTimeout(() => { persist(); }, 500);
    return () => clearTimeout(t);
  }, [loaded, projectId, ek, detail, lang, clip, scenes, story, characters, board, ytMeta, activeLang, dubLang, sbView, tool, engine, narratorVoice, style, neg, genEk, genCtx, mode, beats, planReview, trackPos, langs, storyTr, promo]);

  useEffect(() => {
    const h = () => { if (document.visibilityState === "hidden") { clearTimeout(cloudTimer.current); flushCloud(); } };
    document.addEventListener("visibilitychange", h);
    return () => document.removeEventListener("visibilitychange", h);
  }, []);

  async function persist(force) {
    const m = metaRef.current;
    if (!m.id) return;
    const d = snapshot();
    const json = JSON.stringify(d);
    if (json === baseline.current && !force) return; // nothing changed since it was opened or saved
    baseline.current = json;
    touchedRef.current = true;
    const name = m.named ? m.name : autoName(d);
    if (name !== m.name) { m.name = name; setProjectName(name); }
    const meta = metaFor(m.id, d, name, m.named);
    const ok = await projLocal.save(meta, d);
    setProjects(projLocal.list());
    if (!ok) setSync("full");
    scheduleCloud(meta, d);
  }

  function scheduleCloud(meta, d) {
    if (!cloudRef.current) return;
    cloudPending.current.set(meta.id, { meta, d });
    clearTimeout(cloudTimer.current);
    cloudTimer.current = setTimeout(flushCloud, 2500);
  }

  /** Send every waiting project save, one write at a time. */
  async function flushCloud() {
    const cloud = cloudRef.current;
    if (!cloud || cloudBusy.current || !cloudPending.current.size) return;
    const [id, { meta, d }] = cloudPending.current.entries().next().value;
    cloudPending.current.delete(id);
    cloudBusy.current = true;
    setSync("saving");
    try {
      await cloud.save(meta, d);
      setSync("synced");
    } catch (e) {
      setSync("error");
      // this viewer can't write to the store (or it's gone): keep saving on this device only
      if (e && ["invalid_argument", "revoked", "not_granted", "capability_disabled"].includes(e.code)) cloudRef.current = null;
    } finally {
      cloudBusy.current = false;
      if (cloudPending.current.size) flushCloud();
    }
  }

  async function openProject(id) {
    if (loading || id === metaRef.current.id) return;
    await persist();
    clearTimeout(cloudTimer.current);
    flushCloud();
    const meta = projLocal.list().find((x) => x.id === id);
    let d = await projLocal.load(id);
    if ((!d || (meta && meta.cloudNewer)) && cloudRef.current) {
      try {
        const r = await cloudRef.current.load(id);
        if (r) { d = r; if (meta) await projLocal.save({ ...meta, cloudNewer: false }, r); }
      } catch {}
    }
    if (!d) { setError("Couldn't open that project."); return; }
    applySnapshot(d);
    metaRef.current = { id, name: (meta && meta.name) || autoName(d), named: !!(meta && meta.named) };
    setProjectId(id);
    setProjectName(metaRef.current.name);
    projLocal.setCurrent(id);
    setProjects(projLocal.list());
  }

  /** A fresh, empty project that keeps the current settings. */
  async function newProject() {
    if (metaRef.current.id) await persist();
    clearTimeout(cloudTimer.current);
    flushCloud();
    const id = newProjectId();
    applySnapshot({ ekEn: ek.en, detail, lang, clip, scenes, tool, engine, narratorVoice, style, neg, planReview, dubLang: ["hi", "en"].includes(dubLang) ? dubLang : "hi", langs });
    metaRef.current = { id, name: "New project", named: false };
    setProjectId(id);
    setProjectName("New project");
    projLocal.setCurrent(id);
  }

  async function renameProject(id, name) {
    if (id === metaRef.current.id) {
      metaRef.current = { ...metaRef.current, name, named: true };
      setProjectName(name);
      await persist(true);
      return;
    }
    const meta = projLocal.list().find((x) => x.id === id);
    const d = await projLocal.load(id);
    if (!meta || !d) return;
    const m = { ...meta, name, named: true, updatedAt: Date.now() };
    await projLocal.save(m, d);
    setProjects(projLocal.list());
    if (cloudRef.current) { try { await cloudRef.current.save(m, d); } catch {} }
  }

  async function deleteProject(id) {
    await projLocal.remove(id);
    if (cloudRef.current) { try { await cloudRef.current.remove(id); } catch {} }
    setProjects(projLocal.list());
    if (id === metaRef.current.id) {
      metaRef.current = { id: null, name: "", named: false };
      const next = projLocal.list().find((x) => x.hasStory);
      if (next) await openProject(next.id);
      else await newProject();
    }
  }

  const liveCfg = () => ({ clip, engine, style, neg, narratorVoice, ek: genEk, tool });

  async function genStory(which, E = ek) {
    if (detail !== "full") return await callClaude(STORY_SYS, storyPrompt(E, which, detail, "single"));
    const p1 = await callClaude(STORY_SYS, storyPrompt(E, which, detail, "part1"));
    const p2 = await callClaude(STORY_SYS, storyPrompt(E, which, detail, "part2", p1));
    return (p1.trim() + "\n\n" + p2.trim()).trim();
  }

  async function runBoard(fromN, total, story, chars, cfg, plan, prev) {
    const BATCH = 3;
    let start = fromN;
    const done = prev.slice(0, fromN - 1);
    let retry = false;
    while (start <= total) {
      const want = Math.min(BATCH, total - start + 1);
      const end = start + want - 1;
      setStatus(`Storyboarding scene ${start}${end > start ? "–" + end : ""} of ${total}…`);
      let got;
      try {
        const raw = await callClaude(SCENE_SYS, scenePrompt(cfg.ek, cfg.clip, total, start, end, story, charLines(chars), plan, done, retry));
        got = parseScenes(raw).slice(0, want);
      } catch (e) {
        setError(`Storyboard paused at scene ${start} (${e.message}). Tap resume to continue.`);
        setResumeFrom(start); return false;
      }
      if (!got.length) {
        setError(`Storyboard paused at scene ${start} (couldn't read the reply). Tap resume to continue.`);
        setResumeFrom(start); return false;
      }
      // keep scenes up to the first one that repeats an earlier line; if the very first repeats, ask once more
      let k = 0;
      while (k < got.length && ![...done, ...got.slice(0, k)].some((d) => similar(got[k].hindi, d.hindi))) k++;
      if (k === 0 && !retry) { retry = true; continue; }
      retry = false;
      const use = k ? got.slice(0, k) : got;
      done.push(...use);
      setBoard((b) => [...b, ...use]);
      start += use.length; // advance only by what actually completed — truncation self-heals
    }
    setResumeFrom(null); setStatus("");
    return true;
  }

  /** A new kit for an Ekadashi (the one picked above, or one from the planner). Returns false if it stopped on an error. */
  async function generate(forEk) {
    const E = forEk && forEk.en ? forEk : ek;
    setLoading(true);
    if (story.hi || story.en) await newProject(); // keep the current kit as its own project
    if (E !== ek) setEk(E);
    setError(null); setResumeFrom(null); setTrackPos(0);
    setStory({ hi: "", en: "" }); setCharacters([]); setBoard([]); setYtMeta(null); setBeats([]);
    setStoryTr({}); setPromo(null);
    setGenEk(E);
    const wantHi = lang === "hi" || lang === "both";
    const wantEn = lang === "en" || lang === "both";
    try {
      let hi = "", en = "";
      if (wantEn) { setStatus("Writing the English katha…"); en = await genStory("en", E); setStory((s) => ({ ...s, en })); }
      if (wantHi) { setStatus("कथा लिखी जा रही है…"); hi = await genStory("hi", E); setStory((s) => ({ ...s, hi })); }
      setActiveLang(wantHi ? "hi" : "en");
      const full = (en || hi || "").slice(0, 7000);
      setGenCtx(full.slice(0, 1800));

      setStatus("Building the character sheet…");
      let chars = [];
      try { chars = parseCharacters(await callClaude(SHEET_SYS, sheetPrompt(E, full))); } catch { chars = []; }
      setCharacters(chars);

      const plan = await planScenes(E, scenes, full);
      if (planReview && plan.length) return true; // the plan shows for checking; scenes are written from it
      return await runBoard(1, scenes, full, chars, { ...liveCfg(), ek: E }, plan, []);
    } catch (e) {
      setError(e.message || "Something went wrong.");
      return false;
    } finally {
      setLoading(false); setStatus("");
    }
  }

  // planner: prepare the queued Ekadashis one after another, each as its own project
  useEffect(() => {
    if (!loaded || loading || prepRun.current || !prepQueue.length) return;
    const [en, ...rest] = prepQueue;
    const e = EKADASHIS.find((x) => x.en === en);
    prepRun.current = true;
    setPrepQueue(rest);
    setPrepNow(en);
    (async () => {
      let ok = false;
      try { ok = e ? await generate(e) : true; }
      finally {
        prepRun.current = false;
        setPrepNow(null);
        if (!ok) setPrepQueue([]);
        setPrepTick((t) => t + 1);
      }
    })();
  }, [loaded, loading, prepQueue, prepTick]);

  useEffect(() => {
    try { const v = JSON.parse(localStorage.getItem("eks_planner") || "null"); if (v && v.lead) setPlanner((p) => ({ ...p, lead: v.lead })); } catch {}
    ensureBaseFonts();
    cloudStatus().then(setCloud);
    // back from YouTube's sign-in page
    try {
      const u = new URL(location.href);
      const yt = u.searchParams.get("yt");
      // signed in through a popup: tell the studio that opened it, and close
      if (yt && window.opener && window.opener !== window) {
        try { window.opener.postMessage({ eksYt: yt }, location.origin); window.close(); return; } catch {}
      }
      if (yt) {
        const say = { connected: ["ok", "Your YouTube channel is connected. Upload is in step 6 of the final cut."], denied: ["err", "YouTube access wasn't allowed."], expired: ["err", "The YouTube sign-in took too long — try Connect again."], failed: ["err", "Google didn't give upload access — try Connect again."], locked: ["err", "Enter the access code first, then connect YouTube."], "not-set-up": ["err", "YouTube upload isn't set up on this server yet (GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET)."] }[yt];
        if (say) setYtNote({ kind: say[0], text: say[1] });
        u.searchParams.delete("yt");
        history.replaceState(null, "", u.pathname + (u.search || "") + u.hash);
      }
    } catch {}
  }, []);
  useEffect(() => { if (ytNote) setMode("cut"); }, [ytNote]);
  useEffect(() => {
    const h = (e) => {
      if (e.origin !== location.origin || !e.data || !e.data.eksYt) return;
      cloudStatus().then(setCloud);
      if (e.data.eksYt !== "connected") setYtNote({ kind: "err", text: "YouTube wasn't connected — try Connect again." });
    };
    window.addEventListener("message", h);
    return () => window.removeEventListener("message", h);
  }, []);

  // each character's reference picture (hosted studio)
  async function reloadRefs() {
    if (!projectId) return;
    let list = [];
    try { list = await loadRefs(projectId); } catch {}
    setRefsMap((old) => {
      Object.values(old).forEach((r) => URL.revokeObjectURL(r.url));
      const m = {};
      list.forEach((r) => { m[r.name] = { blob: r.blob, url: URL.createObjectURL(r.blob) }; });
      return m;
    });
  }
  useEffect(() => { if (cloud.hosted && cloud.video) reloadRefs(); }, [projectId, cloud.hosted, !!cloud.video]);
  const setLead = (n) => { setPlanner((p) => ({ ...p, lead: n })); try { localStorage.setItem("eks_planner", JSON.stringify({ lead: n })); } catch {} };
  useEffect(() => { if (langs.length) ensureFonts(langs); }, [langs.join(",")]);

  /** Switch video tool; keep the video about as long by changing the scene count (before scenes are written). */
  function chooseTool(id) {
    const t = toolOf(id);
    setTool(t.id);
    if (!t.clips.includes(clip)) {
      const nc = nearestClip(t, clip);
      if (!board.length) setScenes(Math.max(2, Math.min(120, Math.round((scenes * clip) / nc))));
      setClip(nc);
    }
  }

  const fullStory = () => (story.en || story.hi || genCtx || "").slice(0, 7000);

  /** One new moment per scene, planned over the whole story, so batches never re-tell the same part. */
  async function planScenes(forEk, total, full) {
    setStatus("Planning one new moment for each scene…");
    let plan = [];
    try { plan = parseBeats(await callClaude(BEATS_SYS, beatsPrompt(forEk, total, full)), total); } catch { plan = []; }
    setBeats(plan);
    return plan;
  }

  async function continueBoard() {
    setLoading(true); setError(null);
    try {
      const full = fullStory();
      const plan = beats.length === scenes ? beats : await planScenes(genEk, scenes, full);
      await runBoard(board.length + 1, scenes, full, characters, liveCfg(), plan, board);
    }
    finally { setLoading(false); setStatus(""); }
  }

  /** Re-write every scene with a fresh plan; the story and character sheet stay. */
  async function rebuildBoard() {
    if (!confirmRebuild) { setConfirmRebuild(true); setTimeout(() => setConfirmRebuild(false), 4000); return; }
    setConfirmRebuild(false);
    setBoard([]); setTrackPos(0); setResumeFrom(null); setError(null);
    if (planReview) { if (!beats.length) await replan(); return; }
    setLoading(true);
    try {
      const full = fullStory();
      const plan = await planScenes(genEk, scenes, full);
      await runBoard(1, scenes, full, characters, liveCfg(), plan, []);
    } catch (e) {
      setError(e.message || "Something went wrong.");
    } finally { setLoading(false); setStatus(""); }
  }

  /** Write every scene from the (edited) plan. */
  async function writeFromPlan() {
    const plan = beats.map((b) => b.trim()).filter(Boolean);
    if (!plan.length) return;
    setBeats(plan); setScenes(plan.length);
    setLoading(true); setError(null); setResumeFrom(null); setBoard([]); setTrackPos(0);
    try { await runBoard(1, plan.length, fullStory(), characters, liveCfg(), plan, []); }
    catch (e) { setError(e.message || "Something went wrong."); }
    finally { setLoading(false); setStatus(""); }
  }

  async function replan() {
    setLoading(true); setError(null);
    try {
      const p = await planScenes(genEk, scenes, fullStory());
      if (!p.length) setError("Couldn't make the scene plan. Try again.");
    } finally { setLoading(false); setStatus(""); }
  }

  function setSceneStatus(i, st) {
    setBoard((b) => b.map((x, j) => (j === i ? { ...x, status: st } : x)));
  }

  /** A hand edit; a clip already made for this scene is marked to redo. */
  function saveScene(i, draft) {
    setBoard((b) => b.map((x, j) => {
      if (j !== i) return x;
      const changed = ["title", "scene", "camera", "audio", "hindi", "english"].some((k) => (draft[k] || "") !== (x[k] || ""));
      const lineChanged = (draft.hindi || "") !== (x.hindi || "") || (draft.english || "") !== (x.english || "");
      const next = { ...x, ...draft, status: changed && x.status === "done" ? "redo" : x.status };
      if (lineChanged) delete next.tr; // its translations no longer match
      if ((draft.title || "") !== (x.title || "")) delete next.titleHi;
      return next;
    }));
  }

  async function rewriteScene(i, note) {
    const cur = board[i];
    if (!cur) return;
    const raw = await callClaude(SCENE_SYS, rewritePrompt(genEk, clip, i + 1, board.length, fullStory(), charLines(characters), beats[i] || "", board[i - 1], cur, board[i + 1], note));
    const got = parseScenes(raw)[0];
    if (!got) throw new Error("couldn't read the reply");
    setBoard((b) => b.map((x, j) => (j === i ? { ...got, status: x.status === "done" ? "redo" : x.status } : x)));
  }

  async function shortenAll() {
    const idx = board.map((x, i) => (isTooLong(x, clip) ? i : -1)).filter((i) => i >= 0);
    if (!idx.length) return;
    setError(null);
    let k = 0;
    setShortening({ done: 0, total: idx.length });
    for (const i of idx) {
      try { await rewriteScene(i, shortenNote(clip)); }
      catch (e) { setError(`Couldn't shorten scene ${i + 1}: ${e.message}`); break; }
      setShortening({ done: ++k, total: idx.length });
    }
    setShortening(null);
  }

  async function genYT() {
    setYtLoading(true);
    try { setYtMeta(parseYT(await callClaude(YT_SYS, ytPrompt(genEk.en ? genEk : ek, genCtx || (story.en || story.hi))))); }
    catch (e) { setError("Couldn't generate YouTube metadata (" + e.message + ")."); }
    finally { setYtLoading(false); }
  }

  const removeScene = (i) => setBoard((b) => b.filter((_, j) => j !== i));

  const hasStory = story.hi || story.en;
  const kathaLangs = ["hi", "en"].filter((k) => story[k]).concat(langs.filter((c) => storyTr[c]));
  const curKatha = kathaLangs.includes(activeLang) ? activeLang : kathaLangs[0] || "hi";
  const showTabs = kathaLangs.length > 1;
  const storyText = (curKatha === "hi" || curKatha === "en" ? story[curKatha] : storyTr[curKatha]) || story.hi || story.en;
  const paras = (storyText || "").split(/\n\s*\n/).filter(Boolean);
  const cfg = liveCfg();
  const runtime = board.length * clip;
  const canContinue = !loading && (resumeFrom !== null || (board.length > 0 && board.length < scenes));
  const repeats = findRepeats(board);
  const repeatCount = repeats.filter(Boolean).length;
  const longCount = board.filter((x) => isTooLong(x, clip)).length;
  const toolNow = toolOf(tool);
  const dubLangs = ["hi", "en", ...langsWithLines(board).filter((c) => langs.includes(c))];
  const dubKey = dubLangs.includes(dubLang) ? dubLang : "hi";
  const slug = (genEk || ek).en.replace(/\s+/g, "-");
  const nextEk = (() => { const t = (genEk || ek).date; return sortedEkadashis().find((e) => e.date > t) || null; })();
  // the open project as it is right now (its last save can be half a second behind)
  const liveMeta = projectId && hasStory ? { id: projectId, ekEn: (genEk || ek).en, hasStory: true, scenes: board.length, done: board.filter((x) => x.status === "done").length, updatedAt: Date.now() } : null;
  const plannerProjects = liveMeta ? [...projects.filter((m) => m.id !== projectId), liveMeta] : projects;
  const settingsLabel = `${DETAIL_META[detail].label} · ${lang === "both" ? "Hindi + English" : lang === "hi" ? "Hindi" : "English"} · ${scenes} scenes of ${clip}s · ${toolNow.name}`;

  function fullExport() {
    const P = [];
    P.push(`${(genEk || ek).en.toUpperCase()} EKADASHI — ${(genEk || ek).hi}`);
    P.push(`${(genEk || ek).month} · ${(genEk || ek).paksha} Paksha`);
    P.push("");
    if (story.hi) P.push("— कथा (Hindi) —", story.hi, "");
    if (story.en) P.push("— Story (English) —", story.en, "");
    if (characters.length) P.push(charSheetText(characters), "");
    if (board.length) {
      P.push(`— STORYBOARD · ${board.length} scenes · ${clip}s each · ${fmtTime(runtime)} —`, "");
      P.push(allPromptsText(board, cfg, characters), "");
      P.push("— HINDI DUB SCRIPT —", dubScript(board, clip, "hi"), "");
      P.push("— ENGLISH DUB SCRIPT —", dubScript(board, clip, "en"), "");
      dubLangs.slice(2).forEach((c) => P.push(`— ${langName(c).toUpperCase()} DUB SCRIPT —`, dubScript(board, clip, c), ""));
    }
    langs.filter((c) => storyTr[c]).forEach((c) => P.push(`— Katha (${langName(c)}) —`, storyTr[c], ""));
    if (characters.length) {
      P.push("— CHARACTER PICTURE PROMPTS —");
      characters.forEach((c) => { const r = refPrompts(c, style); P.push(`${c.name} (${refFileName(c)}.png)`, r.single, `3-view sheet: ${r.sheet}`, ""); });
    }
    if (ytMeta) {
      P.push("— YOUTUBE —", "TITLE: " + ytMeta.title, "ALT: " + (ytMeta.titleAlt || ""), "", ytMeta.description || "",
        "", (ytMeta.hashtags || []).join(" "), "", "TAGS: " + (ytMeta.tags || []).join(", "));
    }
    return P.join("\n");
  }
  function download() {
    downloadText(`${(genEk || ek).en.replace(/\s+/g, "-")}-Ekadashi-video-kit.txt`, fullExport());
  }
  const allPrompts = () => allPromptsText(board, cfg, characters);

  return (
    <div className="eks-app">
      <style>{CSS + PROJECT_CSS + SCENES_CSS + PLANNER_CSS + LANGS_CSS + AUTO_CSS}</style>
      <div className="glow" aria-hidden="true" />

      <header className="masthead">
        <div className="mark" aria-hidden="true"><LotusMark /></div>
        <h1 className="title">Ekadashi Studio</h1>
        <div className="title-hi">एकादशी स्टूडियो</div>
        <p className="tagline">Story → character sheet → video prompts → final cut → YouTube — one pipeline</p>
      </header>

      {loaded && (
        <ProjectBar projects={projects} currentId={projectId} currentName={projectName} sync={sync} busy={loading}
          onOpen={openProject} onNew={newProject} onRename={renameProject} onDelete={deleteProject} />
      )}

      {cloud.locked && <CloudGate onUnlocked={() => cloudStatus().then(setCloud)} />}
      {cloud.hosted && !cloud.protected && (cloud.video || cloud.voice || cloud.claude) && (
        <div className="err yt-note" role="alert">Anyone with this link can use this studio's paid keys. Set <b>EKS_ACCESS_CODE</b> in the site's environment settings to ask for a code.</div>
      )}
      {ytNote && <div className={(ytNote.kind === "err" ? "err" : "au-done") + " yt-note"} role="status">{ytNote.text} <button className="st-btn" onClick={() => setYtNote(null)} aria-label="Close">✕</button></div>}

      <nav className="modes" aria-label="Steps">
        <button className={"mode mode-plan" + (mode === "plan" ? " on" : "")} aria-pressed={mode === "plan"} onClick={() => setMode("plan")}><Calendar size={15} /> Planner</button>
        <button className={"mode" + (mode === "write" ? " on" : "")} aria-pressed={mode === "write"} onClick={() => setMode("write")}><b>1</b> Story &amp; scenes</button>
        <button className={"mode" + (mode === "cut" ? " on" : "")} aria-pressed={mode === "cut"} onClick={() => setMode("cut")}><b>2</b> Final cut &amp; upload</button>
      </nav>

      <div hidden={mode !== "plan"}>
        <Planner ekadashis={sortedEkadashis()} projects={plannerProjects} today={todayISO()}
          lead={planner.lead} setLead={setLead} show={planner.show} setShow={(n) => setPlanner((p) => ({ ...p, show: n }))}
          busy={loading} preparing={prepNow} queue={prepQueue} status={status} settingsLabel={settingsLabel}
          onPrepare={(e) => setPrepQueue((q) => (q.includes(e.en) ? q : [...q, e.en]))}
          onPrepareMany={(list) => setPrepQueue((q) => [...q, ...list.map((e) => e.en).filter((en) => !q.includes(en))])}
          onStop={() => setPrepQueue([])}
          onOpen={async (id) => { await openProject(id); setMode("write"); window.scrollTo({ top: 0, behavior: "smooth" }); }} />
      </div>

      <div hidden={mode !== "cut"}>
        <FinalCut
          key={projectId || "none"}
          board={board}
          ek={genEk || ek}
          ytMeta={ytMeta}
          promptFor={(n) => (board[n - 1] ? buildPrompt(board[n - 1], n, cfg, characters) : "")}
          characters={characters}
          nextEk={nextEk}
          storyText={(story.hi || story.en || "").slice(0, 2500)}
          promo={promo}
          onPromo={setPromo}
          onTitlesHi={(titles) => setBoard((b) => b.map((x, i) => (titles[i] ? { ...x, titleHi: titles[i] } : x)))}
          cloud={cloud}
          pid={projectId}
          madeTick={madeTick}
        />
      </div>

      <div hidden={mode !== "write"}>
      <section className="console" aria-label="Controls">
        <div className="field">
          <label className="lbl">Ekadashi</label>
          <EkadashiPicker value={ek} onChange={setEk} />
        </div>

        <div className="grid2">
          <div className="field">
            <label className="lbl">Story detail</label>
            <Segmented ariaLabel="Detail" value={detail} onChange={setDetail} options={[{ v: "short", l: "Short" }, { v: "mid", l: "Mid" }, { v: "full", l: "Full" }]} />
            <span className="hint">{DETAIL_META[detail].blurb}</span>
          </div>
          <div className="field">
            <label className="lbl">Story language</label>
            <Segmented ariaLabel="Language" value={lang} onChange={setLang} options={[{ v: "hi", l: "हिन्दी" }, { v: "en", l: "English" }, { v: "both", l: "Both" }]} />
            <span className="hint">Prompts speak Hindi; English kept for subtitles/dub</span>
          </div>
        </div>

        <div className="field">
          <label className="lbl">Video tool</label>
          <Segmented ariaLabel="Video tool" value={tool} onChange={chooseTool} options={TOOL_LIST.map((t) => ({ v: t.id, l: t.name }))} />
          <span className="hint">{toolNow.about}</span>
        </div>

        <div className="grid2">
          <div className="field">
            <label className="lbl">Clip length</label>
            <Segmented ariaLabel="Clip length" value={clip} onChange={setClip} options={toolNow.clips.map((c) => ({ v: c, l: c + "s" }))} />
            {toolNow.clips.length === 1 && <span className="hint">{toolNow.name} makes {clip}-second clips.</span>}
          </div>
          <div className="field">
            <label className="lbl">Length / scenes</label>
            <div className="presets">
              {[6, 7, 8].map((m) => {
                const n = Math.round((m * 60) / clip);
                return <button key={m} className={"chip" + (scenes === n ? " on" : "")} onClick={() => setScenes(n)}>{m} min</button>;
              })}
            </div>
            <div className="scene-row">
              <Stepper value={scenes} min={2} max={120} onChange={setScenes} />
              <span className="hint runtime">{scenes} scenes · {fmtTime(scenes * clip)}</span>
            </div>
          </div>
        </div>

        <Collapsible title="Prompt style — reference (editable)" icon={<Clapperboard size={15} />}>
          <p className="cfg-note">Every scene prompt is wrapped with this. Edit once to restyle the whole video.</p>
          <div className="cfg-grid">
            {tool === "omni" && (
              <div className="cfg-field">
                <label>Tool name in the prompt</label>
                <input value={engine} onChange={(e) => setEngine(e.target.value)} />
              </div>
            )}
            <div className="cfg-field">
              <label>Narrator voice</label>
              <input value={narratorVoice} onChange={(e) => setNarratorVoice(e.target.value)} />
            </div>
          </div>
          <div className="cfg-field">
            <label>STYLE preamble</label>
            <textarea rows={4} value={style} onChange={(e) => setStyle(e.target.value)} />
          </div>
          <div className="cfg-field">
            <label>Base negatives (NEG)</label>
            <textarea rows={3} value={neg} onChange={(e) => setNeg(e.target.value)} />
            <span className="cfg-hint">Dialogue scenes auto-add “no voice swapping, no wrong-speaker audio”; tense scenes add “no cruelty, no violence”.</span>
          </div>
          <button className="cfg-reset" onClick={() => { setEngine(DEFAULT_ENGINE); setNarratorVoice(DEFAULT_NARRATOR); setStyle(DEFAULT_STYLE); setNeg(DEFAULT_NEG); }}>
            <RefreshCw size={13} /> Reset to reference
          </button>
        </Collapsible>

        <label className="plan-check" htmlFor="plan-review">
          <input id="plan-review" type="checkbox" checked={planReview} onChange={(e) => setPlanReview(e.target.checked)} />
          Let me check the scene plan before the scenes are written
        </label>
        <button className="generate" onClick={generate} disabled={loading}>
          {loading ? <Loader2 size={18} className="spin" /> : <Sparkles size={18} />}
          <span>{loading ? "Generating…" : "Generate full video kit"}</span>
        </button>
        {hasStory && !loading && <span className="hint gen-hint">Starts a new project. This one stays saved under Project at the top.</span>}
        {loading && status && <div className="status">{status}</div>}
        {error && <div className="err">{error}{resumeFrom !== null && !loading && <button className="retry" onClick={continueBoard}><RefreshCw size={13} /> Resume</button>}</div>}
      </section>

      <main className="output">
        {!hasStory && !loading && (
          <div className="empty">
            <ScrollText size={30} />
            <p className="empty-title">Your complete video kit appears here</p>
            <p className="empty-body">Pick an Ekadashi, your video tool and the length, then generate. You get the katha, a locked character sheet with picture prompts, numbered scene prompts written for your tool, Hindi &amp; English dub scripts, and YouTube metadata — copy-ready. To plan the coming Ekadashis, open the Planner.</p>
          </div>
        )}

        {hasStory && (
          <article className="folio">
            <div className="folio-head">
              <Divider />
              <h2 className="folio-hi">{(genEk || ek).hi}</h2>
              <div className="folio-en">{(genEk || ek).en} Ekadashi</div>
              <div className="folio-meta">{fmtDate((genEk || ek).date)} · {(genEk || ek).month} {(genEk || ek).paksha} · {DETAIL_META[detail].label} telling</div>
            </div>
            {showTabs && (
              <div className="tabs" role="tablist">
                {kathaLangs.map((k) => (
                  <button key={k} role="tab" aria-selected={curKatha === k} className={"tab" + (curKatha === k ? " on" : "")} onClick={() => setActiveLang(k)}>{langNative(k)}</button>
                ))}
              </div>
            )}
            <div className={"folio-body" + (curKatha !== "en" ? " deva" : "")}>
              {paras.map((p, i) => <p key={i}>{p}</p>)}
            </div>
            <div className="folio-tools">
              <CopyBtn text={storyText} label="Copy story" />
              <button className="ghost" onClick={download}><Download size={15} /> <span>Download full kit</span></button>
            </div>
          </article>
        )}

        {characters.length > 0 && (
          <section className="card cast">
            <div className="section-h"><Users size={18} /><span>Character sheet</span><span className="section-sub">identity locked · all adults</span></div>
            <div className="cast-tools"><CopyBtn small gold text={charSheetText(characters)} label="Copy character sheet" /></div>
            <div className="cast-list">
              {characters.map((c, i) => {
                const r = refPrompts(c, style);
                return (
                  <div className="cast-row" key={i}>
                    <div className="cast-name">{c.name}</div>
                    <div className="cast-desc">{c.desc}</div>
                    {c.voice && <div className="cast-voice"><Mic size={11} /> {c.voice}</div>}
                    <div className="cast-pics">
                      <span className="cast-pics-l"><ImagePlus size={12} /> Picture prompt</span>
                      <CopyBtn small text={r.single} label={`Copy the picture prompt for ${c.name}`} />
                      <span className="cast-pics-l">3-view sheet</span>
                      <CopyBtn small text={r.sheet} label={`Copy the 3-view sheet prompt for ${c.name}`} />
                      <code className="cast-file">{refFileName(c)}.png</code>
                    </div>
                    {cloud.hosted && cloud.video && projectId && (
                      <div className="cast-pics"><CharacterPicture pid={projectId} name={c.name} pic={refsMap[c.name]} onChange={reloadRefs} /><span className="cast-pics-l">sent with the scenes this character is in, when clips are made automatically</span></div>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="cast-ref">
              <b>Same faces in every clip:</b> make one picture of each character with any picture maker (Gemini, ChatGPT, Midjourney…) from its picture prompt, and save it with the name shown. {toolNow.refTip} The 3-view sheet helps tools that take several pictures of one character.
              <CopyBtn gold text={characters.map((c) => { const r = refPrompts(c, style); return `${c.name} — save as ${refFileName(c)}.png\n${r.single}\n\n3-view sheet:\n${r.sheet}`; }).join("\n\n———\n\n")} label="Copy all picture prompts">All picture prompts</CopyBtn>
            </div>
          </section>
        )}

        {hasStory && board.length === 0 && beats.length > 0 && (
          <PlanEditor beats={beats} onChange={setBeats} runtimeLabel={fmtTime(beats.length * clip)}
            onWrite={writeFromPlan} onReplan={replan} busy={loading} />
        )}
        {hasStory && board.length === 0 && beats.length === 0 && !loading && resumeFrom === null && (
          <section className="card">
            <div className="section-h"><Clapperboard size={18} /><span>Scenes</span></div>
            <p className="plan-intro">No scenes yet. Plan one moment per scene from the story, then write them.</p>
            <button className="ghost-gold" onClick={replan}><Sparkles size={15} /> Plan the scenes</button>
          </section>
        )}

        {board.length > 0 && (
          <section className="storyboard">
            <div className="sb-head">
              <div className="sb-title"><Clapperboard size={18} /><span>Storyboard</span></div>
              <div className="sb-meta">{board.length} scenes · {clip}s · {fmtTime(runtime)}</div>
            </div>
            <div className="sb-tools">
              <Segmented ariaLabel="View" value={sbView} onChange={setSbView} options={[{ v: "track", l: "Make clips" }, { v: "combined", l: "All-in-one" }, { v: "scenes", l: "Per scene" }]} />
              <CopyBtn gold text={allPrompts()} label="Copy all scene prompts" />
              <button className="ghost-gold sm" onClick={() => downloadText(`${(genEk || ek).en.replace(/\s+/g, "-")}-all-prompts.txt`, allPrompts())}><Download size={13} /> .txt</button>
              {hasStory && (
                <button className="ghost-gold sm" onClick={rebuildBoard} disabled={loading}>
                  <RefreshCw size={13} /> {confirmRebuild ? "Tap again to rewrite all scenes" : "Rebuild scenes"}
                </button>
              )}
            </div>
            <div className="sb-tip">{sbView === "track" ? "Make the clips one scene at a time. Your place and progress are saved." : sbView === "combined" ? "Every scene prompt in one block — one copy grabs them all, in order." : "Edit or rewrite any scene, or remove it with ✕; numbering and dub timecodes recompute."}</div>
            {repeatCount > 0 && !loading && (
              <div className="sb-warn">
                {repeatCount} scene{repeatCount > 1 ? "s repeat" : " repeats"} an earlier scene's line{sbView === "scenes" ? " (marked below)" : " — switch to Per scene to see which"}. Tap <b>Rebuild scenes</b> to write them again with one new moment each; your story and character sheet stay.
              </div>
            )}
            {(longCount > 0 || shortening) && !loading && (
              <div className="sb-warn">
                {shortening
                  ? <>Shortening line {Math.min(shortening.done + 1, shortening.total)} of {shortening.total}…</>
                  : <>{longCount} Hindi line{longCount > 1 ? "s are" : " is"} too long to say in a {clip}-second clip (aim for {maxWordsFor(clip)} words or fewer).</>}
                {!shortening && <button className="sb-warn-btn" onClick={shortenAll}>Shorten {longCount > 1 ? "them all" : "it"}</button>}
              </div>
            )}

            {sbView === "track" && !cloud.hosted && !cloud.pending && (
              <ClipMakerCard toolId={tool} clip={clip}
                listText={() => clipListText(board, cfg, characters, (genEk || ek).en)}
                onOpenCut={() => { setMode("cut"); window.scrollTo({ top: 0, behavior: "smooth" }); }} />
            )}
            {sbView === "track" && cloud.hosted && !cloud.video && (
              <p className="hint au-setup">To make every clip automatically, add a <b>GEMINI_API_KEY</b> to this site's environment settings (see the setup guide).</p>
            )}
            {sbView === "track" && cloud.hosted && cloud.video && projectId && (
              <AutoClips key={projectId} cloud={cloud} pid={projectId} board={board} clip={clip} toolId={tool}
                fileName={(n) => fileNameFor((genEk || ek).en, n)}
                promptFor={(i) => buildPrompt(board[i], i + 1, cfg, characters)}
                castFor={(i) => castOf(board[i], characters)}
                refs={refsMap} setSceneStatus={setSceneStatus}
                onMade={() => setMadeTick((t) => t + 1)}
                onOpenCut={() => { setMode("cut"); window.scrollTo({ top: 0, behavior: "smooth" }); }} />
            )}
            {sbView === "track" ? (
              <Tracker board={board} ekEn={(genEk || ek).en} pos={trackPos} setPos={setTrackPos}
                promptFor={(i) => buildPrompt(board[i], i + 1, cfg, characters)}
                negativeFor={(i) => negativeFor(board[i], cfg)}
                castFor={(i) => castOf(board[i], characters).map((n) => ({ name: n, file: refFileName({ name: n }) }))}
                tool={toolNow}
                setSceneStatus={setSceneStatus}
                renderTools={(i) => <SceneTools key={i} scene={board[i]} n={i + 1} clip={clip} onSave={(d) => saveScene(i, d)} onRewrite={(note) => rewriteScene(i, note)} />}
                onFinalCut={() => { setMode("cut"); window.scrollTo({ top: 0, behavior: "smooth" }); }} />
            ) : sbView === "combined" ? (
              <pre className="combined-pre">{allPrompts()}</pre>
            ) : (
            <div className="scenes">
              {board.map((s, i) => {
                const isD = s.type === "dialogue";
                return (
                  <div className="scene" key={i}>
                    <div className="scene-top">
                      <span className="scene-num">{String(i + 1).padStart(2, "0")}</span>
                      <span className="scene-name">{s.title}</span>
                      <span className={"scene-tag " + (isD ? "tag-d" : "tag-n")}>{isD ? "Dialogue" : "Narration"}</span>
                      {repeats[i] > 0 && <span className="scene-tag tag-r">Repeats {String(repeats[i]).padStart(2, "0")}</span>}
                      {s.status && <span className={"scene-tag " + (s.status === "done" ? "tag-ok" : "tag-r")}>{s.status === "done" ? "Made" : "Redo"}</span>}
                      <span className="scene-dur"><Film size={12} /> {clip}s</span>
                      <button className="scene-del" aria-label="Remove scene" onClick={() => removeScene(i)}><X size={14} /></button>
                    </div>
                    <div className="prompt">
                      <div className="prompt-lbl"><span>Video prompt · {toolNow.name}</span><CopyBtn small text={buildPrompt(s, i + 1, cfg, characters)} label="Copy this prompt" /></div>
                      <pre className="prompt-pre">{buildPrompt(s, i + 1, cfg, characters)}</pre>
                      {negativeFor(s, cfg) && (
                        <>
                          <div className="prompt-lbl"><span>Negative prompt</span><CopyBtn small text={negativeFor(s, cfg)} label="Copy this negative prompt" /></div>
                          <pre className="prompt-pre neg">{negativeFor(s, cfg)}</pre>
                        </>
                      )}
                    </div>
                    {s.english && <div className="en-ref"><span>EN</span> {s.english}</div>}
                    <SceneTools scene={s} n={i + 1} clip={clip} onSave={(d) => saveScene(i, d)} onRewrite={(note) => rewriteScene(i, note)} />
                  </div>
                );
              })}
            </div>
            )}

            {canContinue && (
              <button className="continue" onClick={continueBoard} disabled={loading}>
                {loading ? <Loader2 size={16} className="spin" /> : <PlayCircle size={16} />}
                {resumeFrom !== null ? `Resume from scene ${board.length + 1}` : `Add scenes ${board.length + 1}–${scenes}`}
              </button>
            )}
          </section>
        )}

        {board.length > 0 && (
          <section className="card">
            <div className="section-h"><Mic size={18} /><span>Dub script</span><span className="section-sub">timecoded · ElevenLabs + .srt</span></div>
            <div className="dub-switch">
              <Segmented ariaLabel="Dub language" value={dubKey} onChange={setDubLang} options={dubLangs.map((c) => ({ v: c, l: langNative(c) }))} />
              <CopyBtn small gold text={dubScript(board, clip, dubKey)} label="Copy dub script" />
              <button className="ghost-gold sm" onClick={() => downloadText(`${slug}-${dubKey}.srt`, srt(board, clip, dubKey))}><Download size={13} /> .srt</button>
            </div>
            <pre className={"dub-pre" + (dubKey !== "en" ? " deva" : "")}>{dubScript(board, clip, dubKey)}</pre>
          </section>
        )}

        {board.length > 0 && (
          <LanguagesCard board={board} story={story} storyTr={storyTr} langs={langs} clip={clip} ek={genEk || ek} busy={loading}
            ask={callClaude} onLangs={setLangs}
            onLines={(code, map) => setBoard((b) => b.map((x, i) => (map[i] ? { ...x, tr: { ...(x.tr || {}), [code]: map[i] } } : x)))}
            onStory={(code, text) => setStoryTr((t) => ({ ...t, [code]: text }))}
            dubText={(code) => dubScript(board, clip, code)}
            onSrt={(code) => downloadText(`${slug}-${code}.srt`, srt(board, clip, code))} />
        )}

        {board.length > 0 && (
          <section className="card">
            <div className="section-h"><Youtube size={18} /><span>Publish to YouTube</span></div>
            {!ytMeta && (
              <button className="ghost-gold" onClick={genYT} disabled={ytLoading}>
                {ytLoading ? <Loader2 size={15} className="spin" /> : <Sparkles size={15} />}
                Generate title, description &amp; hashtags
              </button>
            )}
            {ytMeta && (
              <div className="yt">
                <div className="yt-field">
                  <div className="yt-lbl"><span>Title</span><CopyBtn small gold text={ytMeta.title} label="Copy title" /></div>
                  <p className="yt-title">{ytMeta.title}</p>
                  {ytMeta.titleAlt && <p className="yt-alt">Alt: {ytMeta.titleAlt}</p>}
                </div>
                <div className="yt-field">
                  <div className="yt-lbl"><span>Description</span><CopyBtn small gold text={ytMeta.description} label="Copy description" /></div>
                  <p className="yt-desc">{ytMeta.description}</p>
                </div>
                {ytMeta.hashtags && (
                  <div className="yt-field">
                    <div className="yt-lbl"><span>Hashtags</span><CopyBtn small gold text={(ytMeta.hashtags || []).join(" ")} label="Copy hashtags" /></div>
                    <div className="taglist">{ytMeta.hashtags.map((h, i) => <span className="tagpill" key={i}>{h}</span>)}</div>
                  </div>
                )}
                {ytMeta.tags && (
                  <div className="yt-field">
                    <div className="yt-lbl"><span>Search tags</span><CopyBtn small gold text={(ytMeta.tags || []).join(", ")} label="Copy tags" /></div>
                    <div className="taglist">{ytMeta.tags.map((h, i) => <span className="tagpill dim" key={i}>{h}</span>)}</div>
                  </div>
                )}
                <button className="ghost-gold sm" onClick={genYT} disabled={ytLoading}><RefreshCw size={13} /> Regenerate</button>
              </div>
            )}
          </section>
        )}

        {board.length > 0 && (
          <button className="to-cut" onClick={() => { setMode("cut"); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
            <Film size={17} /> Clips ready? Go to the final cut — order, edit and export
          </button>
        )}
      </main>
      </div>

      <footer className="foot">
        <p className="foot-saved">✓ Every change is saved in your project (Project, at the top).</p>
        <p>Stories are AI retellings of traditional Puranic kathas for creative use — verify against scripture for ritual purposes.</p>
        <p className="foot-om">॥ ॐ नमो भगवते वासुदेवाय ॥</p>
      </footer>
    </div>
  );
}

/* ================================================================== */
/*  SVG motifs                                                         */
/* ================================================================== */
function LotusMark() {
  return (
    <svg viewBox="0 0 64 64" width="46" height="46" fill="none">
      <g stroke="var(--gold)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M32 14c3 6 3 12 0 20-3-8-3-14 0-20z" fill="rgba(230,174,55,0.14)" />
        <path d="M32 20c7 3 11 8 12 16-8-2-13-6-12-16z" fill="rgba(230,174,55,0.10)" />
        <path d="M32 20c-7 3-11 8-12 16 8-2 13-6 12-16z" fill="rgba(230,174,55,0.10)" />
        <path d="M20 36c9-1 17 1 24 0-4 6-9 9-12 9s-8-3-12-9z" fill="rgba(230,174,55,0.16)" />
        <path d="M14 40c3 8 10 13 18 13s15-5 18-13" opacity=".55" />
      </g>
      <circle cx="32" cy="30" r="2" fill="var(--saffron)" />
    </svg>
  );
}
function Divider() {
  return (
    <svg className="orn" viewBox="0 0 220 18" width="180" height="16" fill="none" aria-hidden="true">
      <g stroke="var(--gold-2)" strokeWidth="1.2" strokeLinecap="round">
        <line x1="10" y1="9" x2="92" y2="9" /><line x1="128" y1="9" x2="210" y2="9" />
        <circle cx="18" cy="9" r="1.4" fill="var(--gold-2)" /><circle cx="202" cy="9" r="1.4" fill="var(--gold-2)" />
      </g>
      <path d="M110 2c4 3 4 11 0 14-4-3-4-11 0-14z" fill="rgba(230,174,55,0.22)" stroke="var(--gold)" strokeWidth="1.1" />
      <path d="M100 9c4-2 6-2 10 0-4 2-6 2-10 0z" fill="var(--gold)" opacity=".7" />
      <path d="M120 9c-4-2-6-2-10 0 4 2 6 2 10 0z" fill="var(--gold)" opacity=".7" />
    </svg>
  );
}

/* ================================================================== */
/*  Styles                                                             */
/* ================================================================== */
const CSS = `
.eks-app{
  --night-0:#150D28; --night-1:#1E1436; --night-2:#2A1D48;
  --panel:rgba(40,27,68,.72); --panel-brd:rgba(230,174,55,.22);
  --parch:#FBF4E4; --parch-2:#F4E9CF; --parch-edge:#E3D2A6;
  --ink:#39291A; --ink-2:#71603F;
  --gold:#E6AE37; --gold-2:#C98A1B; --gold-soft:#F1D08A;
  --saffron:#DB5B22; --verm:#C6402C; --plum:#8A5CC0; --plum-soft:#C7AEE8;
  --f-display:'Marcellus', Georgia, 'Times New Roman', serif;
  --f-body:'Mukta', system-ui, -apple-system, 'Segoe UI', sans-serif;
  --f-hi:'Tiro Devanagari Hindi','Noto Sans Devanagari','Noto Sans Bengali','Noto Sans Gujarati','Noto Sans Gurmukhi','Noto Sans Tamil','Noto Sans Telugu','Noto Sans Kannada','Noto Sans Malayalam','Noto Sans Oriya','Mukta', system-ui, serif;
  position:relative; min-height:100dvh; box-sizing:border-box;
  font-family:var(--f-body); color:#EFE6D2; line-height:1.6;
  background:
    radial-gradient(1100px 520px at 50% -8%, rgba(230,174,55,.16), transparent 60%),
    radial-gradient(800px 600px at 88% 8%, rgba(138,92,192,.20), transparent 55%),
    linear-gradient(180deg, var(--night-1), var(--night-0) 60%, #110A20);
  padding:26px 18px 40px; overflow-x:hidden;
}
.eks-app *{box-sizing:border-box;}
.eks-app button{font-family:inherit; cursor:pointer;}
.eks-app input, .eks-app textarea{font-family:inherit;}
.glow{position:absolute; top:-140px; left:50%; transform:translateX(-50%); width:520px; height:280px; pointer-events:none;
  background:radial-gradient(closest-side, rgba(230,174,55,.30), transparent 70%); filter:blur(18px); animation:flick 5s ease-in-out infinite;}
@keyframes flick{0%,100%{opacity:.75;} 50%{opacity:1;}}

.masthead{max-width:820px; margin:0 auto 22px; text-align:center; position:relative;}
.modes{max-width:820px; margin:0 auto 18px; display:grid; grid-template-columns:auto 1fr 1fr; gap:6px; background:rgba(21,13,40,.55); padding:5px; border-radius:14px; border:1px solid rgba(230,174,55,.16); position:relative;}
.mode{min-height:48px; border:none; background:transparent; color:#CFC2A6; border-radius:10px; font-size:14.5px; font-weight:500; display:flex; align-items:center; justify-content:center; gap:9px; padding:6px 8px; transition:background .2s, color .2s;}
.mode:hover{color:#F1E7CE;}
.mode b{font-family:var(--f-display); font-weight:400; font-size:12.5px; width:23px; height:23px; border-radius:50%; display:inline-flex; align-items:center; justify-content:center; border:1px solid currentColor; flex:none;}
.mode.on{background:linear-gradient(180deg,#E6AE37,#C98A1B); color:#2A1B08; font-weight:600; box-shadow:0 6px 18px -8px rgba(230,174,55,.7);}
.mode-plan{padding:6px 16px; gap:7px;}
.to-cut{width:100%; min-height:52px; border:1px solid rgba(230,174,55,.45); background:rgba(230,174,55,.1); color:var(--gold-soft); border-radius:14px; display:flex; align-items:center; justify-content:center; gap:9px; font-size:15px; font-weight:600; padding:8px 14px; transition:background .18s;}
.to-cut:hover{background:rgba(230,174,55,.18);}
.mark{display:flex; justify-content:center; margin-bottom:6px;}
.title{font-family:var(--f-display); font-size:clamp(30px,7vw,46px); letter-spacing:.5px; margin:0;
  background:linear-gradient(180deg,#FBE8B8,#E6AE37 55%,#C98A1B); -webkit-background-clip:text; background-clip:text; color:transparent;}
.title-hi{font-family:var(--f-hi); font-size:clamp(17px,4.4vw,23px); color:var(--gold-soft); margin-top:2px;}
.tagline{color:#C9BDA2; font-size:13px; margin:10px auto 0; max-width:560px;}

.console{max-width:820px; margin:0 auto; background:var(--panel); backdrop-filter:blur(8px); border:1px solid var(--panel-brd);
  border-radius:18px; padding:18px 16px 16px; box-shadow:0 20px 50px -28px rgba(0,0,0,.8), inset 0 1px 0 rgba(255,255,255,.05);}
.field{display:flex; flex-direction:column; gap:7px; margin-bottom:14px;}
.grid2{display:grid; grid-template-columns:1fr 1fr; gap:14px;}
.lbl{font-family:var(--f-display); font-size:12.5px; letter-spacing:1.4px; text-transform:uppercase; color:var(--gold);}
.hint{font-size:11.5px; color:#A99B7E;}
.runtime{color:var(--plum-soft);}

/* picker */
.picker{position:relative;}
.picker-btn{width:100%; display:flex; align-items:center; justify-content:space-between; gap:10px; background:rgba(21,13,40,.6);
  border:1px solid var(--panel-brd); color:#F1E7CE; border-radius:12px; padding:11px 13px; min-height:52px; text-align:left; transition:border-color .2s;}
.picker-btn:hover{border-color:rgba(230,174,55,.5);}
.picker-cur{display:flex; flex-direction:column; gap:1px; min-width:0;}
.picker-hi{font-family:var(--f-hi); font-size:18px; color:var(--gold-soft); line-height:1.2;}
.picker-sub{font-size:11.5px; color:#A99B7E; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;}
.picker-chev{color:var(--gold); transition:transform .25s; flex:none;}
.picker-chev.up{transform:rotate(180deg);}
.picker-pop{position:absolute; z-index:40; top:calc(100% + 6px); left:0; right:0; background:#231738; border:1px solid var(--panel-brd);
  border-radius:14px; overflow:hidden; box-shadow:0 24px 50px -20px rgba(0,0,0,.85);}
.picker-search{display:flex; align-items:center; gap:8px; padding:10px 12px; border-bottom:1px solid rgba(230,174,55,.14); color:var(--gold);}
.picker-search input{flex:1; background:transparent; border:none; outline:none; color:#F1E7CE; font-size:14px;}
.picker-search input::placeholder{color:#8F815F;}
.picker-clear{background:none; border:none; color:#9C8E70; display:flex;}
.picker-list{max-height:290px; overflow-y:auto;}
.picker-item{width:100%; display:flex; flex-direction:column; gap:2px; text-align:left; background:none; border:none; padding:10px 13px; border-bottom:1px solid rgba(255,255,255,.04); transition:background .15s;}
.picker-item:hover{background:rgba(230,174,55,.10);}
.picker-item.is-sel{background:rgba(230,174,55,.16);}
.pi-hi{font-family:var(--f-hi); font-size:16.5px; color:#F3E9D0;}
.pi-meta{font-size:11.5px; color:#A99B7E;}
.picker-empty{padding:16px; text-align:center; color:#A99B7E; font-size:13px;}
.picker-count{padding:8px 12px 5px; font-size:10.5px; letter-spacing:.6px; text-transform:uppercase; color:var(--gold-2); border-bottom:1px solid rgba(230,174,55,.1);}
.picker-note{padding:8px 12px 10px; font-size:10.5px; color:#8F815F; line-height:1.45; border-top:1px solid rgba(230,174,55,.1);}
.picker-gh{position:sticky; top:0; background:#1D1233; padding:7px 12px 5px; font-size:10px; letter-spacing:1.4px; text-transform:uppercase; color:var(--gold-soft); font-weight:700; border-bottom:1px solid rgba(230,174,55,.1); z-index:1;}
.picker-gh.adhik{color:var(--plum-soft);}
.picker-item{flex-direction:row; align-items:center; gap:11px;}
.pi-date{flex:none; width:46px; display:flex; flex-direction:column; align-items:center; justify-content:center; background:rgba(230,174,55,.1); border:1px solid rgba(230,174,55,.22); border-radius:9px; padding:5px 0; line-height:1.02;}
.pi-date b{font-size:16px; color:var(--gold-soft); font-family:var(--f-display); font-weight:400;}
.pi-date span{font-size:9px; text-transform:uppercase; letter-spacing:.6px; color:#A99B7E;}
.pi-main{display:flex; flex-direction:column; gap:2px; min-width:0; text-align:left;}
.pi-hi{display:flex; align-items:center; gap:8px; flex-wrap:wrap;}
.pi-next{font-family:var(--f-body); font-size:8.5px; font-weight:700; letter-spacing:.8px; color:#10331E; background:linear-gradient(180deg,#7FE3A4,#3FA35B); padding:2px 6px; border-radius:20px;}
.picker-item.is-past{opacity:.5;}
.picker-item.is-past .pi-date{background:rgba(255,255,255,.04); border-color:rgba(255,255,255,.08);}

/* segmented + stepper + presets */
.seg{display:flex; gap:6px; background:rgba(21,13,40,.55); padding:4px; border-radius:12px; border:1px solid rgba(230,174,55,.14);}
.seg-btn{flex:1; min-height:40px; border:none; background:transparent; color:#CFC2A6; font-size:14px; font-weight:500; border-radius:9px; transition:all .2s; padding:6px 4px;}
.seg-btn:hover{color:#F1E7CE;}
.seg-btn.is-on{background:linear-gradient(180deg,#E6AE37,#C98A1B); color:#2A1B08; font-weight:600; box-shadow:0 4px 14px -6px rgba(230,174,55,.7);}
.presets{display:flex; gap:7px;}
.chip{flex:1; min-height:38px; border:1px solid rgba(230,174,55,.22); background:rgba(21,13,40,.5); color:#CFC2A6; border-radius:10px; font-size:13px; transition:all .18s;}
.chip:hover{border-color:rgba(230,174,55,.5); color:#F1E7CE;}
.chip.on{background:rgba(230,174,55,.16); border-color:var(--gold); color:var(--gold-soft); font-weight:600;}
.scene-row{display:flex; align-items:center; gap:12px; flex-wrap:wrap;}
.stepper{display:flex; align-items:center; gap:2px; background:rgba(21,13,40,.55); border:1px solid rgba(230,174,55,.14); border-radius:12px; padding:3px;}
.stepper button{width:40px; height:40px; border:none; background:transparent; color:var(--gold); font-size:22px; line-height:1; border-radius:9px; transition:background .15s;}
.stepper button:hover:not(:disabled){background:rgba(230,174,55,.15);}
.stepper button:disabled{opacity:.35; cursor:not-allowed;}
.stepper-val{min-width:30px; text-align:center; font-size:16px; font-weight:600; color:#F3E9D0;}

/* collapsible reference */
.collapse{border:1px solid rgba(230,174,55,.18); border-radius:12px; margin-bottom:14px; overflow:hidden; background:rgba(21,13,40,.35);}
.collapse-h{width:100%; display:flex; align-items:center; justify-content:space-between; gap:10px; background:transparent; border:none; color:var(--gold-soft); padding:12px 14px; font-size:13.5px; font-weight:500;}
.collapse-t{display:flex; align-items:center; gap:8px;}
.collapse-b{padding:4px 14px 16px; border-top:1px solid rgba(230,174,55,.12);}
.cfg-note{font-size:12px; color:#A99B7E; margin:8px 0 12px;}
.cfg-grid{display:grid; grid-template-columns:1fr 1fr; gap:12px;}
.cfg-field{display:flex; flex-direction:column; gap:5px; margin-bottom:12px;}
.cfg-field label{font-size:11px; letter-spacing:1px; text-transform:uppercase; color:var(--gold-2); font-weight:600;}
.cfg-field input, .cfg-field textarea{background:rgba(15,9,28,.6); border:1px solid rgba(230,174,55,.2); border-radius:9px; color:#EDE2C8; font-size:13px; padding:9px 11px; outline:none; resize:vertical; line-height:1.5;}
.cfg-field input:focus, .cfg-field textarea:focus{border-color:var(--gold);}
.cfg-hint{font-size:11px; color:#9C8E70;}
.cfg-reset{display:inline-flex; align-items:center; gap:6px; background:rgba(230,174,55,.12); border:1px solid rgba(230,174,55,.25); color:var(--gold-soft); font-size:12px; padding:7px 12px; border-radius:9px;}

/* generate */
.generate{width:100%; margin-top:4px; min-height:54px; border:none; border-radius:14px; display:flex; align-items:center; justify-content:center; gap:10px;
  font-size:16px; font-weight:600; color:#2A1B08; position:relative; overflow:hidden;
  background:linear-gradient(180deg,#F3D07E,#E6AE37 45%,#C98A1B); box-shadow:0 14px 34px -14px rgba(230,174,55,.75);}
.generate::after{content:""; position:absolute; inset:0; background:linear-gradient(110deg,transparent 30%,rgba(255,255,255,.45) 50%,transparent 70%); transform:translateX(-120%); animation:sweep 3.4s ease-in-out infinite;}
@keyframes sweep{0%,55%{transform:translateX(-120%);} 80%,100%{transform:translateX(120%);}}
.generate:disabled{filter:saturate(.7) brightness(.92); cursor:wait;}
.generate:disabled::after{animation:none;}
.spin{animation:rot 1s linear infinite;}
@keyframes rot{to{transform:rotate(360deg);}}
.status{margin-top:11px; text-align:center; font-size:13px; color:var(--gold-soft); font-family:var(--f-hi);}
.err{margin-top:11px; background:rgba(198,64,44,.14); border:1px solid rgba(198,64,44,.4); color:#F0C4B8; padding:10px 12px; border-radius:11px; font-size:13px; display:flex; align-items:center; gap:8px; flex-wrap:wrap;}
.retry{display:inline-flex; align-items:center; gap:5px; background:rgba(198,64,44,.25); border:none; color:#F6DAD1; padding:5px 10px; border-radius:8px; font-size:12.5px;}

/* output */
.output{max-width:820px; margin:22px auto 0; display:flex; flex-direction:column; gap:20px;}
.empty{text-align:center; padding:40px 22px; border:1px dashed rgba(230,174,55,.28); border-radius:18px; color:#B7A986;}
.empty svg{color:var(--gold); opacity:.85;}
.empty-title{font-family:var(--f-display); font-size:19px; color:#EBDCBB; margin:12px 0 6px;}
.empty-body{font-size:13.5px; max-width:500px; margin:0 auto; line-height:1.65;}

/* folio */
.folio{background:linear-gradient(180deg,var(--parch),var(--parch-2)); color:var(--ink); border:1px solid var(--parch-edge); border-radius:16px; padding:26px 24px 20px; position:relative; box-shadow:0 24px 60px -30px rgba(0,0,0,.7), inset 0 0 0 1px rgba(255,255,255,.4); animation:rise .5s ease both;}
@keyframes rise{from{opacity:0; transform:translateY(12px);} to{opacity:1; transform:none;}}
.folio::before, .folio::after{content:""; position:absolute; width:20px; height:20px; border:2px solid rgba(201,138,27,.5); border-radius:3px;}
.folio::before{top:9px; left:9px; border-right:none; border-bottom:none;}
.folio::after{bottom:9px; right:9px; border-left:none; border-top:none;}
.folio-head{text-align:center; margin-bottom:14px;}
.orn{display:block; margin:0 auto 8px;}
.folio-hi{font-family:var(--f-hi); font-size:clamp(23px,6vw,32px); color:#7A3C10; margin:0; line-height:1.2;}
.folio-en{font-family:var(--f-display); font-size:15px; letter-spacing:2px; text-transform:uppercase; color:var(--gold-2); margin-top:3px;}
.folio-meta{font-size:12px; color:var(--ink-2); margin-top:5px;}
.tabs{display:flex; gap:8px; justify-content:center; margin:6px 0 16px;}
.tab{border:1px solid var(--parch-edge); background:rgba(255,255,255,.4); color:var(--ink-2); padding:7px 20px; border-radius:20px; font-size:14px; min-height:38px; transition:all .18s;}
.tab.on{background:#7A3C10; color:#FBF4E4; border-color:#7A3C10; font-weight:500;}
.tab:not(.on):hover{background:rgba(122,60,16,.1);}
.folio-body{font-size:16px; line-height:1.85;}
.folio-body.deva{font-family:var(--f-hi); font-size:17.5px; line-height:2;}
.folio-body p{margin:0 0 14px;}
.folio-body p:first-of-type::first-letter{font-family:var(--f-display); font-size:3.1em; line-height:.78; float:left; padding:6px 10px 0 0; color:#B5471A;}
.folio-body.deva p:first-of-type::first-letter{font-family:var(--f-hi); font-size:2.2em; padding-top:2px;}
.folio-tools{display:flex; gap:10px; flex-wrap:wrap; margin-top:16px; padding-top:14px; border-top:1px solid rgba(201,138,27,.28);}

/* generic dark card + section header */
.card{background:var(--panel); border:1px solid var(--panel-brd); border-radius:16px; padding:16px 16px 18px; box-shadow:0 18px 44px -30px rgba(0,0,0,.8); animation:rise .5s ease both;}
.section-h{display:flex; align-items:center; gap:9px; font-family:var(--f-display); font-size:19px; color:var(--gold-soft); margin-bottom:4px; flex-wrap:wrap;}
.section-h svg{color:var(--gold);}
.section-sub{font-family:var(--f-body); font-size:11px; letter-spacing:.4px; text-transform:uppercase; color:#9C8E70; margin-left:2px;}

/* cast */
.cast-tools{display:flex; justify-content:flex-end; margin:2px 0 10px;}
.cast-list{display:flex; flex-direction:column; gap:9px;}
.cast-row{background:rgba(15,9,28,.4); border:1px solid rgba(230,174,55,.14); border-left:3px solid var(--plum); border-radius:10px; padding:10px 12px;}
.cast-name{font-weight:700; font-size:13.5px; letter-spacing:.6px; color:var(--gold-soft);}
.cast-desc{font-size:13px; color:#D9CDAF; margin-top:3px; line-height:1.55;}
.cast-voice{display:inline-flex; align-items:center; gap:5px; font-size:11.5px; color:var(--plum-soft); margin-top:6px; background:rgba(138,92,192,.15); border:1px solid rgba(138,92,192,.3); padding:2px 8px; border-radius:20px;}
.cast-pics{display:flex; align-items:center; flex-wrap:wrap; gap:6px 8px; margin-top:8px; padding-top:8px; border-top:1px dashed rgba(230,174,55,.16);}
.cast-pics-l{display:inline-flex; align-items:center; gap:5px; font-size:11.5px; color:#BFB297;}
.cast-file{font-family:ui-monospace,'SF Mono',Menlo,monospace; font-size:11.5px; color:var(--gold-soft); background:rgba(230,174,55,.1); padding:1px 6px; border-radius:5px; margin-left:auto;}
.cast-ref{display:flex; align-items:flex-start; justify-content:space-between; gap:10px; margin-top:10px; font-size:12.5px; color:#CFC2A6; line-height:1.55; background:rgba(138,92,192,.1); border:1px solid rgba(138,92,192,.3); border-radius:10px; padding:9px 11px;}
.cast-ref b{color:#E5D4FA;}
.cast-ref .copybtn{flex:none; white-space:nowrap;}
.yt-note{max-width:820px; margin:0 auto 14px; display:flex; align-items:center; justify-content:space-between; gap:10px;}
.au-setup{margin:0 0 10px;}

/* storyboard */
.storyboard{animation:rise .5s ease both;}
.sb-head{display:flex; align-items:baseline; justify-content:space-between; gap:10px; flex-wrap:wrap;}
.sb-title{display:flex; align-items:center; gap:9px; font-family:var(--f-display); font-size:22px; color:var(--gold-soft);}
.sb-title svg{color:var(--gold);}
.sb-meta{font-size:12.5px; color:var(--plum-soft);}
.sb-tools{display:flex; align-items:center; gap:12px; flex-wrap:wrap; margin:10px 0 10px;}
.sb-tip{font-size:11.5px; color:#A99B7E; margin-bottom:14px;}
.scenes{display:flex; flex-direction:column; gap:14px;}
.scene{background:var(--panel); border:1px solid var(--panel-brd); border-left:3px solid var(--gold); border-radius:14px; padding:14px 15px; box-shadow:0 14px 34px -26px rgba(0,0,0,.8);}
.scene-top{display:flex; align-items:center; gap:10px; margin-bottom:12px;}
.scene-num{font-family:var(--f-display); font-size:22px; color:var(--gold); letter-spacing:1px; line-height:1;}
.scene-name{flex:1; font-size:15px; font-weight:600; color:#F3E9D0;}
.scene-tag{font-size:10.5px; letter-spacing:.5px; text-transform:uppercase; padding:3px 8px; border-radius:20px; flex:none; font-weight:600;}
.tag-d{color:var(--plum-soft); background:rgba(138,92,192,.18); border:1px solid rgba(138,92,192,.35);}
.tag-n{color:var(--gold-2); background:rgba(230,174,55,.12); border:1px solid rgba(230,174,55,.28);}
.tag-ok{color:#CFEFD8; background:rgba(63,163,91,.18); border:1px solid rgba(127,227,164,.4);}
.plan-check{display:flex; align-items:center; gap:9px; font-size:13px; color:#D9CDAF; margin:2px 0 12px; cursor:pointer; line-height:1.4;}
.plan-check input{accent-color:var(--gold); width:17px; height:17px; flex:none;}
.gen-hint{display:block; text-align:center; margin-top:8px;}
.sb-warn-btn{margin-left:8px; display:inline-flex; align-items:center; min-height:30px; padding:4px 10px; border-radius:8px; border:1px solid rgba(219,91,34,.55); background:rgba(219,91,34,.2); color:#FFE3D0; font-size:12.5px;}
.tag-r{color:#F6D2BC; background:rgba(219,91,34,.16); border:1px solid rgba(219,91,34,.45);}
.sb-warn{background:rgba(219,91,34,.12); border:1px solid rgba(219,91,34,.4); color:#F6D2BC; border-radius:11px; padding:9px 12px; font-size:12.5px; line-height:1.55; margin:0 0 14px;}
.sb-warn b{color:#FFE3D0;}
.scene-dur{display:inline-flex; align-items:center; gap:4px; font-size:11px; color:#B7A986; flex:none;}
.scene-del{background:rgba(198,64,44,.12); border:1px solid rgba(198,64,44,.3); color:#E7A99B; width:30px; height:30px; border-radius:8px; display:flex; align-items:center; justify-content:center; flex:none; transition:background .15s;}
.scene-del:hover{background:rgba(198,64,44,.28);}
.prompt{background:rgba(12,7,22,.55); border:1px solid rgba(230,174,55,.16); border-radius:10px; padding:10px 12px;}
.prompt-lbl{display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:6px;}
.prompt-lbl span{font-size:10.5px; letter-spacing:1.6px; text-transform:uppercase; color:var(--gold-2); font-weight:600;}
.prompt-pre{margin:0; font-size:12px; line-height:1.62; color:#D9CDAF; font-family:ui-monospace,'SF Mono',Menlo,monospace; white-space:pre-wrap; word-break:break-word;}
.prompt-pre.neg{color:#F0C4B8;}
.en-ref{margin-top:9px; font-size:12.5px; color:#A99B7E; line-height:1.5;}
.en-ref span{display:inline-block; font-size:9.5px; font-weight:700; letter-spacing:1px; color:var(--gold-2); background:rgba(230,174,55,.12); padding:1px 6px; border-radius:5px; margin-right:6px; vertical-align:middle;}
.combined-pre{margin:0; background:rgba(12,7,22,.6); border:1px solid rgba(230,174,55,.18); border-radius:12px; padding:13px 14px; font-size:12px; line-height:1.6; color:#DED2B4; font-family:ui-monospace,'SF Mono',Menlo,monospace; white-space:pre-wrap; word-break:break-word; max-height:560px; overflow-y:auto;}
.continue{width:100%; margin-top:14px; min-height:46px; border:1px dashed rgba(230,174,55,.4); background:rgba(230,174,55,.08); color:var(--gold-soft); border-radius:12px; display:flex; align-items:center; justify-content:center; gap:8px; font-size:14px; font-weight:500; transition:background .18s;}
.continue:hover:not(:disabled){background:rgba(230,174,55,.16);}
.continue:disabled{opacity:.7; cursor:wait;}

/* dub */
.dub-switch{display:flex; align-items:center; gap:10px; margin:8px 0 12px;}
.dub-switch .seg{flex:1;}
.dub-pre{margin:0; background:rgba(12,7,22,.55); border:1px solid rgba(230,174,55,.16); border-radius:10px; padding:12px 13px; font-size:12.5px; line-height:1.7; color:#E3D8BC; font-family:ui-monospace,'SF Mono',Menlo,monospace; white-space:pre-wrap; word-break:break-word; max-height:340px; overflow-y:auto;}
.dub-pre.deva{font-family:var(--f-hi); font-size:14px;}

/* youtube */
.ghost-gold{display:inline-flex; align-items:center; gap:8px; background:rgba(230,174,55,.12); border:1px solid rgba(230,174,55,.35); color:var(--gold-soft); font-size:14px; font-weight:500; padding:11px 16px; border-radius:11px; min-height:46px; transition:background .18s;}
.ghost-gold:hover:not(:disabled){background:rgba(230,174,55,.2);}
.ghost-gold:disabled{opacity:.7; cursor:wait;}
.ghost-gold.sm{font-size:12.5px; padding:7px 12px; min-height:auto; margin-top:4px;}
.yt{display:flex; flex-direction:column; gap:14px; margin-top:4px;}
.yt-field{background:rgba(15,9,28,.4); border:1px solid rgba(230,174,55,.14); border-radius:11px; padding:11px 13px;}
.yt-lbl{display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:7px;}
.yt-lbl span{font-size:10.5px; letter-spacing:1.4px; text-transform:uppercase; color:var(--gold-2); font-weight:600;}
.yt-title{font-family:var(--f-hi); font-size:17px; color:#F3E9D0; margin:0; line-height:1.4;}
.yt-alt{font-size:12.5px; color:#A99B7E; margin:6px 0 0;}
.yt-desc{font-family:var(--f-hi); font-size:14.5px; color:#E3D8BC; margin:0; line-height:1.7; white-space:pre-wrap;}
.taglist{display:flex; flex-wrap:wrap; gap:6px;}
.tagpill{font-size:12px; color:var(--gold-soft); background:rgba(230,174,55,.12); border:1px solid rgba(230,174,55,.25); padding:3px 9px; border-radius:16px;}
.tagpill.dim{color:#C0B392; background:rgba(255,255,255,.05); border-color:rgba(255,255,255,.1);}

/* buttons */
.copybtn{display:inline-flex; align-items:center; gap:6px; background:#7A3C10; color:#FBF4E4; border:none; padding:8px 14px; border-radius:9px; font-size:13px; font-weight:500; min-height:38px; transition:filter .15s;}
.copybtn:hover{filter:brightness(1.12);}
.copybtn--gold{background:linear-gradient(180deg,#E6AE37,#C98A1B); color:#2A1B08;}
.copybtn--sm{padding:5px 7px; min-height:30px; min-width:30px; justify-content:center;}
.copybtn--sm:not(.copybtn--gold){background:rgba(255,255,255,.06); color:#CFC2A6;}
.copybtn--sm:not(.copybtn--gold):hover{background:rgba(255,255,255,.14);}
.ghost{display:inline-flex; align-items:center; gap:6px; background:transparent; color:#7A3C10; border:1px solid rgba(122,60,16,.4); padding:8px 14px; border-radius:9px; font-size:13px; font-weight:500; min-height:38px; transition:background .15s;}
.ghost:hover{background:rgba(122,60,16,.1);}

/* footer */
.foot{max-width:640px; margin:36px auto 0; text-align:center; color:#8C7F63; font-size:11.5px; line-height:1.6;}
.foot-om{font-family:var(--f-hi); color:var(--gold-2); font-size:15px; margin-top:10px; opacity:.85;}
.foot-saved{color:#8FCFA0;}
.foot-clear{background:none; border:none; color:var(--saffron); text-decoration:underline; font-size:11.5px; padding:0 2px; cursor:pointer;}

.eks-app button:focus-visible, .eks-app input:focus-visible, .eks-app textarea:focus-visible{outline:2px solid var(--gold); outline-offset:2px; border-radius:8px;}
@media (max-width:600px){
  .grid2{grid-template-columns:1fr;}
  .cfg-grid{grid-template-columns:1fr;}
  .eks-app{padding:20px 12px 34px;}
  .folio{padding:22px 16px 18px;}
  .modes{grid-template-columns:1fr 1fr;}
  .mode-plan{grid-column:1 / -1; min-height:40px;}
  .cast-ref{flex-direction:column;}
  .cast-file{margin-left:0;}
}
@media (prefers-reduced-motion: reduce){
  .glow, .generate::after, .spin, .folio, .storyboard, .card{animation:none !important;}
}
`;
