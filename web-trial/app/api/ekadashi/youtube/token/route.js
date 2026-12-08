/*
 * A fresh, short-lived YouTube access token for this browser's upload (the
 * refresh token itself never leaves the server), plus the channel's name.
 */
import { config } from "../../../../../server/ekadashi/config";
import { hasAccess, denied, json, decrypt, readCookie, cookie, YT_COOKIE } from "../../../../../server/ekadashi/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request) {
  if (!hasAccess(request)) return denied();
  const raw = readCookie(request, YT_COOKIE);
  const saved = raw ? (() => { try { return JSON.parse(decrypt(raw) || "null"); } catch { return null; } })() : null;
  if (!saved || !saved.rt) return json({ error: "Connect your YouTube channel first.", code: "not_connected" }, 401);
  const r = await fetch(config.googleTokenUrl(), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: config.googleClientId(), client_secret: config.googleClientSecret(), refresh_token: saved.rt, grant_type: "refresh_token" }),
  });
  const t = await r.json().catch(() => ({}));
  if (!r.ok || !t.access_token) {
    const gone = t && t.error === "invalid_grant";
    return json({ error: gone ? "YouTube access was removed — connect again." : "Couldn't reach Google — try again.", code: gone ? "not_connected" : "token_failed" }, 401,
      gone ? { "Set-Cookie": cookie(YT_COOKIE, "", { maxAge: 0, path: "/api/ekadashi" }) } : {});
  }
  let channel = null;
  try {
    const c = await fetch(`${config.youtubeApiBase()}/youtube/v3/channels?part=snippet&mine=true`, { headers: { Authorization: `Bearer ${t.access_token}` } });
    const d = await c.json();
    const it = d.items && d.items[0];
    if (it) channel = { id: it.id, title: it.snippet && it.snippet.title, thumb: it.snippet && it.snippet.thumbnails && it.snippet.thumbnails.default && it.snippet.thumbnails.default.url };
  } catch {}
  return json({ access_token: t.access_token, expires_in: t.expires_in || 3600, channel, apiBase: config.youtubeApiBase() });
}
