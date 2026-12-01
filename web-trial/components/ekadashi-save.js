/*
 * Saving files from the studio.
 *
 * Inside a Claude artifact the frame blocks downloads the page starts
 * itself, so files go through the runtime's `downloads` capability
 * (the viewer confirms each save). That capability only accepts some
 * extensions, so anything else (.srt) is wrapped in a .zip. Outside
 * Claude (Next app, GitHub Pages) a plain <a download> is used.
 */

const ALLOWED = new Set([
  "gif", "png", "jpg", "jpeg", "webp", "mp4", "webm", "txt", "json", "md",
  "docx", "pptx", "epub", "csv", "ttf", "html", "svg", "pdf", "xlsx", "zip",
]);

let _downloadsPromise = null;
function getDownloads() {
  if (_downloadsPromise) return _downloadsPromise;
  _downloadsPromise = (async () => {
    try {
      if (typeof window !== "undefined" && window.claude && window.claude.use) {
        return await window.claude.use("downloads");
      }
    } catch {}
    return null;
  })();
  return _downloadsPromise;
}

export function utf8(s) {
  return new TextEncoder().encode(s);
}

/* ---- minimal store-only .zip writer ------------------------------ */
let _crcTable = null;
function crc32(bytes) {
  if (!_crcTable) {
    _crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      _crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = _crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** files: [{ name, data: Uint8Array }] -> Blob (application/zip, no compression) */
export function makeZip(files) {
  const parts = [];
  const central = [];
  let offset = 0;
  for (const f of files) {
    const name = utf8(f.name);
    const data = f.data;
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // UTF-8 names
    local.setUint16(8, 0, true); // stored
    local.setUint16(12, 33, true); // 1980-01-01
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true);
    parts.push(local.buffer, name, data);

    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 20, true);
    cd.setUint16(6, 20, true);
    cd.setUint16(8, 0x0800, true);
    cd.setUint16(10, 0, true);
    cd.setUint16(14, 33, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, data.length, true);
    cd.setUint32(24, data.length, true);
    cd.setUint16(28, name.length, true);
    cd.setUint32(42, offset, true);
    central.push(cd.buffer, name);
    offset += 30 + name.length + data.length;
  }
  const cdSize = central.reduce((n, p) => n + (p.byteLength ?? p.length), 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end.buffer], { type: "application/zip" });
}

async function toBytes(data) {
  if (typeof data === "string") return utf8(data);
  if (data instanceof Blob) return new Uint8Array(await data.arrayBuffer());
  return new Uint8Array(data);
}

function anchorSave(filename, data) {
  const blob = data instanceof Blob ? data : new Blob([data], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/**
 * Offer a file to the viewer. Resolves "saved", "declined", or throws an
 * Error whose message is ready to show.
 */
export async function saveFile(filename, data) {
  const dl = await getDownloads();
  if (!dl) {
    anchorSave(filename, data);
    return "saved";
  }
  const ext = (filename.split(".").pop() || "").toLowerCase();
  let name = filename;
  let payload = data;
  if (!ALLOWED.has(ext)) {
    payload = makeZip([{ name: filename, data: await toBytes(data) }]);
    name = filename.replace(/\.[^.]+$/, "") + ".zip";
  }
  try {
    await dl.save({ filename: name, data: payload });
    return "saved";
  } catch (e) {
    const code = e && e.code;
    if (code === "declined") return "declined";
    if (code === "too_large") throw new Error("This file is too large for the Claude app to save — export at 720p and try again.");
    if (code === "rate_limited") throw new Error("A save prompt is already open — finish it, then try again.");
    throw new Error("Saving isn't available here (" + (code || "unknown") + ").");
  }
}
