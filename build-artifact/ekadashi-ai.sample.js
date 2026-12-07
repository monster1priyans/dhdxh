/*
 * Claude helper for the in-Claude artifact build. Asks Claude through
 * the artifact runtime (claude.use("sample")): no API key, generation
 * runs on the viewer's own Claude account. build.mjs swaps this in for
 * components/ekadashi-ai.js.
 */
let _samplePromise = null;
function getSample() {
  if (_samplePromise) return _samplePromise;
  _samplePromise = (async () => {
    try {
      if (typeof window !== "undefined" && window.claude && window.claude.use) {
        return await window.claude.use("sample");
      }
    } catch {}
    return null;
  })();
  return _samplePromise;
}

export async function callClaude(system, user) {
  const sample = await getSample();
  if (!sample) {
    throw new Error(
      "Open this inside the Claude app or side-panel to generate — the studio asks Claude directly there (no API key needed)."
    );
  }
  const input = (system ? system + "\n\n" : "") + user;
  try {
    const { text } = await sample(input, { modelTier: "default" });
    const out = (text || "").trim();
    if (!out) throw new Error("empty reply");
    return out;
  } catch (e) {
    const code = e && e.code;
    if (code === "not_granted" || code === "sampling_disabled")
      throw new Error("Allow this page to use Claude when prompted, then try Generate again.");
    if (code === "rate_limited")
      throw new Error("Claude is busy (rate limit) — wait a moment and try again.");
    if (code === "cancelled") throw new Error("Generation stopped.");
    throw new Error((e && (e.message || code)) || "generation failed");
  }
}

/** How many pictures one question may carry here (0 = Claude can't look at pictures in this view). */
export async function claudeCanSee() {
  const sample = await getSample();
  if (!sample || !sample.limits) return 0;
  try {
    const l = await sample.limits();
    return l && l.images ? Math.max(1, l.images.maxCount || 1) : 0;
  } catch {
    return 0;
  }
}

function parseLoose(text) {
  const t = String(text || "").trim();
  try { return JSON.parse(t); } catch {}
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) { try { return JSON.parse(fence[1]); } catch {} }
  const a = t.search(/[\[{]/), b = Math.max(t.lastIndexOf("]"), t.lastIndexOf("}"));
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch {} }
  throw Object.assign(new Error("unreadable"), { code: "invalid_json" });
}

/**
 * Ask Claude for a JSON answer, optionally about pictures (Blobs).
 * opts: { images?: Blob[], tier?: "quick"|"default"|"complex", signal?: AbortSignal, fresh?: boolean }
 */
export async function askClaudeJson(prompt, opts = {}) {
  const sample = await getSample();
  if (!sample) throw new Error("open this inside the Claude app to use it");
  const o = { modelTier: opts.tier || "default" };
  if (opts.images && opts.images.length) o.images = opts.images;
  if (opts.signal) o.signal = opts.signal;
  if (opts.fresh) o.cache = false;
  try {
    if (typeof sample.json === "function") {
      try {
        return await sample.json(prompt, o);
      } catch (e) {
        if (!e || e.code !== "capability_removed") throw e;
      }
    }
    // older viewer app: ask for text and read the JSON out of it
    const { text } = await sample(prompt + "\n\nReply with only the JSON.", o);
    return parseLoose(text);
  } catch (e) {
    const code = e && e.code;
    if (code === "cancelled") throw Object.assign(new Error("stopped"), { code });
    if (code === "not_granted" || code === "sampling_disabled") throw new Error("allow this page to use Claude when asked, then try again");
    if (code === "rate_limited") throw new Error("Claude is busy (rate limit) — wait a moment and try again");
    if (code === "images_unavailable") throw new Error("Claude can't look at pictures in this view");
    if (code === "image_rejected") throw new Error("one of the pictures couldn't be sent");
    if (code === "invalid_json") throw new Error("Claude's answer couldn't be read — try again");
    if (code === "refused") throw new Error("Claude declined to answer this one");
    throw new Error((e && (e.message || code)) || "Claude couldn't answer");
  }
}
