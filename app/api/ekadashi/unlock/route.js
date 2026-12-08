/* The access code: entered once per browser, kept as a signed cookie. */
import crypto from "node:crypto";
import { config } from "../../../../server/ekadashi/config";
import { ACCESS_COOKIE, accessToken, cookie, json } from "../../../../server/ekadashi/session";

export const runtime = "nodejs";

export async function POST(request) {
  const code = config.accessCode();
  if (!code) return json({ ok: true });
  let body = {};
  try { body = await request.json(); } catch {}
  const given = String(body.code || "");
  const a = crypto.createHash("sha256").update(given).digest();
  const b = crypto.createHash("sha256").update(code).digest();
  if (!crypto.timingSafeEqual(a, b)) {
    await new Promise((r) => setTimeout(r, 700)); // slow down guessing
    return json({ error: "That code isn't right." }, 401);
  }
  return json({ ok: true }, 200, { "Set-Cookie": cookie(ACCESS_COOKIE, accessToken(), { maxAge: 60 * 60 * 24 * 180 }) });
}
