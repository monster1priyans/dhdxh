'use client';

/*
 * Shorts maker — a vertical YouTube Short cut from the same clips:
 * a few scenes in story order, a big hook line for the first seconds,
 * subtitles, and an end card that sends viewers to the full katha.
 * Uses Final Cut's preview/export engine (passed in as `engine`).
 */

import React, { useState, useEffect, useRef, useMemo } from "react";
import { Film, Play, Square, Download, Sparkles, Youtube, X, Check } from "./ekadashi-icons";
import { saveFile } from "./ekadashi-save";
import { askClaudeJson } from "./ekadashi-ai";
import { Seg, CopyMini, Skips, RunClock } from "./ekadashi-fcui";
import { FORMATS, buildTimeline, composeFrame, drawCard, fmtClock, fmtSec, loadFonts, once } from "./ekadashi-render";
import { langNative, ensureFonts } from "./ekadashi-langs";

const F = FORMATS.short;
const AIM = 55; // seconds of scenes to aim for when picking automatically

function fmtMB(b) { const mb = b / 1048576; return (mb >= 100 ? mb.toFixed(0) : mb.toFixed(1)) + " MB"; }
const lenOf = (c) => Math.max(0.5, c.trimOut - c.trimIn);

/** Evenly spaced scenes across the story (first and last included), within about a minute. */
export function autoPick(timeline, want = 5) {
  const n = timeline.length;
  if (!n) return [];
  for (let k = Math.min(want, n); k >= 1; k--) {
    const idx = k === 1 ? [0] : Array.from({ length: k }, (_, i) => Math.round((i * (n - 1)) / (k - 1)));
    const pick = [...new Set(idx)].map((i) => timeline[i]);
    if (k <= 3 || pick.reduce((a, c) => a + lenOf(c), 0) <= AIM) return pick.map((c) => c.id);
  }
  return [timeline[0].id];
}

function shortPrompt(ek, list) {
  return `You help a devotional YouTube channel turn its ${ek.en} Ekadashi (${ek.hi}) vrat katha video into a YouTube Short.

The scenes of the full video (scene number · length · title — Hindi line):
${list}

Pick 4 to 6 scenes, in story order, that make a gripping Short under 55 seconds in total: a striking opening moment, the turn of the story, and the blessing or lesson at the end.
Then write:
- "hook": one short Hindi line (at most 8 words) shown big on screen for the first 3 seconds — a question or a surprise that makes people keep watching. No hashtags, no emojis.
- "title": a YouTube Shorts title in Hindi with a few English words, under 90 characters, ending with #Shorts.
- "hashtags": 5 to 8 hashtags, starting with #Shorts.

Reply with only JSON like:
{"scenes":[2,9,17,30,41],"hook":"...","title":"... #Shorts","hashtags":["#Shorts","#Ekadashi"]}`;
}

export default function ShortMaker({ timeline, texts, sett, ek, board, hasText, overlays, engine, slug, subLangs = [] }) {
  const [picks, setPicks] = useState(null); // null: picked automatically
  const [hook, setHook] = useState(null);
  const [title, setTitle] = useState(null);
  const [tags, setTags] = useState(null);
  const [subsSel, setSubs] = useState(null); // null: Hindi when the storyboard has lines
  const [fit, setFit] = useState("contain");
  const [endTitle, setEndTitle] = useState("पूरी कथा चैनल पर");
  const [result, setResult] = useState(null);
  const [msg, setMsg] = useState(null);
  const [asking, setAsking] = useState(false);
  const [askMsg, setAskMsg] = useState(null);
  const canvasRef = useRef(null), boxRef = useRef(null), vRef = useRef(null);

  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url); }, [result]);
  const subs = hasText ? (subsSel && (["off", "hi", "en"].includes(subsSel) || subLangs.includes(subsSel)) ? subsSel : "hi") : "off";

  const ids = useMemo(() => {
    const have = new Set(timeline.map((c) => c.id));
    const p = picks ? picks.filter((id) => have.has(id)) : autoPick(timeline);
    return new Set(p);
  }, [picks, timeline]);
  const chosen = useMemo(() => timeline.filter((c) => ids.has(c.id)), [timeline, ids]);

  const hookText = (hook ?? `${ek.hi} — यह कथा आपको चौंका देगी`).trim();
  const titleText = title ?? `${ek.hi} की अद्भुत कथा | ${ek.en} Ekadashi #Shorts`;
  const tagText = tags ?? ["#Shorts", "#Ekadashi", "#" + String(ek.en || "").replace(/\s+/g, "") + "Ekadashi", "#एकादशी", "#VratKatha", "#Bhakti"].join(" ");
  const descText = `${hookText}\n\nपूरी व्रत कथा हमारे चैनल पर देखें। Watch the full ${ek.en} Ekadashi katha on the channel.\n\n${tagText}`;

  const shortSett = useMemo(() => ({
    ...sett,
    intro: false, shlokaOn: false,
    outro: !!endTitle.trim(), outroTitle: endTitle, outroSub: "Full katha on the channel", outroDur: 2.5,
    subs,
    transition: sett.transition === "dip" ? "fade" : sett.transition,
  }), [sett, endTitle, subs]);
  const stl = useMemo(() => buildTimeline(chosen, shortSett, texts), [chosen, shortSett, board]);
  const ov = useMemo(() => ({
    mantra: overlays.mantra ? { ...overlays.mantra, pos: "top" } : null,
    chapters: null,
    hook: hookText ? { text: hookText, until: 3 } : null,
  }), [overlays.mantra && overlays.mantra.text, hookText]);

  const mine = engine.run && engine.run.who === "short";
  const busy = !!engine.run;
  const plan = () => ({
    who: "short", canvas: canvasRef.current, monitor: boxRef.current, parts: stl.parts, total: stl.total, f: F,
    ov, subs: subs !== "off", subsLang: subs, fit, onResult: setResult, onMsg: setMsg, what: "Short", fastOk: engine.fastOk,
  });

  // a still of the Short's first seconds while nothing plays
  useEffect(() => {
    if (mine) return;
    const c = canvasRef.current;
    if (!c) return;
    let cancelled = false;
    c.width = F.w; c.height = F.h;
    (async () => {
      if (subs !== "off" && subs !== "hi" && subs !== "en") await ensureFonts([subs]);
      await loadFonts(stl.parts.map((p) => p.sub || "").join(" ").slice(0, 600));
      if (cancelled) return;
      const g = c.getContext("2d");
      const i = stl.parts.findIndex((p) => p.kind === "clip");
      if (i < 0) { drawCard(g, { title: "YouTube Short", sub: "Pick scenes to see it here", len: 1 }, F.w, F.h, 0); return; }
      const p = stl.parts[i];
      const t = p.start + Math.min(1, p.len / 2);
      let src = p.clip.img;
      if (p.clip.kind !== "image") {
        const v = vRef.current;
        if (!v) return;
        if (v.src !== p.clip.url) { v.src = p.clip.url; await once(v, "loadedmetadata", 8000); }
        v.currentTime = p.clip.trimIn + (t - p.start);
        await once(v, "seeked", 8000);
        src = v;
      }
      if (cancelled) return;
      composeFrame(g, F.w, F.h, stl.parts, t, { fit, mark: engine.mark, subs: subs !== "off", overlays: ov }, (j) => (j === i ? src : null));
    })();
    return () => { cancelled = true; };
  }, [mine, stl, fit, subs, ov, JSON.stringify(engine.mark)]);

  function toggle(id) {
    const cur = [...ids];
    setPicks(ids.has(id) ? cur.filter((x) => x !== id) : [...cur, id]);
  }

  async function askClaude() {
    setAsking(true); setAskMsg(null);
    try {
      const list = timeline.map((c) => {
        const tx = texts(c.scene);
        return `${c.scene} · ${fmtSec(lenOf(c))} · ${tx.title}${tx.hi ? " — " + tx.hi : ""}`;
      }).join("\n");
      const r = await askClaudeJson(shortPrompt(ek, list), { fresh: true });
      if (!r || typeof r !== "object") throw new Error("Claude's answer couldn't be read — try again");
      const nums = (Array.isArray(r.scenes) ? r.scenes : []).map((x) => Math.round(Number(x)));
      const got = timeline.filter((c) => nums.includes(c.scene));
      if (got.length >= 2) setPicks(got.map((c) => c.id));
      if (r.hook) setHook(String(r.hook).replace(/\s+/g, " ").trim().slice(0, 90));
      if (r.title) setTitle(String(r.title).replace(/\s+/g, " ").trim().slice(0, 100));
      if (Array.isArray(r.hashtags) && r.hashtags.length) {
        setTags(r.hashtags.map((h) => String(h).trim().replace(/\s+/g, "")).filter(Boolean).map((h) => (h.startsWith("#") ? h : "#" + h)).slice(0, 10).join(" "));
      }
      setAskMsg({ kind: "ok", text: got.length >= 2 ? `Claude picked scenes ${got.map((c) => c.scene).join(", ")} and wrote the hook, title and hashtags. Change anything you like.` : "Claude wrote the hook, title and hashtags." });
    } catch (e) {
      setAskMsg({ kind: "err", text: `Couldn't ask Claude: ${e.message}` });
    } finally {
      setAsking(false);
    }
  }

  async function save() {
    if (!result) return;
    try {
      const r = await saveFile(`${slug}-short.${result.ext}`, result.blob);
      if (r === "saved") setMsg({ kind: "ok", text: "Short saved. Upload it on YouTube like any video: it becomes a Short because it's vertical." });
    } catch (e) { setMsg({ kind: "err", text: e.message }); }
  }

  if (!timeline.length) return <p className="hint">Add your clips in step 1 first. The Short is cut from the same clips.</p>;

  return (
    <div className="fc-short">
      <div className="fc-short-view">
        <div ref={boxRef} className="fc-monitor portrait fc-short-mon" style={{ aspectRatio: `${F.w} / ${F.h}` }}>
          <canvas ref={canvasRef} width={F.w} height={F.h} aria-label="Short monitor" />
        </div>
        <video ref={vRef} muted playsInline preload="auto" hidden />
        <span className="fc-short-len">{chosen.length} scene{chosen.length === 1 ? "" : "s"} · {fmtClock(stl.total)}</span>
      </div>

      <div className="fc-short-side">
        <div className="fc-short-acts">
          <button className="fc-btn gold" onClick={askClaude} disabled={asking}>
            <Sparkles size={13} /> {asking ? "Claude is choosing…" : "Let Claude pick the scenes and hook"}
          </button>
          <button className="fc-btn" onClick={() => setPicks(null)} disabled={!picks}>Pick evenly</button>
          <button className="fc-btn" onClick={() => setPicks([])} disabled={!ids.size}><X size={12} /> Clear</button>
        </div>
        {askMsg && <p className={askMsg.kind === "err" ? "err" : "fc-ok"}>{askMsg.text}</p>}

        <div className="fc-lbl">Scenes in the Short <span className="hint">· tap to add or take out; they play in story order</span></div>
        <div className="fc-short-picks" role="group" aria-label="Scenes in the Short">
          {timeline.map((c) => {
            const on = ids.has(c.id);
            return (
              <button key={c.id} className={"fc-pick" + (on ? " on" : "")} aria-pressed={on} onClick={() => toggle(c.id)}
                title={texts(c.scene).title} disabled={busy}>
                {c.thumb ? <img src={c.thumb} alt="" /> : <Film size={14} />}
                <span>{c.scene}</span>
                {on && <i><Check size={10} /></i>}
              </button>
            );
          })}
        </div>
        {stl.total > 60 && <p className="fc-note">This Short is {fmtClock(stl.total)} long. YouTube takes Shorts up to 3 minutes, but most Shorts are under a minute — take out a scene or two if you like.</p>}

        <label className="cfg-field" htmlFor="fc-sh-hook"><span className="fc-lbl">Hook line (first 3 seconds)</span>
          <input id="fc-sh-hook" className="fc-in deva" value={hookText} onChange={(e) => setHook(e.target.value)} placeholder="A question or surprise" />
        </label>
        <label className="cfg-field" htmlFor="fc-sh-end"><span className="fc-lbl">End card</span>
          <input id="fc-sh-end" className="fc-in deva" value={endTitle} onChange={(e) => setEndTitle(e.target.value)} />
        </label>
        <div className="fc-short-opts">
          <div className="field">
            <span className="lbl">Subtitles</span>
            <Seg label="Short subtitles" value={subs} onChange={setSubs}
              options={[{ v: "off", l: "Off" }, { v: "hi", l: "हिन्दी", disabled: !hasText }, { v: "en", l: "English", disabled: !hasText }, ...subLangs.map((c) => ({ v: c, l: langNative(c) }))]} />
          </div>
          <div className="field">
            <span className="lbl">Wide clips in a tall frame</span>
            <Seg label="Short framing" value={fit} onChange={setFit}
              options={[{ v: "contain", l: "Whole picture" }, { v: "cover", l: "Fill & crop" }]} />
          </div>
        </div>

        <div className="fc-runrow">
          {!busy && <button className="fc-btn" onClick={() => engine.start("preview", 0, plan())} disabled={!chosen.length}><Play size={13} /> Preview Short</button>}
          {!busy && <button className="fc-btn gold" onClick={() => engine.start("export", 0, plan())} disabled={!chosen.length}><Film size={14} /> Export Short</button>}
          {mine && <button className="fc-btn danger" onClick={engine.stop}><Square size={12} /> Stop {engine.run.kind === "export" ? "export" : "preview"}</button>}
          {mine && engine.run.kind === "preview" && <Skips label="Skip in the Short preview" onSkip={engine.seek} />}
          {mine && <RunClock infoRef={engine.runInfo} running />}
          {busy && !mine && <span className="hint">The main video is playing or exporting above. The Short can be made when it finishes.</span>}
        </div>
        {msg && <p className={msg.kind === "err" ? "err" : "fc-ok"}>{msg.text}</p>}
        {result && (
          <div className="fc-result fc-short-result">
            <video src={result.url} controls playsInline />
            <span className="fc-result-meta">{result.label} · {fmtClock(result.dur)} · {fmtMB(result.size)} · .{result.ext}{result.secs ? ` · made in ${fmtClock(result.secs)}` : ""}</span>
            <div className="fc-ed-row"><button className="fc-btn gold" onClick={save}><Download size={14} /> Save Short (.{result.ext})</button></div>
          </div>
        )}

        <div className="fc-kit fc-short-kit">
          <div className="yt-field">
            <div className="yt-lbl"><span><Youtube size={13} /> Short title</span><CopyMini text={titleText} label="Copy Short title" /></div>
            <input className="fc-in deva" aria-label="Short title" value={titleText} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="yt-field">
            <div className="yt-lbl"><span>Short description</span><CopyMini text={descText} label="Copy Short description" /></div>
            <pre className="fc-chapters">{descText}</pre>
          </div>
          <div className="yt-field">
            <div className="yt-lbl"><span>Hashtags</span><CopyMini text={tagText} label="Copy hashtags" /></div>
            <input className="fc-in" aria-label="Hashtags" value={tagText} onChange={(e) => setTags(e.target.value)} />
          </div>
          <span className="hint">After uploading, open the Short in YouTube Studio and set <b>Related video</b> to your full katha, so viewers can jump to it.</span>
        </div>
      </div>
    </div>
  );
}
