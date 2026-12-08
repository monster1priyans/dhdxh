/* Google sends the browser back here: swap the code for a refresh token, keep it encrypted in a cookie. */
import { config } from "../../../../../server/ekadashi/config";
import { cookie, verify, encrypt, readCookie, origin, STATE_COOKIE, YT_COOKIE } from "../../../../../server/ekadashi/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request) {
  const url = new URL(request.url);
  const home = origin(request);
  const saved = verify(readCookie(request, STATE_COOKIE) || "");
  const [state, back] = saved ? saved.split("|") : [null, "/ekadashi"];
  const go = (flag, extra = []) => new Response(null, {
    status: 302,
    headers: [["Location", `${home}${back || "/ekadashi"}?yt=${flag}`], ["Cache-Control", "no-store"], ["Set-Cookie", cookie(STATE_COOKIE, "", { maxAge: 0, path: "/api/ekadashi/youtube" })], ...extra],
  });
  if (!state || url.searchParams.get("state") !== state) return go("expired");
  if (url.searchParams.get("error")) return go("denied");
  const code = url.searchParams.get("code");
  if (!code) return go("denied");
  const r = await fetch(config.googleTokenUrl(), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: config.googleClientId(),
      client_secret: config.googleClientSecret(),
      redirect_uri: `${home}/api/ekadashi/youtube/callback`,
      grant_type: "authorization_code",
    }),
  });
  const t = await r.json().catch(() => ({}));
  if (!r.ok || !t.refresh_token) return go("failed");
  const value = encrypt(JSON.stringify({ rt: t.refresh_token, at: Date.now() }));
  return go("connected", [["Set-Cookie", cookie(YT_COOKIE, value, { maxAge: 60 * 60 * 24 * 180, path: "/api/ekadashi" })]]);
}
