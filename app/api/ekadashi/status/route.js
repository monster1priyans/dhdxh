/*
 * What the hosted studio can do on this server (which services have keys),
 * without revealing any key. The page shows the matching tools.
 */
import { config } from "../../../../server/ekadashi/config";
import { hasAccess, readCookie, YT_COOKIE, json } from "../../../../server/ekadashi/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request) {
  const locked = !hasAccess(request);
  const gemini = !!config.geminiKey();
  return json({
    hosted: true,
    locked,
    claude: !!process.env.ANTHROPIC_API_KEY,
    video: gemini ? { model: config.videoModel(), maxSeconds: 15, minSeconds: 3, prices: config.videoPrices(), pricesChecked: "December 2026" } : null,
    voice: gemini || config.elevenKey() ? { gemini, elevenlabs: !!config.elevenKey(), ttsModel: gemini ? config.ttsModel() : null } : null,
    youtube: config.googleClientId() && config.googleClientSecret() ? { connected: !locked && !!readCookie(request, YT_COOKIE) } : null,
    protected: !!config.accessCode(),
  });
}
