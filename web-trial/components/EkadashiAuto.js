'use client';

/*
 * Phase 4 — the hosted studio's automatic tools (your keys stay on its server):
 * - CloudGate: the access code, entered once per browser
 * - AutoClips: make every scene's clip with Gemini Omni Flash, straight into Final Cut
 * - CharacterPicture: a reference picture per character, sent with the scenes they're in
 * - VoiceMaker: an AI voice for every scene's line (Gemini TTS or ElevenLabs)
 * - YouTubeUpload: upload the finished video with schedule, thumbnail and subtitles
 */
import React, { useState, useEffect, useRef } from "react";
import { Sparkles, Loader2, Film, X, Check, Copy, Play, Square, Upload, Youtube, Mic, RefreshCw, AlertTriangle } from "./ekadashi-icons";
import { unlock, startClip, checkClip, voiceList, makeVoice, ytConnectUrl, ytToken, ytDisconnect } from "./ekadashi-cloud";
import { saveClip, loadClips, removeClip, removeClips, voiceKey, saveVoice, loadVoice, saveRef, removeRef, pictureForUpload } from "./ekadashi-media";
import { uploadVideo, setThumbnail, addCaptions, CATEGORIES } from "./ekadashi-youtube";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const money = (x) => (x >= 10 ? "$" + Math.round(x) : "$" + x.toFixed(2));
function lsGet(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } }
function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }

/* ================================================================== */
/*  Access code                                                        */
/* ================================================================== */
export function CloudGate({ onUnlocked }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  async function go(e) {
    e.preventDefault();
    setBusy(true); setErr(null);
    try { await unlock(code); onUnlocked(); }
    catch (x) { setErr(x.message); }
    finally { setBusy(false); }
  }
  return (
    <form className="card au-gate" onSubmit={go}>
      <div className="section-h"><span>Enter the studio's access code</span></div>
      <p className="hint">This studio uses paid services on its owner's account, so it asks for a code once on each browser.</p>
      <div className="au-row">
        <input className="au-in" type="password" autoComplete="current-password" aria-label="Access code" value={code} onChange={(e) => setCode(e.target.value)} />
        <button className="st-btn gold" disabled={busy || !code}>{busy ? <Loader2 size={13} className="spin" /> : null} Open the studio</button>
      </div>
      {err && <div className="err">{err}</div>}
    </form>
  );
}

/* ================================================================== */
/*  Make the clips automatically                                       */
/* ================================================================== */
const JOBS = (pid) => "eks_jobs_" + pid;

export function AutoClips({ cloud, pid, board, clip, toolId, fileName, promptFor, castFor, refs, setSceneStatus, onMade, onOpenCut }) {
  const video = cloud && cloud.video;
  const [res, setRes] = useState(() => lsGet("eks_auto_res", "720p"));
  const [useRefs, setUseRefs] = useState(true);
  const [made, setMade] = useState(new Set());
  const [jobs, setJobs] = useState({}); // n -> { state, error }
  const [running, setRunning] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [msg, setMsg] = useState(null);
  const stopRef = useRef(false);
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true; // (again, after React's development double-mount)
    return () => { aliveRef.current = false; stopRef.current = true; };
  }, []);
  useEffect(() => lsSet("eks_auto_res", res), [res]);

  const n = board.length;
  const secs = Math.max(3, Math.min(15, clip));
  const tooLong = clip > 15;
  const price = video ? video.prices[res] || 0 : 0;
  const setJob = (k, v) => { if (aliveRef.current) setJobs((j) => ({ ...j, [k]: v })); };

  // what's already made for this project, and jobs still running at Google from an earlier visit
  useEffect(() => {
    let on = true;
    setMade(new Set()); setJobs({}); setMsg(null);
    (async () => {
      try { const list = await loadClips(pid); if (on) setMade(new Set(list.map((c) => c.scene))); } catch {}
      const saved = lsGet(JOBS(pid), {});
      const ids = Object.entries(saved);
      if (on && ids.length) {
        setMsg({ kind: "ok", text: `Checking ${ids.length} clip${ids.length > 1 ? "s" : ""} that were still being made…` });
        await Promise.all(ids.map(([k, id]) => follow(Number(k), id)));
        if (on && aliveRef.current) setMsg(null);
      }
    })();
    return () => { on = false; };
  }, [pid]);

  // every scene not marked "made" (new ones, "Redo later", or a made clip you tapped to make again)
  const todo = board.map((s, i) => i + 1).filter((k) => board[k - 1].status !== "done");
  const cost = todo.length * secs * price;

  function rememberJob(k, id) { const m = lsGet(JOBS(pid), {}); if (id) m[k] = id; else delete m[k]; lsSet(JOBS(pid), m); }

  async function finish(k, blob) {
    await saveClip(pid, k, blob, fileName(k) + ".mp4");
    rememberJob(k, null);
    if (!aliveRef.current) return;
    setMade((s) => new Set([...s, k]));
    setJob(k, { state: "done" });
    setSceneStatus(k - 1, "done");
    onMade();
  }

  /** Poll a running job until it finishes (no extra cost). */
  async function follow(k, id) {
    setJob(k, { state: "making" });
    for (let tries = 0; tries < 200 && aliveRef.current; tries++) {
      let r;
      try { r = await checkClip(id); }
      catch (e) { if (e.status === 401) { setJob(k, { state: "failed", error: e.message }); return; } await sleep(10000); continue; }
      if (r.blob) { await finish(k, r.blob); return; }
      if (r.error) { rememberJob(k, null); setJob(k, { state: "failed", error: r.error }); return; }
      await sleep(8000);
    }
  }

  async function makeOne(k) {
    setJob(k, { state: "making" });
    let refsOut = [];
    if (useRefs) {
      for (const name of castFor(k - 1).slice(0, 2)) {
        const r = refs[name];
        if (r && r.blob) { try { refsOut.push(await pictureForUpload(r.blob)); } catch {} }
      }
    }
    const r = await startClip({ prompt: promptFor(k - 1), seconds: secs, aspect: "16:9", resolution: res, refs: refsOut });
    if (r.blob) return finish(k, r.blob);
    if (r.error) { setJob(k, { state: "failed", error: r.error }); return; }
    if (r.id) { rememberJob(k, r.id); return follow(k, r.id); }
  }

  async function run() {
    if (!confirm) { setConfirm(true); setTimeout(() => setConfirm(false), 5000); return; }
    setConfirm(false);
    const list = todo.slice();
    if (!list.length) return;
    stopRef.current = false;
    setRunning(true); setMsg(null);
    let i = 0, fatal = null;
    const worker = async () => {
      while (i < list.length && !stopRef.current && !fatal) {
        const k = list[i++];
        try { await makeOne(k); }
        catch (e) {
          setJob(k, { state: "failed", error: e.message });
          if ([401, 429, 501].includes(e.status)) fatal = e.status === 429 ? "Google's rate limit was reached — wait a minute, then make the rest." : e.message;
        }
      }
    };
    await Promise.all([worker(), worker()]);
    if (!aliveRef.current) return;
    setRunning(false);
    setMsg(fatal ? { kind: "err", text: fatal } : stopRef.current ? { kind: "ok", text: "Stopped. Clips already being made will still arrive if you stay on this page." } : null);
  }

  async function clearMade() {
    await removeClips(pid);
    setMade(new Set()); setJobs({});
  }

  if (!video) return null;
  const counts = { making: 0, failed: 0 };
  Object.values(jobs).forEach((j) => { if (j.state === "making") counts.making++; if (j.state === "failed") counts.failed++; });
  const failed = Object.entries(jobs).filter(([, j]) => j.state === "failed");

  return (
    <section className="au-card" aria-labelledby="au-h">
      <div className="au-head" id="au-h"><Sparkles size={16} /> <b>Make the clips automatically</b> <span className="au-sub">Gemini Omni Flash · your Gemini API key</span></div>
      {toolId !== "omni" ? (
        <p className="hint">Automatic clips use Gemini Omni Flash. Set <b>Video tool</b> to Omni Flash above to use them.</p>
      ) : tooLong ? (
        <p className="hint">Gemini Omni Flash makes clips of up to 15 seconds. Set <b>Clip length</b> to 10 or 15 seconds to make them automatically.</p>
      ) : (
        <>
          <div className="au-row">
            <div className="seg" role="group" aria-label="Clip quality">
              {[["360p", "360p draft"], ["720p", "720p"], ["1080p", "1080p"]].map(([v, l]) => (
                <button key={v} className={"seg-btn" + (res === v ? " is-on" : "")} aria-pressed={res === v} onClick={() => setRes(v)} disabled={running}>{l}</button>
              ))}
            </div>
            {Object.keys(refs).length > 0 && (
              <label className="au-check"><input type="checkbox" checked={useRefs} onChange={(e) => setUseRefs(e.target.checked)} disabled={running} /> Send the character pictures</label>
            )}
          </div>
          <div className="au-chips" role="group" aria-label="Clips — tap a made one to make it again">
            {board.map((s, i) => {
              const k = i + 1, j = jobs[k];
              const again = made.has(k) && s.status !== "done";
              const st = j && j.state !== "done" ? j.state : again ? "again" : made.has(k) || s.status === "done" ? "done" : "";
              const busyK = j && j.state === "making";
              return (
                <button key={k} className={"au-chip " + st} disabled={running || busyK}
                  title={j && j.error ? j.error : again ? "Will be made again — tap to keep the one you have" : made.has(k) ? "Tap to make this clip again" : ""}
                  aria-label={`Scene ${k}${st ? ", " + (st === "again" ? "to make again" : st) : ""}`}
                  onClick={() => { if (made.has(k)) setSceneStatus(i, s.status === "done" ? "redo" : "done"); }}>{k}</button>
              );
            })}
          </div>
          <p className="au-stat">
            <b>{made.size}</b> of {n} made{counts.making ? ` · ${counts.making} being made` : ""}{counts.failed ? ` · ${counts.failed} failed` : ""}
            {todo.length > 0 && !running && <> · {todo.length} to make: {todo.length * secs} seconds of video, about <b>{money(cost)}</b> at Google's {res} price ({video.pricesChecked})</>}
          </p>
          <div className="au-row">
            {!running && todo.length > 0 && (
              <button className="st-btn gold" onClick={run}>
                <Film size={13} /> {confirm ? `Tap again to start — about ${money(cost)} on your Google account` : `Make ${todo.length} clip${todo.length > 1 ? "s" : ""}`}
              </button>
            )}
            {running && <button className="st-btn" onClick={() => { stopRef.current = true; }}><Square size={11} /> Stop after these</button>}
            {made.size > 0 && <button className="st-btn" onClick={onOpenCut}><Film size={13} /> Open in Final Cut</button>}
            {made.size > 0 && !running && <button className="st-btn" onClick={clearMade}><X size={12} /> Remove the made clips</button>}
          </div>
          {failed.length > 0 && !running && (
            <div className="au-fail"><AlertTriangle size={13} /> {failed.slice(0, 3).map(([k, j]) => `scene ${k}: ${j.error}`).join(" · ")}{failed.length > 3 ? " …" : ""}. Tap Make to try those again.</div>
          )}
          {msg && <p className={msg.kind === "err" ? "err" : "fc-ok"}>{msg.text}</p>}
          <p className="hint">Each clip takes a few minutes. Two are made at a time; you can keep working, and they go straight into Final Cut with the right scene names. To make a clip again, tap its number (or mark it “Redo later”); scenes you marked as made by hand are left alone.</p>
        </>
      )}
    </section>
  );
}

/* ================================================================== */
/*  Clips with your own Gemini key, made on the Clip Maker page        */
/* ================================================================== */
// Inside the Claude app the studio can't reach Google, so the clips are made on
// a plain web page (clip-maker.html in this repo, served by GitHub Pages).
export const CLIP_MAKER_URL = "https://monster1priyans.github.io/dhdxh/clip-maker.html";

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {}
  try {
    const ta = document.createElement("textarea");
    ta.value = text; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch { return false; }
}

export function ClipMakerCard({ toolId, clip, listText, onOpenCut }) {
  const [copied, setCopied] = useState("");
  const [manual, setManual] = useState("");
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  async function copy(what, text) {
    const ok = await copyText(text);
    setManual(ok ? "" : text);
    setCopied(ok ? what : "");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(""), 1800);
  }
  return (
    <section className="au-card cm-card" aria-labelledby="cm-h">
      <div className="au-head" id="cm-h"><Sparkles size={16} /> <b>Make the clips with your Gemini API key</b> <span className="au-sub">Gemini Omni Flash · on the Clip Maker page</span></div>
      {toolId !== "omni" ? (
        <p className="hint">The Clip Maker uses Gemini Omni Flash. Set <b>Video tool</b> to Omni Flash above to use it.</p>
      ) : clip > 15 ? (
        <p className="hint">Gemini makes clips of up to 15 seconds. Set <b>Clip length</b> to 10 or 15 seconds to use the Clip Maker.</p>
      ) : (
        <>
          <ol className="cm-steps">
            <li>
              <button className="st-btn gold" onClick={() => copy("list", listText())}>
                {copied === "list" ? <Check size={13} /> : <Copy size={13} />} {copied === "list" ? "Copied" : "Copy the clip list"}
              </button>
            </li>
            <li>
              Open the <a href={CLIP_MAKER_URL} target="_blank" rel="noopener noreferrer">Clip Maker</a> in Chrome
              {" "}(<button className="cm-link" onClick={() => copy("link", CLIP_MAKER_URL)}>{copied === "link" ? "link copied" : "copy the link"}</button>),
              paste the list there and make the clips with your key.
            </li>
            <li>Download them there as one .zip, then add it in <button className="cm-link" onClick={onOpenCut}>Final Cut</button>.</li>
          </ol>
          {manual && (
            <label className="au-lbl wide">This app didn't allow copying. Select all of this and copy it:
              <textarea className="au-in cm-manual" readOnly value={manual} onFocus={(e) => e.target.select()} />
            </label>
          )}
          <p className="hint">Claude can't connect to Google from inside the Claude app, so the videos are made on that page. Your key stays in that browser: never paste it here.</p>
        </>
      )}
    </section>
  );
}

/* ================================================================== */
/*  A character's reference picture                                    */
/* ================================================================== */
export function CharacterPicture({ pid, name, pic, onChange }) {
  const ref = useRef(null);
  return (
    <span className="au-pic">
      {pic ? <img src={pic.url} alt={`${name} reference`} /> : null}
      <button className="st-btn" onClick={() => ref.current.click()}><Upload size={12} /> {pic ? "Change picture" : "Add its picture"}</button>
      {pic && <button className="st-btn" aria-label={`Remove the picture of ${name}`} onClick={async () => { await removeRef(pid, name); onChange(); }}><X size={12} /></button>}
      <input ref={ref} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={async (e) => {
        const f = e.target.files[0]; e.target.value = "";
        if (f) { await saveRef(pid, name, f); onChange(); }
      }} />
    </span>
  );
}

/* ================================================================== */
/*  AI voices for every scene                                          */
/* ================================================================== */
const SAMPLE = "जय श्री हरि! आज हम एकादशी की पावन कथा सुनेंगे।";
const DEF_STYLE = "calm, warm, devotional storytelling, unhurried";

export function VoiceMaker({ cloud, clips, lineFor, isDialogue, langs, langLabel, onVoice }) {
  const voice = cloud && cloud.voice;
  const [list, setList] = useState(null);
  const [prov, setProv] = useState(() => lsGet("eks_voice", {}).prov || (voice && voice.gemini ? "gemini" : "elevenlabs"));
  const [narr, setNarr] = useState(() => lsGet("eks_voice", {}).narr || "");
  const [char, setChar] = useState(() => lsGet("eks_voice", {}).char || "");
  const [style, setStyle] = useState(() => lsGet("eks_voice", {}).style || DEF_STYLE);
  const [lang, setLang] = useState("hi");
  const [mute, setMute] = useState(true);
  const [state, setState] = useState({}); // clip id -> "making" | "done" | error text
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const audioRef = useRef(null);
  useEffect(() => { lsSet("eks_voice", { prov, narr, char, style }); }, [prov, narr, char, style]);
  useEffect(() => {
    if (!voice) return;
    let on = true;
    voiceList().then((d) => { if (on) setList(d); }).catch((e) => { if (on) setErr(e.message); });
    return () => { on = false; };
  }, [!!voice]);
  if (!voice) return null;
  const options = (list && list[prov]) || [];
  const pick = (v, fallback) => (options.some((o) => o.id === v) ? v : (options.find((o) => o.id === fallback) || options[0] || {}).id || "");
  const narrV = pick(narr, "Charon"), charV = pick(char, "Iapetus");
  const withLine = clips.filter((c) => lineFor(c, lang));

  async function voiceFor(text, v) {
    const key = await voiceKey([prov, v, style, text]);
    let blob = await loadVoice(key).catch(() => null);
    if (!blob) {
      blob = await makeVoice({ provider: prov, text, voice: v, style });
      saveVoice(key, blob).catch(() => {});
    }
    return blob;
  }

  async function sample() {
    setErr(null);
    try {
      const blob = await voiceFor(SAMPLE, narrV);
      const a = audioRef.current;
      a.src = URL.createObjectURL(blob);
      await a.play().catch(() => {});
    } catch (e) { setErr(e.message); }
  }

  async function makeAll(only) {
    setBusy(true); setErr(null);
    const todo = only ? [only] : withLine.slice();
    let i = 0, stop = null;
    const worker = async () => {
      while (i < todo.length && !stop) {
        const c = todo[i++];
        setState((s) => ({ ...s, [c.id]: "making" }));
        try {
          const blob = await voiceFor(lineFor(c, lang), isDialogue(c) ? charV : narrV);
          const ext = /mpeg/.test(blob.type) ? "mp3" : "wav";
          await onVoice(c.id, new File([blob], `ai-voice-scene-${String(c.scene).padStart(2, "0")}.${ext}`, { type: blob.type || "audio/wav" }), mute);
          setState((s) => ({ ...s, [c.id]: "done" }));
        } catch (e) {
          setState((s) => ({ ...s, [c.id]: e.message }));
          if ([401, 429, 501].includes(e.status)) stop = e.message;
        }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    setBusy(false);
    if (stop) setErr(stop);
  }

  const done = withLine.filter((c) => state[c.id] === "done").length;
  return (
    <div className="au-voice">
      <span className="fc-check"><Sparkles size={14} /> Make the voices with AI</span>
      <div className="au-grid">
        {voice.gemini && voice.elevenlabs && (
          <div className="seg" role="group" aria-label="Voice service">
            <button className={"seg-btn" + (prov === "gemini" ? " is-on" : "")} onClick={() => setProv("gemini")}>Gemini</button>
            <button className={"seg-btn" + (prov === "elevenlabs" ? " is-on" : "")} onClick={() => setProv("elevenlabs")}>ElevenLabs</button>
          </div>
        )}
        <label className="au-lbl">Narrator
          <select className="fc-select" value={narrV} onChange={(e) => setNarr(e.target.value)} aria-label="Narrator voice">
            {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
          </select>
        </label>
        <label className="au-lbl">Characters speaking
          <select className="fc-select" value={charV} onChange={(e) => setChar(e.target.value)} aria-label="Character voice">
            {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
          </select>
        </label>
        {langs.length > 1 && (
          <label className="au-lbl">Language
            <select className="fc-select" value={lang} onChange={(e) => setLang(e.target.value)} aria-label="Voice language">
              {langs.map((c) => <option key={c} value={c}>{langLabel(c)}</option>)}
            </select>
          </label>
        )}
      </div>
      <label className="au-lbl wide">How it sounds
        <input className="fc-in" value={style} onChange={(e) => setStyle(e.target.value)} aria-label="Voice style" />
      </label>
      <label className="fc-check" htmlFor="au-mute"><input id="au-mute" type="checkbox" checked={mute} onChange={(e) => setMute(e.target.checked)} /> Mute each clip's own sound where an AI voice is added</label>
      <div className="au-row">
        <button className="st-btn" onClick={sample} disabled={busy || !narrV}><Play size={12} /> Hear the narrator</button>
        <button className="st-btn gold" onClick={() => makeAll()} disabled={busy || !withLine.length || !narrV}>
          {busy ? <Loader2 size={13} className="spin" /> : <Mic size={13} />} {busy ? `Making voices… ${done} of ${withLine.length}` : withLine.length ? `Make voices for ${withLine.length} scene${withLine.length === 1 ? "" : "s"}` : "Add the clips first"}
        </button>
      </div>
      {withLine.some((c) => state[c.id] && state[c.id] !== "making" && state[c.id] !== "done") && (
        <div className="au-fail"><AlertTriangle size={13} /> Some voices failed:
          {withLine.filter((c) => state[c.id] && !["making", "done"].includes(state[c.id])).slice(0, 4).map((c) => (
            <button key={c.id} className="st-btn" onClick={() => makeAll(c)} disabled={busy}><RefreshCw size={11} /> scene {c.scene}</button>
          ))}
        </div>
      )}
      {err && <div className="err">{err}</div>}
      <span className="hint">Each scene gets its line as its own voice. Lines already made with the same voice and style are reused, not paid for again.</span>
      <audio ref={audioRef} hidden />
    </div>
  );
}

/* ================================================================== */
/*  Upload to YouTube                                                  */
/* ================================================================== */
function defaultSchedule(ekDate) {
  const now = new Date();
  let t = ekDate ? new Date(ekDate + "T07:00:00") : null;
  if (t) t.setDate(t.getDate() - 3);
  if (!t || t.getTime() < now.getTime() + 3600000) { t = new Date(now.getTime() + 86400000); t.setHours(7, 0, 0, 0); }
  const p = (x) => String(x).padStart(2, "0");
  return { date: `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`, time: `${p(t.getHours())}:${p(t.getMinutes())}` };
}

export function YouTubeUpload({ cloud, video, kit, thumb, ekDate }) {
  const yt = cloud && cloud.youtube;
  const [chan, setChan] = useState(null);
  const [connErr, setConnErr] = useState(null);
  const [title, setTitle] = useState(null);
  const [desc, setDesc] = useState(null);
  const [privacy, setPrivacy] = useState("schedule");
  const sched0 = defaultSchedule(ekDate);
  const [date, setDate] = useState(sched0.date);
  const [time, setTime] = useState(sched0.time);
  const [cat, setCat] = useState("1");
  const [synthetic, setSynthetic] = useState(false);
  const [withThumb, setWithThumb] = useState(true);
  const [withSubs, setWithSubs] = useState(true);
  const [step, setStep] = useState(null); // { text, pct }
  const [done, setDone] = useState(null);
  const [err, setErr] = useState(null);
  const [notes, setNotes] = useState([]);

  useEffect(() => {
    if (!yt || !yt.connected) return;
    let on = true;
    ytToken().then((t) => { if (on) setChan(t.channel || { title: "your channel" }); }).catch((e) => { if (on) setConnErr(e.message); });
    return () => { on = false; };
  }, [yt && yt.connected]);
  if (!yt) return null;

  const T = title ?? kit.title, D = desc ?? kit.description;
  const publishAt = privacy === "schedule" ? new Date(`${date}T${time}:00`) : null;
  const badTime = publishAt && (isNaN(publishAt.getTime()) || publishAt.getTime() < Date.now() + 15 * 60000);

  async function upload() {
    setErr(null); setDone(null); setNotes([]);
    const later = [];
    try {
      setStep({ text: "Signing in to YouTube…", pct: 0 });
      const tok = await ytToken();
      const base = tok.apiBase || "https://www.googleapis.com";
      setStep({ text: "Uploading the video…", pct: 0 });
      const v = await uploadVideo({
        token: tok.access_token, apiBase: base, blob: video.blob,
        meta: {
          title: T, description: D, tags: kit.tags, categoryId: cat,
          privacy: privacy === "schedule" ? "private" : privacy, publishAt: publishAt ? publishAt.toISOString() : null,
          madeForKids: false, synthetic, language: "hi",
        },
        onProgress: (p) => setStep({ text: "Uploading the video…", pct: p }),
      });
      if (withThumb) {
        setStep({ text: "Adding the thumbnail…", pct: 1 });
        try { const b = await thumb(); if (b) await setThumbnail({ token: tok.access_token, apiBase: base, videoId: v.id, blob: b }); }
        catch (e) { later.push(`Thumbnail: ${e.message}`); }
      }
      if (withSubs) {
        for (const s of kit.srts) {
          setStep({ text: `Adding ${s.name} subtitles…`, pct: 1 });
          try { await addCaptions({ token: tok.access_token, apiBase: base, videoId: v.id, language: s.code, name: s.name, srt: s.text }); }
          catch (e) { later.push(`${s.name} subtitles: ${e.message}`); }
        }
      }
      setDone(v);
      setNotes(later);
    } catch (e) {
      setErr(e.message);
    } finally {
      setStep(null);
    }
  }

  return (
    <div className="au-yt">
      {!yt.connected ? (
        <div className="au-row">
          <a className="st-btn gold" href={ytConnectUrl(typeof location !== "undefined" ? location.pathname : "/ekadashi")}
            onClick={(e) => {
              // a small window keeps this page (and the exported video) as it is
              const w = window.open(e.currentTarget.href, "eks-youtube", "width=520,height=680");
              if (w) e.preventDefault();
            }}><Youtube size={14} /> Connect your YouTube channel</a>
          <span className="hint">Google asks you to allow uploads, subtitles and thumbnails for this studio.</span>
        </div>
      ) : (
        <div className="au-row">
          <span className="au-chan"><Youtube size={14} /> {chan ? <>Connected to <b>{chan.title}</b></> : connErr ? connErr : "Connecting…"}</span>
          <button className="st-btn" onClick={async () => { await ytDisconnect(); location.reload(); }}>Disconnect</button>
        </div>
      )}

      <div className="au-warn">
        <AlertTriangle size={14} />
        <span>YouTube keeps videos uploaded by an app <b>private and locked</b> until that app's Google Cloud project passes YouTube's free audit. Until yours has passed, upload in YouTube Studio instead, or upload here as Private to check the details. Apply for the audit with the <a href="https://support.google.com/youtube/contact/yt_api_form" target="_blank" rel="noreferrer">YouTube API audit form</a>.</span>
      </div>

      {!video ? (
        <p className="hint">Export the video in step 3 first; then upload it here.</p>
      ) : (
        <>
          <label className="au-lbl wide">Title
            <input className="fc-in deva" value={T} maxLength={100} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className="au-lbl wide">Description
            <textarea className="fc-in deva au-desc" rows={6} value={D} onChange={(e) => setDesc(e.target.value)} />
          </label>
          <div className="au-grid">
            <div className="seg" role="group" aria-label="Who can see it">
              {[["schedule", "Schedule"], ["private", "Private"], ["unlisted", "Unlisted"], ["public", "Public now"]].map(([v, l]) => (
                <button key={v} className={"seg-btn" + (privacy === v ? " is-on" : "")} aria-pressed={privacy === v} onClick={() => setPrivacy(v)}>{l}</button>
              ))}
            </div>
            {privacy === "schedule" && (
              <span className="au-when">
                <input type="date" className="fc-in" aria-label="Publish date" value={date} onChange={(e) => setDate(e.target.value)} />
                <input type="time" className="fc-in" aria-label="Publish time" value={time} onChange={(e) => setTime(e.target.value)} />
              </span>
            )}
            <label className="au-lbl">Category
              <select className="fc-select" value={cat} onChange={(e) => setCat(e.target.value)}>{CATEGORIES.map((c) => <option key={c.v} value={c.v}>{c.l}</option>)}</select>
            </label>
          </div>
          {badTime && <p className="err">Pick a publish time at least 15 minutes from now.</p>}
          <label className="fc-check"><input type="checkbox" checked={withThumb} onChange={(e) => setWithThumb(e.target.checked)} /> Add the thumbnail you chose in step 4</label>
          {kit.srts.length > 0 && <label className="fc-check"><input type="checkbox" checked={withSubs} onChange={(e) => setWithSubs(e.target.checked)} /> Add subtitles ({kit.srts.map((s) => s.name).join(", ")})</label>}
          <label className="fc-check"><input type="checkbox" checked={synthetic} onChange={(e) => setSynthetic(e.target.checked)} /> Mark as altered or synthetic content</label>
          <span className="hint">YouTube asks you to mark realistic-looking AI video; clearly animated stories like these usually don't need it. Made for kids is set to “No”.</span>
          <div className="au-row">
            <button className="st-btn gold" onClick={upload} disabled={!yt.connected || !!step || badTime || !T.trim()}>
              {step ? <Loader2 size={13} className="spin" /> : <Upload size={13} />} {privacy === "schedule" ? "Upload and schedule" : "Upload to YouTube"}
            </button>
            <span className="hint">{(video.size / 1048576).toFixed(0)} MB · {video.label}</span>
          </div>
          {step && (
            <div className="au-prog" role="status">
              <span>{step.text}{step.pct > 0 && step.pct < 1 ? ` ${Math.round(step.pct * 100)}%` : ""}</span>
              <div className="fc-prog"><span style={{ width: Math.round((step.pct || 0) * 100) + "%" }} /></div>
            </div>
          )}
          {done && (
            <div className="au-done">
              <Check size={14} /> Uploaded{privacy === "schedule" ? `, scheduled for ${publishAt.toLocaleString()}` : ""}.
              {" "}<a href={`https://studio.youtube.com/video/${done.id}/edit`} target="_blank" rel="noreferrer">Open it in YouTube Studio</a> · <a href={`https://youtu.be/${done.id}`} target="_blank" rel="noreferrer">youtu.be/{done.id}</a>
              {notes.length > 0 && <ul>{notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
            </div>
          )}
          {err && <p className="err">Upload stopped: {err}</p>}
        </>
      )}
    </div>
  );
}

export const AUTO_CSS = `
.au-gate{display:flex; flex-direction:column; gap:10px; max-width:560px; margin:0 auto 18px;}
.au-row{display:flex; align-items:center; gap:8px 10px; flex-wrap:wrap;}
.au-in{flex:1; min-width:180px; min-height:38px; background:rgba(21,13,40,.6); border:1px solid rgba(230,174,55,.3); border-radius:9px; color:#EDE2C8; padding:6px 10px; font:inherit;}
.au-card{display:flex; flex-direction:column; gap:10px; background:rgba(63,163,91,.06); border:1px solid rgba(127,227,164,.28); border-radius:14px; padding:12px 14px; margin-bottom:12px;}
.au-head{display:flex; align-items:center; gap:7px; flex-wrap:wrap; color:#CFEFD8; font-size:14px;}
.au-head b{color:#E8F7EC; font-weight:600;}
.au-sub{font-size:11.5px; color:#9FC9AC; letter-spacing:.3px;}
.au-check{display:inline-flex; align-items:center; gap:6px; font-size:12.5px; color:#D9CDAF;}
.au-card .seg-btn{white-space:nowrap; padding-left:12px; padding-right:12px;}
.au-chips{display:flex; flex-wrap:wrap; gap:4px;}
.au-chip{min-width:28px; height:24px; padding:0 5px; border-radius:6px; border:1px solid rgba(255,255,255,.12); background:rgba(255,255,255,.04); color:#BFB297; font-size:11.5px; display:inline-flex; align-items:center; justify-content:center; font-variant-numeric:tabular-nums;}
.au-chip.done{background:rgba(63,163,91,.25); border-color:rgba(127,227,164,.5); color:#E8F7EC;}
.au-chip.making{border-color:var(--gold); color:#FFF3D6; animation:auPulse 1.2s ease-in-out infinite;}
.au-chip.failed{background:rgba(198,64,44,.2); border-color:rgba(198,64,44,.5); color:#F6C9BC;}
.au-chip.again{background:rgba(219,91,34,.16); border-color:rgba(219,91,34,.5); color:#F6D2BC; border-style:dashed;}
button.au-chip{cursor:pointer;}
button.au-chip:disabled{cursor:default;}
@keyframes auPulse{50%{background:rgba(230,174,55,.22);}}
.au-stat{margin:0; font-size:12.5px; color:#CFC2A6; line-height:1.55;}
.au-stat b{color:#F3E9D0;}
.au-fail{display:flex; align-items:center; gap:6px; flex-wrap:wrap; font-size:12px; color:#F6C9BC; background:rgba(198,64,44,.1); border:1px solid rgba(198,64,44,.35); border-radius:9px; padding:6px 9px;}
.au-pic{display:inline-flex; align-items:center; gap:6px;}
.au-pic img{width:40px; height:40px; object-fit:cover; border-radius:8px; border:1px solid rgba(230,174,55,.35);}
.au-voice{display:flex; flex-direction:column; gap:9px; margin-top:6px; padding-top:9px; border-top:1px dashed rgba(230,174,55,.18);}
.au-grid{display:flex; flex-wrap:wrap; gap:8px 12px; align-items:flex-end;}
.au-lbl{display:flex; flex-direction:column; gap:4px; font-size:11.5px; color:#BFB297; min-width:0;}
.au-lbl.wide{width:100%;}
.au-lbl .fc-in{width:100%;}
.au-yt{display:flex; flex-direction:column; gap:10px;}
.au-chan{display:inline-flex; align-items:center; gap:6px; font-size:13px; color:#E7DABB;}
.au-chan b{color:#FFF3D6;}
.au-warn{display:flex; gap:8px; align-items:flex-start; font-size:12.5px; line-height:1.55; color:#F3DFB0; background:rgba(230,174,55,.1); border:1px solid rgba(230,174,55,.35); border-radius:10px; padding:9px 11px;}
.au-warn svg{flex:none; margin-top:2px; color:var(--gold);}
.au-warn a, .au-done a{color:var(--gold-soft);}
.au-desc{min-height:130px; resize:vertical;}
.au-when{display:inline-flex; gap:6px; flex-wrap:wrap;}
.au-when .fc-in{width:auto;}
.au-prog{display:flex; flex-direction:column; gap:5px; font-size:12.5px; color:var(--gold-soft);}
.au-done{font-size:13px; color:#CFEFD8; background:rgba(63,163,91,.1); border:1px solid rgba(127,227,164,.35); border-radius:10px; padding:9px 11px; line-height:1.6;}
.au-done ul{margin:6px 0 0; padding-left:18px; color:#F3DFB0;}
.cm-steps{margin:0; padding-left:20px; display:flex; flex-direction:column; gap:7px; font-size:13.5px; color:#E7DABB; line-height:1.55;}
.cm-steps a{color:var(--gold-soft);}
.cm-link{background:none; border:none; padding:0; font:inherit; color:var(--gold-soft); text-decoration:underline; text-underline-offset:2px; cursor:pointer;}
.cm-manual{width:100%; min-height:90px; font-size:12px; resize:vertical;}
@media (prefers-reduced-motion: reduce){ .au-chip.making{animation:none;} }
`;
