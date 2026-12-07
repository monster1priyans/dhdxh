/*
 * Reads the video files (and pictures) out of a .zip in the browser, without loading
 * the whole archive into memory: the zip's index (central directory) is
 * read from the end of the file, stored entries become slices of the
 * original file, and deflated entries are inflated as a stream.
 * Handles ZIP64 (large archives) and skips macOS "__MACOSX" / "._" files.
 */

const VIDEO_TYPES = {
  mp4: "video/mp4",
  m4v: "video/x-m4v",
  mov: "video/quicktime",
  webm: "video/webm",
  mkv: "video/x-matroska",
};

const PICTURE_TYPES = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };

export function videoType(name) {
  return VIDEO_TYPES[(String(name).split(".").pop() || "").toLowerCase()] || "";
}
function pictureType(name) {
  return PICTURE_TYPES[(String(name).split(".").pop() || "").toLowerCase()] || "";
}

export function isZip(file) {
  return /\.zip$/i.test(file.name) || file.type === "application/zip" || file.type === "application/x-zip-compressed";
}

const u16 = (dv, o) => dv.getUint16(o, true);
const u32 = (dv, o) => dv.getUint32(o, true);
const u64 = (dv, o) => u32(dv, o) + u32(dv, o + 4) * 2 ** 32;

async function view(file, start, end) {
  return new DataView(await file.slice(start, end).arrayBuffer());
}

/** DOS date/time (local, 2-second steps) -> ms since epoch. */
function dosTime(date, time) {
  if (!date) return 0;
  return new Date(1980 + (date >> 9), ((date >> 5) & 15) - 1, date & 31, time >> 11, (time >> 5) & 63, (time & 31) * 2).getTime();
}

/**
 * -> { files: File[], skipped: string[] }  (skipped: video entries that
 * could not be read, with the reason). Throws an Error with a message
 * ready to show when the file isn't a readable .zip.
 */
export async function unzipVideos(zip) {
  const size = zip.size;
  const tailLen = Math.min(size, 65535 + 22 + 20);
  const tail = await view(zip, size - tailLen, size);

  // end-of-central-directory record: the last thing in the file, before an optional comment
  let eocd = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) {
    if (u32(tail, i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("it isn't a .zip file, or it's damaged");
  let count = u16(tail, eocd + 10);
  let cdSize = u32(tail, eocd + 12);
  let cdOffset = u32(tail, eocd + 16);

  if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    const loc = eocd - 20;
    if (loc < 0 || u32(tail, loc) !== 0x07064b50) throw new Error("it uses a zip format this browser can't read");
    const at = u64(tail, loc + 8);
    const z = await view(zip, at, at + 56);
    if (u32(z, 0) !== 0x06064b50) throw new Error("it's damaged");
    count = u64(z, 32);
    cdSize = u64(z, 40);
    cdOffset = u64(z, 48);
  }

  const cd = await view(zip, cdOffset, cdOffset + cdSize);
  const decoder = new TextDecoder();
  const entries = [];
  let p = 0;
  for (let n = 0; n < count && p + 46 <= cd.byteLength; n++) {
    if (u32(cd, p) !== 0x02014b50) break;
    const flags = u16(cd, p + 8), method = u16(cd, p + 10);
    let comp = u32(cd, p + 20), plain = u32(cd, p + 24), local = u32(cd, p + 42);
    const nameLen = u16(cd, p + 28), extraLen = u16(cd, p + 30), commentLen = u16(cd, p + 32);
    const name = decoder.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nameLen));
    let mtime = dosTime(u16(cd, p + 14), u16(cd, p + 12));
    // extra fields: ZIP64 sizes/offset, and the exact Unix modified time
    let e = p + 46 + nameLen;
    const eEnd = e + extraLen;
    while (e + 4 <= eEnd) {
      const id = u16(cd, e), len = u16(cd, e + 2), d = e + 4;
      if (id === 0x0001) {
        let q = d;
        if (plain === 0xffffffff) { plain = u64(cd, q); q += 8; }
        if (comp === 0xffffffff) { comp = u64(cd, q); q += 8; }
        if (local === 0xffffffff) { local = u64(cd, q); q += 8; }
      } else if (id === 0x5455 && len >= 5 && cd.getUint8(d) & 1) {
        mtime = u32(cd, d + 1) * 1000;
      }
      e = d + len;
    }
    entries.push({ name, flags, method, comp, local, mtime });
    p += 46 + nameLen + extraLen + commentLen;
  }

  const files = [];
  const skipped = [];
  for (const en of entries) {
    const base = en.name.split("/").pop();
    if (!base || en.name.endsWith("/") || en.name.startsWith("__MACOSX/") || base.startsWith("._")) continue;
    const type = videoType(base) || pictureType(base); // scene clips, and pictures used as scenes
    if (!type) continue;
    if (en.flags & 1) { skipped.push(`${base} (password-protected)`); continue; }
    const lh = await view(zip, en.local, en.local + 30);
    if (u32(lh, 0) !== 0x04034b50) { skipped.push(`${base} (damaged)`); continue; }
    const start = en.local + 30 + u16(lh, 26) + u16(lh, 28);
    const raw = zip.slice(start, start + en.comp);
    let blob;
    if (en.method === 0) {
      blob = raw;
    } else if (en.method === 8) {
      if (typeof DecompressionStream === "undefined") { skipped.push(`${base} (needs a newer browser to unpack)`); continue; }
      try {
        blob = await new Response(raw.stream().pipeThrough(new DecompressionStream("deflate-raw"))).blob();
      } catch {
        skipped.push(`${base} (damaged)`);
        continue;
      }
    } else {
      skipped.push(`${base} (packed in a way the browser can't open)`);
      continue;
    }
    files.push(new File([blob], base, { type, lastModified: en.mtime || zip.lastModified || Date.now() }));
  }
  return { files, skipped };
}
