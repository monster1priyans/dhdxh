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
