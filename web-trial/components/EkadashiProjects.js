'use client';

/*
 * Projects: each Ekadashi video is its own saved project.
 *
 * - The list of projects (small) lives in localStorage; each project's
 *   full content lives in IndexedDB (room for many), with localStorage
 *   as a fallback when IndexedDB is unavailable.
 * - Inside a Claude artifact, projects also sync to the viewer's own
 *   private space in the page's database (data/users/<id>/studio/...),
 *   so they follow the person between phone and computer. Anywhere else
 *   (or if the viewer can't write there) they stay on this device.
 */
import React, { useState } from "react";
import { ChevronDown, Check, X, RefreshCw } from "./ekadashi-icons";

const IDX_KEY = "eks_projects";
const CUR_KEY = "eks_current";

export function newProjectId() {
  return "p" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

/* ---- local: index in localStorage, bodies in IndexedDB --------------- */
function lsGet(k) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } }
function lsDel(k) { try { localStorage.removeItem(k); } catch {} }

let _idb = null;
function idb() {
  if (_idb) return _idb;
  _idb = new Promise((resolve) => {
    try {
      const req = indexedDB.open("ekadashi-studio", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("projects");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch { resolve(null); }
  });
  return _idb;
}
async function idbDo(mode, fn) {
  const db = await idb();
  if (!db) return undefined;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction("projects", mode);
      const req = fn(tx.objectStore("projects"));
      tx.oncomplete = () => resolve(req ? req.result : true);
      tx.onerror = () => resolve(undefined);
      tx.onabort = () => resolve(undefined);
    } catch { resolve(undefined); }
  });
}

export const local = {
  list() { return lsGet(IDX_KEY) || []; },
  currentId() { return lsGet(CUR_KEY); },
  setCurrent(id) { lsSet(CUR_KEY, id); },
  async load(id) {
    const v = await idbDo("readonly", (s) => s.get(id));
    return v !== undefined && v !== null ? v : lsGet("eks_proj_" + id);
  },
  /** Saves the body, then updates the index. Returns false when the device is out of space. */
  async save(meta, data) {
    const ok = await idbDo("readwrite", (s) => s.put(data, meta.id));
    let stored = ok !== undefined;
    if (!stored) stored = lsSet("eks_proj_" + meta.id, data);
    const list = local.list().filter((p) => p.id !== meta.id);
    list.unshift(meta);
    list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    return lsSet(IDX_KEY, list) && stored;
  },
  async remove(id) {
    await idbDo("readwrite", (s) => s.delete(id));
    lsDel("eks_proj_" + id);
    lsSet(IDX_KEY, local.list().filter((p) => p.id !== id));
  },
  /** Adds or refreshes index entries learned from the cloud (bodies load on open). */
  mergeIndex(metas) {
    const byId = new Map(local.list().map((p) => [p.id, p]));
    metas.forEach((m) => {
      const have = byId.get(m.id);
      if (!have || (m.updatedAt || 0) > (have.updatedAt || 0)) byId.set(m.id, { ...m, cloudNewer: true });
    });
    const list = [...byId.values()].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    lsSet(IDX_KEY, list);
    return list;
  },
};

/* ---- cloud: the viewer's private space in the artifact database ------ */
const BODY_LIMIT = 240 * 1024;

export async function connectCloud() {
  try {
    if (typeof window === "undefined" || !window.claude || !window.claude.use) return null;
    const [db, user] = await Promise.all([window.claude.use("db"), window.claude.use("user")]);
    if (!db || !user) return null;
    const uid = await user.id();
    if (!uid) return null;
    const root = db.doc(`data/users/${uid}/studio`);
    const metas = root.collection("projects");
    const bodies = root.collection("bodies");
    return {
      async list() {
        const q = await metas.orderBy("updatedAt", "desc").limit(300).get();
        return q.docs.filter((d) => d.exists).map((d) => ({ ...d.data(), id: d.id }));
      },
      async load(id) {
        const snap = await bodies.doc(id).get();
        return snap.exists ? JSON.parse(snap.data().json || "null") : null;
      },
      /** Throws {code} from the store; "too_big" when a project won't fit in one document. */
      async save(meta, data) {
        const json = JSON.stringify(data);
        if (new TextEncoder().encode(json).length > BODY_LIMIT) throw { code: "too_big" };
        await bodies.doc(meta.id).set({ json });
        const { id, cloudNewer, ...rest } = meta;
        await metas.doc(meta.id).set(rest);
      },
      async remove(id) {
        await metas.doc(id).delete();
        await bodies.doc(id).delete();
      },
    };
  } catch {
    return null;
  }
}

/* ---- the bar at the top of the studio -------------------------------- */
const SYNC_TEXT = {
  local: "Saved on this device",
  saving: "Saving…",
  synced: "Saved · on all your devices",
  error: "Saved on this device (sync paused)",
  full: "Device storage is full — delete old projects",
};

function fmtWhen(ms) {
  if (!ms) return "";
  const d = new Date(ms);
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short" }) + " · " + d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

export function ProjectBar({ projects, currentId, currentName, sync, onOpen, onNew, onRename, onDelete, busy }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [draft, setDraft] = useState("");
  const [confirmDel, setConfirmDel] = useState(null);
  const shown = projects.filter((p) => p.hasStory || p.id === currentId);

  const startRename = (p) => { setEditing(p.id); setDraft(p.name || ""); };
  const commitRename = () => { if (editing && draft.trim()) onRename(editing, draft.trim()); setEditing(null); };
  const askDelete = (id) => {
    if (confirmDel === id) { setConfirmDel(null); onDelete(id); return; }
    setConfirmDel(id);
    setTimeout(() => setConfirmDel((c) => (c === id ? null : c)), 4000);
  };

  return (
    <div className="proj">
      <div className="proj-bar">
        <button className="proj-cur" aria-expanded={open} onClick={() => setOpen((o) => !o)} disabled={busy}>
          <span className="proj-cur-l">Project</span>
          <span className="proj-cur-n">{currentName}</span>
          <ChevronDown size={16} className={"picker-chev" + (open ? " up" : "")} />
        </button>
        <span className={"proj-sync s-" + sync}>{sync === "synced" ? <Check size={12} /> : null}{SYNC_TEXT[sync] || SYNC_TEXT.local}</span>
        <button className="proj-new" onClick={() => { setOpen(false); onNew(); }} disabled={busy}>+ New project</button>
      </div>
      {open && (
        <div className="proj-list" role="list">
          {shown.length === 0 && <p className="hint">No projects yet. Generate a katha and it is saved here as its own project.</p>}
          {shown.map((p) => (
            <div key={p.id} role="listitem" className={"proj-item" + (p.id === currentId ? " is-cur" : "")}>
              <div className="proj-item-main">
                {editing === p.id ? (
                  <input className="fc-in" id={"proj-name-" + p.id} aria-label="Project name" autoFocus value={draft}
                    onChange={(e) => setDraft(e.target.value)} onBlur={commitRename}
                    onKeyDown={(e) => { if (e.key === "Enter") commitRename(); if (e.key === "Escape") setEditing(null); }} />
                ) : (
                  <span className="proj-item-n">{p.name || "New project"}{p.id === currentId && <span className="proj-tag">open</span>}</span>
                )}
                <span className="proj-item-m">
                  {p.scenes ? `${p.scenes} scenes` : "no scenes yet"}{p.scenes ? ` · ${p.done || 0} clips made` : ""} · {fmtWhen(p.updatedAt)}
                  {p.cloudNewer ? " · newer copy from another device" : ""}
                </span>
              </div>
              <div className="proj-item-acts">
                {p.id !== currentId && <button className="fc-btn gold" onClick={() => { setOpen(false); onOpen(p.id); }}>Open</button>}
                <button className="fc-btn" onClick={() => startRename(p)}>Rename</button>
                <button className={"fc-btn" + (confirmDel === p.id ? " danger" : "")} onClick={() => askDelete(p.id)}>{confirmDel === p.id ? "Tap again to delete" : <X size={13} />}</button>
              </div>
            </div>
          ))}
          <p className="hint proj-foot"><RefreshCw size={11} /> Every change saves by itself. A new katha starts a new project, so older ones are never overwritten.</p>
        </div>
      )}
    </div>
  );
}

export const PROJECT_CSS = `
.proj{max-width:820px; margin:0 auto 12px; position:relative;}
.proj-bar{display:flex; align-items:center; gap:8px 12px; flex-wrap:wrap;}
.proj-cur{display:flex; align-items:center; gap:8px; min-height:40px; padding:6px 12px; border-radius:11px; border:1px solid rgba(230,174,55,.28); background:rgba(21,13,40,.6); color:#F1E7CE; max-width:100%; min-width:0;}
.proj-cur:hover{border-color:rgba(230,174,55,.55);}
.proj-cur-l{font-size:10.5px; letter-spacing:1.2px; text-transform:uppercase; color:var(--gold-2); font-weight:700; flex:none;}
.proj-cur-n{font-size:14px; font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; min-width:0;}
.proj-sync{display:inline-flex; align-items:center; gap:5px; font-size:12px; color:#A99B7E;}
.proj-sync.s-synced{color:#8FCFA0;}
.proj-sync.s-error, .proj-sync.s-full{color:#F0B3A5;}
.proj-new{margin-left:auto; min-height:38px; padding:6px 12px; border-radius:10px; border:1px solid rgba(230,174,55,.3); background:rgba(230,174,55,.08); color:var(--gold-soft); font-size:13px;}
.proj-new:hover{background:rgba(230,174,55,.16);}
.proj-list{margin-top:8px; background:#231738; border:1px solid var(--panel-brd); border-radius:14px; padding:8px; display:flex; flex-direction:column; gap:6px; box-shadow:0 24px 50px -24px rgba(0,0,0,.85);}
.proj-item{display:flex; align-items:center; gap:10px; flex-wrap:wrap; padding:9px 10px; border-radius:10px; background:rgba(15,9,28,.45); border:1px solid rgba(230,174,55,.12);}
.proj-item.is-cur{border-color:rgba(230,174,55,.45);}
.proj-item-main{flex:1 1 220px; min-width:0; display:flex; flex-direction:column; gap:2px;}
.proj-item-n{font-size:14px; font-weight:600; color:#F3E9D0; display:flex; align-items:center; gap:8px; overflow-wrap:anywhere;}
.proj-tag{font-size:9.5px; letter-spacing:.8px; text-transform:uppercase; padding:1px 7px; border-radius:10px; background:rgba(230,174,55,.18); color:var(--gold-soft); font-weight:700;}
.proj-item-m{font-size:11.5px; color:#A99B7E;}
.proj-item-acts{display:flex; gap:6px; flex-wrap:wrap;}
.proj-foot{display:flex; align-items:center; gap:6px; margin:4px 4px 2px;}
`;
