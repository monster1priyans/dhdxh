/*
 * More languages: the spoken lines (dub script, subtitles) and the katha in
 * other Indian languages, translated by Claude from the Hindi (with the
 * English as a guide). Also loads the font each script needs, so text shows
 * on the page and in the video.
 */

export const LANGS = [
  { code: "mr", name: "Marathi", native: "मराठी", font: "Noto Sans Devanagari" },
  { code: "gu", name: "Gujarati", native: "ગુજરાતી", font: "Noto Sans Gujarati" },
  { code: "bn", name: "Bengali", native: "বাংলা", font: "Noto Sans Bengali" },
  { code: "ta", name: "Tamil", native: "தமிழ்", font: "Noto Sans Tamil" },
  { code: "te", name: "Telugu", native: "తెలుగు", font: "Noto Sans Telugu" },
  { code: "kn", name: "Kannada", native: "ಕನ್ನಡ", font: "Noto Sans Kannada" },
  { code: "ml", name: "Malayalam", native: "മലയാളം", font: "Noto Sans Malayalam" },
  { code: "pa", name: "Punjabi", native: "ਪੰਜਾਬੀ", font: "Noto Sans Gurmukhi" },
  { code: "or", name: "Odia", native: "ଓଡ଼ିଆ", font: "Noto Sans Oriya" },
  { code: "ne", name: "Nepali", native: "नेपाली", font: "Noto Sans Devanagari" },
];
export const LANG_BY = Object.fromEntries(LANGS.map((l) => [l.code, l]));

/** Name of a language in its own script (hi/en included). */
export function langNative(code) {
  return code === "hi" ? "हिन्दी" : code === "en" ? "English" : (LANG_BY[code] || {}).native || code;
}
/** English name of a language (hi/en included), e.g. for file names. */
export function langName(code) {
  return code === "hi" ? "Hindi" : code === "en" ? "English" : (LANG_BY[code] || {}).name || code;
}

/** A scene's spoken line in a language ("" when it isn't translated yet). */
export function lineIn(s, code) {
  if (!s) return "";
  if (code === "hi") return s.hindi || "";
  if (code === "en") return s.english || "";
  return (s.tr && s.tr[code]) || "";
}

/** Languages (besides Hindi and English) that at least one scene has a line in. */
export function langsWithLines(board) {
  const have = new Set();
  (board || []).forEach((s) => Object.keys(s.tr || {}).forEach((k) => { if (s.tr[k]) have.add(k); }));
  return LANGS.filter((l) => have.has(l.code)).map((l) => l.code);
}

/* ---- Claude prompts ------------------------------------------------------ */
export const TR_SYS = "You are a careful translator of Hindu devotional stories into Indian languages. You keep names, meaning and the devotional tone, and you write natural spoken language in that language's own script.";

export function linesPrompt(ek, L, clip, items) {
  return `Translate the spoken lines of a devotional video — the ${ek.en} Ekadashi vrat katha — into ${L.name} (${L.native}).

Rules:
- Natural, simple, spoken ${L.name}, written in ${L.name} script. Warm and devotional, as a narrator would say it.
- Names of gods, sages, kings and places as ${L.name} speakers usually say them.
- Each line is spoken over a ${clip}-second clip: keep every translation about as short as the Hindi line.
- Translate only. Add nothing, explain nothing.

The lines (number. Hindi line || English meaning):
${items.map((x) => `${x.n}. ${x.hi} || ${x.en}`).join("\n")}

Reply with exactly ${items.length} numbered lines, in the same order and with the same numbers, and nothing else:
${items[0].n}. ...`;
}

/** "12. line" -> {12: "line"} for the numbers asked for. */
export function parseNumbered(text, nums) {
  const want = new Set(nums);
  const out = {};
  for (const raw of String(text || "").split("\n")) {
    const m = raw.match(/^\s*(?:\*\*)?(\d{1,3})\s*[.)：:\-–]\s*(.+?)\s*$/);
    if (!m) continue;
    const n = parseInt(m[1], 10);
    let line = m[2].replace(/\*\*/g, "").replace(/^["“”']+|["“”']+$/g, "").trim();
    if (line.includes("||")) line = line.split("||")[0].trim();
    if (want.has(n) && line && !out[n]) out[n] = line;
  }
  return out;
}

export function kathaPrompt(ek, L, text) {
  return `Translate this ${ek.en} Ekadashi vrat katha into ${L.name} (${L.native}), in natural, simple ${L.name} written in ${L.name} script, warm and devotional, ready to be read aloud. Keep names of gods, sages, kings and places as ${L.name} speakers usually say them. Keep the same paragraphs. Output only the translated katha — no title, no notes.

KATHA:
"""${text}"""`;
}

/* ---- fonts ----------------------------------------------------------------- */
const BASE_FONTS = "family=Marcellus&family=Mukta:wght@400;500;600;700&family=Noto+Sans+Devanagari:wght@500;600;700;800&family=Tiro+Devanagari+Hindi";
const requested = new Map(); // family -> promise

function addSheet(key, href) {
  if (requested.has(key)) return requested.get(key);
  const p = new Promise((resolve) => {
    if (typeof document === "undefined") return resolve();
    const have = [...document.querySelectorAll('link[rel="stylesheet"]')].find((l) => (l.href || "").includes(key.replace(/ /g, "+")));
    if (have) return resolve();
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = href;
    link.dataset.eksFont = key;
    const t = setTimeout(resolve, 4000);
    link.onload = link.onerror = () => { clearTimeout(t); resolve(); };
    document.head.appendChild(link);
  });
  requested.set(key, p);
  return p;
}

/** Hindi and display fonts (the hosted studio doesn't load them in its page). */
export function ensureBaseFonts() {
  return addSheet("Noto Sans Devanagari", `https://fonts.googleapis.com/css2?${BASE_FONTS}&display=swap`);
}

/** Load the fonts for these language codes (stylesheets only; font files load as text appears). */
export function ensureFonts(codes) {
  const fams = new Set();
  (codes || []).forEach((c) => { const l = LANG_BY[c]; if (l && l.font !== "Noto Sans Devanagari") fams.add(l.font); });
  return Promise.all([ensureBaseFonts(), ...[...fams].map((f) =>
    addSheet(f, `https://fonts.googleapis.com/css2?family=${f.replace(/ /g, "+")}:wght@500;600;700;800&display=swap`))]);
}

/** Font list with every script's font, for the page and for drawing on the video. */
export const SCRIPT_FONTS = LANGS.map((l) => `"${l.font}"`).filter((v, i, a) => a.indexOf(v) === i).join(", ");
