/*
 * Video tool profiles: each scene's prompt written the way a tool reads it,
 * within that tool's clip lengths and prompt limits — plus the character
 * reference picture prompts used to keep faces the same from clip to clip.
 *
 * Omni Flash keeps the studio's original prompt format, unchanged.
 */

export const TOOLS = {
  omni: {
    id: "omni", name: "Omni Flash", clips: [10, 15, 20], voice: true, negative: "inline", max: 0,
    about: "Your current format: style, camera, voice and the Hindi line in one prompt.",
    refTip: "If your video tool can start a clip from a picture, add the picture of the main character in the scene.",
  },
  veo: {
    id: "veo", name: "Veo", clips: [8], voice: true, negative: "inline", max: 3000,
    about: "Google Flow or the Gemini app. Speaks the Hindi line itself; clips are 8 seconds.",
    refTip: "In Google Flow, choose “Ingredients to video” and add the pictures of the characters in this scene.",
  },
  kling: {
    id: "kling", name: "Kling", clips: [5, 10], voice: false, negative: "field", max: 2500,
    about: "Makes the picture without the Hindi voice: add each line in Final Cut (open the clip → Voice) or record the dub script as one voiceover.",
    refTip: "In Kling, use “Elements” and add the pictures of the characters in this scene.",
  },
  hailuo: {
    id: "hailuo", name: "Hailuo", clips: [6, 10], voice: false, negative: "none", max: 2000,
    about: "Camera moves go in [brackets]. Makes the picture without the Hindi voice: add each line in Final Cut.",
    refTip: "In Hailuo, use “Subject reference” with the picture of the main character in this scene.",
  },
};
export const TOOL_LIST = Object.values(TOOLS);
export const toolOf = (id) => TOOLS[id] || TOOLS.omni;

/** The tool's clip length closest to `clip`. */
export function nearestClip(tool, clip) {
  return tool.clips.reduce((best, c) => (Math.abs(c - clip) < Math.abs(best - clip) ? c : best), tool.clips[0]);
}

/* ---- helpers ----------------------------------------------------------- */
function lookupVoice(sheet, speaker) {
  if (!sheet || !speaker) return "";
  const key = speaker.replace(/\s*\(V\.O\.\)\s*/i, "").trim().toUpperCase();
  const hit = sheet.find((c) => c.name && c.name.toUpperCase() === key);
  return hit ? hit.voice : "";
}
const trimEnd = (t) => (t || "").trim().replace(/[.;,\s]+$/, "");
const sentence = (t) => { const x = trimEnd(t); return x ? x[0].toUpperCase() + x.slice(1) + "." : ""; };

/** Negatives as plain things to avoid ("no flicker, no text" -> "flicker, text"). */
function negItems(cfg, s) {
  const items = (cfg.neg || "").split(",").map((x) => x.trim().replace(/^no\s+/i, "").replace(/\.$/, "")).filter(Boolean);
  if (s.type === "dialogue") items.push("voice swapping", "wrong speaker");
  else items.push("worshipped idols or statues");
  if (s.sensitive) items.push("cruelty", "violence");
  return [...new Set(items)];
}

/** The first few phrases of the style line, for tools with short prompt limits. */
function styleShort(style, n) {
  return (style || "").split(",").map((x) => x.trim()).filter(Boolean).slice(0, n).join(", ");
}

function fitTo(text, max, shorter) {
  if (!max || text.length <= max) return text;
  if (shorter) { const t = shorter(); if (t.length <= max) return t; text = t; }
  const cut = text.slice(0, max - 1);
  return cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 40)).trim() + "…";
}

/* ---- Hailuo camera commands ---------------------------------------------- */
const HAILUO_MOVES = [
  [/\b(push(es|ing)?\s+in|dolly\s+in|slow\s+push|moves?\s+(closer|in))\b/, "Push in"],
  [/\b(pull(s|ing)?\s+(out|back)|dolly\s+out|moves?\s+back)\b/, "Pull out"],
  [/\bpan(s|ning)?\s+left\b/, "Pan left"],
  [/\bpan(s|ning)?\s+right\b/, "Pan right"],
  [/\btilt(s|ing)?\s+up\b/, "Tilt up"],
  [/\btilt(s|ing)?\s+down\b/, "Tilt down"],
  [/\btruck(s|ing)?\s+left\b/, "Truck left"],
  [/\btruck(s|ing)?\s+right\b/, "Truck right"],
  [/\b(crane|pedestal|boom)(s|ing)?\s+up\b|\brises?\b|\brising\b/, "Pedestal up"],
  [/\b(crane|pedestal|boom)(s|ing)?\s+down\b|\bdescend(s|ing)?\b/, "Pedestal down"],
  [/\bzoom(s|ing)?\s+in\b/, "Zoom in"],
  [/\bzoom(s|ing)?\s+out\b/, "Zoom out"],
  [/\b(track(s|ing)?|follow(s|ing)?)\b/, "Tracking shot"],
  [/\b(static|locked[\s-]off|still\s+camera|hold(s|ing)?\s+(on|steady))\b/, "Static shot"],
];
export function hailuoMoves(camera) {
  const c = (camera || "").toLowerCase();
  const out = [];
  for (const [re, cmd] of HAILUO_MOVES) if (re.test(c) && !out.includes(cmd)) out.push(cmd);
  return out.slice(0, 3);
}

/* ---- the prompt for one scene --------------------------------------------- */
/**
 * cfg: { clip, engine, style, neg, narratorVoice, tool }
 * Omni Flash: the studio's original format. Others: written for that tool.
 */
export function buildPrompt(s, pos, cfg, sheet) {
  const tool = toolOf(cfg.tool);
  const isD = s.type === "dialogue";
  let style = (cfg.style || "").trim().replace(/;$/, "");
  // tools that make silent clips: drop sound wishes and studio-only notes from the style line
  if (!tool.voice) style = style.split(",").map((x) => x.trim()).filter((x) => x && !/audio|sound|character sheet/i.test(x)).join(", ");

  if (tool.id === "veo") {
    const v = isD ? lookupVoice(sheet, s.speaker) || "a distinct adult voice" : "";
    const L = [];
    L.push(sentence(style));
    L.push([sentence(s.scene), sentence(s.camera)].filter(Boolean).join(" "));
    if (isD && s.emotion) L.push(sentence(s.emotion));
    if (isD) {
      L.push(`${s.speaker} (${trimEnd(v)}) says in Hindi to ${s.listener || "the others"}: "${s.hindi}"`);
      L.push(`Only ${s.speaker} speaks and moves their lips; everyone else stays silent.`);
    } else {
      L.push(`Voice-over in Hindi, ${trimEnd(cfg.narratorVoice)}; no one on screen speaks: "${s.hindi}"`);
    }
    if (s.audio) L.push(`Sound: ${trimEnd(s.audio)}.`);
    L.push("No subtitles, no captions, no on-screen text.");
    L.push(`Avoid: ${negItems(cfg, s).join(", ")}.`);
    const text = L.filter(Boolean).join("\n");
    return fitTo(text, tool.max, () => [sentence(styleShort(style, 4)), ...L.slice(1)].filter(Boolean).join("\n"));
  }

  if (tool.id === "kling") {
    const parts = [sentence(s.scene), sentence(s.camera)];
    if (isD) parts.push(`${s.speaker} speaks to ${s.listener || "the others"}, mouth moving naturally${s.emotion ? ", " + trimEnd(s.emotion) : ""}.`);
    parts.push(sentence(style));
    const text = parts.filter(Boolean).join(" ");
    return fitTo(text, tool.max, () => [...parts.slice(0, -1), sentence(styleShort(style, 4))].filter(Boolean).join(" "));
  }

  if (tool.id === "hailuo") {
    const moves = hailuoMoves(s.camera);
    const parts = [moves.length ? `[${moves.join(",")}]` : "", sentence(s.scene), moves.length ? "" : sentence(s.camera)];
    if (isD) parts.push(`${s.speaker} speaks to ${s.listener || "the others"}${s.emotion ? ", " + trimEnd(s.emotion) : ""}.`);
    parts.push(sentence(styleShort(style, 6)));
    const text = parts.filter(Boolean).join(" ");
    return fitTo(text, tool.max, () => [...parts.slice(0, -1), sentence(styleShort(style, 3))].filter(Boolean).join(" "));
  }

  // Omni Flash: the original studio format
  const clip = cfg.clip;
  let neg = (cfg.neg || "").trim().replace(/\.$/, "");
  if (isD) neg += ", no voice swapping, no wrong-speaker audio";
  else neg += ", no worshipped idols or statues";
  if (s.sensitive) neg += ", no cruelty, no violence";
  const L = [];
  L.push(`SCENE ${pos} VIDEO PROMPT  (${clip}s · ${cfg.engine || tool.name})`);
  L.push(`STYLE: ${style}; NEG: ${neg}.`);
  L.push(`SCENE (over ${clip}s): ${s.scene}`);
  L.push(`CAMERA: ${s.camera}`);
  if (isD && s.emotion) L.push(`EMOTION/BODY: ${s.emotion}`);
  L.push(`AUDIO: ${(s.audio || "").replace(/[.;]\s*$/, "")}; ${isD ? "exactly one male voice." : "single narrator voice."}`);
  if (isD) {
    const v = lookupVoice(sheet, s.speaker) || s.voice || "distinct adult male voice";
    L.push(`VOICE: exactly ONE voice — ${v} (${s.speaker}). Others NON-SPEAKING and silent.`);
    L.push(`LIP-SYNC: animate only ${s.speaker}'s mouth to the full line; others' mouths stay closed.`);
    L.push(`${s.speaker} → ${s.listener || "the others"} (${s.speaker} speaks; others silent)`);
  } else {
    L.push(`VOICE: ${cfg.narratorVoice} (only voice in clip).`);
    L.push(`${s.speaker || "Narrator (V.O.)"} → ${s.listener || "Audience"}`);
  }
  L.push(`"${s.hindi}"`);
  return L.join("\n");
}

/** For tools with a separate negative-prompt box (Kling): what to paste there. */
export function negativeFor(s, cfg) {
  const tool = toolOf(cfg.tool);
  if (tool.negative !== "field") return "";
  return fitTo(negItems(cfg, s).join(", "), tool.max);
}

/** Every prompt in one block, each marked with its scene number. */
export function allPromptsText(board, cfg, sheet) {
  const tool = toolOf(cfg.tool);
  return board.map((s, i) => {
    const p = buildPrompt(s, i + 1, cfg, sheet);
    if (tool.id === "omni") return p;
    const neg = negativeFor(s, cfg);
    return `=== SCENE ${i + 1} · ${cfg.clip}s · ${tool.name} ===\n${p}${neg ? `\nNEGATIVE PROMPT: ${neg}` : ""}${tool.voice ? "" : `\nVOICE (add in Final Cut): "${s.hindi}"`}`;
  }).join("\n\n");
}

/**
 * The clip list for the Clip Maker page (clip-maker.html), which makes the clips
 * with the person's own Gemini API key: each scene's prompt with its number,
 * length and the characters in it (for their reference pictures). The page names
 * the clips "<Ekadashi>-scene-NN.mp4", the same names the tracker uses.
 */
export function clipListText(board, cfg, sheet, ekEn) {
  const name = ekEn || "Ekadashi";
  const head = [
    "EKADASHI STUDIO · CLIP LIST",
    `Ekadashi: ${name}`,
    `Clip length: ${cfg.clip}s`,
    `Scenes: ${board.length}`,
    `Files: ${name.replace(/[^\w]+/g, "-")}-scene-NN.mp4`,
  ].join("\n");
  const blocks = board.map((s, i) => {
    const cast = castOf(s, sheet);
    return [`=== SCENE ${i + 1} · ${cfg.clip}s ===`, cast.length ? `CAST: ${cast.join(", ")}` : "", buildPrompt(s, i + 1, cfg, sheet)].filter(Boolean).join("\n");
  });
  return [head, ...blocks].join("\n\n") + "\n";
}

/* ---- characters ------------------------------------------------------------ */
/** Names from the character sheet that appear in a scene. */
export function castOf(s, sheet) {
  if (!s || !sheet || !sheet.length) return [];
  const hay = ` ${s.scene || ""} ${s.speaker || ""} ${s.listener || ""} `.toUpperCase();
  return sheet.filter((c) => {
    const n = (c.name || "").toUpperCase().trim();
    if (!n) return false;
    const i = hay.indexOf(n);
    if (i < 0) return false;
    const before = hay[i - 1], after = hay[i + n.length];
    return !/[A-Z0-9]/.test(before || " ") && !/[A-Z0-9]/.test(after || " ");
  }).map((c) => c.name);
}

/** File name for a character's reference picture. */
export function refFileName(c) {
  return "ref-" + (c.name || "character").trim().replace(/[^\w]+/g, "-").replace(/^-+|-+$/g, "");
}

/**
 * Picture prompts for one character: a single full-body picture (to start a
 * clip from), and a three-view sheet (for tools that take reference pictures).
 * The name is left out on purpose: picture tools tend to write it into the image.
 */
export function refPrompts(c, style) {
  const look = styleShort(style, 2) || "premium 3D animated film style";
  const desc = sentence(c.desc);
  return {
    single: `${desc} Full-body character portrait, standing and facing the camera, calm gentle expression, plain soft cream background, even soft studio light, ${look}. One character only, adult, no text, no watermark.`,
    sheet: `Character turnaround sheet for a 3D animated film. ${desc} The same character shown three times side by side — front view, three-quarter view and side view — full body, neutral standing pose, plain light background, identical face, hair and clothing in every view, ${look}. No text, no labels, no watermark.`,
  };
}
