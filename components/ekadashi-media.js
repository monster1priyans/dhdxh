/*
 * On-device storage (IndexedDB) for media the hosted studio makes or you add:
 * - clips:  each project's automatically made clips (so a reload doesn't lose them)
 * - voices: AI voice lines, cached so the same line isn't paid for twice
 * - refs:   a reference picture for each character
 */
const DB = "ekadashi-media";
const STORES = ["clips", "voices", "refs"];
let dbp = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("no storage"));
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => { for (const s of STORES) if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  dbp.catch(() => { dbp = null; });
  return dbp;
}

async function tx(store, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    const out = fn(s);
    t.oncomplete = () => resolve(out && "result" in out ? out.result : undefined);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error("storage full?"));
  });
}

const put = (store, key, value) => tx(store, "readwrite", (s) => s.put(value, key));
const get = (store, key) => tx(store, "readonly", (s) => s.get(key));
const del = (store, key) => tx(store, "readwrite", (s) => s.delete(key));
async function listPrefix(store, prefix) {
  const range = IDBKeyRange.bound(prefix, prefix + "￿");
  const keys = await tx(store, "readonly", (s) => s.getAllKeys(range));
  const vals = await tx(store, "readonly", (s) => s.getAll(range));
  return (keys || []).map((k, i) => ({ key: k, ...vals[i] }));
}

/* ---- clips ---- */
const ck = (pid, n) => `${pid}|${String(n).padStart(3, "0")}`;
export const saveClip = (pid, n, blob, name, meta = {}) => put("clips", ck(pid, n), { pid, scene: n, blob, name, made: Date.now(), ...meta });
export const loadClips = (pid) => listPrefix("clips", pid + "|");
export const removeClip = (pid, n) => del("clips", ck(pid, n));
export async function removeClips(pid) { for (const c of await loadClips(pid)) await del("clips", c.key); }

/* ---- voices (cache by content) ---- */
export async function voiceKey(parts) {
  const data = new TextEncoder().encode(parts.join("␞"));
  const h = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(h)].slice(0, 16).map((b) => b.toString(16).padStart(2, "0")).join("");
}
export const saveVoice = (key, blob) => put("voices", key, { blob, made: Date.now() });
export async function loadVoice(key) { const v = await get("voices", key); return v ? v.blob : null; }

/* ---- character pictures ---- */
const rk = (pid, name) => `${pid}|${name}`;
export const saveRef = (pid, name, blob) => put("refs", rk(pid, name), { name, blob, made: Date.now() });
export const loadRefs = (pid) => listPrefix("refs", pid + "|");
export const removeRef = (pid, name) => del("refs", rk(pid, name));

/** A picture shrunk to at most `max` px on its long side, as base64 JPEG (for sending as a reference). */
export async function pictureForUpload(blob, max = 1024) {
  const bmp = await createImageBitmap(blob);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  const out = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.86));
  const buf = new Uint8Array(await out.arrayBuffer());
  let s = "";
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  return { mime: "image/jpeg", data: btoa(s) };
}
