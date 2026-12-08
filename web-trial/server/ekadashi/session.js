/*
 * Cookies for the hosted studio: the access pass (signed) and the YouTube
 * refresh token (encrypted, readable only by this server).
 */
import crypto from "node:crypto";
import { config } from "./config";

export const ACCESS_COOKIE = "eks_access";
export const YT_COOKIE = "eks_yt";
export const STATE_COOKIE = "eks_oauth";

const key = () => crypto.createHash("sha256").update("eks|" + config.sessionSecret()).digest();

export function sign(value) {
  const mac = crypto.createHmac("sha256", key()).update(value).digest("base64url");
  return `${value}.${mac}`;
}
export function verify(signed) {
  if (!signed || typeof signed !== "string") return null;
  const i = signed.lastIndexOf(".");
  if (i < 1) return null;
  const value = signed.slice(0, i);
  const want = Buffer.from(sign(value).slice(i + 1));
  const got = Buffer.from(signed.slice(i + 1));
  return want.length === got.length && crypto.timingSafeEqual(want, got) ? value : null;
}

export function encrypt(text) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), enc]).toString("base64url");
}
export function decrypt(blob) {
  try {
    const b = Buffer.from(blob, "base64url");
    const d = crypto.createDecipheriv("aes-256-gcm", key(), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}

export function readCookie(request, name) {
  const raw = request.headers.get("cookie") || "";
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

export function cookie(name, value, { maxAge, path = "/", httpOnly = true } = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${path}`, "SameSite=Lax"];
  if (httpOnly) parts.push("HttpOnly");
  if (process.env.NODE_ENV === "production") parts.push("Secure");
  if (maxAge != null) parts.push(`Max-Age=${maxAge}`);
  return parts.join("; ");
}

/** True when no access code is set, or this browser has entered it. */
export function hasAccess(request) {
  const code = config.accessCode();
  if (!code) return true;
  return verify(readCookie(request, ACCESS_COOKIE)) === "ok:" + crypto.createHash("sha256").update(code).digest("hex").slice(0, 16);
}
export function accessToken() {
  return sign("ok:" + crypto.createHash("sha256").update(config.accessCode()).digest("hex").slice(0, 16));
}

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers } });
}
export function denied() {
  return json({ error: "Enter the studio's access code first.", code: "locked" }, 401);
}

/** The site's own address (for the OAuth redirect). */
export function origin(request) {
  const fixed = config.publicUrl();
  if (fixed) return fixed;
  const h = request.headers;
  const host = h.get("x-forwarded-host") || h.get("host");
  const proto = h.get("x-forwarded-proto") || (host && /^(localhost|127\.)/.test(host) ? "http" : "https");
  return `${proto}://${host}`;
}
