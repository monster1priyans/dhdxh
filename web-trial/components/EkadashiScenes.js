'use client';

/*
 * Scene work for the studio's storyboard:
 * - PlanEditor: review the planned moments (one per scene) before any
 *   scene is written — edit, move, add or delete them.
 * - SceneTools: edit one scene by hand, or have Claude rewrite it with a
 *   note; warns when the spoken line is too long for the clip.
 * - Tracker ("Make clips"): one scene at a time with Copy prompt, Copy
 *   file name and Done / Redo, so 42 clips never get mixed up. The file
 *   names ("Utpanna-scene-07") are what Final Cut reads to order clips.
 */
import React, { useState } from "react";
import { Copy, Check, Loader2, RefreshCw, Sparkles, X, Film, ScrollText } from "./ekadashi-icons";

/* ---- line length ---------------------------------------------------- */
// a calm devotional narration speaks about 2.6 words a second; leave ~1.5 s of breathing room
const WORDS_PER_SEC = 2.6;
export function maxWordsFor(clip) { return Math.max(8, Math.floor((clip - 1.5) * WORDS_PER_SEC)); }
export function wordCount(text) {
  return (text || "").replace(/[।॥|.,!?;:"'“”‘’()\-–—…]/g, " ").trim().split(/\s+/).filter(Boolean).length;
}
export function isTooLong(scene, clip) { return wordCount(scene && scene.hindi) > maxWordsFor(clip); }
export function shortenNote(clip) {
  return `Make the HINDI and ENGLISH lines shorter: at most ${maxWordsFor(clip)} words each, same meaning, so the line can be spoken calmly within ${clip} seconds. Keep everything else.`;
}

export function fileNameFor(ekEn, n) {
  return `${(ekEn || "Ekadashi").replace(/[^\w]+/g, "-")}-scene-${String(n).padStart(2, "0")}`;
}

function CopyButton({ text, label, children, gold, big }) {
  const [done, setDone] = useState(false);
  return (
    <button className={"st-btn" + (gold ? " gold" : "") + (big ? " big" : "")} aria-label={label} onClick={async () => {
      try { await navigator.clipboard.writeText(text); }
      catch {
        const ta = document.createElement("textarea");
        ta.value = text; document.body.appendChild(ta); ta.select();
        try { document.execCommand("copy"); } catch {}
        ta.remove();
      }
      setDone(true); setTimeout(() => setDone(false), 1400);
    }}>
      {done ? <Check size={big ? 16 : 13} /> : <Copy size={big ? 16 : 13} />} {done ? "Copied" : children}
    </button>
  );
}

/* ---- scene plan ----------------------------------------------------- */
export function PlanEditor({ beats, onChange, runtimeLabel, onWrite, onReplan, busy }) {
  const upd = (i, v) => onChange(beats.map((b, j) => (j === i ? v : b)));
  const move = (i, d) => {
    const j = i + d;
    if (j < 0 || j >= beats.length) return;
    const nb = beats.slice();
    [nb[i], nb[j]] = [nb[j], nb[i]];
    onChange(nb);
  };
  const del = (i) => onChange(beats.filter((_, j) => j !== i));
  const add = (i) => { const nb = beats.slice(); nb.splice(i + 1, 0, ""); onChange(nb); };
  const n = beats.length;
  return (
    <section className="card plan" aria-labelledby="plan-h">
      <div className="section-h" id="plan-h"><ScrollText size={18} /><span>Scene plan</span><span className="section-sub">one new moment per scene</span></div>
      <p className="plan-intro">Check the story moments before the scenes are written. Change any line, move or delete moments, or add one with +. Each line becomes one scene.</p>
      <ol className="plan-list">
        {beats.map((b, i) => (
          <li key={i} className="plan-row">
            <span className="plan-n">{String(i + 1).padStart(2, "0")}</span>
            <textarea id={"plan-" + i} className="plan-in" rows={1} value={b} aria-label={`Moment for scene ${i + 1}`}
              placeholder="What happens in this scene" onChange={(e) => upd(i, e.target.value)} />
            <div className="plan-acts">
              <button aria-label={`Move moment ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
              <button aria-label={`Move moment ${i + 1} down`} disabled={i === n - 1} onClick={() => move(i, 1)}>↓</button>
              <button aria-label={`Add a moment after ${i + 1}`} onClick={() => add(i)}>+</button>
              <button aria-label={`Delete moment ${i + 1}`} onClick={() => del(i)}><X size={13} /></button>
            </div>
          </li>
        ))}
      </ol>
      <div className="plan-foot">
        <span className="hint">{n} scene{n === 1 ? "" : "s"} · {runtimeLabel}</span>
        <button className="ghost-gold sm" onClick={onReplan} disabled={busy}><RefreshCw size={13} /> Make a new plan</button>
      </div>
      <button className="generate plan-go" onClick={onWrite} disabled={busy || !beats.some((b) => b.trim())}>
        {busy ? <Loader2 size={18} className="spin" /> : <Sparkles size={18} />}
        <span>Write the {n} scenes</span>
      </button>
    </section>
  );
}

/* ---- one scene: edit, rewrite, line check ---------------------------- */
const FIELDS = [
  ["title", "Title", 1, false],
  ["scene", "What we see", 3, false],
  ["camera", "Camera", 2, false],
  ["audio", "Music & sound", 1, false],
  ["hindi", "Hindi line (spoken)", 2, true],
  ["english", "English line", 2, false],
];

export function SceneTools({ scene, n, clip, onSave, onRewrite }) {
  const [mode, setMode] = useState(null);
  const [draft, setDraft] = useState(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const max = maxWordsFor(clip);
  const words = wordCount(scene.hindi);
  const long = words > max;

  const run = async (noteText) => {
    setBusy(true); setErr("");
    try { await onRewrite(noteText); setMode(null); setNote(""); }
    catch (e) { setErr("Couldn't rewrite: " + ((e && e.message) || "try again")); }
    finally { setBusy(false); }
  };

  return (
    <div className="st">
      {long && (
        <div className="st-long">
          <span>The Hindi line is {words} words — about {Math.round(words / WORDS_PER_SEC + 0.5)} s to say, but the clip is {clip} s. Aim for {max} words or fewer.</span>
          <button className="st-btn" onClick={() => run(shortenNote(clip))} disabled={busy}>Make it shorter</button>
        </div>
      )}
      <div className="st-row">
        <button className="st-btn" aria-expanded={mode === "edit"} onClick={() => { setMode(mode === "edit" ? null : "edit"); setDraft({ ...scene }); }}>Edit</button>
        <button className="st-btn" aria-expanded={mode === "rewrite"} onClick={() => setMode(mode === "rewrite" ? null : "rewrite")}><Sparkles size={13} /> Rewrite with Claude</button>
        {busy && <span className="st-busy"><Loader2 size={13} className="spin" /> Rewriting scene {n}…</span>}
      </div>
      {mode === "edit" && draft && (
        <div className="st-form">
          {FIELDS.map(([k, label, rows, deva]) => (
            <div key={k} className="cfg-field">
              <label htmlFor={`st-${n}-${k}`}>{label}{k === "hindi" ? ` · ${wordCount(draft.hindi)} / ${max} words` : ""}</label>
              <textarea id={`st-${n}-${k}`} rows={rows} className={deva ? "deva" : ""} value={draft[k] || ""}
                onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} />
            </div>
          ))}
          <div className="st-row">
            <button className="st-btn gold" onClick={() => { onSave(draft); setMode(null); }}>Save scene</button>
            <button className="st-btn" onClick={() => setMode(null)}>Cancel</button>
          </div>
        </div>
      )}
      {mode === "rewrite" && (
        <div className="st-form">
          <div className="cfg-field">
            <label htmlFor={`st-note-${n}`}>What should change? (optional)</label>
            <input id={`st-note-${n}`} value={note} placeholder="e.g. shorter, more emotion, show Lord Vishnu"
              onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !busy) run(note); }} />
          </div>
          <div className="st-row">
            <button className="st-btn gold" onClick={() => run(note)} disabled={busy}><Sparkles size={13} /> Rewrite scene {n}</button>
          </div>
        </div>
      )}
      {err && <div className="st-err">{err}</div>}
    </div>
  );
}

/* ---- Make clips: one scene at a time --------------------------------- */
const STATUS_LABEL = { done: "Made", redo: "Redo" };

export function Tracker({ board, ekEn, pos, setPos, promptFor, negativeFor, castFor, tool, setSceneStatus, renderTools, onFinalCut }) {
  const n = board.length;
  if (!n) return null;
  const i = Math.min(Math.max(0, pos || 0), n - 1);
  const s = board[i];
  const done = board.filter((x) => x.status === "done").length;
  const redo = board.filter((x) => x.status === "redo").length;
  const nextNotDone = () => {
    for (let k = 1; k < n; k++) { const j = (i + k) % n; if (board[j].status !== "done") return j; }
    return i;
  };
  const mark = (st) => { setSceneStatus(i, st); setPos(nextNotDone()); };
  const name = fileNameFor(ekEn, i + 1);
  const allDone = done === n;
  const neg = negativeFor ? negativeFor(i) : "";
  const cast = castFor ? castFor(i) : [];
  const toolName = tool ? tool.name : "your video tool";

  return (
    <div className="trk">
      <div className="trk-top">
        <span className="trk-count"><b>{done}</b> of {n} clips made{redo ? ` · ${redo} to redo` : ""}</span>
        <div className="trk-bar" aria-hidden="true"><span style={{ width: (done / n) * 100 + "%" }} /></div>
      </div>
      <div className="trk-chips" role="group" aria-label="Jump to a scene">
        {board.map((x, j) => (
          <button key={j} className={"trk-chip" + (x.status ? " " + x.status : "") + (j === i ? " cur" : "")}
            aria-label={`Scene ${j + 1}${x.status ? ", " + STATUS_LABEL[x.status] : ""}`} aria-current={j === i ? "true" : undefined}
            onClick={() => setPos(j)}>{j + 1}</button>
        ))}
      </div>

      {allDone && (
        <div className="trk-done">
          <span>All {n} clips are made.</span>
          <button className="st-btn gold" onClick={onFinalCut}><Film size={13} /> Go to the final cut</button>
        </div>
      )}

      <div className="trk-card">
        <div className="trk-head">
          <span className="scene-num">{String(i + 1).padStart(2, "0")}</span>
          <span className="trk-title">{s.title}</span>
          {s.status && <span className={"trk-pill " + s.status}>{STATUS_LABEL[s.status]}</span>}
          <span className="trk-of">{i + 1} / {n}</span>
        </div>
        {s.hindi && <p className="trk-line">{s.hindi}</p>}
        <div className="trk-step">
          <span className="trk-step-n">1</span>
          <span className="trk-step-t">Copy the prompt and paste it into {toolName}.</span>
          <CopyButton gold big text={promptFor(i)} label={`Copy the prompt for scene ${i + 1}`}>Copy prompt</CopyButton>
        </div>
        {neg && (
          <div className="trk-step sub">
            <span className="trk-step-n">+</span>
            <span className="trk-step-t">Paste this into {toolName}'s <b>negative prompt</b> box.</span>
            <CopyButton text={neg} label={`Copy the negative prompt for scene ${i + 1}`}>Copy negative</CopyButton>
          </div>
        )}
        {cast.length > 0 && (
          <p className="trk-cast">
            <b>In this scene:</b> {cast.map((c) => c.name).join(" · ")}
            <span> — add their pictures ({cast.map((c) => c.file + ".png").join(", ")}) if {toolName} can use them.</span>
          </p>
        )}
        {tool && !tool.voice && s.hindi && (
          <p className="trk-voice">{toolName} makes this clip without the voice. Add the line in Final Cut (open the clip → Voice): <span>“{s.hindi}”</span></p>
        )}
        <div className="trk-step">
          <span className="trk-step-n">2</span>
          <span className="trk-step-t">Save the clip with this name, so the final cut puts it in place: <code>{name}</code></span>
          <CopyButton text={name} label={`Copy the file name for scene ${i + 1}`}>Copy file name</CopyButton>
        </div>
        <div className="trk-nav">
          <button className="st-btn" onClick={() => setPos(Math.max(0, i - 1))} disabled={i === 0}>‹ Back</button>
          {s.status === "done"
            ? <button className="st-btn" onClick={() => setSceneStatus(i, undefined)}>Not made yet</button>
            : <button className="st-btn" onClick={() => mark("redo")}>Redo later</button>}
          <button className="st-btn gold" onClick={() => mark("done")}>Made it · next ›</button>
        </div>
        <details className="trk-prompt">
          <summary>See the full prompt</summary>
          <pre className="prompt-pre">{promptFor(i)}</pre>
        </details>
        {renderTools(i)}
      </div>
    </div>
  );
}

export const SCENES_CSS = `
.plan{display:flex; flex-direction:column; gap:10px;}
.plan-intro{font-size:13px; color:#CFC2A6; margin:0; line-height:1.55;}
.plan-list{list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:6px; max-height:560px; overflow-y:auto; padding-right:2px;}
.plan-row{display:grid; grid-template-columns:auto minmax(0,1fr) auto; gap:8px; align-items:start; background:rgba(15,9,28,.4); border:1px solid rgba(230,174,55,.14); border-radius:10px; padding:7px 8px;}
.plan-n{font-family:var(--f-display); font-size:16px; color:var(--gold); padding-top:6px; min-width:24px; text-align:center; font-variant-numeric:tabular-nums;}
.plan-in{width:100%; min-width:0; resize:vertical; field-sizing:content; min-height:36px; background:rgba(21,13,40,.6); border:1px solid rgba(230,174,55,.18); border-radius:8px; color:#EDE2C8; font:inherit; font-size:13.5px; line-height:1.5; padding:6px 9px; outline:none;}
.plan-in:focus{border-color:var(--gold);}
.plan-acts{display:flex; gap:3px; flex-wrap:wrap; justify-content:flex-end; max-width:120px;}
.plan-acts button{width:28px; height:28px; border-radius:7px; border:1px solid rgba(230,174,55,.2); background:rgba(21,13,40,.5); color:#D9CDAF; display:flex; align-items:center; justify-content:center; font-size:14px; padding:0;}
.plan-acts button:hover:not(:disabled){background:rgba(230,174,55,.15);}
.plan-acts button:disabled{opacity:.3; cursor:not-allowed;}
.plan-foot{display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap;}
.plan-go{margin-top:2px;}

.st{display:flex; flex-direction:column; gap:8px; margin-top:10px;}
.st-row{display:flex; flex-wrap:wrap; gap:8px; align-items:center;}
.st-btn{display:inline-flex; align-items:center; justify-content:center; gap:6px; min-height:34px; padding:5px 11px; border-radius:9px; border:1px solid rgba(230,174,55,.3); background:rgba(230,174,55,.08); color:var(--gold-soft); font-size:12.5px;}
.st-btn:hover:not(:disabled){background:rgba(230,174,55,.18);}
.st-btn:disabled{opacity:.45; cursor:not-allowed;}
.st-btn.gold{background:linear-gradient(180deg,#E6AE37,#C98A1B); color:#2A1B08; border-color:transparent; font-weight:600;}
.st-btn.gold:hover:not(:disabled){background:linear-gradient(180deg,#F0BC4C,#D4952A);}
.st-btn.big{min-height:44px; padding:8px 16px; font-size:14px;}
.st-busy{display:inline-flex; align-items:center; gap:6px; font-size:12px; color:var(--gold-soft);}
.st-long{display:flex; align-items:center; justify-content:space-between; gap:8px 12px; flex-wrap:wrap; background:rgba(219,91,34,.12); border:1px solid rgba(219,91,34,.4); color:#F6D2BC; border-radius:10px; padding:8px 10px; font-size:12.5px; line-height:1.5;}
.st-form{display:flex; flex-direction:column; gap:2px; background:rgba(12,7,22,.45); border:1px solid rgba(230,174,55,.14); border-radius:10px; padding:10px 12px;}
.st-form textarea.deva{font-family:var(--f-hi); font-size:15px;}
.st-err{font-size:12.5px; color:#F0C4B8;}

.trk{display:flex; flex-direction:column; gap:12px;}
.trk-top{display:flex; flex-direction:column; gap:6px;}
.trk-count{font-size:13.5px; color:#CFC2A6;}
.trk-count b{font-family:var(--f-display); font-weight:400; font-size:20px; color:var(--gold-soft);}
.trk-bar{height:6px; border-radius:4px; background:rgba(255,255,255,.08); overflow:hidden;}
.trk-bar span{display:block; height:100%; background:linear-gradient(90deg,#7FE3A4,#3FA35B); transition:width .3s;}
.trk-chips{display:flex; flex-wrap:wrap; gap:5px;}
.trk-chip{min-width:34px; height:30px; padding:0 6px; border-radius:8px; border:1px solid rgba(255,255,255,.12); background:rgba(255,255,255,.04); color:#BFB297; font-size:12.5px; font-variant-numeric:tabular-nums;}
.trk-chip.done{background:rgba(63,163,91,.22); border-color:rgba(127,227,164,.45); color:#CFEFD8;}
.trk-chip.redo{background:rgba(219,91,34,.18); border-color:rgba(219,91,34,.5); color:#F6D2BC;}
.trk-chip.cur{outline:2px solid var(--gold); outline-offset:1px; color:#FFF3D6;}
.trk-done{display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; background:rgba(63,163,91,.12); border:1px solid rgba(127,227,164,.35); color:#CFEFD8; border-radius:11px; padding:10px 12px; font-size:13.5px;}
.trk-card{background:var(--panel); border:1px solid var(--panel-brd); border-left:3px solid var(--gold); border-radius:14px; padding:14px 15px; display:flex; flex-direction:column; gap:11px;}
.trk-head{display:flex; align-items:center; gap:10px; flex-wrap:wrap;}
.trk-title{flex:1; min-width:0; font-size:15.5px; font-weight:600; color:#F3E9D0;}
.trk-of{font-size:12px; color:#A99B7E; font-variant-numeric:tabular-nums;}
.trk-pill{font-size:10.5px; letter-spacing:.5px; text-transform:uppercase; padding:3px 8px; border-radius:20px; font-weight:700;}
.trk-pill.done{color:#CFEFD8; background:rgba(63,163,91,.2); border:1px solid rgba(127,227,164,.4);}
.trk-pill.redo{color:#F6D2BC; background:rgba(219,91,34,.16); border:1px solid rgba(219,91,34,.45);}
.trk-line{margin:0; font-family:var(--f-hi); font-size:16px; line-height:1.7; color:#EBDCBB;}
.trk-step{display:grid; grid-template-columns:auto minmax(0,1fr) auto; gap:10px; align-items:center; background:rgba(12,7,22,.45); border:1px solid rgba(230,174,55,.14); border-radius:11px; padding:9px 11px;}
.trk-step-n{width:24px; height:24px; border-radius:50%; border:1px solid var(--gold); color:var(--gold); display:inline-flex; align-items:center; justify-content:center; font-family:var(--f-display); font-size:13px;}
.trk-step-t{font-size:13px; color:#D9CDAF; line-height:1.5; min-width:0; overflow-wrap:anywhere;}
.trk-step-t code{font-family:ui-monospace,'SF Mono',Menlo,monospace; font-size:12.5px; color:var(--gold-soft); background:rgba(230,174,55,.1); padding:1px 6px; border-radius:5px;}
.trk-nav{display:flex; gap:8px; flex-wrap:wrap; justify-content:flex-end;}
.trk-step.sub{background:rgba(198,64,44,.08); border-color:rgba(198,64,44,.3);}
.trk-step.sub .trk-step-n{border-color:#F0B3A5; color:#F0B3A5;}
.trk-cast{margin:0; font-size:12.5px; color:#D9CDAF; line-height:1.5; background:rgba(138,92,192,.1); border:1px solid rgba(138,92,192,.3); border-radius:10px; padding:7px 10px;}
.trk-cast b{color:#E5D4FA;}
.trk-cast span{color:#A99B7E;}
.trk-voice{margin:0; font-size:12.5px; color:#CFC2A6; line-height:1.5;}
.trk-voice span{font-family:var(--f-hi); color:#EBDCBB;}
.trk-prompt summary{cursor:pointer; font-size:12.5px; color:var(--gold-2);}
.trk-prompt pre{margin-top:8px;}
@media (max-width:600px){
  .trk-step{grid-template-columns:auto minmax(0,1fr);}
  .trk-step .st-btn{grid-column:1 / -1;}
  .plan-row{grid-template-columns:auto minmax(0,1fr);}
  .plan-acts{grid-column:1 / -1; max-width:none;}
}
`;
