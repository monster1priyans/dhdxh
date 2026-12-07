'use client';

/*
 * Other languages: pick languages, and Claude translates every spoken line
 * (for the dub script, .srt subtitles and the final cut's subtitles) and the
 * katha. Lines that are edited later lose their translation and show up as
 * "to translate", so nothing goes stale.
 */
import React, { useState, useEffect } from "react";
import { Languages, Loader2, Sparkles, Copy, Check, Download } from "./ekadashi-icons";
import { LANGS, LANG_BY, lineIn, linesPrompt, parseNumbered, kathaPrompt, TR_SYS, ensureFonts } from "./ekadashi-langs";

const BATCH = 30;

function MiniCopy({ text, label, children }) {
  const [done, setDone] = useState(false);
  return (
    <button className="st-btn" aria-label={label} onClick={async () => {
      try { await navigator.clipboard.writeText(text); }
      catch {
        const ta = document.createElement("textarea");
        ta.value = text; document.body.appendChild(ta); ta.select();
        try { document.execCommand("copy"); } catch {}
        ta.remove();
      }
      setDone(true); setTimeout(() => setDone(false), 1400);
    }}>{done ? <Check size={13} /> : <Copy size={13} />} {done ? "Copied" : children}</button>
  );
}

export default function LanguagesCard({ board, story, storyTr, langs, clip, ek, busy, ask, onLangs, onLines, onStory, dubText, onSrt }) {
  const [work, setWork] = useState(null); // { code, text }
  const [err, setErr] = useState(null);
  useEffect(() => { if (langs.length) ensureFonts(langs); }, [langs.join(",")]);

  const toggle = (code) => onLangs(langs.includes(code) ? langs.filter((c) => c !== code) : [...langs, code]);
  const kathaSrc = story.hi || story.en || "";

  async function translate(code) {
    const L = LANG_BY[code];
    if (!L || work) return;
    setErr(null);
    try {
      const todo = board.map((s, i) => ({ i, n: i + 1, hi: s.hindi || "", en: s.english || "" })).filter((x) => (x.hi || x.en) && !lineIn(board[x.i], code));
      for (let k = 0; k < todo.length; k += BATCH) {
        const items = todo.slice(k, k + BATCH);
        setWork({ code, text: `Translating lines ${items[0].n}–${items[items.length - 1].n} into ${L.name}…` });
        const raw = await ask(TR_SYS, linesPrompt(ek, L, clip, items));
        const got = parseNumbered(raw, items.map((x) => x.n));
        const map = {};
        items.forEach((x) => { if (got[x.n]) map[x.i] = got[x.n]; });
        if (!Object.keys(map).length) throw new Error("couldn't read the translated lines");
        onLines(code, map);
      }
      if (kathaSrc && !(storyTr && storyTr[code])) {
        setWork({ code, text: `Translating the katha into ${L.name}…` });
        const txt = (await ask(TR_SYS, kathaPrompt(ek, L, kathaSrc.slice(0, 9000)))).trim();
        if (txt) onStory(code, txt);
      }
    } catch (e) {
      setErr(`${L.name}: ${(e && e.message) || "translation stopped"}. Tap Translate to continue where it stopped.`);
    } finally {
      setWork(null);
    }
  }

  return (
    <section className="card langs" aria-labelledby="lg-h">
      <div className="section-h" id="lg-h"><Languages size={18} /><span>Other languages</span><span className="section-sub">katha · dub script · subtitles</span></div>
      <p className="lg-intro">Reach viewers in their own language. Claude translates every spoken line and the katha; then the dub script, the .srt subtitles and the final cut's subtitles work in that language too.</p>
      <div className="lg-chips" role="group" aria-label="Languages">
        {LANGS.map((l) => {
          const on = langs.includes(l.code);
          return (
            <button key={l.code} className={"lg-chip" + (on ? " on" : "")} aria-pressed={on} onClick={() => toggle(l.code)}>
              <span className="lg-native">{l.native}</span><span className="lg-en">{l.name}</span>
            </button>
          );
        })}
      </div>

      {langs.map((code) => {
        const L = LANG_BY[code];
        if (!L) return null;
        const total = board.filter((s) => s.hindi || s.english).length;
        const have = board.filter((s) => (s.hindi || s.english) && lineIn(s, code)).length;
        const katha = !!(storyTr && storyTr[code]);
        const needs = have < total || (kathaSrc && !katha);
        const mine = work && work.code === code;
        return (
          <div className="lg-row" key={code}>
            <div className="lg-row-h">
              <span className="lg-name"><span className="lg-native">{L.native}</span> {L.name}</span>
              <span className={"lg-stat" + (needs ? "" : " ok")}>
                {have} of {total} lines{kathaSrc ? (katha ? " · katha ✓" : " · katha not yet") : ""}
              </span>
            </div>
            <div className="lg-acts">
              {needs && (
                <button className="st-btn gold" onClick={() => translate(code)} disabled={!!work || busy}>
                  {mine ? <Loader2 size={13} className="spin" /> : <Sparkles size={13} />}
                  {mine ? "Translating…" : have === 0 && !katha ? `Translate ${total} lines${kathaSrc ? " and the katha" : ""}` : `Translate the rest`}
                </button>
              )}
              {have > 0 && <MiniCopy text={dubText(code)} label={`Copy the ${L.name} dub script`}>Dub script</MiniCopy>}
              {have > 0 && <button className="st-btn" onClick={() => onSrt(code)}><Download size={13} /> .srt</button>}
              {katha && <MiniCopy text={storyTr[code]} label={`Copy the ${L.name} katha`}>Katha</MiniCopy>}
            </div>
            {mine && <p className="lg-work" role="status">{work.text}</p>}
          </div>
        );
      })}
      {err && <div className="err">{err}</div>}
      {langs.length > 0 && <p className="hint">The translated subtitles also go in the upload kit (step 2), ready for YouTube's <b>Subtitles → Add language</b>. Translations are by AI: ask a native speaker to check them before publishing if you can.</p>}
    </section>
  );
}

export const LANGS_CSS = `
.langs{display:flex; flex-direction:column; gap:11px;}
.lg-intro{margin:0; font-size:13px; color:#CFC2A6; line-height:1.55;}
.lg-chips{display:flex; flex-wrap:wrap; gap:7px;}
.lg-chip{display:inline-flex; align-items:baseline; gap:6px; min-height:36px; padding:5px 11px; border-radius:20px; border:1px solid rgba(230,174,55,.25); background:rgba(15,9,28,.4); color:#D9CDAF; font-size:12.5px;}
.lg-chip:hover{background:rgba(230,174,55,.1);}
.lg-chip.on{background:rgba(230,174,55,.18); border-color:var(--gold); color:#FFF3D6;}
.lg-native{font-family:var(--f-hi); font-size:15px;}
.lg-en{font-size:11.5px; color:#A99B7E;}
.lg-chip.on .lg-en{color:var(--gold-soft);}
.lg-row{display:flex; flex-direction:column; gap:8px; background:rgba(15,9,28,.4); border:1px solid rgba(230,174,55,.14); border-radius:12px; padding:10px 12px;}
.lg-row-h{display:flex; align-items:baseline; justify-content:space-between; gap:8px; flex-wrap:wrap;}
.lg-name{font-size:13.5px; color:#F3E9D0; font-weight:600;}
.lg-name .lg-native{font-weight:500; margin-right:4px;}
.lg-stat{font-size:12px; color:#F3D07E;}
.lg-stat.ok{color:#BFE8C9;}
.lg-acts{display:flex; flex-wrap:wrap; gap:7px;}
.lg-work{margin:0; font-size:12.5px; color:var(--gold-soft);}
`;
