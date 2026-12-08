/* Disconnect YouTube: revoke the token at Google and forget it here. */
import { config } from "../../../../../server/ekadashi/config";
import { json, decrypt, readCookie, cookie, YT_COOKIE } from "../../../../../server/ekadashi/session";

export const runtime = "nodejs";

export async function POST(request) {
  const raw = readCookie(request, YT_COOKIE);
  const saved = raw ? (() => { try { return JSON.parse(decrypt(raw) || "null"); } catch { return null; } })() : null;
  if (saved && saved.rt) {
    try { await fetch(`${config.googleRevokeUrl()}?token=${encodeURIComponent(saved.rt)}`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" } }); } catch {}
  }
  return json({ ok: true }, 200, { "Set-Cookie": cookie(YT_COOKIE, "", { maxAge: 0, path: "/api/ekadashi" }) });
}
