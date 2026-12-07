/*
 * Fast export: builds the finished video faster than real time.
 *
 * Sound is mixed offline in one pass (OfflineAudioContext): clip sound
 * with its fades, voices, narration, music, ducking and the loudness
 * leveler — the same choices the live preview makes. Pictures are drawn
 * frame by frame with the shared composer, while each clip is decoded
 * with WebCodecs only while it is on screen. Frames go to the browser's
 * own (usually hardware) H.264 encoder and into an MP4 with the sound.
 * VP9 / Opus are used where H.264 / AAC can't be encoded.
 */
import {
  Input, Output, BlobSource, BufferTarget, Mp4OutputFormat, CanvasSource, AudioBufferSource,
  VideoSampleSink, MP4, QTFF, WEBM, MATROSKA, Quality, getFirstEncodableVideoCodec, getFirstEncodableAudioCodec,
} from "mediabunny";
import { composeFrame } from "./ekadashi-render";

const SR = 48000;
const CLIP_FORMATS = [MP4, QTFF, WEBM, MATROSKA]; // what video tools hand out: .mp4, .mov, .webm, .mkv
const VOICE_LEVEL = 0.012; // RMS above this counts as someone speaking
const WIN = 0.05;          // seconds per loudness window when finding speech

async function pickCodecs(fmt) {
  const video = await getFirstEncodableVideoCodec(["avc", "vp9"], { width: fmt.w, height: fmt.h, bitrate: fmt.vbps, frameRate: 30 });
  const audio = await getFirstEncodableAudioCodec(["aac", "opus"], { numberOfChannels: 2, sampleRate: SR, bitrate: 192000 });
  return { video, audio };
}

/** Can this browser make the fast export at this size? */
export async function fastExportReady(fmt) {
  try {
    if (typeof VideoEncoder === "undefined" || typeof AudioEncoder === "undefined" || typeof OfflineAudioContext === "undefined") return false;
    const c = await pickCodecs(fmt);
    return !!(c.video && c.audio);
  } catch {
    return false;
  }
}

async function decode(ctx, file) {
  if (!file) return null;
  try { return await ctx.decodeAudioData(await file.arrayBuffer()); } catch { return null; }
}

/** Gain shape of one clip's sound: rise over its fade-in, fall over its sound fade-out. */
function envelope(param, p, vol) {
  const s = p.start, e = p.start + p.len;
  param.setValueAtTime(p.fi > 0 ? 0 : vol, s);
  if (p.fi > 0) param.linearRampToValueAtTime(vol, s + p.fi);
  if (p.afo > 0) { param.setValueAtTime(vol, Math.max(s, e - p.afo)); param.linearRampToValueAtTime(0, e); }
}

/** Mixes the whole soundtrack; returns a stereo AudioBuffer as long as the video. */
export async function mixSoundtrack({ parts, total, music, musicVol, leveler, narration, duck, underVoice = 0.3 }) {
  const len = Math.max(1, Math.ceil(total * SR));
  const ctx = new OfflineAudioContext(2, len, SR);
  const bus = ctx.createGain();
  if (leveler) {
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -26; comp.knee.value = 10; comp.ratio.value = 4;
    comp.attack.value = 0.005; comp.release.value = 0.3;
    const makeup = ctx.createGain(); makeup.gain.value = 1.5;
    bus.connect(comp); comp.connect(makeup); makeup.connect(ctx.destination);
  } else bus.connect(ctx.destination);
  const clipBus = ctx.createGain(); clipBus.connect(bus);
  const voiceBus = ctx.createGain(); voiceBus.connect(bus);
  const spoken = []; // { at, buf, len } — where voices play, to find speech for ducking

  const cache = new Map();
  const get = async (key, file) => { if (!cache.has(key)) cache.set(key, await decode(ctx, file)); return cache.get(key); };

  for (const p of parts) {
    if (p.kind !== "clip") continue;
    const c = p.clip;
    const vol = c.mute ? 0 : (c.vol ?? 1);
    if (c.kind !== "image" && vol > 0) {
      const buf = await get("c" + c.id + c.url, c.file);
      if (buf && c.trimIn < buf.duration) {
        const src = ctx.createBufferSource(); src.buffer = buf;
        const gn = ctx.createGain();
        envelope(gn.gain, p, vol);
        src.connect(gn); gn.connect(clipBus);
        src.start(p.start, c.trimIn, Math.min(p.len, buf.duration - c.trimIn));
      }
    }
    if (p.voice && p.voice.file) {
      const vb = await get("v" + p.voice.url, p.voice.file);
      if (vb) {
        const l = Math.min(vb.duration, p.len);
        const src = ctx.createBufferSource(); src.buffer = vb;
        const gn = ctx.createGain(); gn.gain.value = p.voice.vol ?? 1;
        src.connect(gn); gn.connect(voiceBus);
        src.start(p.start, 0, l);
        spoken.push({ at: p.start, buf: vb, len: l });
      }
    }
  }
  if (narration && narration.file) {
    const nb = await get("n" + narration.url, narration.file);
    const at = Math.max(0, narration.offset || 0);
    if (nb && at < total) {
      const l = Math.min(nb.duration, total - at);
      const src = ctx.createBufferSource(); src.buffer = nb;
      const gn = ctx.createGain(); gn.gain.value = narration.vol ?? 1;
      src.connect(gn); gn.connect(voiceBus);
      src.start(at, 0, l);
      spoken.push({ at, buf: nb, len: l });
    }
  }

  let musicDuck = null;
  if (music && music.file) {
    const mb = await get("m" + music.url, music.file);
    if (mb) {
      const src = ctx.createBufferSource(); src.buffer = mb; src.loop = true;
      const mg = ctx.createGain();
      mg.gain.setValueAtTime(0, 0);
      mg.gain.linearRampToValueAtTime(musicVol, Math.min(1.5, total / 2));
      mg.gain.setValueAtTime(musicVol, Math.max(0, total - 2.5));
      mg.gain.linearRampToValueAtTime(0, total);
      musicDuck = ctx.createGain();
      src.connect(mg); mg.connect(musicDuck); musicDuck.connect(ctx.destination);
      src.start(0); src.stop(total);
    }
  }

  // ducking: find when someone is speaking, then lower the clips' sound and the music there
  if (duck && spoken.length) {
    const n = Math.ceil(total / WIN);
    const talk = new Uint8Array(n);
    for (const sp of spoken) {
      const d = sp.buf.getChannelData(0), rate = sp.buf.sampleRate, step = Math.round(WIN * rate);
      for (let w = 0; w * WIN < sp.len; w++) {
        let sum = 0;
        const a = w * step, b = Math.min(d.length, a + step);
        for (let k = a; k < b; k++) sum += d[k] * d[k];
        if (b > a && Math.sqrt(sum / (b - a)) > VOICE_LEVEL) {
          const idx = Math.floor((sp.at + w * WIN) / WIN);
          for (let h = 0; h < 7 && idx + h < n; h++) talk[idx + h] = 1; // hold ~0.35 s after each word
        }
      }
    }
    let prev = 0;
    for (let w = 0; w < n; w++) {
      if (talk[w] === prev) continue;
      prev = talk[w];
      clipBus.gain.setTargetAtTime(prev ? underVoice : 1, w * WIN, 0.12);
      if (musicDuck) musicDuck.gain.setTargetAtTime(prev ? 0.3 : 1, w * WIN, 0.15);
    }
  }
  return await ctx.startRendering();
}

/**
 * Renders the video. onProgress({stage, t, total}) reports "sound" then
 * "video"; ctl.stopped cancels. Resolves {blob, codec} or null if stopped.
 */
export async function fastExport({ parts, total, fmt, fps = 30, fit, mark, subs, overlays, sound, onProgress, ctl }) {
  const codecs = await pickCodecs(fmt);
  if (!codecs.video || !codecs.audio) throw new Error("this browser can't encode video quickly");

  // tests can set globalThis.__eksProf = {} to see where the time goes
  const prof = globalThis.__eksProf;
  const now = () => performance.now();
  let mark0 = now();
  onProgress({ stage: "sound", t: 0, total });
  const audio = await mixSoundtrack({ parts, total, ...sound });
  if (prof) prof.sound = (prof.sound || 0) + now() - mark0;
  if (ctl.stopped) return null;

  const canvas = document.createElement("canvas");
  canvas.width = fmt.w; canvas.height = fmt.h;
  const g = canvas.getContext("2d", { alpha: false });
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target });
  const vsrc = new CanvasSource(canvas, { codec: codecs.video, quality: new Quality({ bitrate: fmt.vbps }), keyFrameInterval: 2 });
  output.addVideoTrack(vsrc, { frameRate: fps });
  const asrc = new AudioBufferSource({ codec: codecs.audio, quality: new Quality({ bitrate: 192000 }) });
  output.addAudioTrack(asrc);
  await output.start();

  const N = Math.max(1, Math.round(total * fps));
  // which output frames each clip covers
  const range = parts.map((p) => {
    const first = Math.max(0, Math.ceil(p.start * fps - 1e-6));
    const last = Math.min(N - 1, Math.ceil((p.start + p.len) * fps - 1e-6) - 1);
    return [first, last];
  });
  const readers = new Map();
  const closeReader = (i) => {
    const r = readers.get(i);
    if (!r) return;
    try { if (r.current) r.current.close(); } catch {}
    try { if (r.gen) r.gen.return(); } catch {}
    try { if (r.input) r.input.dispose(); } catch {}
    readers.delete(i);
  };
  const openReader = async (i, p) => {
    const input = new Input({ source: new BlobSource(p.clip.file), formats: CLIP_FORMATS });
    const track = await input.getPrimaryVideoTrack();
    if (!track) return { input, gen: null, current: null };
    const [first, last] = range[i];
    const times = [];
    for (let f = first; f <= last; f++) times.push(p.clip.trimIn + (f / fps - p.start));
    return { input, gen: new VideoSampleSink(track).samplesAtTimestamps(times), current: null };
  };

  // sound goes in one-second pieces, a little ahead of the pictures
  let audioAt = 0;
  const pushAudio = async (until) => {
    while (audioAt < audio.length && audioAt < until * SR) {
      const n = Math.min(SR, audio.length - audioAt);
      const piece = new AudioBuffer({ length: n, numberOfChannels: 2, sampleRate: SR });
      for (let ch = 0; ch < 2; ch++) piece.copyToChannel(audio.getChannelData(ch).subarray(audioAt, audioAt + n), ch);
      await asrc.add(piece);
      audioAt += n;
    }
  };

  const draw = { fit, mark, subs, overlays };
  const sourceFor = (i, p) => {
    if (p.clip.kind === "image") return p.clip.img || null;
    const r = readers.get(i);
    return r && r.current ? r.current.toCanvasImageSource() : null;
  };
  try {
    for (let f = 0; f < N; f++) {
      if (ctl.stopped) { await output.cancel(); return null; }
      const t = f / fps;
      if (prof) mark0 = now();
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        if (p.kind !== "clip" || p.clip.kind === "image") continue;
        const [first, last] = range[i];
        if (f > last) { if (readers.has(i)) closeReader(i); continue; }
        if (f < first) continue;
        let r = readers.get(i);
        if (!r) { r = await openReader(i, p); readers.set(i, r); }
        if (r.gen) {
          const { value, done } = await r.gen.next();
          if (!done && value) { if (r.current) r.current.close(); r.current = value; } // null: keep the last frame
        }
      }
      if (prof) { prof.decode = (prof.decode || 0) + now() - mark0; mark0 = now(); }
      composeFrame(g, fmt.w, fmt.h, parts, t, draw, sourceFor);
      if (prof) { prof.draw = (prof.draw || 0) + now() - mark0; mark0 = now(); }
      await pushAudio(t + 1);
      await vsrc.add(t, 1 / fps);
      if (prof) { prof.encode = (prof.encode || 0) + now() - mark0; prof.frames = (prof.frames || 0) + 1; }
      if (f % 10 === 0) onProgress({ stage: "video", t, total, frame: f % 30 === 0 ? canvas : null });
    }
    await pushAudio(Infinity);
    await output.finalize();
  } finally {
    [...readers.keys()].forEach(closeReader);
  }
  onProgress({ stage: "video", t: total, total });
  return { blob: new Blob([target.buffer], { type: "video/mp4" }), codec: codecs };
}
