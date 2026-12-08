# Ekadashi Studio — hosted version

A standalone Next.js app for the Ekadashi Studio. It is everything the
in-Claude studio does, plus three tools that need your own keys and a server
to keep them on:

- **Make the clips automatically** — every scene's prompt goes to Google's
  Gemini Omni Flash and the finished clips drop straight into Final Cut.
- **AI Hindi voices** — a voice for every scene's line (Gemini text-to-speech,
  or ElevenLabs).
- **Upload to YouTube** — the finished video with a schedule, the thumbnail
  and subtitles in every language.

Your keys live only in the server's environment variables. The browser never
sees them: it talks to this app's `/api/ekadashi/...` routes, which call Google
for it.

**No server, only a Gemini key?** If you write in the Claude app and only want
your Gemini API key for the videos, use the Clip Maker page instead
(`clip-maker.html` at the root of this repository, served by GitHub Pages at
`https://monster1priyans.github.io/dhdxh/clip-maker.html`). In the studio:
Make clips → **Copy the clip list**; paste it on that page, make the clips with
your key (kept only in that browser, sent only to Google), download them as
one .zip, and add the .zip in Final Cut. Same model and prices as below.

## 1. Deploy (Vercel)

1. Import the GitHub repository in Vercel and set **Root Directory = `web-trial`**.
2. Add the environment variables below (Project → Settings → Environment Variables).
3. Deploy. The studio is at `/` and `/ekadashi`.

## 2. Environment variables

| Variable | Needed for | Notes |
| --- | --- | --- |
| `EKS_ACCESS_CODE` | everything | **Set this.** The page asks for it once per browser. Without it, anyone with the link can spend your credits. |
| `EKS_SESSION_SECRET` | everything | Any long random text (e.g. 40 random letters). Signs the access cookie and encrypts the YouTube sign-in. |
| `ANTHROPIC_API_KEY` | writing the katha and scenes | From console.anthropic.com. |
| `GEMINI_API_KEY` | automatic clips, AI voices | From Google AI Studio (aistudio.google.com → Get API key). Needs a paid (billing-enabled) project: video isn't on the free tier. |
| `GEMINI_VIDEO_MODEL` | optional | Default `gemini-omni-1.2-flash`. |
| `GEMINI_TTS_MODEL` | optional | Default `gemini-3.8-flash-tts`. |
| `ELEVENLABS_API_KEY` | optional second voice service | Your ElevenLabs voices appear in the voice list. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | YouTube upload | See step 3. |
| `EKS_PUBLIC_URL` | optional | Your site's address (e.g. `https://my-studio.vercel.app`) if the YouTube sign-in redirect needs it. |

## 3. YouTube upload setup (once)

1. In [Google Cloud Console](https://console.cloud.google.com/) create (or pick) a project.
2. **APIs & Services → Library**: enable **YouTube Data API v3**.
3. **OAuth consent screen**: External; add your own Google account under **Test users**.
4. **Credentials → Create credentials → OAuth client ID → Web application**. Add the
   authorised redirect URI `https://YOUR-SITE/api/ekadashi/youtube/callback`.
5. Copy the client ID and secret into `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, and redeploy.
6. In the studio, Final Cut → step 6 → **Connect your YouTube channel**.

**Important:** YouTube keeps videos uploaded through the API by a project that
hasn't passed its (free) compliance audit **private and locked** — they can't
be made public. Until your project passes, upload in YouTube Studio, or upload
here as Private to check the details. Apply with the
[YouTube API Services audit form](https://support.google.com/youtube/contact/yt_api_form).
Custom thumbnails also need a verified channel (youtube.com/verify).

## 4. Costs (Google list prices, December 2026 — check the current ones)

- Gemini Omni Flash video: about **$0.07 per second at 720p** (about $0.70 for a
  10-second clip; 42 clips ≈ $29), $0.104/s at 1080p, $0.023/s at 360p.
  The studio shows an estimate before it starts and asks you to tap twice.
- Gemini text-to-speech: a fraction of a cent per scene.
- YouTube upload: free (uses your project's daily API quota).

## 5. How it works

- `/api/ekadashi` — Claude (katha, scenes, translations, sharing texts)
- `/api/ekadashi/video` — starts a clip as a background job and returns its id; the page polls
  it and gets the finished video back as a stream. If the model doesn't take background jobs,
  the route waits for the clip itself (it may need a longer function time limit).
- `/api/ekadashi/voice` — text-to-speech
- `/api/ekadashi/youtube/*` — Google sign-in. The refresh token is kept encrypted in a cookie;
  the page gets short-lived upload tokens and uploads the video directly to YouTube.
- `/api/ekadashi/status` — which of these are set up (never the keys).

Made clips, AI voices and character pictures are kept in the browser (IndexedDB), per project.

## 6. Run it on your computer

```bash
cd web-trial
npm install
EKS_ACCESS_CODE=... GEMINI_API_KEY=... ANTHROPIC_API_KEY=... npx next dev
```
