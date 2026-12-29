/**
 * The Night Bite: photos for your trips on the Log page. Kept only on this device, in IndexedDB (database
 * nightbite-log-photos, store photos), never in localStorage and never uploaded. window.NightBiteLogPhotos is used by
 * js/log.js and by tools/check-log-photos.cjs.
 * A picked photo is drawn onto a canvas and saved again as a JPEG (longest side at most 1600 px, plus a 400 px thumbnail),
 * so the camera's hidden details (EXIF, including GPS) are not kept. Each record:
 *   { id, type: "image/jpeg", w, h, bytes, sum, added, saved, full: ArrayBuffer, thumb: ArrayBuffer, tw, th }
 * sum is a checksum of the full photo's bytes (length + two 32-bit hashes), so a backup can be checked photo by photo.
 * Photos are shown as data: URLs (the page's rules allow data: pictures, not blob: ones).
 * Opening the database to show photos never creates it: if it isn't there, the upgrade is cancelled and null comes back.
 * Every failure has a reason: full (storage is full), blocked (the browser won't allow it), newer (a later version of the
 * Log changed the database), notimage, toobig, unreadable (the picture couldn't be read), failed.
 */
(function () {
  var DB = "nightbite-log-photos", STORE = "photos", VERSION = 1;
  var MAX_EDGE = 1600, THUMB_EDGE = 400, QUALITY = 0.85, THUMB_QUALITY = 0.8, MAX_INPUT_BYTES = 40 * 1024 * 1024;

  function fail(reason) { var e = new Error(reason); e.reason = reason; return e; }
  function kind(e) {
    var n = e && e.name;
    if (n === "QuotaExceededError" || (e && e.code === 22)) return "full";
    if (n === "VersionError") return "newer";
    if (n === "InvalidStateError" || n === "SecurityError" || n === "NotAllowedError") return "blocked";
    return (e && e.reason) || "failed";
  }
  function supported() { try { return !!window.indexedDB; } catch (e) { return false; } }

  // create=false: only open a database that is already there (a page load writes nothing). Resolves null if there is none.
  var dbP = null;
  function open(create) {
    if (dbP) return dbP;
    var p = new Promise(function (resolve, reject) {
      if (!supported()) { reject(fail("blocked")); return; }
      var req, refused = false;
      try { req = indexedDB.open(DB, VERSION); } catch (e) { reject(fail(kind(e))); return; }
      req.onupgradeneeded = function (ev) {
        if (!create && ev.oldVersion === 0) { refused = true; try { req.transaction.abort(); } catch (e) { /* already ending */ } return; }
        var db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id" });
      };
      req.onsuccess = function () {
        var db = req.result;
        db.onversionchange = function () { db.close(); dbP = null; };
        resolve(db);
      };
      req.onerror = function (ev) {
        if (refused) { if (ev && ev.preventDefault) ev.preventDefault(); resolve(null); return; }
        reject(fail(kind(req.error)));
      };
      req.onblocked = function () { /* another tab holds an older version open; it closes on versionchange */ };
    });
    dbP = p;
    p.then(function (db) { if (!db) dbP = null; }, function () { dbP = null; });
    return p;
  }

  function done(tx) {
    return new Promise(function (resolve, reject) {
      tx.oncomplete = function () { resolve(); };
      tx.onabort = function () { reject(fail(kind(tx.error))); };
      tx.onerror = function (ev) { if (ev && ev.preventDefault) ev.preventDefault(); };
    });
  }
  // Save records in one transaction (all or none), then read them back and compare sizes and sums.
  function put(records) {
    if (!records.length) return Promise.resolve();
    var now = new Date().toISOString();
    records.forEach(function (r) { r.saved = now; });   // when it went into the store: a tidy-up never touches a photo saved in the last few minutes
    return open(true).then(function (db) {
      var tx;
      try { tx = db.transaction(STORE, "readwrite"); } catch (e) { throw fail(kind(e)); }
      var finished = done(tx);
      try { records.forEach(function (r) { tx.objectStore(STORE).put(r); }); }
      catch (e) { try { tx.abort(); } catch (e2) { /* already ending */ } finished.catch(function () {}); throw fail(kind(e)); }
      return finished;
    }).then(function () { return get(records.map(function (r) { return r.id; })); }).then(function (got) {
      records.forEach(function (r) {
        var g = got.get(r.id);
        if (!g || !g.full || g.full.byteLength !== r.full.byteLength || g.sum !== r.sum) throw fail("failed");
      });
    });
  }
  // Map id -> record for the ids that are there. Never creates the database.
  function get(ids) {
    var out = new Map();
    if (!ids.length) return Promise.resolve(out);
    return open(false).then(function (db) {
      if (!db) return out;
      var tx = db.transaction(STORE, "readonly"), store = tx.objectStore(STORE);
      ids.forEach(function (id) {
        var q = store.get(id);
        q.onsuccess = function () { if (q.result) out.set(id, q.result); };
      });
      return done(tx).then(function () { return out; });
    });
  }
  // Map id -> { sum, saved } without keeping the pictures in memory
  function info(ids) {
    var out = new Map();
    if (!ids.length) return Promise.resolve(out);
    return open(false).then(function (db) {
      if (!db) return out;
      var tx = db.transaction(STORE, "readonly"), store = tx.objectStore(STORE);
      ids.forEach(function (id) {
        var q = store.get(id);
        q.onsuccess = function () { var r = q.result; if (r) out.set(id, { sum: r.sum, saved: r.saved || r.added || "" }); };
      });
      return done(tx).then(function () { return out; });
    });
  }
  function remove(ids) {
    if (!ids.length) return Promise.resolve();
    return open(false).then(function (db) {
      if (!db) return;
      var tx;
      try { tx = db.transaction(STORE, "readwrite"); } catch (e) { throw fail(kind(e)); }
      var finished = done(tx);
      ids.forEach(function (id) { tx.objectStore(STORE).delete(id); });
      return finished;
    });
  }
  // bytes used by the stored photos (the saved copy, the thumbnail and any kept original), read with a cursor so the
  // pictures are not all held in memory at once. Resolves null if the store can't be read.
  function usage() {
    return open(false).then(function (db) {
      if (!db) return { bytes: 0, count: 0, originals: 0 };
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE, "readonly"), q = tx.objectStore(STORE).openCursor();
        var out = { bytes: 0, count: 0, originals: 0 };
        q.onsuccess = function () {
          var c = q.result;
          if (!c) return;
          var r = c.value || {};
          out.count++;
          out.bytes += (r.full && r.full.byteLength) || 0;
          if (r.thumb && r.thumb !== r.full) out.bytes += r.thumb.byteLength || 0;
          if (r.orig && r.orig.byteLength) { out.bytes += r.orig.byteLength; out.originals++; }
          c.continue();
        };
        tx.oncomplete = function () { resolve(out); };
        tx.onabort = function () { reject(fail(kind(tx.error))); };
      });
    }, function () { return null; });
  }
  function allIds() {
    return open(false).then(function (db) {
      if (!db) return [];
      var tx = db.transaction(STORE, "readonly"), q = tx.objectStore(STORE).getAllKeys(), keys = [];
      q.onsuccess = function () { keys = q.result || []; };
      return done(tx).then(function () { return keys.map(String); });
    });
  }


  /* ---------- camera details (EXIF), read on this device only (Slice 4) ---------- */
  // Reads a JPEG's EXIF: the date it was taken, where (decimal degrees) and which way it is turned. Nothing is sent anywhere.
  // Returns { takenAt: "YYYY-MM-DDTHH:MM" or "", lat, lng (numbers or null), orientation, gps: true when a GPS block is there } or null.
  function readExif(buf) {
    try {
      var b = new Uint8Array(buf), dv = new DataView(buf);
      if (b.length < 4 || b[0] !== 0xFF || b[1] !== 0xD8) return null;
      var at = 2, tiff = -1;
      while (at + 4 <= b.length) {
        if (b[at] !== 0xFF) break;
        var mk = b[at + 1];
        if (mk === 0xDA || mk === 0xD9) break;
        var len = dv.getUint16(at + 2);
        if (mk === 0xE1 && at + 10 <= b.length && b[at + 4] === 0x45 && b[at + 5] === 0x78 && b[at + 6] === 0x69 && b[at + 7] === 0x66 && b[at + 8] === 0 && b[at + 9] === 0) { tiff = at + 10; break; }
        at += 2 + len;
      }
      if (tiff < 0) return null;
      var le = b[tiff] === 0x49 && b[tiff + 1] === 0x49;
      if (!le && !(b[tiff] === 0x4D && b[tiff + 1] === 0x4D)) return null;
      var u16 = function (o) { return dv.getUint16(tiff + o, le); }, u32 = function (o) { return dv.getUint32(tiff + o, le); };
      if (u16(2) !== 42) return null;
      var SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };
      function ifd(off) {
        var out = {}, n;
        if (off <= 0 || tiff + off + 2 > b.length) return out;
        n = u16(off);
        for (var i = 0; i < n; i++) {
          var e = off + 2 + i * 12;
          if (tiff + e + 12 > b.length) break;
          var tag = u16(e), type = u16(e + 2), cnt = u32(e + 4), size = (SIZE[type] || 1) * cnt;
          var vo = size <= 4 ? e + 8 : u32(e + 8);
          out[tag] = { type: type, cnt: cnt, at: vo, entry: e };
        }
        return out;
      }
      function nums(f) {
        var a = [];
        if (!f) return a;
        for (var i = 0; i < f.cnt; i++) {
          var o = tiff + f.at;
          if (f.type === 3) a.push(dv.getUint16(o + i * 2, le));
          else if (f.type === 4) a.push(dv.getUint32(o + i * 4, le));
          else if (f.type === 5 || f.type === 10) { var d = dv.getUint32(o + i * 8 + 4, le); a.push(d ? dv.getUint32(o + i * 8, le) / d : 0); }
          else if (f.type === 1 || f.type === 7) a.push(b[o + i]);
        }
        return a;
      }
      function str(f) {
        if (!f) return "";
        var s = "";
        for (var i = 0; i < f.cnt; i++) { var c = b[tiff + f.at + i]; if (!c) break; s += String.fromCharCode(c); }
        return s;
      }
      var ifd0 = ifd(u32(4)), out = { takenAt: "", lat: null, lng: null, orientation: nums(ifd0[0x0112])[0] || 1, gps: false };
      var exifIfd = ifd0[0x8769] ? ifd(nums(ifd0[0x8769])[0]) : {};
      var dt = str(exifIfd[0x9003]) || str(exifIfd[0x9004]) || str(ifd0[0x0132]);
      var m = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2})/.exec(dt);
      if (m && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= 31 && +m[1] >= 1990) out.takenAt = m[1] + "-" + m[2] + "-" + m[3] + "T" + m[4] + ":" + m[5];
      if (ifd0[0x8825] && nums(ifd0[0x8825])[0] > 0) {
        var g = ifd(nums(ifd0[0x8825])[0]);
        out.gps = true;
        var la = nums(g[2]), ln = nums(g[4]), lar = str(g[1]).toUpperCase(), lnr = str(g[3]).toUpperCase();
        if (la.length >= 2 && ln.length >= 2) {
          var lat = la[0] + la[1] / 60 + (la[2] || 0) / 3600, lng = ln[0] + ln[1] / 60 + (ln[2] || 0) / 3600;
          if (lar === "S") lat = -lat;
          if (lnr === "W") lng = -lng;
          if (isFinite(lat) && isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat !== 0 || lng !== 0)) { out.lat = lat; out.lng = lng; }
        }
      }
      return out;
    } catch (e) { return null; }
  }
  // Does this picture still carry a place? Looks for an EXIF GPS block, an XMP packet that names a GPS or location field,
  // or a PNG eXIf chunk. Used to decide whether a kept original needs its location taken out.
  function hasPlace(buf) {
    var x = readExif(buf);
    if (x && x.gps) return true;
    var b = new Uint8Array(buf), s = "", CH = 0x8000;
    for (var i = 0; i < b.length; i += CH) s += String.fromCharCode.apply(null, b.subarray(i, i + CH));
    if (/GPS(Latitude|Longitude|Position)|exif:GPS/i.test(s)) return true;
    if (b[0] === 0x89 && b[1] === 0x50 && s.indexOf("eXIf") >= 0) return true;
    return false;
  }
  function ascii(b, at, text) { for (var i = 0; i < text.length; i++) if (b[at + i] !== text.charCodeAt(i)) return false; return true; }
  // Take the location out of a kept original, without touching the picture itself:
  //   JPEG: the EXIF GPS block is overwritten with zeros and its pointer cleared; any XMP packet is removed.
  //   PNG: eXIf, tEXt, zTXt and iTXt chunks are removed.
  //   anything else (WebP, HEIC): returns null, and the caller keeps the space-saver copy instead.
  // Returns { buf, type } or null.
  function stripPlace(buf, type) {
    try {
      var b = new Uint8Array(buf.slice(0)), dv = new DataView(b.buffer);
      if (b[0] === 0xFF && b[1] === 0xD8) {
        var at = 2, parts = [b.subarray(0, 2)];
        while (at + 4 <= b.length) {
          if (b[at] !== 0xFF) return null;
          var mk = b[at + 1];
          if (mk === 0xDA) { parts.push(b.subarray(at)); at = b.length; break; }
          var len = dv.getUint16(at + 2), end = at + 2 + len;
          if (end > b.length) return null;
          var xmp = mk === 0xE1 && ascii(b, at + 4, "http://ns.adobe.com/xap/1.0/");
          if (mk === 0xE1 && ascii(b, at + 4, "Exif\0\0")) stripGpsBlock(b, dv, at + 10);
          if (!xmp && !(mk === 0xED && ascii(b, at + 4, "Photoshop 3.0"))) parts.push(b.subarray(at, end));   // XMP and IPTC can carry a place too
          at = end;
        }
        if (at < b.length) parts.push(b.subarray(at));
        var n = parts.reduce(function (t, p) { return t + p.length; }, 0), out = new Uint8Array(n), o = 0;
        parts.forEach(function (p) { out.set(p, o); o += p.length; });
        return hasPlace(out.buffer) ? null : { buf: out.buffer, type: "image/jpeg" };
      }
      if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47) {
        var p2 = 8, keep = [b.subarray(0, 8)];
        while (p2 + 12 <= b.length) {
          var cl = dv.getUint32(p2), name = String.fromCharCode(b[p2 + 4], b[p2 + 5], b[p2 + 6], b[p2 + 7]), ce = p2 + 12 + cl;
          if (ce > b.length) return null;
          if (["eXIf", "tEXt", "zTXt", "iTXt"].indexOf(name) < 0) keep.push(b.subarray(p2, ce));
          p2 = ce;
          if (name === "IEND") break;
        }
        var n2 = keep.reduce(function (t, p) { return t + p.length; }, 0), o2 = new Uint8Array(n2), q = 0;
        keep.forEach(function (p) { o2.set(p, q); q += p.length; });
        return hasPlace(o2.buffer) ? null : { buf: o2.buffer, type: "image/png" };
      }
      return null;
    } catch (e) { return null; }
  }
  function stripGpsBlock(b, dv, tiff) {
    var le = b[tiff] === 0x49;
    var u16 = function (o) { return dv.getUint16(tiff + o, le); }, u32 = function (o) { return dv.getUint32(tiff + o, le); };
    var off = u32(4);
    if (tiff + off + 2 > b.length) return;
    var n = u16(off);
    for (var i = 0; i < n; i++) {
      var e = off + 2 + i * 12;
      if (u16(e) !== 0x8825) continue;
      var g = u32(e + 8);
      if (g > 0 && tiff + g + 2 <= b.length) {
        var gn = u16(g), gend = Math.min(b.length, tiff + g + 2 + gn * 12 + 4);
        // zero the GPS values its entries point to, then the block itself
        for (var k = 0; k < gn; k++) {
          var ge = g + 2 + k * 12, type = u16(ge + 2), cnt = u32(ge + 4);
          var size = ({ 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 })[type] * cnt || 0;
          if (size > 4) { var vo = u32(ge + 8); for (var z = 0; z < size && tiff + vo + z < b.length; z++) b[tiff + vo + z] = 0; }
        }
        for (var y = tiff + g; y < gend; y++) b[y] = 0;
      }
      dv.setUint32(tiff + e + 8, 0, le);
    }
  }

  /* ---------- making a photo small and clean ---------- */
  function randomTail() {
    try { var a = new Uint32Array(2); window.crypto.getRandomValues(a); return a[0].toString(36) + a[1].toString(36); }
    catch (e) { return Math.floor(Math.random() * 4294967296).toString(36); }
  }
  function newId(taken) {
    var id;
    do { id = "photo-" + Date.now() + "-" + randomTail(); } while (taken && taken.has(id));
    return id;
  }
  // length + two 32-bit hashes of the bytes: the same photo gives the same sum on every device
  function sumOf(buf) {
    var b = new Uint8Array(buf), h1 = 0x811c9dc5, h2 = 0x01000193 ^ b.length, i;
    for (i = 0; i < b.length; i++) { h1 = Math.imul(h1 ^ b[i], 16777619); h2 = Math.imul(h2 ^ b[i], 2246822507) ^ (h2 >>> 13); }
    return b.length.toString(36) + "-" + (h1 >>> 0).toString(36) + "-" + (h2 >>> 0).toString(36);
  }
  function looksLikeImage(file) {
    return !!file && (/^image\//.test(file.type || "") || /\.(jpe?g|png|webp|gif|heic|heif|avif|bmp)$/i.test(file.name || ""));
  }
  // the page's rules allow data: pictures, not blob: ones, so a fallback decode goes through a data URL
  function viaImg(blob) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () {
        var img = new Image();
        img.onload = function () { resolve({ src: img, w: img.naturalWidth, h: img.naturalHeight, close: function () {} }); };
        img.onerror = function () { reject(fail("unreadable")); };
        img.src = String(fr.result);
      };
      fr.onerror = function () { reject(fail("unreadable")); };
      fr.readAsDataURL(blob);
    });
  }
  function decode(blob) {
    if (typeof createImageBitmap === "function") {
      return createImageBitmap(blob, { imageOrientation: "from-image" }).then(function (bm) {
        return { src: bm, w: bm.width, h: bm.height, close: function () { if (bm.close) bm.close(); } };
      }, function () { return viaImg(blob); });
    }
    return viaImg(blob);
  }
  function draw(pic, edge) {
    var s = Math.min(1, edge / Math.max(pic.w, pic.h)), w = Math.max(1, Math.round(pic.w * s)), h = Math.max(1, Math.round(pic.h * s));
    var c = document.createElement("canvas"); c.width = w; c.height = h;
    var g = c.getContext("2d");
    g.fillStyle = "#ffffff"; g.fillRect(0, 0, w, h);   // a see-through PNG gets a white back, not black
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
    g.drawImage(pic.src, 0, 0, w, h);
    return c;
  }
  function jpeg(canvas, q) {
    return new Promise(function (resolve, reject) {
      canvas.toBlob(function (b) {
        if (!b || b.type !== "image/jpeg") { reject(fail("failed")); return; }
        b.arrayBuffer().then(resolve, function () { reject(fail("failed")); });
      }, "image/jpeg", q);
    });
  }
  var ORIG_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "image/heif": "heif", "image/gif": "gif", "image/avif": "avif", "image/bmp": "bmp" };
  function origTypeOf(file) {
    var t = String(file.type || "").toLowerCase();
    if (ORIG_TYPES[t]) return t;
    var n = String(file.name || "").toLowerCase();
    if (/\.jpe?g$/.test(n)) return "image/jpeg";
    if (/\.png$/.test(n)) return "image/png";
    if (/\.webp$/.test(n)) return "image/webp";
    if (/\.hei[cf]$/.test(n)) return "image/heic";
    return "";
  }
  // a picked file -> a record ready to save (nothing is saved here)
  // opts (Slice 4): { keepOriginal: true } also keeps the picked file as it came, in rec.orig; { stripLocation: true } takes
  // the location out of that kept original (or, when that can't be done safely, keeps no original). The 1600 px copy and the
  // thumbnail are always made again, so they never carry camera details. rec.exif holds the photo's date and place for
  // suggestions only; it is never saved with the record.
  function prepare(file, taken, opts) {
    opts = opts || {};
    if (!looksLikeImage(file)) return Promise.reject(fail("notimage"));
    if (file.size > MAX_INPUT_BYTES) return Promise.reject(fail("toobig"));
    var rawP = file.arrayBuffer().catch(function () { return null; });
    return Promise.all([decode(file), rawP]).then(function (both) {
      var pic = both[0], raw = both[1];
      if (!pic.w || !pic.h) { pic.close(); throw fail("unreadable"); }
      var full = draw(pic, MAX_EDGE), th = draw(pic, THUMB_EDGE);
      pic.close();
      return Promise.all([jpeg(full, QUALITY), jpeg(th, THUMB_QUALITY)]).then(function (bufs) {
        var rec = { id: newId(taken), type: "image/jpeg", w: full.width, h: full.height, tw: th.width, th: th.height,
          bytes: bufs[0].byteLength, sum: sumOf(bufs[0]), added: new Date().toISOString(), full: bufs[0], thumb: bufs[1] };
        var ex = raw ? readExif(raw) : null;
        if (ex) Object.defineProperty(rec, "exif", { value: ex, enumerable: false });
        if (!opts.keepOriginal || !raw) return rec;
        var ot = origTypeOf(file);
        if (!ot) return rec;
        var orig = raw, stripped = false;
        if (opts.stripLocation && hasPlace(raw)) {
          var st = stripPlace(raw, ot);
          if (!st) { Object.defineProperty(rec, "origSkipped", { value: "strip", enumerable: false }); return rec; }   // can't take the place out safely: keep the clean copy only
          orig = st.buf; ot = st.type; stripped = true;
        } else if (opts.stripLocation) stripped = true;
        rec.orig = orig; rec.origType = ot; rec.origBytes = orig.byteLength; rec.origSum = sumOf(orig); rec.origStripped = stripped;
        return rec;
      });
    }, function (e) { throw fail(e && e.reason ? e.reason : "unreadable"); });
  }

  /* ---------- photos in a backup file ---------- */
  function toB64(buf) {
    var b = new Uint8Array(buf), s = "", CH = 0x8000;
    for (var i = 0; i < b.length; i += CH) s += String.fromCharCode.apply(null, b.subarray(i, i + CH));
    return btoa(s);
  }
  function fromB64(str) {
    var s = atob(str), b = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
    return b.buffer;
  }
  // attach a kept original from a backup, only when its bytes match its sum (a bad original is dropped, the photo stays)
  function withOriginal(rec, data, type, sum, stripped, b64) {
    if (!data || typeof sum !== "string") return rec;
    var buf;
    try { buf = b64 ? (typeof data === "string" ? fromB64(data) : null) : data; } catch (e) { return rec; }
    if (!buf || !buf.byteLength || sumOf(buf) !== sum) return rec;
    rec.orig = buf; rec.origType = typeof type === "string" ? type.slice(0, 40) : ""; rec.origBytes = buf.byteLength; rec.origSum = sum; rec.origStripped = stripped === true;
    return rec;
  }
  // a record -> what goes in the file under "photos": { id: { type, w, h, tw, th, bytes, sum, added, data, thumb } }
  function encode(r) {
    var o = { type: r.type, w: r.w, h: r.h, tw: r.tw, th: r.th, bytes: r.bytes, sum: r.sum, added: r.added, data: toB64(r.full), thumb: toB64(r.thumb) };
    if (r.orig && r.orig.byteLength && r.origSum) { o.orig = toB64(r.orig); o.origType = r.origType || ""; o.origSum = r.origSum; o.origStripped = !!r.origStripped; }
    return o;
  }
  // a photo from a file -> a record, or null when it isn't a whole, readable photo (its bytes must match its sum)
  function decodeFromFile(id, o) {
    if (!o || typeof o !== "object" || typeof id !== "string" || !/^[\w-]{1,100}$/.test(id)) return null;
    if (o.type !== "image/jpeg" && o.type !== "image/png" && o.type !== "image/webp") return null;
    if (typeof o.data !== "string" || typeof o.sum !== "string") return null;
    var full, thumb;
    try { full = fromB64(o.data); } catch (e) { return null; }
    if (sumOf(full) !== o.sum) return null;
    try { thumb = typeof o.thumb === "string" ? fromB64(o.thumb) : full; } catch (e) { thumb = full; }
    var n = function (v) { return typeof v === "number" && isFinite(v) && v > 0 ? Math.round(v) : 0; };
    var rec = { id: id, type: o.type, w: n(o.w), h: n(o.h), tw: n(o.tw) || n(o.w), th: n(o.th) || n(o.h), bytes: full.byteLength, sum: o.sum,
      added: typeof o.added === "string" ? o.added.slice(0, 40) : new Date().toISOString(), full: full, thumb: thumb };
    withOriginal(rec, o.orig, o.origType, o.origSum, o.origStripped, true);
    return rec;
  }
  // just the sum of a photo in a file, checked against its bytes ("" when the bytes don't match)
  function fileSum(o) {
    if (!o || typeof o.data !== "string" || typeof o.sum !== "string") return "";
    try { return sumOf(fromB64(o.data)) === o.sum ? o.sum : ""; } catch (e) { return ""; }
  }

  window.NightBiteLogPhotos = {
    DB: DB, STORE: STORE, MAX_EDGE: MAX_EDGE, THUMB_EDGE: THUMB_EDGE, MAX_INPUT_BYTES: MAX_INPUT_BYTES,
    dataUrl: function (buf, type) { return "data:" + (type || "image/jpeg") + ";base64," + toB64(buf); },
    supported: supported, usage: usage, open: open, put: put, get: get, info: info, remove: remove, allIds: allIds,
    prepare: prepare, newId: newId, readExif: readExif, hasPlace: hasPlace, stripPlace: stripPlace, withOriginal: withOriginal, ORIG_TYPES: ORIG_TYPES, sumOf: sumOf, encode: encode, decodeFromFile: decodeFromFile, fileSum: fileSum,
    validId: function (id) { return typeof id === "string" && /^[\w-]{1,100}$/.test(id); }
  };
})();
