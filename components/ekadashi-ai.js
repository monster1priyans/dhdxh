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
