/*
 * Claude helper for the hosted (Next.js) studio: routes through the
 * server so the key stays server-side (env ANTHROPIC_API_KEY).
 *
 * The in-Claude artifact build swaps this module for
 * build-artifact/ekadashi-ai.sample.js, which asks Claude through the
 * artifact runtime instead (no key at all).
 */
export async function callClaude(system, user) {
  let lastErr;
  for (let attempt = 0; attempt <= 2; attempt++) {
    try {
      const res = await fetch("/api/ekadashi", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ system, user }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "API " + res.status);
      const text = (data.text || "").trim();
      if (!text) throw new Error("empty reply");
      return text;
    } catch (e) {
      lastErr = e;
      await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
    }
  }
  throw lastErr;
}

/** The hosted studio can't send pictures to Claude yet. */
export async function claudeCanSee() {
  return 0;
}

/** Ask Claude for a JSON answer (text only in the hosted studio). */
export async function askClaudeJson(prompt, opts = {}) {
  if (opts.images && opts.images.length) throw new Error("checking pictures works inside the Claude app");
  const text = await callClaude("", prompt + "\n\nReply with only the JSON.");
  const t = text.trim();
  try { return JSON.parse(t); } catch {}
  const a = t.search(/[\[{]/), b = Math.max(t.lastIndexOf("]"), t.lastIndexOf("}"));
  try { return JSON.parse(t.slice(a, b + 1)); } catch { throw new Error("Claude's answer couldn't be read — try again"); }
}
