/*
 * Server settings for the hosted Ekadashi Studio. Every key lives in an
 * environment variable on the server and never reaches the browser.
 *
 *   EKS_ACCESS_CODE       a code the page asks for once; without it anyone
 *                         with the link could spend your credits (strongly recommended)
 *   EKS_SESSION_SECRET    random text used to sign/encrypt cookies (recommended;
 *                         falls back to the access code + Google client secret)
 *   ANTHROPIC_API_KEY     Claude (story, scenes) — used by /api/ekadashi
 *   GEMINI_API_KEY        Google Gemini API: making clips and AI voices
 *   GEMINI_VIDEO_MODEL    default gemini-omni-1.2-flash
 *   GEMINI_TTS_MODEL      default gemini-3.8-flash-tts
 *   ELEVENLABS_API_KEY    optional second voice service
 *   ELEVENLABS_MODEL      default eleven_multilingual_v2
 *   GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET   OAuth web client for YouTube upload
 *   EKS_PUBLIC_URL        optional, e.g. https://my-studio.vercel.app (for the OAuth redirect)
 *
 * The EKS_*_BASE variables only point the server at test doubles.
 */

const env = (k, d = "") => (process.env[k] || d).trim();

export const config = {
  accessCode: () => env("EKS_ACCESS_CODE"),
  // without EKS_SESSION_SECRET, cookies are keyed from the server's other secrets (all server-only)
  sessionSecret: () => env("EKS_SESSION_SECRET") || ["EKS_ACCESS_CODE", "GOOGLE_CLIENT_SECRET", "GEMINI_API_KEY", "ANTHROPIC_API_KEY", "ELEVENLABS_API_KEY"].map((k) => env(k)).join("|"),

  geminiKey: () => env("GEMINI_API_KEY") || env("GOOGLE_API_KEY"),
  geminiBase: () => env("EKS_GEMINI_BASE", "https://generativelanguage.googleapis.com"),
  geminiRevision: () => env("EKS_GEMINI_API_REVISION", "2026-05-20"),
  videoModel: () => env("GEMINI_VIDEO_MODEL", "gemini-omni-1.2-flash"),
  ttsModel: () => env("GEMINI_TTS_MODEL", "gemini-3.8-flash-tts"),

  elevenKey: () => env("ELEVENLABS_API_KEY"),
  elevenBase: () => env("EKS_ELEVEN_BASE", "https://api.elevenlabs.io"),
  elevenModel: () => env("ELEVENLABS_MODEL", "eleven_multilingual_v2"),

  googleClientId: () => env("GOOGLE_CLIENT_ID"),
  googleClientSecret: () => env("GOOGLE_CLIENT_SECRET"),
  googleAuthBase: () => env("EKS_GOOGLE_AUTH_BASE", "https://accounts.google.com"),
  googleTokenUrl: () => env("EKS_GOOGLE_TOKEN_URL", "https://oauth2.googleapis.com/token"),
  googleRevokeUrl: () => env("EKS_GOOGLE_REVOKE_URL", "https://oauth2.googleapis.com/revoke"),
  youtubeApiBase: () => env("EKS_YOUTUBE_API_BASE", "https://www.googleapis.com"),
  publicUrl: () => env("EKS_PUBLIC_URL").replace(/\/+$/, ""),

  // Google's list prices for gemini-omni-1.2-flash video, USD per second (checked December 2026)
  videoPrices: () => ({
    "360p": Number(env("EKS_PRICE_360P", "0.023")),
    "720p": Number(env("EKS_PRICE_720P", "0.07")),
    "1080p": Number(env("EKS_PRICE_1080P", "0.104")),
  }),
};

export const YT_SCOPES = [
  "https://www.googleapis.com/auth/youtube.upload",
  "https://www.googleapis.com/auth/youtube.force-ssl",
];
