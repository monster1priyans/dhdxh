/* Start "Connect YouTube": send the browser to Google's consent page. */
import crypto from "node:crypto";
import { config, YT_SCOPES } from "../../../../../server/ekadashi/config";
import { hasAccess, cookie, sign, origin, STATE_COOKIE } from "../../../../../server/ekadashi/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request) {
  const url = new URL(request.url);
  const back = /^\/[\w\-/]*$/.test(url.searchParams.get("return") || "") ? url.searchParams.get("return") : "/ekadashi";
  const home = origin(request);
  if (!hasAccess(request)) return Response.redirect(`${home}${back}?yt=locked`, 302);
  if (!config.googleClientId() || !config.googleClientSecret()) return Response.redirect(`${home}${back}?yt=not-set-up`, 302);
  const state = crypto.randomBytes(16).toString("base64url");
  const q = new URLSearchParams({
    client_id: config.googleClientId(),
    redirect_uri: `${home}/api/ekadashi/youtube/callback`,
    response_type: "code",
    scope: YT_SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  });
  return new Response(null, {
    status: 302,
    headers: {
      Location: `${config.googleAuthBase()}/o/oauth2/v2/auth?${q}`,
      "Set-Cookie": cookie(STATE_COOKIE, sign(`${state}|${back}`), { maxAge: 600, path: "/api/ekadashi/youtube" }),
      "Cache-Control": "no-store",
    },
  });
}
