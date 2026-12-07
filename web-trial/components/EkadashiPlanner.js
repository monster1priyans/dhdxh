'use client';

/*
 * Ekadashi planner: the coming Ekadashis, each with a "publish by" date a
 * few days before it (when people start searching for the katha), and how
 * far its project has got. Prepare one, or the next few in one go: each
 * gets its own project with the katha, character sheet and scene plan.
 */
import React from "react";
import { Sparkles, Loader2, Film, X, Calendar } from "./ekadashi-icons";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const LEADS = [2, 3, 5, 7];

const utc = (iso) => { const [y, m, d] = iso.split("-").map(Number); return Date.UTC(y, m - 1, d); };
export function addDays(iso, n) { return new Date(utc(iso) + n * 86400000).toISOString().slice(0, 10); }
export function daysBetween(a, b) { return Math.round((utc(b) - utc(a)) / 86400000); }
function nice(iso) { const t = new Date(utc(iso)); return `${WD[t.getUTCDay()]} ${t.getUTCDate()} ${MON[t.getUTCMonth()]}`; }
function inDays(n) { return n === 0 ? "today" : n === 1 ? "tomorrow" : n > 1 ? `in ${n} days` : n === -1 ? "yesterday" : `${-n} days ago`; }

/** The furthest-along project for an Ekadashi, or null. */
export function progressOf(en, projects) {
  const ps = (projects || []).filter((m) => m.ekEn === en && (m.hasStory || m.scenes));
  if (!ps.length) return null;
  return ps.slice().sort((a, b) => (b.done || 0) - (a.done || 0) || (b.scenes || 0) - (a.scenes || 0) || (b.updatedAt || 0) - (a.updatedAt || 0))[0];
}

function stage(p) {
  if (!p) return { key: "none", label: "Not started" };
  if (p.scenes > 0 && p.done >= p.scenes) return { key: "clips", label: `All ${p.scenes} clips made · final cut next` };
  if (p.scenes > 0) return { key: "scenes", label: `${p.scenes} scenes · ${p.done || 0} of ${p.scenes} clips made` };
  return { key: "story", label: "Katha ready · check the scene plan" };
}

export default function Planner({ ekadashis, projects, today, lead, setLead, show, setShow, busy, preparing, queue, status, settingsLabel, onPrepare, onPrepareMany, onStop, onOpen }) {
  const upcoming = ekadashis.filter((e) => e.date >= today);
  const list = upcoming.slice(0, show);
  const notStarted = upcoming.filter((e) => !progressOf(e.en, projects)).slice(0, 3);
  const last = ekadashis.length ? ekadashis[ekadashis.length - 1] : null;

  return (
    <section className="card planner" aria-labelledby="pl-h">
      <div className="section-h" id="pl-h"><Calendar size={18} /><span>Ekadashi planner</span><span className="section-sub">publish a few days early, when people start searching</span></div>

      <div className="pl-top">
        <div className="pl-lead">
          <span className="lbl">Publish</span>
          <div className="seg" role="group" aria-label="Days before the Ekadashi">
            {LEADS.map((n) => (
              <button key={n} className={"seg-btn" + (lead === n ? " is-on" : "")} aria-pressed={lead === n} onClick={() => setLead(n)}>{n} days</button>
            ))}
          </div>
          <span className="hint">before each Ekadashi</span>
        </div>
        <span className="hint">Today: {nice(today)}</span>
      </div>

      {notStarted.length > 0 && (
        <div className="pl-next">
          <div>
            <b>Make the next {notStarted.length > 1 ? notStarted.length : "one"} in one sitting.</b>{" "}
            Each gets its own project with the katha, character sheet and scene plan ({settingsLabel}).
          </div>
          {queue.length > 0 || preparing
            ? <button className="st-btn" onClick={onStop}><X size={12} /> Stop after this one</button>
            : <button className="st-btn gold" onClick={() => onPrepareMany(notStarted)} disabled={busy}><Sparkles size={13} /> Prepare {notStarted.map((e) => e.en).join(", ")}</button>}
        </div>
      )}
      {(preparing || queue.length > 0) && (
        <p className="pl-status" role="status">
          <Loader2 size={13} className="spin" /> Preparing {preparing ? <b>{preparing} Ekadashi</b> : "…"}{status ? ` — ${status}` : ""}
          {queue.length > 0 && <> · then {queue.join(", ")}</>}
        </p>
      )}

      <ol className="pl-list">
        {list.map((e) => {
          const d = new Date(utc(e.date));
          const by = addDays(e.date, -lead);
          const left = daysBetween(today, by);
          const p = progressOf(e.en, projects);
          const st = stage(p);
          const late = left < 0;
          const now = preparing === e.en;
          return (
            <li key={e.en} className={"pl-row" + (now ? " now" : "")}>
              <span className="pl-date"><b>{d.getUTCDate()}</b><span>{MON[d.getUTCMonth()]}</span><i>{WD[d.getUTCDay()]}</i></span>
              <span className="pl-main">
                <span className="pl-hi">{e.hi}</span>
                <span className="pl-meta">{e.en} Ekadashi · {e.month} {e.paksha} · {inDays(daysBetween(today, e.date))}</span>
              </span>
              <span className={"pl-by" + (late ? " late" : left <= 3 ? " soon" : "")}>
                {late ? <>Publish now <span>(was due {nice(by)})</span></> : <>Publish by {nice(by)} <span>{inDays(left)}</span></>}
              </span>
              <span className={"pl-stage " + st.key}>{st.label}</span>
              <span className="pl-act">
                {p
                  ? <button className="st-btn" onClick={() => onOpen(p.id)} disabled={busy}><Film size={12} /> Open</button>
                  : <button className="st-btn gold" onClick={() => onPrepare(e)} disabled={busy || queue.includes(e.en)}>
                      {now ? <Loader2 size={12} className="spin" /> : <Sparkles size={12} />} {now ? "Preparing…" : queue.includes(e.en) ? "Waiting…" : "Prepare"}
                    </button>}
              </span>
            </li>
          );
        })}
      </ol>
      {!list.length && <p className="hint">No more Ekadashi dates in the studio after {last ? nice(last.date) + " " + last.date.slice(0, 4) : "now"}.</p>}
      {upcoming.length > show && <button className="st-btn pl-more" onClick={() => setShow(show + 6)}>Show more</button>}
      <p className="hint pl-note">Dates are for India; a day either side is possible by region — check your local panchang. Prepare uses your settings from Story &amp; scenes. With “check the scene plan” switched off there, it also writes every scene, which takes longer.</p>
    </section>
  );
}

export const PLANNER_CSS = `
.planner{display:flex; flex-direction:column; gap:12px;}
.pl-top{display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap;}
.pl-lead{display:flex; align-items:center; gap:8px; flex-wrap:wrap;}
.pl-lead .lbl{margin:0;}
.pl-lead .seg-btn{white-space:nowrap; padding-left:10px; padding-right:10px;}
.pl-next{display:flex; align-items:center; justify-content:space-between; gap:10px 14px; flex-wrap:wrap; background:rgba(230,174,55,.08); border:1px solid rgba(230,174,55,.3); border-radius:12px; padding:10px 12px; font-size:13px; color:#E7DABB; line-height:1.55;}
.pl-next b{color:var(--gold-soft);}
.pl-status{display:flex; align-items:center; gap:7px; flex-wrap:wrap; margin:0; font-size:12.5px; color:var(--gold-soft);}
.pl-list{list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:7px;}
.pl-row{display:grid; grid-template-columns:auto minmax(0,1.4fr) minmax(0,1fr) minmax(0,1fr) auto; gap:12px; align-items:center; background:rgba(15,9,28,.4); border:1px solid rgba(230,174,55,.14); border-radius:12px; padding:9px 12px;}
.pl-row.now{border-color:var(--gold);}
.pl-date{display:flex; flex-direction:column; align-items:center; min-width:44px; line-height:1.1; color:#CFC2A6;}
.pl-date b{font-family:var(--f-display); font-weight:400; font-size:21px; color:var(--gold-soft);}
.pl-date span{font-size:11px; text-transform:uppercase; letter-spacing:.6px;}
.pl-date i{font-style:normal; font-size:10.5px; color:#A99B7E;}
.pl-main{display:flex; flex-direction:column; min-width:0;}
.pl-hi{font-family:var(--f-hi); font-size:16px; color:#F3E9D0; line-height:1.4;}
.pl-meta{font-size:12px; color:#A99B7E;}
.pl-by{font-size:12.5px; color:#D9CDAF; display:flex; flex-direction:column; line-height:1.35;}
.pl-by span{font-size:11.5px; color:#A99B7E;}
.pl-by.soon{color:#F3D07E;}
.pl-by.late{color:#F6B9A0;}
.pl-stage{font-size:12px; line-height:1.35; padding:4px 9px; border-radius:10px; border:1px solid rgba(255,255,255,.12); color:#BFB297; justify-self:start;}
.pl-stage.story{border-color:rgba(230,174,55,.35); color:var(--gold-soft);}
.pl-stage.scenes{border-color:rgba(138,92,192,.45); color:#E5D4FA;}
.pl-stage.clips{border-color:rgba(127,227,164,.45); color:#CFEFD8;}
.pl-act{justify-self:end;}
.pl-more{align-self:center;}
.pl-note{margin:0;}
@media (max-width:760px){
  .pl-row{grid-template-columns:auto minmax(0,1fr) auto; grid-template-areas:"date main act" "date by by" "date stage stage";}
  .pl-date{grid-area:date; align-self:start;}
  .pl-main{grid-area:main;}
  .pl-by{grid-area:by;}
  .pl-stage{grid-area:stage;}
  .pl-act{grid-area:act; align-self:start;}
}
`;
