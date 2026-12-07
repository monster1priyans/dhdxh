/*
 * Small controls shared by Final Cut and the Shorts maker: segmented
 * buttons, copy, number and range fields, skip buttons, and the live
 * time readout used while a preview or export runs.
 */
import React, { useState, useEffect } from "react";
import { Copy, Check } from "./ekadashi-icons";
import { clamp, fmtClock, r1 } from "./ekadashi-render";

export function Seg({ value, onChange, options, label, disabled }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.v} className={"seg-btn" + (value === o.v ? " is-on" : "")} aria-pressed={value === o.v}
          disabled={disabled || o.disabled} onClick={() => onChange(o.v)}>{o.l}</button>
      ))}
    </div>
  );
}

export function CopyMini({ text, label, children }) {
  const [done, setDone] = useState(false);
  return (
    <button className="fc-btn" aria-label={label} onClick={async () => {
      try { await navigator.clipboard.writeText(text); }
      catch {
        const ta = document.createElement("textarea");
        ta.value = text; document.body.appendChild(ta); ta.select();
        try { document.execCommand("copy"); } catch {}
        ta.remove();
      }
      setDone(true); setTimeout(() => setDone(false), 1400);
    }}>
      {done ? <Check size={13} /> : <Copy size={13} />} {done ? "Copied" : children || "Copy"}
    </button>
  );
}

export function NumField({ id, label, value, min, max, onChange }) {
  const [v, setV] = useState(r1(value).toFixed(1));
  useEffect(() => setV(r1(value).toFixed(1)), [value]);
  const commit = () => {
    const n = parseFloat(v);
    if (!isFinite(n)) { setV(r1(value).toFixed(1)); return; }
    const c = r1(clamp(n, min, max));
    setV(c.toFixed(1));
    if (c !== value) onChange(c);
  };
  return (
    <label className="fc-num" htmlFor={id}>{label}
      <input id={id} type="number" step="0.1" inputMode="decimal" value={v}
        onChange={(e) => setV(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />s
    </label>
  );
}

export function Range({ id, label, value, min, max, step, onChange, fmt }) {
  return (
    <label className="fc-range" htmlFor={id}>{label}
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(parseFloat(e.target.value))} />
      <output htmlFor={id}>{fmt ? fmt(value) : value}</output>
    </label>
  );
}

const SKIPS = [
  [-10, "−10s", "Back 10 seconds"],
  [-5, "−5s", "Back 5 seconds"],
  [5, "+5s", "Forward 5 seconds"],
  [10, "+10s", "Forward 10 seconds"],
];
export function Skips({ label, onSkip }) {
  return (
    <div className="fc-skip" role="group" aria-label={label}>
      {SKIPS.map(([d, l, a]) => (
        <button key={d} className="fc-btn" aria-label={a} onClick={() => onSkip(d)}>{l}</button>
      ))}
    </div>
  );
}

/** Live time readout that re-renders only itself while a preview/export runs. */
export function RunClock({ infoRef, running }) {
  const [, force] = useState(0);
  useEffect(() => {
    if (!running) return;
    const i = setInterval(() => force((n) => n + 1), 250);
    return () => clearInterval(i);
  }, [running]);
  const { t = 0, total = 0, stage, speed = 0 } = infoRef.current || {};
  const pct = total > 0 ? clamp((t / total) * 100, 0, 100) : 0;
  const left = running && total > t
    ? speed > 1.2 ? ` · about ${fmtClock((total - t) / speed)} left (${speed.toFixed(1)}× real time)` : ` · ${fmtClock(total - t)} left`
    : "";
  return (
    <>
      <span className="fc-time">{stage === "sound" ? "Mixing the sound…" : `${fmtClock(t)} / ${fmtClock(total)}${left}`}</span>
      <div className="fc-prog" aria-hidden="true"><span style={{ width: pct + "%" }} /></div>
    </>
  );
}
