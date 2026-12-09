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
  function allIds() {
    return open(false).then(function (db) {
      if (!db) return [];
      var tx = db.transaction(STORE, "readonly"), q = tx.objectStore(STORE).getAllKeys(), keys = [];
      q.onsuccess = function () { keys = q.result || []; };
      return done(tx).then(function () { return keys.map(String); });
    });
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
  // a picked file -> a record ready to save (nothing is saved here)
  function prepare(file, taken) {
    if (!looksLikeImage(file)) return Promise.reject(fail("notimage"));
    if (file.size > MAX_INPUT_BYTES) return Promise.reject(fail("toobig"));
    return decode(file).then(function (pic) {
      if (!pic.w || !pic.h) { pic.close(); throw fail("unreadable"); }
      var full = draw(pic, MAX_EDGE), th = draw(pic, THUMB_EDGE);
      pic.close();
      return Promise.all([jpeg(full, QUALITY), jpeg(th, THUMB_QUALITY)]).then(function (bufs) {
        return { id: newId(taken), type: "image/jpeg", w: full.width, h: full.height, tw: th.width, th: th.height,
          bytes: bufs[0].byteLength, sum: sumOf(bufs[0]), added: new Date().toISOString(), full: bufs[0], thumb: bufs[1] };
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
  // a record -> what goes in the file under "photos": { id: { type, w, h, tw, th, bytes, sum, added, data, thumb } }
  function encode(r) {
    return { type: r.type, w: r.w, h: r.h, tw: r.tw, th: r.th, bytes: r.bytes, sum: r.sum, added: r.added, data: toB64(r.full), thumb: toB64(r.thumb) };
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
    return { id: id, type: o.type, w: n(o.w), h: n(o.h), tw: n(o.tw) || n(o.w), th: n(o.th) || n(o.h), bytes: full.byteLength, sum: o.sum,
      added: typeof o.added === "string" ? o.added.slice(0, 40) : new Date().toISOString(), full: full, thumb: thumb };
  }
  // just the sum of a photo in a file, checked against its bytes ("" when the bytes don't match)
  function fileSum(o) {
    if (!o || typeof o.data !== "string" || typeof o.sum !== "string") return "";
    try { return sumOf(fromB64(o.data)) === o.sum ? o.sum : ""; } catch (e) { return ""; }
  }

  window.NightBiteLogPhotos = {
    DB: DB, STORE: STORE, MAX_EDGE: MAX_EDGE, THUMB_EDGE: THUMB_EDGE, MAX_INPUT_BYTES: MAX_INPUT_BYTES,
    dataUrl: function (buf, type) { return "data:" + (type || "image/jpeg") + ";base64," + toB64(buf); },
    supported: supported, open: open, put: put, get: get, info: info, remove: remove, allIds: allIds,
    prepare: prepare, newId: newId, sumOf: sumOf, encode: encode, decodeFromFile: decodeFromFile, fileSum: fileSum,
    validId: function (id) { return typeof id === "string" && /^[\w-]{1,100}$/.test(id); }
  };
})();
