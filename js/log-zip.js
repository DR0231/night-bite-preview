/** * The Night Bite: a small ZIP writer and reader for Night Bite Log File backups (js/log-zip.js). No dependencies, no eval, no WASM, no workers.
 * NightBiteZip: a small ZIP writer and reader for backups. No dependencies, no eval, no WASM, no workers.
 *
 *   NightBiteZip.create(files, opts)  -> Promise<Blob>     store-only ZIP (method 0: JPEGs don't get smaller)
 *   NightBiteZip.open(blob, opts)     -> Promise<archive>  { entries, get(name), prefix, ignored }
 *   NightBiteZip.crc32(bytes, crc)    -> number            running CRC-32
 *
 * Writing. Files are taken one at a time: read, CRC-32, then turned into a Blob part, so the page never holds the archive
 * in one JS buffer and (with an iterator) never holds more than one photo's bytes. Sizes and CRC are in the local header
 * (no data descriptors), names are UTF-8 (flag bit 11).
 *
 * Reading. Only the end of the file and its list of contents are read at first. An entry's bytes are sliced out when asked
 * for. arrayBuffer(), text() and verify() check the size and the CRC; blob() on a stored entry is an unchecked slice.
 * A ZIP that was unpacked and zipped again (Files on iPhone, Finder, Windows) still opens: method 8 goes through
 * DecompressionStream("deflate-raw"), system junk is ignored, and opts.root allows one folder around everything.
 *
 * Every error has a .reason:
 *   notzip, damaged, encrypted, method, path, duplicate, overlap, toomany, toobig, zip64, noinflate, input
 *
 * Browser: a classic script that sets window.NightBiteZip. Node: module.exports. Syntax is ES2017.
 */
(function (root) {
  "use strict";

  var LOCAL = 0x04034b50, CENTRAL = 0x02014b50, END = 0x06054b50, LOCATOR64 = 0x07064b50;
  var UTF8_FLAG = 0x0800, U16 = 0xFFFF, U32 = 0xFFFFFFFF;
  var READ_CHUNK = 4 * 1024 * 1024;          // a large Blob is read in pieces of this size to work out its CRC
  var MAX_LIST_BYTES = 64 * 1024 * 1024;     // the list of contents is read whole, so it has its own limit
  // The same limits hold for both directions, so a file made here can be opened here.
  var LIMITS = { maxEntries: 65535, maxEntryBytes: 256 * 1024 * 1024, maxTotalBytes: U32 - 1 };

  function fail(reason, message) { var e = new Error(message); e.name = "ZipError"; e.reason = reason; return e; }
  function limitsOf(opts) {
    var pick = function (k, most) { return Math.min(opts && opts[k] != null ? opts[k] : LIMITS[k], most); };
    return { maxEntries: pick("maxEntries", U16), maxEntryBytes: pick("maxEntryBytes", U32 - 1), maxTotalBytes: pick("maxTotalBytes", U32 - 1) };
  }

  /* ---------- CRC-32, four bytes at a time ---------- */
  var T = new Int32Array(1024);
  (function () {
    var i, k, c;
    for (i = 0; i < 256; i++) { c = i; for (k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; T[i] = c; }
    for (i = 0; i < 256; i++) for (k = 1; k < 4; k++) T[k * 256 + i] = (T[(k - 1) * 256 + i] >>> 8) ^ T[T[(k - 1) * 256 + i] & 255];
  })();
  function crc32(bytes, crc) {
    var c = ~(crc || 0), i = 0, n = bytes.length, whole = n - (n & 3);
    while (i < whole) {
      c ^= bytes[i] | bytes[i + 1] << 8 | bytes[i + 2] << 16 | bytes[i + 3] << 24;
      c = T[768 + (c & 255)] ^ T[512 + (c >>> 8 & 255)] ^ T[256 + (c >>> 16 & 255)] ^ T[c >>> 24];
      i += 4;
    }
    while (i < n) c = T[(c ^ bytes[i++]) & 255] ^ (c >>> 8);
    return ~c >>> 0;
  }

  /* ---------- names ---------- */
  // One rule for writing and reading: a relative path with / between plain segments. Returns the name, or null when unsafe.
  function safeName(name) {
    if (typeof name !== "string" || !name || /[\u0000-\u001f\u007f]/.test(name)) return null;
    if (name.charAt(0) === "/" || /^[A-Za-z]:/.test(name)) return null;
    var parts = name.replace(/\/$/, "").split("/");
    for (var i = 0; i < parts.length; i++) if (parts[i] === "" || parts[i] === "." || parts[i] === "..") return null;
    return name;
  }
  // files a computer or phone adds on its own when a folder is zipped again
  function isJunk(name) {
    var base = name.slice(name.lastIndexOf("/") + 1);
    return name.slice(0, 9) === "__MACOSX/" || base === ".DS_Store" || base.slice(0, 2) === "._" || /^(thumbs\.db|desktop\.ini)$/i.test(base);
  }
  function sameKey(name) { return name.normalize("NFC"); }   // a Mac may write an accent as two characters

  /* ---------- writing ---------- */
  function isBlob(v) { return typeof Blob !== "undefined" && v instanceof Blob; }
  function toBytes(v) {
    if (typeof v === "string") return new TextEncoder().encode(v);
    if (v instanceof Uint8Array) return v;
    if (ArrayBuffer.isView(v)) return new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
    // an ArrayBuffer from another window or an IndexedDB read is still an ArrayBuffer by its tag
    if (Object.prototype.toString.call(v) === "[object ArrayBuffer]") return new Uint8Array(v);
    return null;
  }
  async function crcOfBlob(blob) {
    var crc = 0, at = 0, buf;
    while (at < blob.size) {
      buf = new Uint8Array(await blob.slice(at, at + READ_CHUNK).arrayBuffer());
      if (!buf.length) break;
      crc = crc32(buf, crc); at += buf.length;
    }
    if (at !== blob.size) throw fail("input", "A file changed or could not be read whole.");
    return crc;
  }
  function dosTime(when) {
    var d = when == null ? new Date() : new Date(when);
    if (isNaN(d.getTime())) throw fail("input", "A file has a date that can't be read.");
    if (d.getFullYear() < 1980) return { time: 0, date: 0x21 };              // ZIP dates start on 1980-01-01
    if (d.getFullYear() > 2107) return { time: 0xBF7D, date: 0xFF9F };       // and end on 2107-12-31
    return { time: d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1,
      date: d.getFullYear() - 1980 << 9 | d.getMonth() + 1 << 5 | d.getDate() };
  }
  // The 26 bytes that the local header and the list of contents share, from "version needed" to "extra length".
  function shared(view, at, f) {
    view.setUint16(at, 10, true); view.setUint16(at + 2, UTF8_FLAG, true); view.setUint16(at + 4, 0, true);
    view.setUint16(at + 6, f.dos.time, true); view.setUint16(at + 8, f.dos.date, true);
    view.setUint32(at + 10, f.crc32, true); view.setUint32(at + 14, f.size, true); view.setUint32(at + 18, f.size, true);
    view.setUint16(at + 22, f.raw.length, true); view.setUint16(at + 24, 0, true);
  }
  function localHeader(f) {
    var b = new Uint8Array(30 + f.raw.length), v = new DataView(b.buffer);
    v.setUint32(0, LOCAL, true); shared(v, 4, f); b.set(f.raw, 30);
    return b;
  }
  function centralHeader(f) {
    var b = new Uint8Array(46 + f.raw.length), v = new DataView(b.buffer);
    v.setUint32(0, CENTRAL, true); v.setUint16(4, 3 << 8 | 20, true); shared(v, 6, f);
    v.setUint32(38, 0x81A40000, true);                                        // Unix mode 100644: a normal file
    v.setUint32(42, f.offset, true); b.set(f.raw, 46);
    return b;
  }
  function endRecord(count, size, offset) {
    var b = new Uint8Array(22), v = new DataView(b.buffer);
    v.setUint32(0, END, true); v.setUint16(8, count, true); v.setUint16(10, count, true);
    v.setUint32(12, size, true); v.setUint32(16, offset, true);
    return b;
  }
  function iteratorOf(files) {
    if (files && typeof Symbol === "function") {
      if (Symbol.asyncIterator && typeof files[Symbol.asyncIterator] === "function") return files[Symbol.asyncIterator]();
      if (typeof files[Symbol.iterator] === "function") return files[Symbol.iterator]();
    }
    if (files && typeof files.next === "function") return files;
    throw fail("input", "create() needs a list of files.");
  }

  /**
   * files: an array, an iterable, an async iterable, or any object with next(). Each item is
   *   { name, data, mtime } with data a Blob, ArrayBuffer, typed array or string, or a function that returns one of those
   *   (or a promise of one). The function is called only when it is that file's turn.
   * opts: maxEntries, maxEntryBytes, maxTotalBytes,
   *   onFile({ name, size, crc32, offset }) after each file, so a later file can list the earlier ones.
   */
  async function create(files, opts) {
    var lim = limitsOf(opts), it = iteratorOf(files), onFile = opts && opts.onFile;
    var parts = [], central = [], centralSize = 0, offset = 0, names = new Set(), done = false;
    try {
      for (;;) {
        var step = await it.next();
        if (step.done) { done = true; break; }
        var item = step.value, name = item && item.name;
        if (!safeName(name) || name.slice(-1) === "/") throw fail("path", "This name can't go in a ZIP: " + String(name).slice(0, 80));
        var raw = new TextEncoder().encode(name);
        if (raw.length > U16 || new TextDecoder().decode(raw) !== name) throw fail("path", "This name can't go in a ZIP: " + name.slice(0, 80));
        if (names.has(sameKey(name))) throw fail("duplicate", "Two files have the same name: " + name);
        if (central.length >= lim.maxEntries) throw fail("toomany", "Too many files for one ZIP (the limit is " + lim.maxEntries + ").");

        var data = typeof item.data === "function" ? await item.data() : item.data;
        var blob = isBlob(data) ? data : null, bytes = blob ? null : toBytes(data);
        if (!blob && !bytes) throw fail("input", "No readable data for " + name);
        var size = blob ? blob.size : bytes.length;
        // checked before any reading: this file, its two headers, the list so far and the end record
        var total = offset + 30 + raw.length + size + centralSize + 46 + raw.length + 22;
        if (size > lim.maxEntryBytes || total > lim.maxTotalBytes) throw fail("toobig", "Too big for one ZIP file at " + name + " (the limit is " + (size > lim.maxEntryBytes ? lim.maxEntryBytes + " bytes a file)." : lim.maxTotalBytes + " bytes)."));

        var f = { raw: raw, size: size, offset: offset, dos: dosTime(item.mtime), crc32: blob ? await crcOfBlob(blob) : crc32(bytes, 0) };
        // Bytes become a Blob at once: the browser takes its copy now and this file's JS buffer can be freed.
        parts.push(localHeader(f)); if (size) parts.push(blob || new Blob([bytes]));
        var head = centralHeader(f);
        central.push(head); centralSize += head.length; names.add(sameKey(name));
        offset += 30 + raw.length + size;
        if (onFile) onFile({ name: name, size: size, crc32: f.crc32, offset: f.offset });
        item = data = blob = bytes = step = null;
      }
    } finally {
      if (!done && typeof it.return === "function") { try { await it.return(); } catch (e) { /* the first error is the one to report */ } }
    }
    return new Blob(parts.concat(central, [endRecord(central.length, centralSize, offset)]), { type: "application/zip" });
  }

  /* ---------- reading ---------- */
  async function bytesOf(blob, from, to) {
    var b = new Uint8Array(await blob.slice(from, to).arrayBuffer());
    if (b.length !== to - from) throw fail("damaged", "The file could not be read whole.");
    return b;
  }
  // Names are UTF-8 when bit 11 says so, and in practice from Macs that don't say so. Old DOS names are kept readable only.
  function decodeName(raw, flagged) {
    try { return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(raw); }
    catch (e) {
      if (flagged) return null;
      var s = "";
      for (var i = 0; i < raw.length; i++) s += String.fromCharCode(raw[i]);
      return s;
    }
  }
  function fromDos(time, date) {
    return new Date(1980 + (date >> 9), (date >> 5 & 15) - 1, date & 31, time >> 11, time >> 5 & 63, (time & 31) * 2);
  }
  // Unpack, and stop as soon as there is more than the list of contents promised (a "zip bomb" ends here).
  async function inflate(blob, size) {
    if (typeof DecompressionStream !== "function") throw fail("noinflate", "This browser can't open a compressed ZIP.");
    var stream;
    try { stream = new DecompressionStream("deflate-raw"); }
    catch (e) { throw fail("noinflate", "This browser can't open a compressed ZIP."); }
    var reader = blob.stream().pipeThrough(stream).getReader(), out = new Uint8Array(size), at = 0;
    for (;;) {
      var step;
      try { step = await reader.read(); } catch (e) { throw fail("damaged", "A compressed file in the ZIP is damaged."); }
      if (step.done) break;
      if (at + step.value.length > size) { reader.cancel().catch(function () {}); throw fail("damaged", "A file in the ZIP is bigger than it says."); }
      out.set(step.value, at); at += step.value.length;
    }
    if (at !== size) throw fail("damaged", "A file in the ZIP is smaller than it says.");
    return out;
  }

  function Entry(source, h) {
    this.name = h.name; this.size = h.size; this.compressedSize = h.csize; this.crc32 = h.crc; this.method = h.method; this.mtime = h.mtime;
    Object.defineProperty(this, "_", { value: { source: source, h: h } });
  }
  // The local header is checked against the list only when the file is asked for. The bytes must end before the next file.
  async function dataSlice(entry) {
    var h = entry._.h, b = await bytesOf(entry._.source, h.offset, h.offset + 30 + h.raw.length), v = new DataView(b.buffer), i;
    var bad = v.getUint32(0, true) !== LOCAL || v.getUint16(8, true) !== h.method || v.getUint16(26, true) !== h.raw.length;
    for (i = 0; !bad && i < h.raw.length; i++) bad = b[30 + i] !== h.raw[i];
    if (!bad && !(v.getUint16(6, true) & 8)) bad = v.getUint32(14, true) !== h.crc || v.getUint32(18, true) !== h.csize || v.getUint32(22, true) !== h.size;
    if (bad) throw fail("damaged", "The ZIP says two different things about " + h.name);
    if (v.getUint16(6, true) & 1) throw fail("encrypted", "This ZIP is locked with a password.");
    var start = h.offset + 30 + h.raw.length + v.getUint16(28, true);
    if (start + h.csize > h.limit) throw fail("overlap", "Two files in the ZIP overlap at " + h.name);
    return entry._.source.slice(start, start + h.csize);
  }
  async function checkedBytes(entry) {
    var part = await dataSlice(entry), b = entry.method === 8 ? await inflate(part, entry.size) : await bytesOf(part, 0, part.size);
    if (b.length !== entry.size || crc32(b, 0) !== entry.crc32) throw fail("damaged", "A file in the ZIP is damaged: " + entry.name);
    return b;
  }
  Entry.prototype.arrayBuffer = async function () { return (await checkedBytes(this)).buffer; };
  Entry.prototype.text = async function () { return new TextDecoder().decode(await checkedBytes(this)); };   // drops a leading BOM
  // Reads the whole entry to check it. Resolves true, or rejects with the reason.
  Entry.prototype.verify = async function () { await checkedBytes(this); return true; };
  // A stored entry comes back as a slice of the ZIP: nothing is read or checked. A compressed one is unpacked and checked.
  Entry.prototype.blob = async function (type) {
    if (this.method === 8) return new Blob([await checkedBytes(this)], { type: type || "" });
    var part = await dataSlice(this);
    return part.slice(0, part.size, type || "");
  };

  function findEnd(tail) {
    var v = new DataView(tail.buffer, tail.byteOffset, tail.length);
    // the comment must run exactly to the end of the file, so a signature inside a comment can't pass for the real one
    for (var i = tail.length - 22; i >= 0; i--) if (v.getUint32(i, true) === END && i + 22 + v.getUint16(i + 20, true) === tail.length) return i;
    return -1;
  }

  /**
   * opts: maxEntries, maxEntryBytes, maxTotalBytes (unpacked sizes),
   *   root: a file that must be at the top, like "manifest.json". If it isn't, but every file sits in one folder that has it,
   *   that folder is taken off the names (archive.prefix says which).
   */
  async function open(blob, opts) {
    var lim = limitsOf(opts);
    if (!isBlob(blob)) throw fail("input", "open() needs a Blob or File.");
    if (blob.size < 22) throw fail("notzip", "This isn't a ZIP file.");
    var tailAt = Math.max(0, blob.size - 22 - U16), tail = await bytesOf(blob, tailAt, blob.size), i = findEnd(tail);
    if (i < 0) throw fail("notzip", "This isn't a ZIP file, or its end is missing.");
    var v = new DataView(tail.buffer), endAt = tailAt + i;
    var count = v.getUint16(i + 10, true), listSize = v.getUint32(i + 12, true), listAt = v.getUint32(i + 16, true);
    if (i >= 20 && v.getUint32(i - 20, true) === LOCATOR64 && (count === U16 || listSize === U32 || listAt === U32)) throw fail("zip64", "This ZIP uses the large format (ZIP64), which isn't supported.");
    if (v.getUint16(i + 4, true) || v.getUint16(i + 6, true) || v.getUint16(i + 8, true) !== count) throw fail("damaged", "This ZIP is one part of several.");
    if (count > lim.maxEntries) throw fail("toomany", "This ZIP has too many files (" + count + ").");
    if (listAt + listSize > endAt || listSize < count * 46) throw fail("damaged", "The ZIP's list of files is damaged.");
    if (listSize > MAX_LIST_BYTES) throw fail("toobig", "The ZIP's list of files is too big.");

    var list = await bytesOf(blob, listAt, listAt + listSize), at = 0, n, all = [], total = 0, seen = new Set();
    v = new DataView(list.buffer);
    for (n = 0; n < count; n++) {
      if (at + 46 > listSize || v.getUint32(at, true) !== CENTRAL) throw fail("damaged", "The ZIP's list of files is damaged.");
      var flags = v.getUint16(at + 8, true), nameLen = v.getUint16(at + 28, true);
      var next = at + 46 + nameLen + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
      if (next > listSize) throw fail("damaged", "The ZIP's list of files is damaged.");
      var h = { method: v.getUint16(at + 10, true), mtime: fromDos(v.getUint16(at + 12, true), v.getUint16(at + 14, true)),
        crc: v.getUint32(at + 16, true), csize: v.getUint32(at + 20, true), size: v.getUint32(at + 24, true),
        offset: v.getUint32(at + 42, true), raw: list.slice(at + 46, at + 46 + nameLen) };
      var name = decodeName(h.raw, !!(flags & UTF8_FLAG)), madeBy = v.getUint8(at + 5), mode = v.getUint16(at + 40, true) & 0xF000;
      h.name = name === null ? null : safeName(name.replace(/\\/g, "/"));      // some Windows tools write \ between folders
      if (!h.name) throw fail("path", "The ZIP has a file name that isn't allowed.");
      if ((madeBy === 3 || madeBy === 19) && mode && mode !== 0x8000 && mode !== 0x4000) throw fail("path", "The ZIP has a link or special file: " + h.name);
      if (flags & 0x2041) throw fail("encrypted", "This ZIP is locked with a password.");   // bits 0, 6 and 13
      if (h.method !== 0 && h.method !== 8) throw fail("method", "The ZIP uses a kind of compression that isn't supported (" + h.method + ").");
      if (h.csize === U32 || h.size === U32 || h.offset === U32) throw fail("zip64", "This ZIP uses the large format (ZIP64), which isn't supported.");
      if (h.method === 0 && h.csize !== h.size) throw fail("damaged", "A file in the ZIP has two different sizes: " + h.name);
      if (h.name.slice(-1) === "/" && h.size) throw fail("damaged", "A folder in the ZIP has data: " + h.name);
      if (h.size > lim.maxEntryBytes || (total += h.size) > lim.maxTotalBytes) throw fail("toobig", "The ZIP is too big once it's unpacked.");
      var key = sameKey(h.name);
      if (seen.has(key)) throw fail("duplicate", "The ZIP has the same file name twice: " + h.name);
      seen.add(key); all.push(h); at = next;
    }
    if (at !== listSize) throw fail("damaged", "The ZIP's list of files is damaged.");

    // each file must end before the next one starts, and the last before the list
    all.slice().sort(function (a, b) { return a.offset - b.offset; }).forEach(function (h, k, sorted) {
      h.limit = k + 1 < sorted.length ? sorted[k + 1].offset : listAt;
      if (h.offset + 30 + h.raw.length + h.csize > h.limit) throw fail("overlap", "Files in the ZIP overlap or run past its end at " + h.name);
    });

    var kept = all.filter(function (h) { return h.name.slice(-1) !== "/" && !isJunk(h.name); }), prefix = "";
    if (opts && opts.root && kept.length && !kept.some(function (h) { return h.name === opts.root; })) {
      var top = kept[0].name.slice(0, kept[0].name.indexOf("/") + 1);
      if (top && kept.every(function (h) { return h.name.slice(0, top.length) === top; }) && kept.some(function (h) { return h.name === top + opts.root; })) {
        prefix = top;
        kept.forEach(function (h) { h.name = h.name.slice(top.length); });
      }
    }
    var entries = kept.map(function (h) { return new Entry(blob, h); }), byName = new Map(entries.map(function (e) { return [e.name, e]; }));
    return { entries: entries, prefix: prefix, ignored: all.length - kept.length, get: function (name) { return byName.get(name) || null; } };
  }

  var api = { create: create, open: open, crc32: crc32, LIMITS: LIMITS };
  if (typeof module === "object" && module && module.exports) module.exports = api;
  else root.NightBiteZip = api;
})(typeof self !== "undefined" ? self : this);

/* ---------- Night Bite Log File (.zip), Slice 3 ----------
 * window.NightBiteLogFile:
 *   build(opts)  -> Promise<{ file, name, manifest, counts, missing }>   opts: data (NightBiteLogIO.exportData()), history, photos (NightBiteLogPhotos or null)
 *   read(file)   -> Promise<{ data, history, photos, photoIds, damaged }>  checks manifest.json and every SHA-256; writes nothing
 *   looksLikeZip(file) -> Promise<boolean>
 *   sha256(buf)  -> Promise<hex>
 *   fileName()   -> night-bite-log-YYYY-MM-DD-HHMMSS.zip
 *
 * In the file (every entry stored uncompressed, method 0):
 *   entries.ndjson   one line per trip: {"trash":false,"trip":{...}}; a trashed trip is {"trash":true,"trip":{...,"trashedAt"}};
 *                    older versions of an edited trip: {"history":true,"id":"...","versions":[...]}
 *   photos/<id>.jpg  each photo exactly as stored, plus photos/thumbs/<id>.jpg for its small copy
 *   manifest.json    written last: app, kind, version 2, created, counts, and the SHA-256 of entries.ndjson and of each photo file
 * Errors carry a .reason: notbackup, newer, damaged, mismatch, nosha, and the ZIP reader's own reasons.
 */
(function (root) {
  "use strict";
  var ZIP = root.NightBiteZip;
  var APP = "the-night-bite", KIND = "trip-log", VERSION = 2;
  var EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
  var OEXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "image/heif": "heif", "image/gif": "gif", "image/avif": "avif", "image/bmp": "bmp" };
  var ID = /^[\w-]{1,100}$/;
  var LIMITS = { maxEntries: 20000, maxEntryBytes: 64 * 1024 * 1024, maxTotalBytes: 2000000000 };

  function fail(reason, message) { var e = new Error(message); e.name = "LogFileError"; e.reason = reason; return e; }
  function own(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }
  function isObject(o) { return !!o && typeof o === "object" && !Array.isArray(o); }
  function num(v) { return typeof v === "number" && isFinite(v) && v > 0 ? Math.round(v) : 0; }
  function z2(n) { return (n < 10 ? "0" : "") + n; }
  function fileName(d) {
    d = d || new Date();
    return "night-bite-log-" + d.getFullYear() + "-" + z2(d.getMonth() + 1) + "-" + z2(d.getDate()) + "-" + z2(d.getHours()) + z2(d.getMinutes()) + z2(d.getSeconds()) + ".zip";
  }
  function toBuffer(v) { return v && typeof v.arrayBuffer === "function" ? v.arrayBuffer() : Promise.resolve(v); }
  function sha256(buf) {
    var subtle = root.crypto && root.crypto.subtle;
    if (!subtle) return Promise.reject(fail("nosha", "This browser can't check the backup's checksums."));
    return subtle.digest("SHA-256", buf).then(function (h) {
      var b = new Uint8Array(h), s = "";
      for (var i = 0; i < b.length; i++) s += (b[i] < 16 ? "0" : "") + b[i].toString(16);
      return s;
    });
  }
  function photoIdsOf(t) {
    return isObject(t) && Array.isArray(t.photos) ? t.photos.filter(function (id) { return typeof id === "string" && ID.test(id); }) : [];
  }

  async function build(opts) {
    var data = opts.data, store = opts.photos || null, now = new Date();
    var trips = data.entries || [], trash = data.trash || [], hist = isObject(opts.history) ? opts.history : {};
    var ids = [], seen = new Set();
    var addIds = function (t) { photoIdsOf(t).forEach(function (id) { if (!seen.has(id)) { seen.add(id); ids.push(id); } }); };
    trips.forEach(addIds); trash.forEach(addIds);
    Object.keys(hist).forEach(function (id) { (Array.isArray(hist[id]) ? hist[id] : []).forEach(function (v) { if (v && v.trip) addIds(v.trip); }); });

    var lines = trips.map(function (t) { return JSON.stringify({ trash: false, trip: t }); })
      .concat(trash.map(function (t) { return JSON.stringify({ trash: true, trip: t }); }));
    var histCount = 0;
    Object.keys(hist).forEach(function (id) {
      var v = hist[id];
      if (Array.isArray(v) && v.length) { lines.push(JSON.stringify({ history: true, id: id, versions: v })); histCount++; }
    });
    var entriesText = lines.length ? lines.join("\n") + "\n" : "";
    var entriesBytes = new TextEncoder().encode(entriesText);
    var entriesSha = await sha256(entriesBytes);

    var queue = [{ name: "entries.ndjson", data: entriesBytes, mtime: now }];
    var listed = [], missing = [], next = 0, manifest = null, tackleDone = false, tackleInfo = null;
    function makeManifest() {
      manifest = { app: APP, kind: KIND, version: VERSION, created: now.toISOString(),
        counts: { entries: trips.length, trash: trash.length, history: histCount, photos: listed.length, photosMissing: missing.length },
        entries: { file: "entries.ndjson", bytes: entriesBytes.length, sha256: entriesSha },
        photos: listed, missing: missing, checksum: "SHA-256" };
      if (tackleInfo) manifest.tackle = tackleInfo;
      return JSON.stringify(manifest, null, 1);
    }
    var files = { next: async function () {
      if (queue.length) return { done: false, value: queue.shift() };
      while (store && next < ids.length) {
        var id = ids[next++], rec = (await store.get([id])).get(id);
        if (!rec || !rec.full || !own(EXT, rec.type)) { missing.push(id); continue; }
        var full = await toBuffer(rec.full);
        var file = "photos/" + id + "." + EXT[rec.type];
        var small = rec.thumb && rec.thumb !== rec.full ? await toBuffer(rec.thumb) : null;
        var p = { id: id, file: file, type: rec.type, w: rec.w, h: rec.h, bytes: full.byteLength, sum: rec.sum, added: rec.added,
          sha256: await sha256(full), thumb: null };
        queue.push({ name: file, data: full, mtime: now });
        if (small) {
          p.thumb = { file: "photos/thumbs/" + id + ".jpg", w: rec.tw, h: rec.th, bytes: small.byteLength, sha256: await sha256(small) };
          queue.push({ name: p.thumb.file, data: small, mtime: now });
        }
        // Slice 4: a kept original goes in photos/originals/, named in an optional field older versions ignore
        if (rec.orig && rec.orig.byteLength) {
          var orig = await toBuffer(rec.orig);
          var oext = OEXT[rec.origType] || "bin";
          p.original = { file: "photos/originals/" + id + "." + oext, type: rec.origType || "", bytes: orig.byteLength, sum: rec.origSum || "", stripped: rec.origStripped === true, sha256: await sha256(orig) };
          queue.push({ name: p.original.file, data: orig, mtime: now });
        }
        listed.push(p);
        return { done: false, value: queue.shift() };
      }
      // Slice 7: the tackle box goes in its own file, named in an optional manifest field older versions ignore
      if (!tackleDone) {
        tackleDone = true;
        if (opts.tackle !== undefined && opts.tackle !== null) {
          var tb = new TextEncoder().encode(JSON.stringify(opts.tackle));
          tackleInfo = { file: "tackle.json", bytes: tb.length, sha256: await sha256(tb) };
          return { done: false, value: { name: "tackle.json", data: tb, mtime: now } };
        }
      }
      if (!manifest) return { done: false, value: { name: "manifest.json", data: makeManifest(), mtime: now } };
      return { done: true, value: undefined };
    } };
    var blob = await ZIP.create(files, LIMITS);
    var name = opts.name || fileName(now);
    return { file: new File([blob], name, { type: "application/zip" }), name: name, manifest: manifest, counts: manifest.counts, missing: missing };
  }

  async function looksLikeZip(file) {
    try { var b = new Uint8Array(await file.slice(0, 4).arrayBuffer()); return b[0] === 0x50 && b[1] === 0x4b; }
    catch (e) { return false; }
  }

  function parseJson(text, what) {
    try { return JSON.parse(text); } catch (e) { throw fail("damaged", what + " can't be read."); }
  }

  async function checked(zip, name, want, what) {
    var e = zip.get(name);
    if (!e) throw fail("damaged", what + " is missing from that Night Bite Log File.");
    var buf;
    // stored entries are read as plain bytes, so the SHA-256 check below is the one that reports a changed file
    try { buf = e.method === 0 && typeof e.blob === "function" ? await (await e.blob()).arrayBuffer() : await e.arrayBuffer(); }
    catch (err) { throw fail("damaged", what + " in that Night Bite Log File is damaged."); }
    if (typeof want !== "string" || (await sha256(buf)) !== want.toLowerCase()) throw fail("mismatch", what + " in that Night Bite Log File doesn't match its checksum, so the file was changed or damaged. Nothing was added.");
    return buf;
  }

  async function read(file) {
    var zip;
    try { zip = await ZIP.open(file, Object.assign({ root: "manifest.json" }, LIMITS)); }
    catch (e) { throw fail(e && e.reason === "notzip" ? "notbackup" : "damaged", "That ZIP can't be opened as a Night Bite Log File. Nothing was added."); }
    var top = zip.get("manifest.json");
    if (!top) throw fail("notbackup", "That ZIP isn't a Night Bite Log File, or it was never finished. Nothing was added.");
    var m = parseJson(await top.text(), "The Night Bite Log File's list of contents");
    if (!isObject(m) || m.app !== APP || !isObject(m.entries) || !isObject(m.counts) || !Array.isArray(m.photos)) throw fail("notbackup", "That ZIP isn't a Night Bite Log File. Nothing was added.");
    if (typeof m.version !== "number" || m.version < 1) throw fail("notbackup", "That ZIP isn't a Night Bite Log File. Nothing was added.");
    if (m.version > VERSION) throw fail("newer", "That backup was made by a newer version of the Log. Nothing was added. Reload this page to get the latest version, then try again.");
    var listBuf = await checked(zip, "entries.ndjson", m.entries.sha256, "The trips");
    var data = { app: APP, kind: KIND, version: 1, exported: String(m.created || ""), entries: [], trash: [] }, history = {};
    var lines = new TextDecoder().decode(listBuf).split("\n");
    lines.forEach(function (text) {
      if (!text.trim()) return;
      var row = parseJson(text, "A trip in that Night Bite Log File");
      if (isObject(row) && row.history === true && typeof row.id === "string" && Array.isArray(row.versions)) { history[row.id] = row.versions; return; }
      if (!isObject(row) || !isObject(row.trip)) throw fail("damaged", "A trip in that Night Bite Log File can't be read. Nothing was added.");
      (row.trash === true ? data.trash : data.entries).push(row.trip);
    });
    if (data.entries.length !== m.counts.entries || (typeof m.counts.trash === "number" && data.trash.length !== m.counts.trash)) throw fail("damaged", "Some trips are missing from that Night Bite Log File. Nothing was added.");

    // photos: a photo whose checksum doesn't match is left out and named; the trips still come in
    var photos = {}, damaged = [], ids = [], seen = new Set();
    for (var i = 0; i < m.photos.length; i++) {
      var p = m.photos[i];
      if (!isObject(p) || typeof p.id !== "string" || !ID.test(p.id) || seen.has(p.id)) throw fail("damaged", "The Night Bite Log File's list of photos can't be read. Nothing was added.");
      seen.add(p.id); ids.push(p.id);
      try {
        var full = await checked(zip, p.file || ("photos/" + p.id + ".jpg"), p.sha256, "A photo");
        var thumb = full, small = false;
        if (isObject(p.thumb) && zip.get(p.thumb.file)) {
          try { thumb = await checked(zip, p.thumb.file, p.thumb.sha256, "A small photo"); small = true; } catch (e2) { thumb = full; }
        }
        photos[p.id] = { id: p.id, type: own(EXT, p.type) ? p.type : "image/jpeg", w: num(p.w), h: num(p.h),
          tw: num(small ? p.thumb.w : p.w), th: num(small ? p.thumb.h : p.h), bytes: full.byteLength, sum: typeof p.sum === "string" ? p.sum : "",
          added: typeof p.added === "string" ? p.added.slice(0, 40) : new Date().toISOString(), full: full, thumb: thumb };
        // a kept original that is missing or doesn't match its checksum is left out; the photo itself still comes in
        if (isObject(p.original) && typeof p.original.file === "string" && zip.get(p.original.file)) {
          try {
            var ob = await checked(zip, p.original.file, p.original.sha256, "An original photo");
            photos[p.id].orig = ob; photos[p.id].origType = typeof p.original.type === "string" ? p.original.type.slice(0, 40) : "";
            photos[p.id].origBytes = ob.byteLength; photos[p.id].origSum = typeof p.original.sum === "string" ? p.original.sum : "";
            photos[p.id].origStripped = p.original.stripped === true;
          } catch (e4) { if (e4 && e4.reason === "nosha") throw e4; }
        }
      } catch (e3) {
        if (e3 && e3.reason === "nosha") throw e3;
        damaged.push(p.id);
      }
    }
    // Slice 7: the tackle box, when the file has one. A missing or damaged tackle file is left out; the trips still come in.
    var tackle;
    if (isObject(m.tackle) && typeof m.tackle.file === "string" && zip.get(m.tackle.file)) {
      try { tackle = parseJson(new TextDecoder().decode(await checked(zip, m.tackle.file, m.tackle.sha256, "The tackle box")), "The tackle box"); }
      catch (e5) { if (e5 && e5.reason === "nosha") throw e5; tackle = undefined; }
    }
    return { data: data, history: history, photos: photos, photoIds: ids, damaged: damaged, manifest: m, tackle: tackle };
  }

  root.NightBiteLogFile = { build: build, read: read, looksLikeZip: looksLikeZip, sha256: sha256, fileName: fileName, VERSION: VERSION };
})(typeof self !== "undefined" ? self : this);
