/**
 * The Night Bite: your trips on the Log page (localStorage nightbite-log-v1, this device only).
 * Guarded storage: saved text that can't be read is never treated as "no trips" and never written over. The page
 * keeps it, offers it as a download, and freezes saving until you choose "Start a new log" (the old text is copied to
 * a nightbite-log-unreadable-* key first and read back). Nothing is written when the page loads. Every write is checked
 * and says so when it fails.
 * Example (sample) trips are never stored or shown here. Backup: "Save a backup" downloads
 * night-bite-log-YYYY-MM-DD-HHMMSS.json; "Open a backup" reads one with FileReader, shows what it would do, and only
 * on "Add" saves the new trips (never replaces; "Undo this import" takes them back). A trip is skipped only when a trip
 * here has the same id and the same content; look-alikes are kept, ids are kept, unknown waters and extra fields are
 * kept. No network. window.NightBiteLogIO is used by tools/check-log-io.cjs.
 * Trash: Remove, Clear and "Undo this import" copy the trips to nightbite-log-trash-v1 first, read that back, and only
 * then take them out of the list. If the trash can't be written nothing is removed. The trash stays until the user empties
 * it. Restore writes the list first and clears the trash second. nightbite-log-v1 stays a plain list of trips.
 * Several tabs: every write checks, right before it writes, that the saved text is still the text it was worked out from
 * (compare and swap), and that the store-moved marker nightbite-log-store-moved is not set. A storage event from another
 * tab redraws the page and closes any open question, dry run or undo. What is left of the race is written in tools/README.md.
 */
(function () {
  var STORAGE_KEY = "nightbite-log-v1";
  var TRASH_KEY = "nightbite-log-trash-v1";
  var MOVED_KEY = "nightbite-log-store-moved";   // set by the later move to IndexedDB: old code must stop writing the old store
  var COPY_PREFIX = "nightbite-log-unreadable-";
  var TRASH_COPY_PREFIX = "nightbite-log-trash-unreadable-";
  // lakes (js/lakes.js): every entry carries a lake; entries saved before lakes existed are Hoover trips
  var LK = window.NightBiteLake, LAKES = window.NightBiteLakes;
  var LAKE = LK ? LK.id : "hoover";
  // photos (js/log-photos.js): kept in IndexedDB on this device; a trip lists its photo ids in "photos"
  var PH = window.NightBiteLogPhotos || null, MAX_PHOTOS = 6;
  function photoIdsOf(e) {
    if (!e || !Array.isArray(e.photos)) return [];
    return e.photos.filter(function (id) { return typeof id === "string" && /^[\w-]{1,100}$/.test(id); });
  }
  // every photo id the given lists of trips name, once each, in order
  function photoIdsIn(lists) {
    var out = [], seen = new Set();
    lists.forEach(function (l) { (l || []).forEach(function (e) { photoIdsOf(e).forEach(function (id) { if (!seen.has(id)) { seen.add(id); out.push(id); } }); }); });
    return out;
  }
  // a water this page doesn't list shows under its own name, never as Hoover
  function lakeShort(id) {
    var l = LAKES && LAKES.all && Object.prototype.hasOwnProperty.call(LAKES.all, id) ? LAKES.all[id] : null;
    return (l && l.short) || (id ? String(id) : "Hoover");
  }
  // old Hoover ramp spellings show as the official names (the saved text is left as it was)
  function spotName(e) { return (LAKES && LAKES.spotName) ? LAKES.spotName(e.lake || "hoover", e.location) : e.location; }
  function showAll() { return window.NightBiteLogFilter === "all"; }

  // Read the saved text and say what state it is in. Never returns an empty list for text it couldn't read.
  //   empty: nothing saved yet · ok: a list of trips · unreadable: text is there but isn't a list of trips ·
  //   blocked: the browser won't let this page read its storage
  function readList(key) {
    var raw;
    try { raw = localStorage.getItem(key); } catch (e) { return { status: "blocked", entries: [], raw: null }; }
    return parseList(raw);
  }
  function parseList(raw) {
    if (raw === null || raw === undefined) return { status: "empty", entries: [], raw: null };
    var parsed, bad = { status: "unreadable", entries: [], raw: raw };
    try { parsed = JSON.parse(raw); } catch (e) { return bad; }
    if (!Array.isArray(parsed)) return bad;
    for (var i = 0; i < parsed.length; i++) {
      if (!parsed[i] || typeof parsed[i] !== "object" || Array.isArray(parsed[i])) return bad;
    }
    return { status: "ok", entries: parsed, raw: raw };
  }
  function tidy(st) {
    if (st.status !== "ok") return st;
    // SAMPLE demos are never shown or kept; entries saved before lakes existed are Hoover trips (in memory only)
    st.entries = st.entries.filter(function (e) { return !e.sample; }).map(function (e) {
      if (!e.lake) e.lake = "hoover";
      return e;
    });
    giveUniqueIds(st.entries);
    return st;
  }

  /* ---------- where the trips are kept (Slice 2) ----------
   * IndexedDB database nightbite-log, one store "kv": trips (the list), trash (the list), history ({ trip id: [older
   * versions] }) and meta ({ migrated }). Each list is kept as its JSON text, the same text localStorage held, so every
   * check that compares "the text it was worked out from" works as before.
   * On the first load after this change, the trips and trash in localStorage are copied in, in one transaction, with the
   * migrated mark. nightbite-log-v1 and nightbite-log-trash-v1 are never written or deleted after that: they stay as the
   * copy from before the move. The mark stops a later load from copying them again (a deleted trip stays deleted).
   * If IndexedDB can't be opened or read, the page uses localStorage as before and says so.
   * Reads stay synchronous: the lists are read into memory (mem) before the page draws, and again after another tab writes.
   * Writes are one IndexedDB transaction that checks the text first (compare and swap) and are queued one after another.
   * Every function that writes returns a promise for its old result. */
  var IDB_NAME = "nightbite-log", IDB_STORE = "kv", PING_KEY = "nightbite-log-idb-rev";
  var HIST_LS_KEY = "nightbite-log-history-v1";   // version history when the page has to use localStorage
  var mem = { mode: "ls", trips: null, trash: null, history: {}, rev: 0, stale: false };
  var storeError = false;   // a write failed in this visit: the status chip turns red
  var idbP = null;
  function idbOpen() {
    if (idbP) return idbP;
    var p = new Promise(function (resolve, reject) {
      var ok = false; try { ok = !!window.indexedDB; } catch (e) { ok = false; }
      if (!ok) { reject(new Error("blocked")); return; }
      var req;
      try { req = indexedDB.open(IDB_NAME, 1); } catch (e) { reject(e); return; }
      req.onupgradeneeded = function () { var db = req.result; if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE); };
      req.onsuccess = function () {
        var db = req.result;
        db.onversionchange = function () { db.close(); idbP = null; };
        db.onclose = function () { idbP = null; };   // iOS can close it in the background: the next call opens a new one
        resolve(db);
      };
      req.onerror = function () { reject(req.error || new Error("failed")); };
      req.onblocked = function () { /* another tab holds an older version; it closes on versionchange */ };
    });
    idbP = p;
    p.then(null, function () { idbP = null; });
    return p;
  }
  // Run fn(store, setOut) inside one transaction. fn issues its requests straight away (Safari ends a transaction that is
  // left waiting on anything else). Resolves with what setOut was given, after the transaction completes.
  function idbRun(mode, fn, retried) {
    return idbOpen().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx;
        try { tx = db.transaction(IDB_STORE, mode); }
        catch (e) {
          if (!retried && e && e.name === "InvalidStateError") { idbP = null; idbRun(mode, fn, true).then(resolve, reject); return; }
          reject(e); return;
        }
        var out, err = null;
        tx.oncomplete = function () { resolve(out); };
        tx.onabort = function () { reject(err || tx.error || new Error("abort")); };
        try { fn(tx.objectStore(IDB_STORE), function (v) { out = v; }); }
        catch (e) { err = e; try { tx.abort(); } catch (e2) { /* already ending */ } }
      });
    });
  }
  function idbAll() {
    return idbRun("readonly", function (st, set) {
      var q = st.getAll(), k = st.getAllKeys();
      var build = function () { if (q.readyState !== "done" || k.readyState !== "done") return; var o = {}; (k.result || []).forEach(function (key, i) { o[key] = q.result[i]; }); set(o); };
      q.onsuccess = build; k.onsuccess = build;
    });
  }
  function lsRaw(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
  // Copy the localStorage lists in, once. Resolves with all records.
  function idbMigrate() {
    var lt = lsRaw(STORAGE_KEY), lr = lsRaw(TRASH_KEY);
    return idbRun("readwrite", function (st, set) {
      var q = st.get("meta");
      q.onsuccess = function () {
        if (q.result && q.result.migrated) return;
        st.put({ text: lt, from: "nightbite-log-v1" }, "trips");
        st.put({ text: lr, from: "nightbite-log-trash-v1" }, "trash");
        st.put({}, "history");
        st.put({ migrated: new Date().toISOString(), rev: 1 }, "meta");
      };
    }).then(idbAll);
  }
  function fillMem(all) {
    var t = all.trips, r = all.trash;
    mem.trips = t && t.text !== undefined ? t.text : null;
    mem.trash = r && r.text !== undefined ? r.text : null;
    mem.history = all.history && typeof all.history === "object" && !Array.isArray(all.history) ? all.history : {};
    mem.rev = all.meta && all.meta.rev || 0;
    var tk = all["nightbite-log-tackle-v1"];   // Slice 7: the tackle box
    mem.tackle = tk && tk.text !== undefined ? tk.text : null;
  }
  // Open the store and bring memory up to date. Never rejects.
  function storeReady() {
    return idbMigrate().then(function (all) {
      fillMem(all);
      mem.mode = "idb"; mem.stale = false;
      // old copies of js/log.js (an old tab) must stop writing the old localStorage lists
      try { if (localStorage.getItem(MOVED_KEY) === null) localStorage.setItem(MOVED_KEY, new Date().toISOString()); } catch (e) { /* the old lists stay as they are */ }
    }, function () {
      mem.mode = "ls";
      // moved before, but IndexedDB can't be opened now: the old localStorage copy may be out of date
      mem.stale = lsRaw(MOVED_KEY) !== null;
    });
  }
  function refreshMem() {
    if (mem.mode !== "idb") return Promise.resolve();
    return idbAll().then(fillMem, function () { storeError = true; });
  }

  function readState() {
    if (mem.mode !== "idb") return tidy(readList(STORAGE_KEY));
    return tidy(parseList(mem.trips));
  }
  // Every trip needs an id of its own, because Remove, Clear, Restore and Undo find trips by id. A trip with no usable id
  // (missing, empty, a number is turned into text, an odd shape), or an id another trip already has, gets one in memory (user-legacy-<hash of its content>, then -2, -3 if two trips are
  // word for word the same). Nothing is written here; the id is saved the next time the user's own action saves the list,
  // and an older js/log.js reads it fine. Without this, Remove on one id-less trip would take every id-less trip.
  function giveUniqueIds(list) {
    var taken = new Set(), loose = [];
    list.forEach(function (e) {
      if (typeof e.id === "number" && isFinite(e.id)) e.id = String(e.id);   // 101 and "101" are one id to Remove and Undo
      // the same shape of id that Open a backup and Test my backup accept, so a saved trip and its copy in a file match
      if (typeof e.id === "string" && /^[\w-]{1,100}$/.test(e.id) && !taken.has(e.id)) taken.add(e.id); else loose.push(e);
    });
    loose.forEach(function (e) {
      var base = "user-legacy-" + hash(contentKey(e)), id = base, n = 2;
      while (taken.has(id)) id = base + "-" + n++;
      taken.add(id); e.id = id;
    });
  }
  function readTrash() { return mem.mode === "idb" ? parseList(mem.trash) : readList(TRASH_KEY); }
  function loadEntries() { return readState().entries; }

  // Is the store-moved marker set? If it can't be read, say so ("blocked") and don't write.
  // In IndexedDB mode this page is the new place, so the marker doesn't stop it. In localStorage mode after a move, the
  // old copy may be out of date, so nothing is written over it.
  function movedState() {
    if (mem.mode === "idb") return "";
    try { var v = localStorage.getItem(MOVED_KEY); return v !== null && v !== "" ? "moved" : ""; }
    catch (e) { return "blocked"; }
  }
  function rawOf(key) {
    if (mem.mode === "idb" && (key === STORAGE_KEY || key === TRASH_KEY)) return { ok: true, raw: key === STORAGE_KEY ? mem.trips : mem.trash };
    try { return { ok: true, raw: localStorage.getItem(key) }; } catch (e) { return { ok: false }; }
  }

  // Writes go one after another, so two quick taps can't both pass the compare and swap on the same old text.
  var wq = Promise.resolve();
  function queued(fn) {
    var p = wq.then(fn, fn);
    wq = p.then(function () {}, function () {});
    return p;
  }
  function recName(key) { return key === STORAGE_KEY ? "trips" : "trash"; }
  function ping() {
    mem.rev++;
    try { localStorage.setItem(PING_KEY, String(Date.now()) + "-" + mem.rev); } catch (e) { /* other tabs refresh on their next load */ }
    try { document.dispatchEvent(new CustomEvent("nb-log-saved")); } catch (e) { /* folder auto-backup listens for this */ }
  }
  // Write one list in IndexedDB if the stored text is still prevRaw. Resolves "" or a reason.
  function idbWrite(key, text, prevRaw, hist) {
    var name = recName(key), why = "";
    return idbRun("readwrite", function (st, set) {
      var q = st.get(name);
      q.onsuccess = function () {
        var cur = q.result && q.result.text !== undefined ? q.result.text : null;
        if (prevRaw !== undefined && cur !== prevRaw) { why = "changed"; return; }
        st.put({ text: text }, name);
        if (hist) st.put(hist, "history");
        var m = st.get("meta");
        m.onsuccess = function () { var v = m.result || { migrated: new Date().toISOString() }; v.rev = (v.rev || 0) + 1; st.put(v, "meta"); };
      };
    }).then(function () {
      if (why) return refreshMem().then(function () { return why; });
      if (key === STORAGE_KEY) mem.trips = text; else mem.trash = text;
      if (hist) mem.history = hist;
      ping();
      return "";
    }, function () { storeError = true; return "failed"; });
  }

  // Write a list, read it back, and put the old text back if anything went wrong. Resolves "" when it stuck, or a reason:
  // "moved" (the store moved), "blocked", "changed" (the saved text isn't prevRaw any more: another tab wrote), "failed".
  // prevRaw is the text the new list was worked out from. The check and the write are two steps, so there is still a tiny
  // window in which another tab can write between them (see tools/README.md).
  function writeListLS(key, list, prevRaw) {
    var mv = movedState();
    if (mv) return mv;
    var text;
    try { text = JSON.stringify(list); } catch (e) { return "failed"; }
    var now = rawOf(key);
    if (!now.ok) return "blocked";
    if (now.raw !== prevRaw) return "changed";
    try {
      localStorage.setItem(key, text);
      if (localStorage.getItem(key) !== text) throw new Error("readback");
    } catch (e) {
      // put the old text back, but only if what is there is still what we wrote (never write over another tab's newer text)
      if (prevRaw !== null && rawOf(key).raw === text) { try { localStorage.setItem(key, prevRaw); } catch (e2) { /* nothing more to do */ } }
      storeError = true;
      return "failed";
    }
    return "";
  }
  function writeList(key, list, prevRaw, hist) {
    if (mem.mode !== "idb") return Promise.resolve(writeListLS(key, list, prevRaw));
    var text;
    try { text = JSON.stringify(list); } catch (e) { return Promise.resolve("failed"); }
    return queued(function () {
      // another tab may have written since this page last read: read again before comparing
      return refreshMem().then(function () {
        var cur = key === STORAGE_KEY ? mem.trips : mem.trash;
        if (prevRaw !== undefined && cur !== prevRaw) return "changed";
        return idbWrite(key, text, cur, hist);
      });
    });
  }
  // The only place that writes the trips. Resolves { ok: true } or { ok: false, reason: "unreadable" | "blocked" | "failed" |
  // "moved" | "changed" }. expectRaw is the text the entries were worked out from; if the saved text is not that any more,
  // nothing is written. It re-reads first, so it never writes over text it couldn't read, and reads back after to be sure it stuck.
  function saveEntries(entries, expectRaw, hist) {
    var pre = mem.mode === "idb" ? refreshMem() : Promise.resolve();
    return pre.then(function () {
      var st = readState();
      if (st.status === "unreadable" || st.status === "blocked") return { ok: false, reason: st.status };
      if (expectRaw !== undefined && st.raw !== expectRaw) return { ok: false, reason: "changed" };
      return writeList(STORAGE_KEY, entries, st.raw, hist).then(function (w) {
        if (!w) saveHistoryLS(hist);
        if (!w) markHintDirty();
        return w ? { ok: false, reason: w } : { ok: true };
      });
    });
  }


  /* ---------- version history (Slice 2) ---------- */
  // { trip id: [ { at, why, trip } ] }, newest first, at most 10 per trip. In IndexedDB it is written in the same
  // transaction as the trip; in localStorage mode it has its own key.
  var HIST_MAX = 10;
  function historyAll() {
    if (mem.mode === "idb") return mem.history || {};
    try { var h = JSON.parse(localStorage.getItem(HIST_LS_KEY) || "{}"); return h && typeof h === "object" && !Array.isArray(h) ? h : {}; }
    catch (e) { return {}; }
  }
  function historyOf(id) {
    var h = historyAll(), l = Object.prototype.hasOwnProperty.call(h, String(id)) ? h[String(id)] : null;
    return Array.isArray(l) ? l.filter(function (v) { return v && v.trip && typeof v.trip === "object"; }) : [];
  }
  function cloneTrip(e) { return JSON.parse(JSON.stringify(e)); }
  // the history with this trip's current state added as its newest older version
  function historyWith(e, why) {
    var h = cloneTrip(historyAll()), id = String(e.id);
    var l = Array.isArray(h[id]) ? h[id] : [];
    l.unshift({ at: new Date().toISOString(), why: why || "edit", trip: cloneTrip(e) });
    h[id] = l.slice(0, HIST_MAX);
    return h;
  }
  function saveHistoryLS(h) {
    if (!h || mem.mode === "idb") return;
    try { localStorage.setItem(HIST_LS_KEY, JSON.stringify(h)); } catch (e) { /* the edit is saved; only its older version isn't kept */ }
  }
  function entriesToShow(entries) {
    return showAll() ? entries : entries.filter(function (e) { return e.lake === LAKE; });
  }

  function byId(id) { return document.getElementById(id); }
  var MOVED_NOTE = "Your trips are kept in a new place now. Reload this page before you change them.";
  // the sentences of a failed save: what didn't happen, then why (one span each, see putText)
  function failText(reason, what) {
    var head = what === "remove" ? "That trip wasn't removed." : what === "clear" ? "Nothing was cleared."
      : what === "photo" ? "That photo wasn't removed." : what === "photoback" ? "That photo wasn't put back."
      : what === "restore" ? "Nothing was brought back." : what === "edit" ? "The changes weren't saved." : what === "empty" ? "The trash wasn't emptied." : "That trip wasn't saved.";
    var tail = reason === "unreadable" ? ["The saved trips can't be read, so nothing can change until that's sorted out. See the note above."]
      : reason === "trash" ? ["The trash can't be read, so nothing was changed. See the note under Trash."]
      : reason === "changed" ? ["The saved trips changed after you started, in another tab or another window, so nothing was changed here. Look at it again, then try again."]
      : reason === "moved" ? [MOVED_NOTE]
      : reason === "both" ? [what === "clear" ? "There may be copies of the trips in the trash, and they may still be in the log." : "A copy of the trip is in the trash, and it may still be in the log."]
      : reason === "blocked" ? ["This browser won't let the Log save anything."]
      : ["This browser said no, maybe because its storage is full."];
    return [head].concat(tail, what === "add" ? ["Your answers are still in the form."] : []);
  }
  // A status line made of several sentences goes in as one <span> per sentence, with a space between, so each sentence is
  // its own text node and js/i18n.js can match it whole. The line reads exactly as the joined English did.
  function putText(el, text) {
    if (typeof text === "string" || !text) { el.textContent = text || ""; return; }
    el.textContent = "";
    text.forEach(function (t, i) {
      if (i) el.appendChild(document.createTextNode(" "));
      var sp = document.createElement("span"); sp.textContent = t; el.appendChild(sp);
    });
  }
  function showSaveStatus(text) {
    var el = byId("log-save-status");
    if (!el) return;
    if (!text) { el.hidden = true; el.textContent = ""; return; }
    putText(el, text); el.hidden = false;
    if (el.scrollIntoView) el.scrollIntoView({ block: "nearest" });
  }

  // the text of the log as a file, for the "Save the unreadable text" button
  function saveTextFile(text, name) {
    var url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    var a = document.createElement("a"); a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
  }
  function copyKeys(prefix) {
    var out = [];
    try { for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (k && k.indexOf(prefix) === 0) out.push(k); } } catch (e) { /* storage unavailable */ }
    return out.sort();
  }
  function mkBtn(label, ghost, fn) {
    var b = document.createElement("button"); b.type = "button"; b.className = "btn" + (ghost ? " btn-ghost" : ""); b.textContent = label;
    b.addEventListener("click", fn); return b;
  }
  // a button that appears where a finger just was can't take the second tap of a double tap
  function settle(btns) {
    var list = btns && btns.length !== undefined ? Array.prototype.slice.call(btns) : [btns];
    list.forEach(function (b) { b.disabled = true; });
    setTimeout(function () { list.forEach(function (b) { b.disabled = false; }); }, 500);
    return btns;
  }
  function mkP(text, cls) { var p = document.createElement("p"); if (cls) p.className = cls; p.textContent = text; return p; }
  // Start a new list: copy the old text to its own key, read it back, and only then reset the list. Never without the copy.
  // The question is an in-page panel, not window.confirm: while a native dialog is open, another tab's change may not be
  // visible to this tab's reads. The panel remembers the text it was asked about, and the answer runs in a later task.
  function askFresh(o) {
    var st = o.read();
    if (st.status !== "unreadable") return;
    askFreshRaw[o.ask] = st.raw;
    askIn(o.ask, o.confirm, [
      [o.label, false, function () { closeAsk(o.ask); startFresh(o, askFreshRaw[o.ask]); askFreshRaw[o.ask] = null; }],
      ["Cancel", true, function () { closeAsk(o.ask); askFreshRaw[o.ask] = null; }]
    ]);
  }
  var askFreshRaw = {};
  function startFresh(o, askedRaw) {
    var st = o.read();
    if (st.status !== "unreadable") return;
    var mv = movedState();
    if (mv) { showSaveStatus(mv === "moved" ? MOVED_NOTE : "This browser won't let the Log save anything, so nothing was changed."); return; }
    if (askedRaw !== undefined && askedRaw !== st.raw) { showSaveStatus("The saved text changed while you were deciding, so nothing was done. Look at it again."); renderList(); return; }
    var key = o.prefix + new Date().toISOString().replace(/[:.]/g, "-");
    try {
      localStorage.setItem(key, st.raw);
      if (localStorage.getItem(key) !== st.raw) throw new Error("readback");
    } catch (e) {
      try { localStorage.removeItem(key); } catch (e2) { /* nothing more to do */ }
      showSaveStatus("The old text couldn't be copied, so nothing was changed. Save it to a file first.");
      return;
    }
    return writeList(o.key, [], st.raw).then(function (w) {   // compare and swap: only if the text is still the one that was copied
    if (w === "changed") { showSaveStatus("The saved text changed while it was being copied, so it wasn't reset. The copy is kept."); renderList(); return; }
    if (w) { showSaveStatus(["The log wasn't reset."].concat(w === "moved" ? [MOVED_NOTE] : ["This browser said no."], ["The copy of the old text is kept."])); return; }
    showSaveStatus(o.done);
    renderList();
    });
  }
  function startNewLog() {
    askFresh({ read: readState, key: STORAGE_KEY, prefix: COPY_PREFIX, ask: "log-ask-new-log", label: "Start a new log", done: "Started a new log. The old text is kept on this phone.",
      confirm: "Start a new log? The old text stays on this phone and you can still save it to a file." });
  }
  function startNewTrash() {
    askFresh({ read: readTrash, key: TRASH_KEY, prefix: TRASH_COPY_PREFIX, ask: "log-ask-new-trash", label: "Start a new trash", done: "Started a new trash. The old text is kept on this phone.",
      confirm: "Start a new trash? The old text stays on this phone and you can still save it to a file." });
  }
  // the note at the top of Your trips: only shown when something is wrong, or an unreadable copy is being kept
  function renderGuard(st) {
    var box = byId("log-guard");
    if (!box) return;
    var copies = copyKeys(COPY_PREFIX);
    box.textContent = "";
    var moved = movedState() === "moved";
    if (st.status !== "unreadable" && st.status !== "blocked" && !copies.length && !moved) { box.hidden = true; return; }
    if (moved) {
      var hm = document.createElement("h3"); hm.textContent = "Your trips are kept in a new place now"; box.appendChild(hm);
      box.appendChild(mkP("Reload this page to see them and to change them. Nothing here can be changed until you do."));
    }
    if (st.status === "unreadable") {
      var h = document.createElement("h3"); h.textContent = "Your saved trips can't be read"; box.appendChild(h);
      box.appendChild(mkP("Something changed the saved text on this phone. Nothing was erased, and nothing will be saved over it. Save the text to a file first, then you can start a new log."));
      var row = document.createElement("div"); row.className = "form-actions";
      row.appendChild(mkBtn("Save the unreadable text", false, function () { saveTextFile(st.raw, "night-bite-log-unreadable-" + today() + ".txt"); }));
      row.appendChild(mkBtn("Start a new log", true, startNewLog));
      box.appendChild(row);
    } else if (st.status === "blocked") {
      var hb = document.createElement("h3"); hb.textContent = "This browser won't save trips"; box.appendChild(hb);
      box.appendChild(mkP("Trips can't be saved here. A private window, or site data turned off in the browser settings, can cause this."));
    }
    if (copies.length && st.status !== "blocked") {
      var last = copies[copies.length - 1];
      box.appendChild(mkP("An unreadable copy from an earlier problem is kept on this phone.", "meta"));
      var row2 = document.createElement("div"); row2.className = "form-actions";
      row2.appendChild(mkBtn("Save the unreadable copy", true, function () {
        var t = null; try { t = localStorage.getItem(last); } catch (e) { /* storage unavailable */ }
        if (t !== null) saveTextFile(t, "night-bite-log-unreadable-" + today() + ".txt");
      }));
      box.appendChild(row2);
    }
    box.hidden = false;
  }


  /* ---------- ids, trash and undo ---------- */
  function randomTail() {
    try { var a = new Uint32Array(1); window.crypto.getRandomValues(a); return a[0].toString(36); }
    catch (e) { return Math.floor(Math.random() * 4294967296).toString(36); }
  }
  // user-<time>-<random>: two trips saved in the same millisecond still get different ids
  function newId(taken) {
    var id;
    do { id = "user-" + Date.now() + "-" + randomTail(); } while (taken && taken.has(id));
    return id;
  }
  function idSet(list) { var set = new Set(); list.forEach(function (e) { set.add(e.id); }); return set; }
  function trashKeyOf(t) { return JSON.stringify([t.id, t.trashedAt]); }
  function stripTrash(t) { var e = {}; Object.keys(t).forEach(function (k) { if (k !== "trashedAt") e[k] = t[k]; }); return e; }
  // Undo our own write to a key, only while the key still holds exactly what we wrote. If another tab wrote since, its text
  // stays. writtenText is the text we wrote; "[]" is what we write when the list was missing before.
  function putBack(key, st, writtenText) {
    if (mem.mode === "idb" && (key === STORAGE_KEY || key === TRASH_KEY)) {
      var name = recName(key), ok = false;
      return queued(function () {
        return idbRun("readwrite", function (s, set) {
          var q = s.get(name);
          q.onsuccess = function () {
            var cur = q.result && q.result.text !== undefined ? q.result.text : null;
            if (cur !== writtenText) return;
            s.put({ text: st.raw }, name); ok = true;
          };
        }).then(function () { return refreshMem(); }, function () { ok = false; }).then(function () { if (ok) ping(); return ok; });
      });
    }
    var now = rawOf(key);
    if (!now.ok || now.raw !== writtenText) return Promise.resolve(false);
    try { if (st.raw !== null) localStorage.setItem(key, st.raw); else localStorage.removeItem(key); return Promise.resolve(true); } catch (e) { return Promise.resolve(false); }
  }
  function textOf(list) { return JSON.stringify(list); }

  // Move trips (by id) to the trash. The trash copy is written and read back first; only then do the trips leave the
  // list. If either write fails the trash goes back as it was and the trips stay. { ok, moved } or { ok: false, reason }.
  // If another tab changes the list between the two writes, the trips are not taken out of the list here and the trash copy
  // stays, so they are in both places (never in neither), and the reason is "changed".
  function moveToTrash(ids) {
    return refreshMem().then(function () { return moveToTrashNow(ids); });
  }
  function moveToTrashNow(ids) {
    var st = readState();
    if (st.status === "unreadable" || st.status === "blocked") return { ok: false, reason: st.status };
    var tr = readTrash();
    if (tr.status === "unreadable") return { ok: false, reason: "trash" };
    if (tr.status === "blocked") return { ok: false, reason: "blocked" };
    var want = new Set(ids.map(String)), moved = [], keep = [], at = new Date().toISOString();
    st.entries.forEach(function (e) {
      if (want.has(String(e.id))) { var t = {}; Object.keys(e).forEach(function (k) { t[k] = e[k]; }); t.trashedAt = at; moved.push(t); } else keep.push(e);
    });
    if (!moved.length) return { ok: true, moved: [] };
    var newTrash = tr.entries.concat(moved);
    return writeList(TRASH_KEY, newTrash, tr.raw).then(function (w) {
    if (w) return { ok: false, reason: w };
    return saveEntries(keep, st.raw).then(function (sv) {
    if (!sv.ok) {
      return putBack(TRASH_KEY, tr, textOf(newTrash)).then(function (undone) {
      if (!undone) return { ok: false, reason: sv.reason, both: true };
      return { ok: false, reason: sv.reason };
      });
    }
    return { ok: true, moved: moved };
    });
    });
  }
  // Bring trips back (keys from trashKeyOf, or null for all). The list is written first, the trash second, so a failure
  // between them leaves a trip in both places and never in neither.
  function restoreFromTrash(keys) {
    return refreshMem().then(function () { return restoreFromTrashNow(keys); });
  }
  function restoreFromTrashNow(keys) {
    var st = readState();
    if (st.status === "unreadable" || st.status === "blocked") return { ok: false, reason: st.status };
    var tr = readTrash();
    if (tr.status === "unreadable") return { ok: false, reason: "trash" };
    if (tr.status === "blocked") return { ok: false, reason: "blocked" };
    var pick = [], rest = [], want = keys ? new Set(keys) : null;
    tr.entries.forEach(function (t) { (!want || want.has(trashKeyOf(t)) ? pick : rest).push(t); });
    if (!pick.length) return { ok: true, restored: 0, gone: true };
    var have = st.entries, keyOf = have.map(contentKey), used = [], taken = idSet(have), back = [], already = 0, picked = new Set();
    pick.forEach(function (t) {
      var e = stripTrash(t), k = contentKey(e), hit = false, pk = String(e.id) + "\u0000" + k;
      if (picked.has(pk)) { already++; return; }   // two trash copies of one trip: bring it back once
      picked.add(pk);
      for (var i = 0; i < have.length && !hit; i++) if (!used[i] && have[i].id === e.id && keyOf[i] === k) { used[i] = true; hit = true; }
      if (hit) { already++; return; }   // it is already in the list, so the trash copy is just a leftover
      if (taken.has(e.id)) { var alt = altId(e.id, k), q = 2, id = alt; while (taken.has(id)) id = alt + "-" + q++; e.id = id; }
      taken.add(e.id); back.push(e);
    });
    return (back.length ? saveEntries(have.concat(back), st.raw) : Promise.resolve({ ok: true })).then(function (sv) {
    if (!sv.ok) return { ok: false, reason: sv.reason };
    return writeList(TRASH_KEY, rest, tr.raw).then(function (w) {
    if (w) return { ok: true, restored: back.length, stuck: pick.length, why: w };
    return { ok: true, restored: back.length, already: already };
    });
    });
  }
  function emptyTrash(expectRaw) {
    return refreshMem().then(function () { return emptyTrashNow(expectRaw); });
  }
  function emptyTrashNow(expectRaw) {
    var tr = readTrash();
    if (tr.status === "unreadable") return { ok: false, reason: "trash" };
    if (tr.status === "blocked") return { ok: false, reason: "blocked" };
    if (!tr.entries.length) return { ok: true, removed: 0 };
    if (expectRaw !== undefined && tr.raw !== expectRaw) return { ok: false, reason: "changed" };   // not what the user was shown
    return writeList(TRASH_KEY, [], tr.raw).then(function (w) {
    if (w) return { ok: false, reason: w };
    return { ok: true, removed: tr.entries.length };
    });
  }

  // After the trash is emptied: delete the photos that no saved text names any more. "Saved text" is the log, the trash and
  // every kept unreadable copy, read as plain text, so a photo named anywhere (even in text that can't be read) stays. A
  // photo saved in the last 10 minutes is never touched (another tab may be about to write the trip that names it). If any
  // saved text can't be read, nothing is deleted.
  var SWEEP_GRACE_MS = 10 * 60 * 1000;
  // the saved texts that can name a photo: the log, the trash and every kept unreadable copy. null if one can't be read.
  function savedTexts() {
    var keys = [STORAGE_KEY, TRASH_KEY].concat(copyKeys(COPY_PREFIX), copyKeys(TRASH_COPY_PREFIX)), texts = [];
    for (var i = 0; i < keys.length; i++) { var r = rawOf(keys[i]); if (!r.ok) return null; texts.push(r.raw || ""); }
    texts.push(keptElsewhere());
    return texts.join("\n");
  }
  // photos named by an older version in a trip's history, or by the localStorage copy kept from before the move, stay too
  function keptElsewhere() {
    var out = [];
    try { out.push(JSON.stringify(historyAll())); } catch (e) { return "\u0000"; }
    if (mem.mode === "idb") { var a = lsRaw(STORAGE_KEY), b = lsRaw(TRASH_KEY); out.push(a || "", b || ""); }
    // photos named by an automatic snapshot stay too; if the snapshots weren't read yet, nothing is deleted
    if (mem.mode === "idb") { if (!snapCache.loaded) return "\u0000"; out.push(JSON.stringify(snapCache.photos)); }
    return out.join("\n");
  }
  // delete these photos only if no saved text names them (and the store hasn't moved). Used to undo a failed step.
  function removeLoosePhotos(ids) {
    if (!PH || !ids.length || movedState()) return Promise.resolve();
    var all = savedTexts();
    if (all === null) return Promise.resolve();
    var loose = ids.filter(function (id) { return all.indexOf(JSON.stringify(id)) < 0; });
    return loose.length ? PH.remove(loose).catch(function () {}) : Promise.resolve();
  }
  function sweepPhotos() {
    if (!PH || movedState()) return Promise.resolve(0);
    var keys = [STORAGE_KEY, TRASH_KEY].concat(copyKeys(COPY_PREFIX), copyKeys(TRASH_COPY_PREFIX)), texts = [];
    for (var i = 0; i < keys.length; i++) { var r = rawOf(keys[i]); if (!r.ok) return Promise.resolve(0); texts.push(r.raw || ""); }
    texts.push(keptElsewhere());
    var all = texts.join("\n");
    return PH.allIds().then(function (ids) {
      var loose = ids.filter(function (id) { return all.indexOf(JSON.stringify(id)) < 0; });
      if (!loose.length) return 0;
      return PH.info(loose).then(function (m) {
        var old = loose.filter(function (id) { var x = m.get(id), t = x ? Date.parse(x.saved) : NaN; return !x || !(t > Date.now() - SWEEP_GRACE_MS); });
        return PH.remove(old).then(function () { return old.length; });
      });
    }).catch(function () { return 0; });
  }

  // the undo toast and the confirm panels live outside #log-list, so a redraw of the list can't remove them
  var toastTimer = null;
  function hideToast() { ["log-toast", "log-viewer-toast"].forEach(function (id) { var t = byId(id); if (t) t.hidden = true; }); clearTimeout(toastTimer); }
  // while the photo viewer (a modal dialog) is open, the toast goes inside it, so Undo can be reached
  function toastInViewer() { var d = byId("log-photo-viewer"); return !!(d && d.open && byId("log-viewer-toast")); }
  function showToast(text, undoFn) {
    var pre = toastInViewer() ? "log-viewer-toast" : "log-toast";
    var t = byId(pre), tx = byId(pre + "-text"), u = byId(pre + "-undo");
    var other = byId(pre === "log-toast" ? "log-viewer-toast" : "log-toast"); if (other) other.hidden = true;
    if (!t || !tx || !u) return;
    tx.textContent = text; u.hidden = !undoFn;
    u.onclick = undoFn ? function () { hideToast(); undoFn(); } : null;
    t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.hidden = true; }, 20000);
  }
  function askIn(id, text, buttons) {
    var box = byId(id);
    if (!box) return;
    box.textContent = "";
    var q = document.createElement("p"); putText(q, text); box.appendChild(q);
    var row = document.createElement("div"); row.className = "form-actions";
    buttons.forEach(function (b) { row.appendChild(mkBtn(b[0], b[1], b[2])); });
    box.appendChild(row); box.hidden = false;
  }
  function closeAsk(id) { var box = byId(id); if (box) { box.hidden = true; box.textContent = ""; } }

  function undoMove(keys) {
    restoreFromTrash(keys).then(function (r) {
    if (r.ok && r.restored) noteChanged();
    renderList();
    if (!r.ok) { showSaveStatus(failText(r.reason, "restore")); return; }
    showSaveStatus("");
    showToast(r.stuck ? (r.why === "changed" ? "Brought them back, but the trash changed in another tab, so it wasn't cleared. They're safe in both places."
      : "Brought them back, but couldn't clear the trash. They're safe in both places.")
      : r.gone ? "Those trips aren't in the trash any more."
      : r.restored ? "Brought back " + plural(r.restored, "trip") + "." : "Those trips were already back.");
    });
  }
  function removedToast(res, text) {
    var keys = res.moved.map(trashKeyOf);
    showToast(text, function () { undoMove(keys); });
  }

  var askTrashRaw = null;   // the trash text the "Empty the trash?" question was asked about
  function renderTrash() {
    var box = byId("log-trash");
    if (!box) return;
    var tr = readTrash(), sum = byId("log-trash-sum"), list = byId("log-trash-list"), acts = byId("log-trash-actions"), note = byId("log-trash-note");
    list.textContent = ""; acts.textContent = ""; note.hidden = true; note.textContent = "";
    if (askTrashRaw !== null && askTrashRaw !== tr.raw) { closeAsk("log-ask-trash"); askTrashRaw = null; }   // the question is out of date
    var copies = copyKeys(TRASH_COPY_PREFIX);
    function copyBtn() {
      var last = copies[copies.length - 1];
      acts.appendChild(mkBtn("Save the unreadable trash copy", true, function () {
        var t = null; try { t = localStorage.getItem(last); } catch (e) { /* storage unavailable */ }
        if (t !== null) saveTextFile(t, "night-bite-trash-unreadable-" + today() + ".txt");
      }));
    }
    if (tr.status === "blocked" || ((tr.status === "empty" || (tr.status === "ok" && !tr.entries.length)) && !copies.length)) { box.hidden = true; closeAsk("log-ask-trash"); return; }
    box.hidden = false;
    if (tr.status !== "unreadable" && !tr.entries.length) {   // empty, but an unreadable copy from an earlier problem is still kept
      sum.textContent = "Trash (0)";
      note.textContent = "An unreadable copy of an old trash is kept on this phone.";
      note.hidden = false; copyBtn(); closeAsk("log-ask-trash");
      return;
    }
    if (tr.status === "unreadable") {
      sum.textContent = "Trash (can't be read)";
      note.textContent = "Something changed the text saved for the trash. Nothing was erased, and nothing will be saved over it. Save the text to a file first, then you can start a new trash. Until then no trip can be removed.";
      note.hidden = false;
      acts.appendChild(mkBtn("Save the unreadable text", false, function () { saveTextFile(tr.raw, "night-bite-trash-unreadable-" + today() + ".txt"); }));
      acts.appendChild(mkBtn("Start a new trash", true, startNewTrash));
      if (copies.length) copyBtn();
      return;
    }
    sum.textContent = "Trash (" + tr.entries.length + ")";
    tr.entries.slice().sort(function (a, b) { return String(b.trashedAt || "").localeCompare(String(a.trashedAt || "")); }).forEach(function (t) {
      var card = document.createElement("article"); card.className = "paper-card";
      var h = document.createElement("h3"); h.textContent = t.species || "Unknown"; card.appendChild(h);
      var meta = mkP("", "meta");
      meta.appendChild(document.createTextNode(dateLabel(t.date) + " · " + lakeShort(t.lake) + " · "));
      var spot = spotName(t);
      if (spot) meta.appendChild(document.createTextNode(spot));
      else { var nl = document.createElement("span"); nl.textContent = "Not listed"; meta.appendChild(nl); }
      var np = photoIdsOf(t).length;
      if (np) { meta.appendChild(document.createTextNode(" · ")); var ps = document.createElement("span"); ps.textContent = plural(np, "photo"); meta.appendChild(ps); }
      card.appendChild(meta);
      var row = document.createElement("div"); row.className = "trip-actions";
      var b = mkBtn("Restore", true, function () { var r0 = [trashKeyOf(t)]; undoMove(r0); });
      b.setAttribute("aria-label", "Restore " + (t.species || "trip") + ", " + dateLabel(t.date));
      row.appendChild(b); card.appendChild(row); list.appendChild(card);
    });
    if (copies.length) { note.textContent = "An unreadable copy of an old trash is kept on this phone."; note.hidden = false; }
    acts.appendChild(mkBtn("Restore all", false, function () { undoMove(null); }));
    acts.appendChild(mkBtn("Empty the trash", true, function () {
      askTrashRaw = tr.raw;
      var nPh = photoIdsIn([tr.entries]).length;
      askIn("log-ask-trash", ["Empty the trash? " + plural(tr.entries.length, "trip") + " will be gone for good. Save a backup first if you might want them."]
        .concat(nPh ? [nPh === 1 ? "Its 1 photo goes too." : "Their " + nPh + " photos go too."] : []), [
        ["Save a backup first", true, function () { doExport(showSaveStatus); }],
        ["Empty the trash", false, function () {
          emptyTrash(tr.raw).then(function (r) {
          closeAsk("log-ask-trash");
          renderList();
          if (!r.ok) { showSaveStatus(failText(r.reason, "empty")); return; }
          showSaveStatus(""); showToast("The trash is empty.");
          sweepPhotos();
          });
        }],
        ["Cancel", true, function () { closeAsk("log-ask-trash"); }]
      ]);
    }));
    if (copies.length) copyBtn();
  }

  function formatDate(iso) {
    if (!iso) return "";
    var parts = iso.split("-");
    if (parts.length !== 3) return iso;
    var months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
    var m = parseInt(parts[1], 10) - 1;
    return months[m] + " " + parseInt(parts[2], 10) + ", " + parts[0];
  }
  // S13: the date as <time datetime>, English text; js/i18n.js rewrites it with Intl in the picked language
  function dateTag(iso) {
    var t = formatDate(iso);
    return /^\d{4}-\d{2}-\d{2}$/.test(iso || "") ? '<time datetime="' + iso + '">' + escapeHtml(t) + "</time>" : escapeHtml(t);
  }
  // aria-label text is not walked as a date, so it uses Intl directly in the page language
  function dateLabel(iso) {
    var L = document.documentElement.lang || "en", p = (iso || "").split("-");
    if (L === "en" || p.length !== 3) return formatDate(iso);
    try { return new Intl.DateTimeFormat(L, { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" }).format(Date.UTC(+p[0], +p[1] - 1, +p[2])); } catch (e) { return formatDate(iso); }
  }


  var pbNow = {};
  function pbLine(e) {
    var m = pbNow && pbNow[e.id];
    return m && m.length ? '<p class="trip-pb">' + m.map(function (x) { return "<span>" + escapeHtml(x) + "</span>"; }).join(" · ") + "</p>" : "";
  }
  var hintDirty = false;
  function markHintDirty() { hintDirty = true; }
  function renderList() {
    scheduleSnapshotSoon();
    try { pbNow = pbMarks(); } catch (e) { pbNow = {}; }
    try { if (byId("log-gear")) renderGear(); } catch (e) { /* gear tab is a convenience */ }
    var list = document.getElementById("log-list");
    if (!list) return;
    dropDryRun();
    var st = readState();
    renderGuard(st);
    renderTrash();
    renderBackupStatus();
    staleTestResult();
    var scoped = entriesToShow(st.entries);
    var entries = findTrips(scoped);
    renderFindBar(st.entries, scoped.length, entries.length);

    requestAnimationFrame(function () {
      try {
        document.documentElement.classList.remove("nb-log-empty");
        // Layout hint for the next first paint. Do not write it just because the Log loaded.
        if (!hintDirty) return;
        hintDirty = false;
        var hintList = document.getElementById("log-list");
        var hintFind = document.getElementById("log-find");
        var hintN = readState().entries.length;
        var hintH = hintList && !hintList.hidden ? Math.round(hintList.getBoundingClientRect().height) : 0;
        var hintF = hintFind && !hintFind.hidden ? Math.round(hintFind.getBoundingClientRect().height) : 0;
        localStorage.setItem("nightbite-log-hint", JSON.stringify({ n: hintN, h: hintH, f: hintF }));
      } catch (e) { /* hint is only for the next first paint */ }
    });
    var empty = document.getElementById("log-empty"), add = document.getElementById("add-private");
    var total = st.entries.length;
    if (st.status === "unreadable" || st.status === "blocked") {
      // never say "no trips" about text that couldn't be read
      list.replaceChildren();
      list.hidden = true;
      if (empty) empty.hidden = true;
      renderGallery();
      return;
    }
    var moreBtn = byId("log-more");
    if (moreBtn) moreBtn.hidden = true;
    if (entries.length === 0) {
      list.replaceChildren();
      list.hidden = true;
      if (empty) {
        empty.textContent = scoped.length ? "No trips match. Clear filters shows them all." : total && !showAll()
          ? "No " + lakeShort(LAKE) + " trips saved on this phone yet. All lakes shows your other trips."
          : "No trips saved on this phone yet. Add your first one below.";
        empty.hidden = false;
      }
      if (add && !total) add.open = true;
      renderGallery();
      return;
    }
    list.hidden = false;
    if (empty) empty.hidden = true;

    var more = entries.length - shownCount;
    if (moreBtn && more > 0) { moreBtn.textContent = "Show " + Math.min(PAGE, more) + " more"; moreBtn.hidden = false; }
    list.innerHTML = entries.slice(0, shownCount).map(function (e) {
      var nHist = staleMarkup() ? 0 : historyOf(e.id).length;
      var delBtn = staleMarkup() ? "" : '<div class="trip-actions"><button type="button" class="btn btn-ghost" data-edit="' +
          escapeAttr(e.id) + '" aria-expanded="false" aria-label="Edit">Edit</button>' +
          (nHist ? '<button type="button" class="btn btn-ghost" data-history="' + escapeAttr(e.id) + '" aria-expanded="false">History</button>' : "") +
          '<button type="button" class="btn btn-ghost" data-share-trip="' +
          escapeAttr(e.id) + '">Share a trip</button>' +
          '<button type="button" class="btn btn-danger" data-delete="' +
          escapeAttr(e.id) + '" aria-label="Remove ' + escapeAttr((e.species || "trip") + ", " + dateLabel(e.date)) + '">Remove</button></div>' +
          '<div class="trip-panel" data-edit-panel hidden></div>' + (nHist ? '<div class="trip-panel trip-history" data-history-panel hidden></div>' : "");
      return (
        // the card: when and where on top, then the fish and its size, then the details and notes, then the photos
        '<article class="paper-card trip-card" data-id="' + escapeAttr(e.id) + '">' +
        '<div class="trip-top"><span class="trip-when">' + dateTag(e.date) + '</span> <span class="lake-tag">' + escapeHtml(lakeShort(e.lake)) + "</span></div>" +
        "<h3>" + escapeHtml(e.species || "Unknown") + "</h3>" +
        sizeLine(e) +
        pbLine(e) +
        '<dl class="trip-dl">' +
        "<dt>Spot</dt><dd>" + (spotName(e) ? escapeHtml(spotName(e)) : "Not<!-- --> listed") + "</dd>" +
        "<dt>Bait</dt><dd>" + (e.bait ? escapeHtml(e.bait) : "Not<!-- --> listed") + "</dd>" +
        "<dt>Keep?</dt><dd>" + (e.disposition ? escapeHtml(e.disposition) : "Not<!-- --> listed") + "</dd>" +
        "</dl>" +
        (e.notes ? '<p class="trip-notes">' + escapeHtml(e.notes) + "</p>" : "") +
        photoStrip(e) +
        condBlock(e) +
        delBtn +
        "</article>"
      );
    }).join("");

    list.querySelectorAll("[data-delete]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        deleteUserEntry(btn.getAttribute("data-delete"));
      });
    });
    list.querySelectorAll("[data-edit]").forEach(function (btn) {
      btn.addEventListener("click", function () { openEdit(btn); });
    });
    list.querySelectorAll("[data-history]").forEach(function (btn) {
      btn.addEventListener("click", function () { toggleHistory(btn); });
    });
    renderChip();
    showStoreNote();
    list.querySelectorAll(".trip-photo[data-photo]").forEach(function (btn) {
      btn.addEventListener("click", function () { openViewer(btn.getAttribute("data-trip"), btn.getAttribute("data-photo")); });
    });
    fillThumbs(list);
    renderGallery();
    if (byId("log-photo-settings") && byId("log-photo-settings").open) renderSpaceMeter();
    if (byId("log-trips")) { renderFishing(); if (!byId("log-trips").hidden) renderTrips(); }
    if (byId("log-stats") && !byId("log-stats").hidden) renderStats();
  }

  /* ---------- sort, filter and search your trips ---------- */
  // The choices (not the search text) are kept on this device in VIEW_KEY, written only when the user changes one.
  // Loading reads them and writes nothing; anything odd in the saved text is ignored. The trips are never rewritten.
  var VIEW_KEY = "nightbite-log-view-v1", PAGE = 20, shownCount = PAGE;
  var DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
  var MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
  function cleanView(v) {
    v = v && typeof v === "object" ? v : {};
    var str = function (x, max) { return typeof x === "string" && x.length <= max ? x : ""; };
    return {
      sort: v.sort === "old" || v.sort === "big" ? v.sort : "new",
      water: /^[a-z0-9-]{1,40}$/.test(str(v.water, 40)) ? v.water : "",
      species: str(v.species, 80),
      photos: v.photos === true,
      from: DAY_RE.test(str(v.from, 10)) ? v.from : "",
      to: DAY_RE.test(str(v.to, 10)) ? v.to : "",
      month: MONTH_RE.test(str(v.month, 7)) ? v.month : "",
      fate: v.fate === "kept" || v.fate === "released" ? v.fate : "",
      cond: v.cond === true
    };
  }
  var view = (function () { try { return cleanView(JSON.parse(localStorage.getItem(VIEW_KEY))); } catch (e) { return cleanView(null); } })();
  var findText = "";
  function saveView() { try { localStorage.setItem(VIEW_KEY, JSON.stringify(view)); } catch (e) { /* not remembered; still works on this visit */ } }
  function filtersOn() { return !!((showAll() && view.water) || view.species || view.photos || view.from || view.to || view.month || view.fate || view.cond || findText.trim()); }
  // Slice 8: a trip has recorded conditions when at least one official reading (level, water temp, outflow temp, air,
  // wind, sky, pressure) is saved on it. Pending, not recorded, and the calculated moon and sun do not count.
  var COND_READINGS = ["level", "waterTemp", "outflowTemp", "airTemp", "wind", "sky", "pressure"];
  function hasRecordedCond(e) {
    var c = e && e.conditions;
    return !!c && typeof c === "object" && COND_READINGS.some(function (k) { return c[k] && c[k].s === "ok"; });
  }
  function findTrips(entries) {
    var q = findText.trim().toLowerCase();
    var out = entries.filter(function (e) {
      if (showAll() && view.water && (e.lake || "hoover") !== view.water) return false;
      if (view.species && e.species !== view.species) return false;
      if (view.photos && !photoIdsOf(e).length) return false;
      if (view.from && !((e.date || "") >= view.from)) return false;
      if (view.to && !((e.date || "") && e.date <= view.to)) return false;
      if (view.month && String(e.date || "").slice(0, 7) !== view.month) return false;
      if (view.fate === "kept" && (isNoFish(e) || !keptOf(e))) return false;
      if (view.fate === "released" && (isNoFish(e) || keptOf(e))) return false;
      if (view.cond && !hasRecordedCond(e)) return false;
      if (q && [e.notes, e.bait, spotName(e), e.species].join(" ").toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    var byDate = function (a, b) { return (b.date || "").localeCompare(a.date || ""); };
    out.sort(view.sort === "old" ? function (a, b) { return byDate(b, a); } : view.sort === "big" ? function (a, b) {
      return (sizeOf(b, "length") - sizeOf(a, "length")) || (sizeOf(b, "weight") - sizeOf(a, "weight")) || byDate(a, b);
    } : byDate);
    return out;
  }
  function fillSelect(sel, first, values, label) {
    if (!sel) return;
    var want = sel === byId("log-find-water") ? view.water : view.species;
    if (want && values.indexOf(want) < 0) values = values.concat([want]);
    var key = JSON.stringify(values);
    if (sel.getAttribute("data-opts") !== key) {
      sel.textContent = "";
      [""].concat(values).forEach(function (v) { var o = document.createElement("option"); o.value = v; o.textContent = v ? label(v) : first; sel.appendChild(o); });
      sel.setAttribute("data-opts", key);
    }
    sel.value = want;
  }
  function renderFindBar(all, inScope, matched) {
    var bar = byId("log-find");
    if (!bar) return;
    bar.hidden = all.length < 2 && !filtersOn();   // a saved filter that hides trips always leaves Clear filters reachable
    var uniq = function (f) { var seen = {}; return all.map(f).filter(function (v) { if (!v || seen[v]) return false; seen[v] = 1; return true; }); };
    var waters = uniq(function (e) { return e.lake || "hoover"; }).sort(function (a, b) { return lakeShort(a).localeCompare(lakeShort(b)); });
    fillSelect(byId("log-find-water"), "All waters", waters, lakeShort);
    fillSelect(byId("log-find-species"), "Any species", uniq(function (e) { return typeof e.species === "string" ? e.species : ""; }).sort(), function (v) { return v; });
    var wr = byId("log-find-water-row");
    if (wr) wr.hidden = !showAll();
    byId("log-find-sort").value = view.sort;
    byId("log-find-photos").checked = view.photos;
    byId("log-find-from").value = view.from;
    byId("log-find-to").value = view.to;
    if (byId("log-find-month")) byId("log-find-month").value = view.month;
    if (byId("log-find-fate")) byId("log-find-fate").value = view.fate;
    if (byId("log-find-cond")) byId("log-find-cond").checked = view.cond;
    var on = filtersOn();
    byId("log-find-count").textContent = (on ? matched + " of " : "") + inScope + (inScope === 1 ? " trip" : " trips");
    byId("log-find-clear").hidden = !on;
  }
  function initFind() {
    var bar = byId("log-find");
    if (!bar) return;
    var changed = function (save) { shownCount = PAGE; if (save) saveView(); renderList(); };
    byId("log-find-q").addEventListener("input", function () { findText = this.value.slice(0, 80); changed(false); });
    byId("log-find-sort").addEventListener("change", function () { view.sort = cleanView({ sort: this.value }).sort; changed(true); });
    byId("log-find-water").addEventListener("change", function () { view.water = this.value; changed(true); });
    byId("log-find-species").addEventListener("change", function () { view.species = this.value; changed(true); });
    byId("log-find-photos").addEventListener("change", function () { view.photos = this.checked; changed(true); });
    if (byId("log-find-month")) byId("log-find-month").addEventListener("change", function () { view.month = MONTH_RE.test(this.value) ? this.value : ""; changed(true); });
    if (byId("log-find-fate")) byId("log-find-fate").addEventListener("change", function () { view.fate = this.value === "kept" || this.value === "released" ? this.value : ""; changed(true); });
    if (byId("log-find-cond")) byId("log-find-cond").addEventListener("change", function () { view.cond = this.checked; changed(true); });
    ["from", "to"].forEach(function (k) {
      byId("log-find-" + k).addEventListener("change", function () { view[k] = DAY_RE.test(this.value) ? this.value : ""; changed(true); });
    });
    byId("log-find-clear").addEventListener("click", function () {
      findText = ""; byId("log-find-q").value = "";
      view = cleanView({ sort: view.sort });
      changed(true);
    });
    var moreBtn = byId("log-more");
    if (moreBtn) moreBtn.addEventListener("click", function () { shownCount += PAGE; renderList(); });
    var fold = byId("log-find-more");
    if (fold && (view.water || view.species || view.photos || view.from || view.to || view.month || view.fate || view.cond)) fold.open = true;
  }

  // the fish, as the user typed it: length and girth in inches, weight in pounds. All optional. Nothing is shown when none was given.
  function sizeOf(e, k) { var v = e && e[k]; var n = typeof v === "number" ? v : typeof v === "string" && /^\d{1,3}(\.\d{1,2})?$/.test(v.trim()) ? parseFloat(v) : NaN; return isFinite(n) && n > 0 ? n : 0; }
  function sizeLine(e) {
    var len = sizeOf(e, "length"), wt = sizeOf(e, "weight"), gi = sizeOf(e, "girth"), parts = [];
    if (len) parts.push('<span class="trip-len">' + len + " in</span>");
    if (wt) parts.push('<span class="trip-wt">' + wt + " lb</span>");
    if (gi) parts.push('<span class="trip-girth">' + gi + " in girth</span>");
    return parts.length ? '<p class="trip-size">' + parts.join(" · ") + "</p>" : "";
  }


  /* ---------- Slice 4: photo settings, kept originals, gallery, suggestions from the photo ---------- */
  // Settings stay on this device in localStorage, written only when the user changes one. Defaults: space saver (1600 px
  // JPEG), originals not kept. "Remove location when I save" is off by default, so a kept original keeps its location on
  // this device unless the user turns removal on.
  var PHOTO_PREFS_KEY = "nightbite-log-photo-prefs";
  function photoPrefs() {
    var p = { originals: false, removePlace: false };
    try {
      var o = JSON.parse(localStorage.getItem(PHOTO_PREFS_KEY) || "null");
      if (o && typeof o === "object") { p.originals = o.originals === true; p.removePlace = o.removePlace === true; }
    } catch (e) { /* defaults */ }
    return p;
  }
  function savePhotoPrefs(p) { try { localStorage.setItem(PHOTO_PREFS_KEY, JSON.stringify({ originals: !!p.originals, removePlace: !!p.removePlace })); return true; } catch (e) { return false; } }
  function prepOpts() { var p = photoPrefs(); return { keepOriginal: p.originals, stripLocation: p.removePlace }; }
  function skippedNote(recs) {
    var n = recs.filter(function (r) { return r && r.origSkipped; }).length;
    return n ? (n === 1 ? "1 original couldn't have its location taken out safely, so only the smaller copy was kept." : n + " originals couldn't have their location taken out safely, so only the smaller copies were kept.") : "";
  }
  function initPhotoSettings() {
    var box = byId("log-photo-settings");
    if (!box) return;
    if (!PH || !PH.supported()) { box.hidden = true; return; }
    var orig = byId("log-photo-originals"), place = byId("log-photo-remove-place"), placeRow = byId("log-photo-place-row");
    function show() { var p = photoPrefs(); orig.checked = p.originals; place.checked = p.removePlace; placeRow.hidden = !p.originals; }
    show();
    orig.addEventListener("change", function () { var p = photoPrefs(); p.originals = orig.checked; savePhotoPrefs(p); show(); });
    place.addEventListener("change", function () { var p = photoPrefs(); p.removePlace = place.checked; savePhotoPrefs(p); show(); });
    renderSpaceMeter();
    box.addEventListener("toggle", function () { if (box.open) renderSpaceMeter(); });
  }

  // space meter: photo storage used, and the browser's estimate of this site's storage when it gives one. With no
  // estimate, only the measured photo size is shown, and no percentage.
  function sizeText(n) {
    if (n >= 1073741824) return (n / 1073741824).toFixed(1) + " GB";
    if (n >= 1048576) return (n / 1048576).toFixed(1) + " MB";
    return Math.max(n > 0 ? 1 : 0, Math.round(n / 1024)) + " KB";
  }
  function renderSpaceMeter() {
    var el = byId("log-photo-space");
    if (!el || !PH || !PH.usage) return;
    function put(parts, warn) {
      el.textContent = "";
      parts.forEach(function (t, i) { if (i && t !== ".") el.appendChild(document.createTextNode(" ")); var s = document.createElement("span"); s.textContent = t; el.appendChild(s); });
      el.classList.toggle("is-warn", !!warn); el.hidden = false;
    }
    PH.usage().then(function (u) {
      if (!u) { el.hidden = true; return; }
      var parts = u.count === 0 ? ["No photos stored on this phone yet."] : ["Photos use", sizeText(u.bytes), "on this phone"].concat(u.originals ? [", including", u.originals === 1 ? "1 original" : u.originals + " originals"] : [], ["."]);
      var est = navigator.storage && typeof navigator.storage.estimate === "function" ? navigator.storage.estimate() : Promise.resolve(null);
      return Promise.resolve(est).then(function (e) {
        var warn = false;
        if (e && typeof e.usage === "number" && typeof e.quota === "number" && e.quota > 0) {
          var pct = Math.min(100, Math.round(e.usage / e.quota * 100));
          parts.push("This site uses", sizeText(e.usage), "of about", sizeText(e.quota), "the browser allows", "(" + pct + "%).");
          if (pct >= 80) { parts.push("Storage is getting full. Save a backup, then remove photos you don't need."); warn = true; }
        }
        put(parts, warn);
      }, function () { put(parts, false); });
    }, function () { el.hidden = true; });
  }

  // viewer: say when the original is kept, and offer it as a file
  function showViewerOriginal(id) {
    var note = byId("log-viewer-orig"), link = byId("log-viewer-orig-save");
    if (!note || !link) return;
    note.hidden = true; link.hidden = true;
    if (!PH || !id) return;
    PH.get([id]).then(function (m) {
      if (viewer.ids[viewer.i] !== id) return;
      var rec = m.get(id);
      if (!rec || !rec.orig || !rec.orig.byteLength) return;
      var kb = rec.origBytes || rec.orig.byteLength;
      note.textContent = "";
      ["The original is kept too (", (kb >= 1048576 ? (kb / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(kb / 1024)) + " KB"), rec.origStripped ? "), with its location taken out." : ")."].forEach(function (t) { var s = document.createElement("span"); s.textContent = t; note.appendChild(s); });
      note.hidden = false;
      link.href = PH.dataUrl(rec.orig, rec.origType || "application/octet-stream");
      link.download = id + "-original." + ((PH.ORIG_TYPES && PH.ORIG_TYPES[rec.origType]) || "jpg");
      link.hidden = false;
    }, function () {});
  }

  // gallery: every photo on the trips shown (the same lake choice and filters as the list), newest trip first
  var galleryShown = 60, galleryKey = "";
  function galleryItems() {
    var st = readState();
    if (st.status !== "ok") return [];
    var list = findTrips(entriesToShow(st.entries)).slice().sort(function (a, b) { return String(b.date || "").localeCompare(String(a.date || "")); });
    var out = [];
    list.forEach(function (e) { photoIdsOf(e).forEach(function (id) { out.push({ trip: e.id, photo: id, e: e }); }); });
    return out;
  }
  function renderGallery() {
    var fold = byId("log-gallery"), grid = byId("log-gallery-grid"), sum = byId("log-gallery-sum");
    if (!fold || !grid) return;
    var items = galleryItems();
    fold.hidden = !items.length;
    sum.textContent = "";
    ["Photo gallery", " (", items.length === 1 ? "1 photo" : items.length + " photos", ")"].forEach(function (t) { var s = document.createElement("span"); s.textContent = t; sum.appendChild(s); });
    if (!fold.open || !items.length) { if (!items.length) grid.textContent = ""; return; }
    var show = items.slice(0, galleryShown);
    grid.textContent = "";
    show.forEach(function (it, i) {
      var b = document.createElement("button");
      b.type = "button"; b.className = "trip-photo"; b.setAttribute("data-trip", it.trip); b.setAttribute("data-photo", it.photo);
      b.setAttribute("aria-label", "Open photo " + (i + 1) + " of " + items.length + ", " + (it.e.species || "trip"));
      var img = document.createElement("img"); img.alt = ""; img.width = 96; img.height = 96; img.loading = "lazy"; img.decoding = "async";
      b.appendChild(img);
      b.addEventListener("click", function () { openViewer(it.trip, it.photo); });
      grid.appendChild(b);
    });
    var more = byId("log-gallery-more");
    if (more) { more.hidden = items.length <= galleryShown; more.textContent = ""; ["Show ", String(Math.min(60, items.length - galleryShown)), " more photos"].forEach(function (t) { var s = document.createElement("span"); s.textContent = t; more.appendChild(s); }); }
    fillThumbs(grid);
  }
  function initGallery() {
    var fold = byId("log-gallery");
    if (!fold) return;
    fold.addEventListener("toggle", function () { renderGallery(); });
    var more = byId("log-gallery-more");
    if (more) more.addEventListener("click", function () { galleryShown += 60; renderGallery(); });
  }

  // suggestions from the photo's own details: the date it was taken, and the nearest named spot of this water.
  // They only fill an empty spot, or a date still at today's default that the user hasn't changed. Anything the user
  // picked or typed is never changed; instead a button offers the photo's answer.
  var mapCache = {};
  function mapPlaces(lake) {
    if (mapCache[lake]) return mapCache[lake];
    var file = LAKES && LAKES.mapFile ? LAKES.mapFile(lake) : (lake === "hoover" ? "hoover-map-data.js" : "lake-map-data-" + lake + ".js");
    mapCache[lake] = fetch("js/" + file).then(function (r) { return r.ok ? r.text() : ""; }).then(function (t) {
      var a = t.indexOf("{"), z = t.lastIndexOf("}");
      if (a < 0 || z < a) return [];
      try { var d = JSON.parse(t.slice(a, z + 1)); return Array.isArray(d.places) ? d.places : []; } catch (e) { return []; }
    }, function () { return []; });
    return mapCache[lake];
  }
  function kmBetween(a, b, c, d) {
    var R = 6371, r = Math.PI / 180, dl = (c - a) * r, dn = (d - b) * r;
    var h = Math.sin(dl / 2) * Math.sin(dl / 2) + Math.cos(a * r) * Math.cos(c * r) * Math.sin(dn / 2) * Math.sin(dn / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  // nearest ramp or access of this water that is also one of the form's spots, and only when the photo was taken within
  // 1 km (about 0.6 mi) of it, so a photo from somewhere else suggests nothing. close: the next nearest spot is also
  // within 1 km and less than 250 m farther than the nearest, so the photo can't say which one.
  var SPOT_KM = 1, SPOT_TIE_KM = 0.25;
  function nearestSpot(lake, lat, lng) {
    return mapPlaces(lake).then(function (places) {
      var names = spotsFor(lake), found = [];
      places.forEach(function (p) {
        if (!p || (p.type !== "ramp" && p.type !== "access") || !Array.isArray(p.directions)) return;
        var nm = spotName({ lake: lake, location: p.name });
        if (names.indexOf(p.name) < 0 && names.indexOf(nm) < 0) return;
        var d = kmBetween(p.directions[0], p.directions[1], lat, lng);
        found.push({ name: names.indexOf(p.name) >= 0 ? p.name : nm, km: d });
      });
      found.sort(function (a, b) { return a.km - b.km; });
      var best = found[0];
      if (!best || best.km > SPOT_KM) return null;
      var second = found.filter(function (f) { return f.name !== best.name; })[0];
      best.close = !!(second && second.km <= SPOT_KM && second.km - best.km < SPOT_TIE_KM);
      if (best.close) best.other = second.name;
      return best;
    });
  }
  function hintDate(iso) { return dateLabel(iso); }
  // form: { date, spot, lake(), dateTouched(), box }
  function suggestFromPhotos(form, recs) {
    var box = form.box;
    if (!box) return;
    box.textContent = ""; box.hidden = true;
    var withExif = recs.filter(function (r) { return r && r.exif; });
    if (!withExif.length) return;
    var lines = [];
    // parts: strings, or [text] for a value kept as written (a date or a spot name)
    function addLine(parts, btnText, fn, btnParts) {
      var p = document.createElement("p"); p.className = "log-photo-hint";
      parts.forEach(function (t) { var s = document.createElement("span"); if (Array.isArray(t)) s.setAttribute("data-nb-keep", ""); s.textContent = Array.isArray(t) ? t[0] : t; p.appendChild(s); });
      if (btnText) { var b = mkBtn(btnText, true, function () { fn(); p.remove(); if (!box.children.length) box.hidden = true; }); if (btnParts) { b.textContent = ""; btnParts.forEach(function (t) { var s = document.createElement("span"); if (Array.isArray(t)) s.setAttribute("data-nb-keep", ""); s.textContent = Array.isArray(t) ? t[0] : t; b.appendChild(s); }); } p.appendChild(b); }
      box.appendChild(p); box.hidden = false;
    }
    var d = "";
    withExif.forEach(function (r) { if (!d && r.exif.takenAt) d = r.exif.takenAt.slice(0, 10); });
    if (d && DAY_RE.test(d) && form.date && form.date.value !== d) {
      if (!form.dateTouched() && form.date.value === today()) {
        form.date.value = d;
        addLine(["Date filled in from the photo: ", [hintDate(d)], ". Change it if that's wrong."]);
      } else {
        addLine(["The photo was taken on ", [hintDate(d)], "."], "Use this date", function () { form.date.value = d; });
      }
    }
    var g = null;
    withExif.forEach(function (r) { if (!g && typeof r.exif.lat === "number" && typeof r.exif.lng === "number") g = r.exif; });
    if (g && form.spot) {
      nearestSpot(form.lake(), g.lat, g.lng).then(function (best) {
        if (!best) return;
        if (!form.spot.isConnected && form.spot !== byId("location")) return;
        if (form.spot.value === best.name) return;
        if (!form.spot.value && !best.close) {
          form.spot.value = best.name;
          if (form.spot.value === best.name) { addLine(["Spot filled in from the photo: ", [best.name], ". Change it if that's wrong."]); return; }
        }
        if (best.close && !form.spot.value) {
          addLine(["The photo was taken near ", [best.name], " and ", [best.other], ". Pick the spot yourself, or use one of these."], "Use " + best.name, function () {
            if (!Array.prototype.some.call(form.spot.options, function (o) { return o.value === best.name; })) return;
            form.spot.value = best.name;
          }, ["Use ", [best.name]]);
          return;
        }
        addLine(["The photo looks nearest to ", [best.name], "."], "Use this spot", function () {
          if (!Array.prototype.some.call(form.spot.options, function (o) { return o.value === best.name; })) return;
          form.spot.value = best.name;
        });
      });
    }
  }

  /* ---------- photos on a card, the larger view, and the form's picker ---------- */
  // a strip of buttons; the pictures are filled in after (fillThumbs), read only from the photo store
  function photoStrip(e) {
    var ids = photoIdsOf(e);
    if (!ids.length) return "";
    return '<div class="trip-photos">' + ids.map(function (id, i) {
      return '<button type="button" class="trip-photo" data-trip="' + escapeAttr(e.id) + '" data-photo="' + escapeAttr(id) + '" aria-label="' +
        escapeAttr("Open photo " + (i + 1) + " of " + ids.length + ", " + (e.species || "trip")) + '"><img alt="" width="72" height="72"></button>';
    }).join("") + "</div>";
  }
  var thumbCache = new Map();   // photo id -> data URL of its thumbnail, only for photos on the cards shown
  function markMissing(btn, text) {
    btn.classList.add("is-missing"); btn.textContent = "";
    var sp = document.createElement("span"); sp.textContent = text; btn.appendChild(sp);
  }
  function fillThumbs(root) {
    var btns = Array.prototype.slice.call(root.querySelectorAll(".trip-photo[data-photo]"));
    var ids = []; btns.forEach(function (b) { var id = b.getAttribute("data-photo"); if (ids.indexOf(id) < 0) ids.push(id); });
    var keep = new Map(); ids.forEach(function (id) { if (thumbCache.has(id)) keep.set(id, thumbCache.get(id)); }); thumbCache = keep;
    if (!ids.length) return;
    if (!PH) { btns.forEach(function (b) { markMissing(b, "Can't be shown here"); }); return; }
    var want = ids.filter(function (id) { return !thumbCache.has(id); });
    function paint(found) {
      btns.forEach(function (b) {
        var id = b.getAttribute("data-photo"), url = thumbCache.get(id), img = b.querySelector("img");
        if (url && img) img.src = url;
        else if (!url && found && !found.has(id)) markMissing(b, "Not on this phone");
      });
    }
    paint(null);
    if (!want.length) return;
    PH.get(want).then(function (m) {
      m.forEach(function (rec, id) { thumbCache.set(id, PH.dataUrl(rec.thumb || rec.full, rec.thumb ? "image/jpeg" : rec.type)); });
      paint(m);
    }, function () { btns.forEach(function (b) { if (!thumbCache.has(b.getAttribute("data-photo"))) markMissing(b, "Can't be shown here"); }); });
  }

  var viewer = { trip: null, ids: [], i: 0 };
  function findTrip(st, id) { for (var i = 0; i < st.entries.length; i++) if (st.entries[i].id === id) return i; return -1; }
  function openViewer(tripId, photoId) {
    var d = byId("log-photo-viewer"), st = readState(), at = findTrip(st, tripId);
    if (!d || at < 0) return;
    viewer.trip = tripId; viewer.ids = photoIdsOf(st.entries[at]); viewer.i = Math.max(0, viewer.ids.indexOf(photoId)); viewer.e = st.entries[at];
    closeAsk("log-ask-photo");
    showViewerPhoto();
    if (!d.open) { if (typeof d.showModal === "function") d.showModal(); else d.setAttribute("open", ""); }
  }
  function closeViewer() {
    var d = byId("log-photo-viewer");
    if (!d) return;
    closeAsk("log-ask-photo");
    if (d.open) { if (typeof d.close === "function") d.close(); else d.removeAttribute("open"); }
    var img = byId("log-viewer-img"); if (img) img.removeAttribute("src");
    viewer.trip = null;
  }
  function showViewerPhoto() {
    var n = viewer.ids.length, id = viewer.ids[viewer.i], img = byId("log-viewer-img"), cnt = byId("log-viewer-count");
    if (!n) { closeViewer(); return; }
    byId("log-viewer-prev").hidden = n < 2; byId("log-viewer-next").hidden = n < 2;
    cnt.textContent = n > 1 ? "Photo " + (viewer.i + 1) + " of " + n : "";
    img.removeAttribute("src"); img.hidden = false;
    img.alt = (viewer.e.species || "Trip") + ", " + dateLabel(viewer.e.date);
    showViewerOriginal(id);
    if (!PH) { img.hidden = true; cnt.textContent = "Photos can't be shown in this browser."; return; }
    PH.get([id]).then(function (m) {
      if (viewer.ids[viewer.i] !== id) return;
      var rec = m.get(id);
      if (rec) img.src = PH.dataUrl(rec.full, rec.type);
      else { img.hidden = true; cnt.textContent = "This photo isn't on this phone."; }
    }, function () { if (viewer.ids[viewer.i] === id) { img.hidden = true; cnt.textContent = "This photo can't be shown here."; } });
  }
  function stepViewer(d) { var n = viewer.ids.length; if (n < 2) return; viewer.i = (viewer.i + d + n) % n; closeAsk("log-ask-photo"); showViewerPhoto(); }
  // Remove one photo: the trip's list of photos is written first (compare and swap), then the photo is deleted from the
  // store. Undo saves it again from memory and puts it back on the trip, while the trip is still there.
  function removePhoto(tripId, photoId) {
    return refreshMem().then(function () { return removePhotoNow(tripId, photoId); });
  }
  function removePhotoNow(tripId, photoId) {
    var st = readState();
    if (st.status === "unreadable" || st.status === "blocked") { showSaveStatus(failText(st.status, "photo")); return Promise.resolve(); }
    var at = findTrip(st, tripId);
    if (at < 0 || photoIdsOf(st.entries[at]).indexOf(photoId) < 0) { showSaveStatus("That photo isn't on the trip any more."); return Promise.resolve(); }
    var keep = PH ? PH.get([photoId]).then(function (m) { return m.get(photoId) || null; }, function () { return null; }) : Promise.resolve(null);
    return keep.then(function (rec) {
      var e = st.entries[at], copy = {}, list = st.entries.slice(), pos = e.photos.indexOf(photoId);
      Object.keys(e).forEach(function (k) { copy[k] = e[k]; });
      copy.photos = e.photos.filter(function (x) { return x !== photoId; });
      if (!copy.photos.length) delete copy.photos;
      list[at] = copy;
      return saveEntries(list, st.raw, historyWith(e, "photo")).then(function (sv) {
      if (!sv.ok) { showSaveStatus(failText(sv.reason, "photo")); return; }
      if (PH) removeLoosePhotos([photoId]);   // kept if a trash entry or a kept copy still names it
      thumbCache.delete(photoId);
      showSaveStatus("");
      renderList();
      viewer.ids = photoIdsOf(copy); viewer.e = copy;
      if (viewer.i >= viewer.ids.length) viewer.i = 0;
      if (viewer.trip === tripId && viewer.ids.length) showViewerPhoto(); else closeViewer();
      showToast("Photo removed.", rec ? function () { putPhotoBack(tripId, rec, pos); } : null);
      });
    });
  }
  function putPhotoBack(tripId, rec, pos) {
    var mv = movedState();
    if (mv) { showSaveStatus(failText(mv, "photoback")); return Promise.resolve(); }
    return PH.put([rec]).then(function () {
      return refreshMem();
    }).then(function () {
      var st = readState(), at = findTrip(st, tripId);
      if (st.status !== "ok" || at < 0) { removeLoosePhotos([rec.id]); showSaveStatus("That trip isn't in the log any more, so the photo couldn't go back."); renderList(); return; }
      var e = st.entries[at], copy = {}, list = st.entries.slice(), ids = photoIdsOf(e);
      Object.keys(e).forEach(function (k) { copy[k] = e[k]; });
      if (ids.indexOf(rec.id) < 0) ids.splice(Math.min(pos, ids.length), 0, rec.id);
      copy.photos = ids; list[at] = copy;
      return saveEntries(list, st.raw, historyWith(e, "photo")).then(function (sv) {
      if (!sv.ok) { removeLoosePhotos([rec.id]); showSaveStatus(failText(sv.reason, "photoback")); renderList(); return; }
      showSaveStatus(""); renderList(); showToast("The photo is back.");
      });
    }, function (err) { showSaveStatus(photoFailText(err && err.reason, "back")); });
  }
  function initViewer() {
    var d = byId("log-photo-viewer");
    if (!d) return;
    byId("log-viewer-close").addEventListener("click", closeViewer);
    byId("log-viewer-prev").addEventListener("click", function () { stepViewer(-1); });
    byId("log-viewer-next").addEventListener("click", function () { stepViewer(1); });
    byId("log-viewer-remove").addEventListener("click", function () {
      var trip = viewer.trip, id = viewer.ids[viewer.i];
      if (!trip || !id) return;
      askIn("log-ask-photo", "Remove this photo? It's deleted from this phone. The trip stays.", [
        ["Remove the photo", false, function () { closeAsk("log-ask-photo"); removePhoto(trip, id); }],
        ["Cancel", true, function () { closeAsk("log-ask-photo"); }]
      ]);
    });
    d.addEventListener("close", function () {
      closeAsk("log-ask-photo"); viewer.trip = null;
      // a toast shown inside the viewer (Photo removed, with Undo) moves out to the page toast, so Undo stays reachable
      var vt = byId("log-viewer-toast");
      if (vt && !vt.hidden) {
        var undo = byId("log-viewer-toast-undo"), fn = undo && !undo.hidden ? undo.onclick : null, text = byId("log-viewer-toast-text").textContent;
        vt.hidden = true;
        showToast(text, fn ? function () { fn(); } : null);
      }
    });
  }

  // why photos couldn't be saved (what: "add" for a new trip, "back" for Undo of a removed photo)
  function photoFailText(reason, what) {
    var head = what === "back" ? "That photo wasn't put back." : "That trip wasn't saved.";
    var tail = reason === "full" ? ["There isn't room on this phone for these photos.", "Remove a photo or two, or free some space, then try again."]
      : reason === "blocked" ? ["This browser won't let the Log keep photos.", "Remove the photos to save the trip without them."]
      : reason === "newer" ? ["A newer version of the Log keeps the photos now.", "Reload this page, then try again."]
      : reason === "moved" ? [MOVED_NOTE]
      : ["The photos couldn't be saved.", "Try again."];
    return [head].concat(tail, what === "back" ? [] : ["Your answers are still in the form."]);
  }
  var pending = [], preparing = Promise.resolve(), busy = 0;
  function photoStatus(lines) {
    var el = byId("log-photo-status");
    if (!el) return;
    if (!lines.length) { el.hidden = true; el.textContent = ""; return; }
    putText(el, lines); el.hidden = false;
  }
  function renderPending() {
    var box = byId("log-photo-pending"), btn = byId("log-photo-btn");
    if (!box) return;
    box.textContent = "";
    pending.forEach(function (rec, i) {
      var fig = document.createElement("figure"), img = document.createElement("img");
      img.src = PH.dataUrl(rec.thumb, "image/jpeg"); img.alt = "Photo " + (i + 1); img.width = 72; img.height = 72;
      fig.appendChild(img);
      var rm = mkBtn("Remove", true, function () { pending.splice(pending.indexOf(rec), 1); renderPending(); photoStatus([]); });
      rm.setAttribute("aria-label", "Remove photo " + (i + 1));
      fig.appendChild(rm); box.appendChild(fig);
    });
    box.hidden = !pending.length;
    if (btn) btn.textContent = pending.length ? "Add more photos" : "Add photos";
  }
  function addPending(files) {
    var over = 0, notPic = 0, bad = 0, taken = new Set(pending.map(function (r) { return r.id; }));
    busy++;
    return files.reduce(function (p, f) {
      return p.then(function () {
        if (pending.length >= MAX_PHOTOS) { over++; return; }
        return PH.prepare(f, taken, prepOpts()).then(function (rec) { pending.push(rec); taken.add(rec.id); },
          function (err) { if (err && err.reason === "notimage") notPic++; else bad++; });
      });
    }, Promise.resolve()).then(function () {
      busy--;
      renderPending();
      var lines = [];
      if (over) lines.push(over === 1 ? "A trip can have up to 6 photos, so 1 wasn't added." : "A trip can have up to 6 photos, so " + over + " weren't added.");
      if (notPic) lines.push(notPic === 1 ? "1 file isn't a picture, so it wasn't added." : notPic + " files aren't pictures, so they weren't added.");
      if (bad) lines.push(bad === 1 ? "1 photo couldn't be read, so it wasn't added." : bad + " photos couldn't be read, so they weren't added.");
      var sk = skippedNote(pending); if (sk) lines.push(sk);
      photoStatus(lines);
    });
  }
  function initPhotoPicker() {
    var btn = byId("log-photo-btn"), input = byId("log-photo-input"), row = btn && btn.closest(".log-photo-row");
    if (!btn || !input) return;
    if (!PH || !PH.supported()) { if (row) row.hidden = true; return; }
    // The control is a <label for="log-photo-input">, so a tap or click opens the picker by itself. Safari on iPhone (WebKit)
    // does not open the picker for input.click() called from script, even inside the tap, which is why this is a label.
    // Clear the old pick first, so picking the same photo again still fires change.
    function off() { return btn.getAttribute("aria-disabled") === "true"; }
    btn.addEventListener("click", function (e) { if (off()) { e.preventDefault(); return; } input.value = ""; });
    btn.addEventListener("keydown", function (e) {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      if (off()) return;
      input.value = ""; input.click();   // a key press is a user action too, so this one opens the picker
    });
    input.addEventListener("change", function () {
      var files = Array.prototype.slice.call(input.files || []);
      input.value = "";
      if (!files.length) return;
      preparing = preparing.then(function () { return addPending(files); }).then(function () {
        suggestFromPhotos({ date: byId("date"), spot: byId("location"), lake: function () { return LAKE; }, dateTouched: function () { return dateTouched; }, box: byId("log-photo-hints") }, pending);
      });
    });
  }
  var dateTouched = false;
  // Save a trip that has photos: the photos go into the store first (all or none, read back), then the trip is written with
  // their ids (compare and swap). If the trip can't be written, the photos just saved are deleted again.
  function saveTripWithPhotos(data) {
    var recs = pending.slice();
    if (!recs.length) return addEntry(data);
    return refreshMem().then(function () { return saveTripWithPhotosNow(data, recs); });
  }
  function saveTripWithPhotosNow(data, recs) {
    var st = readState();
    if (st.status === "unreadable" || st.status === "blocked") return Promise.resolve({ ok: false, reason: st.status });
    var mv = movedState();
    if (mv) return Promise.resolve({ ok: false, reason: mv });
    return PH.put(recs).then(function () {
      data.photos = recs.map(function (r) { return r.id; });
      data.photoTaken = photoTakenOf(recs);
      return addEntry(data).then(function (res) {
      if (res.ok) return res;
      return removeLoosePhotos(data.photos).then(function () { return res; });
      });
    }, function (err) { return { ok: false, photoReason: (err && err.reason) || "failed" }; });
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function escapeAttr(str) {
    return escapeHtml(str).replace(/'/g, "&#39;");
  }

  function deleteUserEntry(id) {
    moveToTrash([id]).then(function (res) {
    if (!res.ok) { showSaveStatus(failText(res.both ? "both" : res.reason, "remove")); renderList(); return; }
    showSaveStatus("");
    renderList();
    settle(document.querySelectorAll("#log-list [data-delete]"));   // the next card slides under the finger
    if (res.moved.length) { noteChanged(); removedToast(res, "Trip removed. It's in the trash."); }
    });
  }

  // Clear covers every water, not only the one shown. Everything goes to the trash first.
  function clearUserEntries() {
    var st = readState();
    ((st.status === "unreadable" || st.status === "blocked") ? Promise.resolve({ ok: false, reason: st.status }) : moveToTrash(st.entries.map(function (e) { return String(e.id); }))).then(function (res) {
    if (!res.ok) { showSaveStatus(failText(res.both ? "both" : res.reason, "clear")); renderList(); return; }
    showSaveStatus("");
    renderList();
    if (res.moved.length) { noteChanged(); removedToast(res, plural(res.moved.length, "trip") + " moved to the trash."); }
    });
  }
  var askClearRaw = null;   // the saved list the "Clear every trip?" question was asked about
  function askClear() {
    var st = readState();
    if (st.status === "unreadable" || st.status === "blocked") { showSaveStatus(failText(st.status, "clear")); return; }
    var n = st.entries.length;
    askClearRaw = st.raw;
    if (!n) { showSaveStatus("There are no trips to clear."); return; }
    showSaveStatus("");
    askIn("log-ask-clear", "Clear every trip? This covers every water, not just the one shown. All " + plural(n, "trip") + " go to the trash, and you can bring them back from there.", [
      ["Save a backup first", true, function () { doExport(showSaveStatus); }],
      ["Move them to the trash", false, function () {
        closeAsk("log-ask-clear");
        if (readState().raw !== askClearRaw) { showSaveStatus("Your saved trips changed after you were asked, so nothing was cleared. Look at it again, then try again."); renderList(); return; }
        clearUserEntries();
      }],
      ["Cancel", true, function () { closeAsk("log-ask-clear"); }]
    ]);
  }

  function addEntry(data) {
    return refreshMem().then(function () { return addEntryNow(data); });
  }
  function addEntryNow(data) {
    var st = readState(), entries = st.entries, taken = idSet(entries), tr = readTrash();
    if (tr.status === "ok") tr.entries.forEach(function (t) { taken.add(t.id); });
    entries.push({
      id: newId(taken),
      sample: false,
      lake: LAKE,
      date: data.date,
      location: data.location,
      bait: data.bait,
      species: data.species,
      disposition: data.disposition,
      notes: data.notes
    });
    if (data.photos && data.photos.length) entries[entries.length - 1].photos = data.photos.slice();
    if (data.length) entries[entries.length - 1].length = data.length;
    if (data.weight) entries[entries.length - 1].weight = data.weight;
    if (data.girth) entries[entries.length - 1].girth = data.girth;
    if (data.lureId) entries[entries.length - 1].lureId = data.lureId;
    formPhotoTaken = data.photoTaken || "";
    var stamped = stampNew(entries[entries.length - 1], new Date());
    formPhotoTaken = "";
    return saveEntries(entries, st.raw).then(function (res) {
    if (res.ok) { renderList(); noteChanged(); if (stamped) fillLater(stamped); }
    return res;
    });
  }

  function initForm() {
    var form = document.getElementById("trip-form");
    if (!form) return;

    var saving = false;
    // "Trip saved on this phone." under Save trip after a save, since the new trip can be off screen; gone on the next edit
    function savedNote(on) {
      var el = byId("log-saved-status");
      if (!el) return;
      el.textContent = on ? "Trip saved on this phone." : "";   // pg.log_trip_saved
      el.hidden = !on;
    }
    form.addEventListener("input", function (e) { if (e.isTrusted) savedNote(false); });
    var dateEl = form.querySelector('[name="date"]');
    if (dateEl) ["input", "change"].forEach(function (ev) { dateEl.addEventListener(ev, function (e) { if (e.isTrusted) dateTouched = true; }); });
    function done(res) {
      if (!res.ok) { savedNote(false); showSaveStatus(res.photoReason ? photoFailText(res.photoReason, "add") : failText(res.reason, "add")); return; }   // the form keeps what was typed
      showSaveStatus("");
      form.reset();
      pending = []; renderPending(); photoStatus([]);
      dateTouched = false;
      var hb = byId("log-photo-hints"); if (hb) { hb.textContent = ""; hb.hidden = true; }
      // Set default date to today after reset
      var dateInput = form.querySelector('[name="date"]');
      if (dateInput) {
        dateInput.value = today();
      }
      savedNote(true);
    }
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (saving) return;
      askPersistOnce();   // inside the tap, as before
      var fd = new FormData(form);
      var data = {
        date: fd.get("date") || "",
        location: fd.get("location") || "",
        bait: fd.get("bait") || "",
        species: fd.get("species") || "",
        disposition: fd.get("disposition") || "",
        notes: fd.get("notes") || "",
        length: sizeOf({ v: String(fd.get("length") || "") }, "v"),
        weight: sizeOf({ v: String(fd.get("weight") || "") }, "v"),
        girth: sizeOf({ v: String(fd.get("girth") || "") }, "v")
      };
      var fpick = formTackle && tackleById(formTackle);
      if (fpick && String(data.bait).trim() === tackleLabel(fpick)) { data.lureId = fpick.id; markTackleUsed(fpick.id); }
      formTackle = null;
      if (!pending.length && !busy) { addEntry(data).then(done, function () { done({ ok: false, reason: "failed" }); }); return; }   // no photos
      var sub = form.querySelector('button[type="submit"]');
      saving = true; if (sub) sub.disabled = true;
      preparing.then(function () { return saveTripWithPhotos(data); }).then(function (res) {
        saving = false; if (sub) sub.disabled = false;
        done(res);
      }, function () { saving = false; if (sub) sub.disabled = false; done({ ok: false, photoReason: "failed" }); });
    });

    var clearBtn = document.getElementById("clear-user-entries");
    if (clearBtn) {
      clearBtn.addEventListener("click", askClear);
    }

    var dateInput = form.querySelector('[name="date"]');
    if (dateInput && !dateInput.value) {
      dateInput.value = today();
    }
  }

  /* ---------- backup: export and import (on this device, no network) ---------- */
  var LIMITS = { location: 120, bait: 120, species: 80, disposition: 40, notes: 500 };
  // one pair of limits for both directions: a file this page saves can always be opened again
  // a file with photos is mostly the photos (about 400 kB each as text), so the limit is set by them
  var MAX_CHARS = 250000000, MAX_TRIPS = 50000, FILE_VERSION = 1, MAX_ZIP_BYTES = 2000000000;
  var TOO_BIG = "That file is too big to be a Night Bite backup.";
  function z2(n) { return (n < 10 ? "0" : "") + n; }
  function today() {
    var d = new Date();
    return d.getFullYear() + "-" + z2(d.getMonth() + 1) + "-" + z2(d.getDate());
  }
  // the time is in the name so two backups on one day never share a file name
  function fileName() {
    var d = new Date();
    return "night-bite-log-" + today() + "-" + z2(d.getHours()) + z2(d.getMinutes()) + z2(d.getSeconds()) + ".json";
  }
  // the trash goes in the file as its own list (version stays 1: older readers just don't look at it)
  function exportData() {
    var d = { app: "the-night-bite", kind: "trip-log", version: FILE_VERSION, exported: new Date().toISOString(), entries: loadEntries() };
    var tr = readTrash();
    if (tr.status === "ok" && tr.entries.length) d.trash = tr.entries;
    var tk = tackleForBackup();   // Slice 7: optional, older readers ignore it
    if (tk && (tk.items.length || Object.keys(tk.gone).length)) d.tackle = tk;
    return d;
  }
  function exportText() { return JSON.stringify(exportData(), null, 2); }

  function own(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }
  function norm(v) { return String(v == null ? "" : v).trim().toLowerCase().replace(/\s+/g, " "); }
  // what makes two trips "the same trip": lake, date, spot, species, bait, keep and notes. A list is stringified, so no
  // character in the text can run two fields together. The id and any extra fields are not part of it.
  function contentKey(e) {
    var lake = e.lake || "hoover";
    var cut = function (v, f) { return typeof v === "string" ? v.slice(0, LIMITS[f]) : v; };   // a long trip matches its own shortened copy
    var loc = cut(e.location, "location");
    var spot = LAKES && LAKES.spotName ? LAKES.spotName(lake, loc) : loc;
    return JSON.stringify([lake, e.date, norm(spot), norm(cut(e.species, "species")), norm(cut(e.bait, "bait")), norm(cut(e.disposition, "disposition")), norm(cut(e.notes, "notes"))]);
  }
  // 53-bit text hash, so a trip with no id gets the same id every time the same file is opened
  function hash(str) {
    var h1 = 0xdeadbeef, h2 = 0x41c6ce57, i, ch;
    for (i = 0; i < str.length; i++) { ch = str.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
  }
  function altId(id, k) { return String(id).slice(0, 80) + "-r" + hash(k); }
  function knownLake(id) { return !!(LAKES && own(LAKES.all, id)); }

  // one entry from a file -> { entry, trimmed } with every field kept, or null when it isn't a trip
  function clean(e) {
    if (!e || typeof e !== "object" || Array.isArray(e) || e.sample) return null;
    if (typeof e.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(e.date)) return null;
    // a trip saved before lakes existed has no lake and is a Hoover trip; any other lake name is kept as it is
    var lake = e.lake == null || e.lake === "" ? "hoover" : e.lake;
    if (typeof lake !== "string" || !/^[\w-]{1,40}$/.test(lake)) return null;
    var out = {}, trimmed = false;
    Object.keys(e).forEach(function (k) { if (k !== "__proto__") out[k] = e[k]; });
    out.sample = false; out.lake = lake; out.date = e.date;
    for (var k in LIMITS) {
      var v = e[k] == null ? "" : e[k];
      if (typeof v !== "string") return null;
      if (v.length > LIMITS[k]) { v = v.slice(0, LIMITS[k]); trimmed = true; }
      out[k] = v;
    }
    if (!out.species && !out.location && !out.bait && !out.notes) return null;
    out.id = typeof e.id === "string" && /^[\w-]{1,100}$/.test(e.id) ? e.id : "";
    if (own(out, "photos")) { var ph = photoIdsOf(out).slice(0, 50); if (ph.length) out.photos = ph; else delete out.photos; }   // only a list of photo ids is kept
    return { entry: out, trimmed: trimmed };
  }

  // Work out what a backup would do, without saving anything. Returns counts and the new trips, or { error }.
  // A file trip is skipped only when a trip here has the same id AND the same content (each trip here matches at most one
  // file trip, so copies in a file are kept). Look-alikes with another id are kept. A trip whose id belongs to a different
  // trip gets a new id made from its own content, so the same file opened again adds nothing.
  // The file's trash list is handled the same way. A trip in the file's list that is in this phone's trash comes back out of
  // the trash; a trip in the file's trash that is already in the list or the trash is skipped. So no trip lands in both.
  function plan(text, ctx) {
    if (typeof text !== "string" || text.length > MAX_CHARS) return { error: TOO_BIG };
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    var data;
    if (ctx && ctx.data !== undefined) data = ctx.data;
    else { try { data = JSON.parse(text); } catch (e) { return { error: "That file isn't a Night Bite backup (it isn't JSON)." }; } }
    var list = Array.isArray(data) ? data : (data && typeof data === "object" && Array.isArray(data.entries) ? data.entries : null);
    if (!list || (data && data.app && data.app !== "the-night-bite")) return { error: "That file isn't a Night Bite backup." };
    if (!Array.isArray(data) && data.version !== undefined) {
      if (typeof data.version !== "number" || !isFinite(data.version) || data.version < 1) return { error: "That file isn't a Night Bite backup." };
      if (data.version > FILE_VERSION) return { error: "That backup was made by a newer version of the Log. Nothing was added. Reload this page to get the latest version, then try again." };
    }
    var fileTrash = !Array.isArray(data) && Array.isArray(data.trash) ? data.trash : [];
    if (list.length + fileTrash.length > MAX_TRIPS) return { error: "That backup has more trips than this page can open." };
    var st = readState();
    if (st.status === "unreadable") return { error: "The saved trips can't be read, so nothing was added. See the note at the top of Your trips." };
    if (st.status === "blocked") return { error: "This browser won't let the Log save anything, so nothing was added." };
    var tr = readTrash();
    if (tr.status === "unreadable") return { error: "The trash can't be read, so nothing was added. See the note under Trash." };
    if (tr.status === "blocked") return { error: "This browser won't let the Log save anything, so nothing was added." };

    var have = st.entries, trash = tr.entries.map(function (t) { return stripTrash(t); });
    var keyOf = have.map(contentKey), used = [], byIdx = new Map(), taken = new Set(), seen = new Set(keyOf), noId = new Map();
    var tKeyOf = trash.map(contentKey), tUsed = [], tByIdx = new Map(), activeIds = idSet(have);
    have.forEach(function (e, i) { taken.add(e.id); if (!byIdx.has(e.id)) byIdx.set(e.id, []); byIdx.get(e.id).push(i); });
    trash.forEach(function (e, i) { taken.add(e.id); if (!tByIdx.has(e.id)) tByIdx.set(e.id, []); tByIdx.get(e.id).push(i); });
    // find an unused trip with this id (or the ids a repeat of it was given: alt, alt-2, ...) and this content
    function claimIn(idx, keys, usedFlags, id, k) {
      var c = idx.get(id) || [];
      for (var j = 0; j < c.length; j++) if (!usedFlags[c[j]] && keys[c[j]] === k) { usedFlags[c[j]] = true; return c[j]; }
      return -1;
    }
    function claim(idx, keys, usedFlags, e, k) {
      var alt = altId(e.id, k), at = claimIn(idx, keys, usedFlags, e.id, k);
      if (at < 0) at = claimIn(idx, keys, usedFlags, alt, k);
      for (var q = 2; at < 0 && idx.has(alt + "-" + q); q++) at = claimIn(idx, keys, usedFlags, alt + "-" + q, k);
      return at;
    }
    var r = { added: 0, dupes: 0, skipped: 0, lookalikes: 0, trimmed: 0, newIds: 0, unknownLakes: 0, elsewhere: 0, restored: 0, trashAdded: 0,
      total: list.length + fileTrash.length, entries: [], ids: [], trashEntries: [], restoreKeys: [] };
    function prepare(raw, noId) {
      var c = clean(raw);
      if (!c) { if (!(raw && raw.sample)) r.skipped++; return null; }
      var e = c.entry, k = contentKey(e);
      if (!e.id) { var n = noId.get(k) || 0; noId.set(k, n + 1); e.id = "user-import-" + hash(k) + (n ? "-" + (n + 1) : ""); }
      return { e: e, k: k, trimmed: c.trimmed };
    }
    function freshId(e, k) {
      if (!taken.has(e.id)) return;
      var alt = altId(e.id, k), id = alt, m = 2;
      while (taken.has(id)) id = alt + "-" + m++;
      e.id = id; r.newIds++;
    }
    var inList = new Set();   // id + content of every trip in the file's list, as the file has it
    var fromFile = [];        // the new trips as the file has them (not ones that came back out of this phone's trash)
    var here = [];            // [index in the list here or null, index in r.entries here or null, the file's trip]: trips already here
    list.forEach(function (raw) {
      var c = prepare(raw, noId);
      if (!c) return;
      var e = c.e, k = c.k;
      inList.add(e.id + "\u0000" + k);
      var li = claim(byIdx, keyOf, used, e, k);
      if (li >= 0) { r.dupes++; here.push([li, null, e]); return; }
      var ti = claim(tByIdx, tKeyOf, tUsed, e, k);
      if (ti >= 0) {
        // this trip is in the trash here: bring it back out instead of adding a second copy
        var t = tr.entries[ti], back = stripTrash(t);
        here.push([null, r.entries.length, e]);
        if (activeIds.has(back.id)) { var alt = altId(back.id, k), id = alt, m = 2; while (taken.has(id) || activeIds.has(id)) id = alt + "-" + m++; back.id = id; }
        activeIds.add(back.id); taken.add(back.id);
        r.restoreKeys.push(trashKeyOf(t)); r.restored++;
        r.entries.push(back); r.ids.push({ id: back.id, key: k }); r.added++;
        return;
      }
      freshId(e, k);
      fromFile.push(e);
      if (seen.has(k)) r.lookalikes++;
      if (c.trimmed) r.trimmed++;
      if (!knownLake(e.lake)) r.unknownLakes++; else if (e.lake !== LAKE) r.elsewhere++;
      seen.add(k); taken.add(e.id); activeIds.add(e.id);
      r.entries.push(e); r.ids.push({ id: e.id, key: k }); r.added++;
    });
    var stamp = typeof data.exported === "string" ? data.exported : new Date().toISOString();
    var noIdTrash = new Map();   // its own counter, so a no-id trip in both lists gets the same id in each and is seen as one
    fileTrash.forEach(function (raw) {
      var c = prepare(raw, noIdTrash);
      if (!c) return;
      var e = c.e, k = c.k;
      if (inList.has(e.id + "\u0000" + k)) { r.dupes++; return; }   // the file lists it in both places: the list wins
      if (claim(byIdx, keyOf, used, e, k) >= 0 || claim(tByIdx, tKeyOf, tUsed, e, k) >= 0) { r.dupes++; return; }
      freshId(e, k);
      if (typeof e.trashedAt !== "string") e.trashedAt = stamp;
      taken.add(e.id);
      r.trashEntries.push(e); r.trashAdded++;
      fromFile.push(e);
    });
    planPhotos(r, fromFile, ctx);
    photosForTripsHere(r, here, st.entries, tr.status === "ok" ? tr.entries : [], ctx);
    r.have = have;
    r.listRaw = st.raw; r.trashRaw = tr.raw;   // the saved texts this plan was worked out from
    r.changes = r.added + r.trashAdded;
    if (!Array.isArray(data)) r.fileTackleJson = data && data.tackle;
    return r;
  }
  // The photos the new trips name, from the file's "photos" (ctx.filePhotos) checked against the store (ctx.have: id -> sum
  // of the photos already on this phone, or null when the store can't be used). A photo already here (same id, same sum)
  // isn't saved again; a different photo with an id that is taken here gets a new id, and the trip names that. A photo the
  // file names but doesn't hold, or whose bytes don't match its sum, keeps its id on the trip and shows "Not on this phone".
  function planPhotos(r, trips, ctx) {
    r.photos = 0; r.photosMissing = 0; r.photosBad = 0; r.photosNoStore = 0; r.photoRecs = [];
    var fp = ctx && ctx.filePhotos;
    if (!fp || !PH) {
      if (!fp) trips.forEach(function (e) { r.photosMissing += photoIdsOf(e).length; });
      else trips.forEach(function (e) { r.photosNoStore += photoIdsOf(e).length; });
      return;
    }
    var have = ctx.have, taken = new Set(have ? Array.from(have.keys()) : []), final = new Map();
    trips.forEach(function (e) {
      var ids = photoIdsOf(e);
      if (!ids.length) return;
      e.photos = ids.map(function (pid) {
        if (final.has(pid)) return final.get(pid);
        var o = own(fp, pid) ? fp[pid] : null, id = pid, fromZip = !!(o && o.full);
        if (!o) r.photosMissing++;
        else if (!have) r.photosNoStore++;
        else {
          var rec = fromZip ? zipRecord(pid, o) : PH.decodeFromFile(pid, o);
          if (!rec) r.photosBad++;
          else if (have.get(pid) !== rec.sum) {
            if (have.has(pid) || taken.has(pid)) rec.id = PH.newId(taken);
            id = rec.id; taken.add(id); r.photoRecs.push(rec); r.photos++;
          }
        }
        final.set(pid, id);
        return id;
      });
    });
  }
  // a photo from a Night Bite Log File: its bytes were checked against the file's SHA-256 already; check the site's own sum too
  function zipRecord(id, o) {
    if (!PH || !o || !o.full || (o.type !== "image/jpeg" && o.type !== "image/png" && o.type !== "image/webp")) return null;
    if (!o.sum || PH.sumOf(o.full) !== o.sum) return null;
    var c = {}; Object.keys(o).forEach(function (k) { c[k] = o[k]; }); c.id = id;
    return c;
  }
  // Photos in the file for trips that are already here (in the log, or brought back out of the trash). Only a photo whose
  // id the trip here already names is added, and only when it isn't on this phone: the trips here are never rewritten, so a
  // photo the user took off a trip doesn't come back. here: [list index or null, r.entries index or null, file trip].
  function photosForTripsHere(r, here, list, trashList, ctx) {
    r.photosHere = 0;
    var fp = ctx && ctx.filePhotos, have = ctx && ctx.have;
    if (!fp || !PH || !have || !here.length) return;
    var planned = new Set(r.photoRecs.map(function (x) { return x.id; }));
    here.forEach(function (h) {
      var local = h[0] != null ? list[h[0]] : r.entries[h[1]];
      var mine = photoIdsOf(local);
      photoIdsOf(h[2]).forEach(function (pid) {
        if (mine.indexOf(pid) < 0 || have.has(pid) || planned.has(pid) || !own(fp, pid)) return;
        var rec = fp[pid].full ? zipRecord(pid, fp[pid]) : PH.decodeFromFile(pid, fp[pid]);
        if (!rec) { r.photosBad++; return; }
        planned.add(pid); r.photoRecs.push(rec); r.photosHere++;
      });
    });
  }
  // A backup text -> a plan, with the file's photos checked against the store first (that part is asynchronous)
  function planWithPhotos(text, zip) {
    if (typeof text !== "string" || text.length > MAX_CHARS) return Promise.resolve({ error: TOO_BIG });
    var t = text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text, data;
    if (zip) data = zip.data;
    else { try { data = JSON.parse(t); } catch (e) { return Promise.resolve(plan(text)); } }
    var fp = zip ? zip.photos : data && typeof data === "object" && !Array.isArray(data) && data.photos && typeof data.photos === "object" && !Array.isArray(data.photos) ? data.photos : null;
    if (!fp || !PH) return Promise.resolve(withZipDamage(plan(text, { data: data, filePhotos: fp }), zip));
    var ids = Object.keys(fp).filter(function (id) { return /^[\w-]{1,100}$/.test(id); });
    return PH.info(ids).then(function (m) {
      var have = new Map(); m.forEach(function (x, id) { have.set(id, x.sum); });
      return withZipDamage(plan(text, { data: data, filePhotos: fp, have: have }), zip);
    }, function () { return withZipDamage(plan(text, { data: data, filePhotos: fp, have: null }), zip); });
  }
  // photos a Night Bite Log File held but whose checksum didn't match: counted as damaged, never added
  function withZipDamage(r, zip) {
    if (zip && !r.error && zip.damaged && zip.damaged.length) { r.photosBad = (r.photosBad || 0) + zip.damaged.length; r.photosMissing = Math.max(0, (r.photosMissing || 0) - zip.damaged.length); }
    if (zip && !r.error) r.zipHistory = zip.history;
    if (!r.error) {
      var ftk = zip ? fileTackle(zip.tackle) : fileTackle(r.fileTackleJson);
      if (ftk) {
        var ts0 = tackleState(), have0 = {};
        ts0.items.forEach(function (x) { have0[x.id] = true; });
        r.fileTackle = ftk; 
        r.tackleNew = ts0.status === "unreadable" ? 0 : ftk.items.filter(function (it) { var id = it.id || "lure-" + hash(JSON.stringify([it.name, it.type, it.color, it.size, it.rod])); return !have0[id] && !own(ts0.gone, id); }).length;
      }
    }
    return r;
  }
  // Write a plan that brings photos: the photos go into the store first (all or none, read back), then the trips as before.
  // If the trips can't be written, the photos just saved are deleted again.
  function applyWithPhotos(r) {
    return refreshMem().then(function () { return applyWithPhotosNow(r); });
  }
  function applyWithPhotosNow(r) {
    if (!r.photoRecs || !r.photoRecs.length) return applyPlan(r);
    var st = readState(), tr = readTrash();
    if (st.status === "unreadable" || st.status === "blocked") return Promise.resolve({ error: importError(st.status) });
    if (tr.status === "unreadable") return Promise.resolve({ error: importError("trash") });
    var mv = movedState();
    if (mv) return Promise.resolve({ error: importError(mv) });
    if (st.raw !== r.listRaw || tr.raw !== r.trashRaw) return Promise.resolve({ error: importError("changed") });
    var ids = r.photoRecs.map(function (x) { return x.id; });
    return PH.put(r.photoRecs).then(function () {
      return applyPlan(r).then(function (res) {
      if (!res.error) { if (!r.changes) res.photosHereAdded = r.photosHere; res.photoRecs = []; return res; }
      // only photos no saved text names (another tab may have written trips that name the same file photos)
      return removeLoosePhotos(ids).then(function () { return res; }, function () { return res; });
      });
    }, function (err) {
      var why = err && err.reason;
      return { error: why === "full" ? ["There isn't room on this phone for the photos in that file, so nothing was added.", "Free some space, or open a backup saved without photos."]
        : why === "blocked" ? ["This browser won't let the Log keep photos, so nothing was added."]
        : ["The photos in that file couldn't be saved, so nothing was added.", "Try again."] };
    });
  }
  function previewImport(text) {
    var r = plan(text);
    if (r.error) return r;
    return stripPlan(r);
  }
  var IMPORT_FAIL = "This browser wouldn't save the trips (storage is full or blocked).";
  function importError(reason) {
    if (reason === "moved") return [MOVED_NOTE, "Nothing was added."];
    if (reason === "changed") return "Another tab changed the saved trips, so nothing was added. Try again.";
    if (reason === "unreadable") return "The saved trips can't be read, so nothing was added. See the note at the top of Your trips.";
    if (reason === "trash") return "The trash can't be read, so nothing was added. See the note under Trash.";
    return IMPORT_FAIL;
  }
  // Write what a plan worked out. Before any write it checks that the list and the trash are still the texts the plan was
  // worked out from; if not (another tab wrote), nothing is written. Order: the file's trash is added to the trash first
  // (additions only), then the list is written, then trips that came back out of the trash are cleared from it. A failure
  // in between leaves a trip in two places, never in none.
  function applyPlan(r) {
    return refreshMem().then(function () { return applyPlanNow(r); });
  }
  function applyPlanNow(r) {
    var have = r.have, restore = new Set(r.restoreKeys);
    if (!r.changes) return r;
    var st = readState(), tr = readTrash();
    if (st.status === "unreadable" || st.status === "blocked") return { error: importError(st.status) };
    if (tr.status === "unreadable") return { error: importError("trash") };
    if (tr.status === "blocked") return { error: importError("blocked") };
    var mv = movedState();
    if (mv) return { error: importError(mv) };
    if (st.raw !== r.listRaw || tr.raw !== r.trashRaw) return { error: importError("changed") };
    var newTrash = tr.entries.concat(r.trashEntries);
    return (r.trashEntries.length ? writeList(TRASH_KEY, newTrash, tr.raw) : Promise.resolve("")).then(function (w) {
    if (w) return { error: importError(w) };
    return (r.entries.length ? saveEntries(have.concat(r.entries), st.raw) : Promise.resolve({ ok: true })).then(function (sv) {
    if (!sv.ok) {
      if (!r.trashEntries.length) return { error: importError(sv.reason) };
      return putBack(TRASH_KEY, tr, textOf(newTrash)).then(function () { return { error: importError(sv.reason) }; });
    }
    if (!restore.size) return r;
    return refreshMem().then(function () {
      var cur = readTrash();
      if (cur.status !== "ok") { r.trashStuck = restore.size; return r; }
      return writeList(TRASH_KEY, cur.entries.filter(function (t) { return !restore.has(trashKeyOf(t)); }), cur.raw).then(function (w2) {
        if (w2) r.trashStuck = restore.size;
        return r;
      });
    });
    });
    });
  }
  // text of a backup file -> { added, dupes, ... } or { error }; merges, never replaces. Saves only when something is new.
  // Order: the file's trash is added to the trash first (additions only), then the list is written, then trips that came
  // back out of the trash are cleared from it. A failure in between leaves a trip in two places, never in none.
  function stripPlan(r) { delete r.have; delete r.listRaw; delete r.trashRaw; delete r.photoRecs; return r; }
  function importText(text) {
    var r = plan(text);
    if (r.error) return r;
    return applyPlan(r).then(function (r) {
    if (r.error) return r;
    return mergeFileTackle(fileTackle(r.fileTackleJson)).then(function (n) {
    if (n) r.tackleAdded = n;
    stripPlan(r);
    renderList();
    return r;
    });
    });
  }
  // take back what one import added: those trips go to the trash, only while they are still as they were added
  function undoImport(ids) {
    return refreshMem().then(function () { return undoImportNow(ids); });
  }
  function undoImportNow(ids) {
    var st = readState();
    if (st.status === "unreadable") return { error: "The saved trips can't be read, so nothing was changed." };
    if (st.status === "blocked") return { error: "This browser won't let the Log save anything, so nothing was changed." };
    var want = new Map(ids.map(function (a) { return [a.id, a.key]; })), mine = [];
    st.entries.forEach(function (e) { if (want.has(e.id) && want.get(e.id) === contentKey(e)) mine.push(e.id); });
    if (!mine.length) return { removed: 0 };
    return moveToTrash(mine).then(function (res) {
    if (!res.ok) return { error: res.both ? "The saved trips changed in another tab. A copy of the imported trips may be in the trash, and they may still be in the log." : res.reason === "trash" ? "The trash can't be read, so the import is still here."
      : res.reason === "moved" ? [MOVED_NOTE, "The import is still here."]
      : res.reason === "changed" ? "The saved trips changed in another tab, so the import is still here. Try again."
      : "This browser wouldn't save that change, so the import is still here." };
    renderList();
    return { removed: res.moved.length };
    });
  }

  function plural(n, one) { return n + " " + one + (n === 1 ? "" : "s"); }
  function notes(r) {
    var p = [];
    if (r.lookalikes) p.push(r.lookalikes === 1 ? "1 looks like another trip in the log. It's kept." : r.lookalikes + " look like other trips in the log. They're kept.");
    if (r.trimmed) p.push(r.trimmed === 1 ? "1 had text that was too long, so it was shortened." : r.trimmed + " had text that was too long, so it was shortened.");
    if (r.unknownLakes) p.push(r.unknownLakes === 1 ? "1 is from a water this page doesn't list. It's kept." : r.unknownLakes + " are from waters this page doesn't list. They're kept.");
    if (r.elsewhere && !showAll()) p.push(r.elsewhere === 1 ? "1 is for another water. All lakes shows it." : r.elsewhere + " are for other waters. All lakes shows them.");
    if (r.restored) p.push(r.restored === 1 ? "1 was in your trash, so it's back in the log." : r.restored + " were in your trash, so they're back in the log.");
    if (r.trashAdded) p.push(r.trashAdded === 1 ? "1 trip from the file's trash went into your trash." : r.trashAdded + " trips from the file's trash went into your trash.");
    if (r.trashStuck) p.push("Couldn't clear " + (r.trashStuck === 1 ? "one trip" : r.trashStuck + " trips") + " from the trash. They're safe in both places.");
    if (r.skipped) p.push("Skipped " + r.skipped + " that didn't look like a trip.");
    if (r.photos) p.push(r.photos === 1 ? "1 photo comes with them." : r.photos + " photos come with them.");
    if (r.photosHere) p.push(r.photosHere === 1 ? "1 photo for trips already here is in the file and not on this phone." : r.photosHere + " photos for trips already here are in the file and not on this phone.");
    if (r.photosHereAdded) p.push(r.photosHereAdded === 1 ? "1 photo was added for trips already here." : r.photosHereAdded + " photos were added for trips already here.");
    if (r.photosMissing) p.push(r.photosMissing === 1 ? "1 photo the trips name isn't in the file. It shows as Not on this phone." : r.photosMissing + " photos the trips name aren't in the file. They show as Not on this phone.");
    if (r.photosBad) p.push(r.photosBad === 1 ? "1 photo in the file is damaged, so it wasn't added." : r.photosBad + " photos in the file are damaged, so they weren't added.");
    if (r.photosNoStore) p.push("This browser won't let the Log keep photos, so the file's photos weren't added.");
    return p;
  }
  function dupeLine(r) { return plural(r.dupes, "trip") + " " + (r.dupes === 1 ? "was" : "were") + " already here."; }
  function summary(r) {
    if (r.error) return r.error;
    var parts = [r.added ? "Added " + plural(r.added, "trip") + "." : r.trashAdded ? "No new trips for the log." : "No new trips in that file."];
    if (r.dupes) parts.push(dupeLine(r));
    return parts.concat(notes(r));   // one sentence per span (putText), so each can be translated whole
  }
  // the dry run: what opening the file would do, before anything is written
  function previewText(r) {
    var parts = ["This file has " + plural(r.added, "new trip") + (r.trashAdded ? " and " + plural(r.trashAdded, "trashed trip") : "") + "."];
    if (r.dupes) parts.push(r.dupes + " already here.");
    return parts.concat(notes(r), ["Nothing is saved until you tap Add."]);   // one sentence per span (putText)
  }
  // Save a backup file: the trips and the trash. Works when only the trash has trips.
  function doExport(say) {
    var st = readState(), tr = readTrash(), n = st.entries.length, nt = tr.status === "ok" ? tr.entries.length : 0;
    if (st.status === "unreadable") { say("The saved trips can't be read. Use Save the unreadable text in the note at the top of Your trips."); return; }
    if (st.status === "blocked") { say("This browser won't let the Log read what's saved, so there's nothing to back up from here."); return; }
    if (movedState() === "moved") { say([MOVED_NOTE]); return; }   // the trips live somewhere else now: a file from this page would be out of date
    if (!n && !nt && !tackleForBackup()) { say("No trips saved on this phone yet, so there's nothing to back up."); return; }
    var d = exportData(), ids = photoIdsIn([d.entries, d.trash]), box = byId("log-export-photos");
    var withPhotos = !box || box.checked;   // photos go in unless the user leaves them out
    if (!ids.length || !PH) { writeBackup(say, d, { left: 0, count: 0, missing: 0 }); return; }
    if (!withPhotos) { writeBackup(say, d, { left: ids.length, count: 0, missing: 0 }); return; }
    PH.get(ids).then(function (m) {
      d.photos = {};
      ids.forEach(function (id) { var rec = m.get(id); if (rec) d.photos[id] = PH.encode(rec); });
      writeBackup(say, d, { left: 0, count: m.size, missing: ids.length - m.size });
    }, function () { say(["The photos couldn't be read, so no file was made.", "Try again, or leave the photos out."]); });
  }
  // the file itself: made, downloaded, and noted in the backup record. ph: { count, left, missing } photos
  function writeBackup(say, d, ph) {
    var st = readState(), tr = readTrash(), n = d.entries.length, nt = d.trash ? d.trash.length : 0;
    var text = JSON.stringify(d, null, 2), name = fileName();
    if (n + nt > MAX_TRIPS || text.length > MAX_CHARS) { say(["This log is too big for one backup file that this page can open again."].concat(ph.count ? ["Try again and leave the photos out."] : [])); return; }
    var url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    var a = document.createElement("a"); a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    var noteSaved = noteCreated(name);
    renderBackupStatus();
    say(["Backup file created: " + name + " (" + (n && nt ? plural(n, "trip") + " and " + nt + " in the trash" : n ? plural(n, "trip") : plural(nt, "trip") + " from the trash") + ")."]
      .concat(ph.count ? [ph.count === 1 ? "It has 1 photo." : "It has " + ph.count + " photos."] : [])
      .concat(ph.left ? [ph.left === 1 ? "The 1 photo was left out." : "The " + ph.left + " photos were left out."] : [])
      .concat(ph.missing ? [ph.missing === 1 ? "1 photo isn't on this phone, so it isn't in the file." : ph.missing + " photos aren't on this phone, so they aren't in the file."] : [])
      .concat(["This page can't tell if it reached your files. Use Test my backup to check it."])
      .concat(tr.status === "unreadable" ? ["The trash can't be read, so it isn't in the file."] : [])
      .concat(noteSaved ? [] : ["The record of your backups couldn't be updated."]));
  }

  function scheduleSnapshotSoon() { try { scheduleSnapshot(); } catch (e) { /* snapshots are a convenience */ } }
  /* ---------- Night Bite Log File (.zip), share sheet, snapshots and the Home Screen guide (Slice 3) ---------- */
  var ZF = window.NightBiteLogFile || null;
  function downloadBlob(blob, name) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a"); a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
  }
  // why a Night Bite Log File couldn't be opened, in plain words
  function zipErrorText(e) {
    var why = e && e.reason;
    if (why === "mismatch" || why === "newer" || why === "notbackup") return e.message;
    if (why === "nosha") return "This browser can't check the Night Bite Log File's checksums, so nothing was added. Try a newer browser, or open a JSON backup.";
    return "That Night Bite Log File is damaged or incomplete, so nothing was added. Your trips here are unchanged.";
  }
  // a picked file -> Promise<{ zip } | { text } | { error }>
  function readPicked(f) {
    if (!ZF) return f.text ? f.text().then(function (t) { return { text: t }; }) : Promise.resolve({ error: "Couldn't read that file." });
    return ZF.looksLikeZip(f).then(function (isZip) {
      if (!isZip) return f.text().then(function (t) { return { text: t }; });
      return ZF.read(f).then(function (z) { return { zip: z }; }, function (e) { return { error: zipErrorText(e) }; });
    });
  }
  // Build the Night Bite Log File. Resolves { ready, ph } or null after saying why not.
  function buildZip(say) {
    var st = readState(), tr = readTrash(), n = st.entries.length, nt = tr.status === "ok" ? tr.entries.length : 0;
    if (!ZF) { say("The Night Bite Log File couldn't be made. Use Save a JSON backup instead."); return Promise.resolve(null); }
    if (st.status === "unreadable") { say("The saved trips can't be read. Use Save the unreadable text in the note at the top of Your trips."); return Promise.resolve(null); }
    if (st.status === "blocked") { say("This browser won't let the Log read what's saved, so there's nothing to back up from here."); return Promise.resolve(null); }
    if (movedState() === "moved") { say([MOVED_NOTE]); return Promise.resolve(null); }
    if (!n && !nt && !tackleForBackup()) { say("No trips saved on this phone yet, so there's nothing to back up."); return Promise.resolve(null); }
    if (n + nt > MAX_TRIPS) { say("This log is too big for one backup file that this page can open again."); return Promise.resolve(null); }
    var d = exportData(), ids = photoIdsIn([d.entries, d.trash]), box = byId("log-export-photos");
    var withPhotos = !box || box.checked;
    var hist = {};
    try { hist = cloneTrip(historyAll()); } catch (e) { hist = {}; }
    return ZF.build({ data: d, history: hist, photos: ids.length && PH && withPhotos ? PH : null, tackle: tackleForBackup() }).then(function (ready) {
      var count = ready.counts.photos;
      return { ready: ready, ph: { count: count, left: ids.length && !withPhotos ? ids.length : 0, missing: ids.length && PH && withPhotos ? ready.missing.length : 0 } };
    }, function () { say(["The Night Bite Log File couldn't be made.", "Try again, or use Save a JSON backup."]); return null; });
  }
  function zipSavedText(b, how) {
    var ready = b.ready, ph = b.ph, d = ready.manifest, n = d.counts.entries, nt = d.counts.trash, tr = readTrash();
    var noteSaved = noteCreated(ready.name);
    renderBackupStatus();
    var head = how === "shared" ? "Night Bite Log File handed to the share sheet: " : how === "cancelled" ? "Sharing was cancelled. Night Bite Log File made: " : "Night Bite Log File created: ";
    return [head + ready.name + " (" + (n && nt ? plural(n, "trip") + " and " + nt + " in the trash" : n ? plural(n, "trip") : plural(nt, "trip") + " from the trash") + ")."]
      .concat(ph.count ? [ph.count === 1 ? "It has 1 photo." : "It has " + ph.count + " photos."] : [])
      .concat(ph.left ? [ph.left === 1 ? "The 1 photo was left out." : "The " + ph.left + " photos were left out."] : [])
      .concat(ph.missing ? [ph.missing === 1 ? "1 photo isn't on this phone, so it isn't in the file." : ph.missing + " photos aren't on this phone, so they aren't in the file."] : [])
      .concat(["This page can't tell if it reached your files. Use Test my backup to check it."])
      .concat(tr.status === "unreadable" ? ["The trash can't be read, so it isn't in the file."] : [])
      .concat(noteSaved ? [] : ["The record of your backups couldn't be updated."]);
  }
  function doExportZip(say) {
    return buildZip(say).then(function (b) {
      if (!b) return;
      downloadBlob(b.ready.file, b.ready.name);
      say(zipSavedText(b, "download"));
    });
  }
  function canShareFiles() { try { return typeof navigator.share === "function"; } catch (e) { return false; } }
  // Share backup file: build, then open the share sheet. Chrome can say it shares a .zip and then refuse it, so any
  // failure other than the person closing the sheet falls back to a plain download.
  function doShareZip(say) {
    return buildZip(say).then(function (b) {
      if (!b) return;
      var fallback = function (note) { downloadBlob(b.ready.file, b.ready.name); say([note].concat(zipSavedText(b, "download"))); };
      if (!canShareFiles()) { fallback("This browser can't share files, so the Night Bite Log File was downloaded instead."); return; }
      var pr;
      try { pr = navigator.share({ files: [b.ready.file], title: "Night Bite Log File" }); }
      catch (e) { fallback("The share sheet couldn't open, so the Night Bite Log File was downloaded instead."); return; }
      return pr.then(function () { say(zipSavedText(b, "shared")); }, function (e) {
        if (e && e.name === "AbortError") { say(zipSavedText(b, "cancelled")); return; }
        fallback("This browser wouldn't share the .zip file, so the Night Bite Log File was downloaded instead.");
      });
    });
  }

  // a gentle nudge only in Safari on iPhone or iPad, and never once Night Bite runs from the Home Screen
  function showHomeScreenNudge() {
    var n = byId("log-hs-nudge");
    if (!n) return;
    var ua = navigator.userAgent || "";
    var ios = /iP(hone|ad|od)/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    var safari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|FBAN|FBAV|Instagram/.test(ua);
    var standalone = false;
    try { standalone = navigator.standalone === true || (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches); } catch (e) { standalone = false; }
    n.hidden = !(ios && safari && !standalone);
  }
  /* ---------- rolling automatic snapshots ----------
   * In the nightbite-log database, keys "snap:<time>": { at, day, week, trips (text), trash (text), history, photos: [ids], n }.
   * At most one a calendar day. Kept: the last 7 days, plus the newest snapshot of each of the last 4 ISO weeks.
   * Snapshots hold trip text and photo ids only, never photo copies; keptElsewhere() keeps those photos from being swept. */
  var snapCache = { loaded: false, list: [], photos: [] };
  var SNAP_PREFIX = "snap:";
  function dayKey(d) { return d.getFullYear() + "-" + z2(d.getMonth() + 1) + "-" + z2(d.getDate()); }
  function isoWeek(d) {
    var t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    var day = t.getUTCDay() || 7;
    t.setUTCDate(t.getUTCDate() + 4 - day);
    var y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
    return t.getUTCFullYear() + "-W" + z2(Math.ceil(((t - y0) / 86400000 + 1) / 7));
  }
  function snapAll() {
    if (mem.mode !== "idb") return Promise.resolve([]);
    return idbRun("readonly", function (st, set) {
      var q = st.getAll(), k = st.getAllKeys();
      var build = function () {
        if (q.readyState !== "done" || k.readyState !== "done") return;
        var out = [];
        (k.result || []).forEach(function (key, i) { if (String(key).indexOf(SNAP_PREFIX) === 0 && q.result[i] && typeof q.result[i] === "object") { var v = q.result[i]; v.key = String(key); out.push(v); } });
        set(out);
      };
      q.onsuccess = build; k.onsuccess = build;
    }).then(function (l) { return l || []; });
  }
  function snapRemember(list) {
    snapCache.loaded = true; snapCache.list = list;
    var ids = [];
    list.forEach(function (sn) { (sn.photos || []).forEach(function (id) { ids.push(id); }); });
    snapCache.photos = ids;
  }
  function snapState() {
    var st = readState(), tr = readTrash();
    if (st.status !== "ok" && st.status !== "empty") return null;
    var trips = st.raw, trash = tr.status === "ok" || tr.status === "empty" ? tr.raw : null;
    var hist = {}; try { hist = cloneTrip(historyAll()); } catch (e) { hist = {}; }
    var photos = photoIdsIn([st.entries, tr.status === "ok" ? tr.entries : []]);
    Object.keys(hist).forEach(function (id) { (Array.isArray(hist[id]) ? hist[id] : []).forEach(function (v) { if (v && v.trip) photoIdsOf(v.trip).forEach(function (pid) { if (photos.indexOf(pid) < 0) photos.push(pid); }); }); });
    var tk = tackleRaw();
    return { trips: trips, trash: trash, history: hist, photos: photos, n: st.entries.length, nt: tr.status === "ok" ? tr.entries.length : 0, tackle: tk,
      sig: JSON.stringify([trips, trash, hist, tk]) };
  }
  function snapSig(sn) { return JSON.stringify([sn.trips, sn.trash, sn.history, sn.tackle === undefined ? null : sn.tackle]); }
  // which snapshots to keep
  function snapKeep(list, now) {
    var keep = new Set(), days = {}, weeks = {};
    var sorted = list.slice().sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
    var dayCut = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6); dayCut = dayKey(dayCut);
    var wk = [];
    for (var i = 0; i < 4; i++) { var dd = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7 * i); wk.push(isoWeek(dd)); }
    sorted.forEach(function (sn) {
      if (sn.before) { keep.add(sn.key); return; }   // the state saved just before a restore is always kept until it ages out below
      if (!days[sn.day]) { days[sn.day] = sn; if (sn.day >= dayCut) keep.add(sn.key); }
      if (!weeks[sn.week]) { weeks[sn.week] = sn; if (wk.indexOf(sn.week) >= 0) keep.add(sn.key); }
    });
    // before-restore copies: keep the newest 3
    var befores = sorted.filter(function (sn) { return sn.before; });
    befores.slice(3).forEach(function (sn) { keep.delete(sn.key); });
    return keep;
  }
  function snapWrite(rec, drop) {
    return idbRun("readwrite", function (st) {
      st.put(rec.v, rec.key);
      (drop || []).forEach(function (k) { st.delete(k); });
    });
  }
  var snapBusy = Promise.resolve();
  // take a snapshot if the log changed since the newest one. force: keep it even on the same day (before a restore)
  function takeSnapshot(force) {
    if (mem.mode !== "idb") return Promise.resolve(false);
    snapBusy = snapBusy.then(function () {
      var cur = snapState();
      if (!cur) return false;
      return snapAll().then(function (list) {
        var now = new Date(), today = dayKey(now);
        var normal = list.filter(function (sn) { return !sn.before; }).sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
        var newest = normal[0];
        if (!force && newest && snapSig(newest) === cur.sig) { snapRemember(list); return false; }
        if (!force && !newest && !cur.n && !cur.nt) { snapRemember(list); return false; }
        var sameDay = !force && newest && newest.day === today ? newest : null;
        var key = sameDay ? sameDay.key : SNAP_PREFIX + now.toISOString() + (force ? "-before" : "");
        var rec = { at: now.toISOString(), day: today, week: isoWeek(now), trips: cur.trips, trash: cur.trash, history: cur.history, photos: cur.photos, n: cur.n, nt: cur.nt, before: !!force, tackle: cur.tackle };
        var after = list.filter(function (sn) { return sn.key !== key; }).concat([Object.assign({ key: key }, rec)]);
        var keep = snapKeep(after, now);
        var drop = after.filter(function (sn) { return !keep.has(sn.key); }).map(function (sn) { return sn.key; });
        return snapWrite({ key: key, v: rec }, drop).then(function () { return snapAll(); }).then(function (l) { snapRemember(l); renderSnapshots(); return true; });
      });
    }).catch(function () { return false; });
    return snapBusy;
  }
  var snapTimer = null, snapSeen = null;
  function scheduleSnapshot() {
    if (mem.mode !== "idb") return;
    var cur = snapState(); if (!cur) return;
    if (snapSeen === cur.sig && snapCache.loaded) return;
    snapSeen = cur.sig;
    clearTimeout(snapTimer);
    snapTimer = setTimeout(function () { takeSnapshot(false); }, 400);
  }
  function snapWhen(iso) { return whenText(iso); }
  // the snapshot time in its own <time>, so translated pages write the date in the picked language
  function snapTime(sn) {
    var t = document.createElement("time");
    if (sn && typeof sn.at === "string" && /^\d{4}-\d{2}-\d{2}T/.test(sn.at)) t.setAttribute("datetime", sn.at);
    t.textContent = snapWhen(sn && sn.at);
    return t;
  }
  function snapSpan(text) { var sp = document.createElement("span"); sp.textContent = text; return sp; }
  function renderSnapshots() {
    var box = byId("log-snap-list");
    if (!box) return;
    box.textContent = "";
    if (mem.mode !== "idb") { box.appendChild(mkP("Automatic snapshots need the larger storage, which this browser isn't letting the Log use. Save a Night Bite Log File instead.", "meta")); return; }
    var list = snapCache.list.slice().sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
    if (!list.length) { box.appendChild(mkP("No snapshots yet. One is saved when your trips change.", "meta")); return; }
    var ul = document.createElement("ul"); ul.className = "log-snap-items";
    list.forEach(function (sn) {
      var li = document.createElement("li"); li.className = "log-snap-item";
      var t = document.createElement("span");
      if (sn.before) { t.appendChild(snapSpan("Before a restore:")); t.appendChild(document.createTextNode(" ")); }
      t.appendChild(snapTime(sn));
      t.appendChild(document.createTextNode(", "));
      t.appendChild(snapSpan(plural(sn.n || 0, "trip") + (sn.nt ? " and " + sn.nt + " in the trash" : "")));
      var b = mkBtn("Restore", true, function () { askSnapRestore(sn.key); });
      b.setAttribute("data-snap", sn.key);
      li.appendChild(t); li.appendChild(b); ul.appendChild(li);
    });
    box.appendChild(ul);
  }
  function askSnapRestore(key) {
    var box = byId("log-snap-ask");
    if (!box) return;
    var sn = snapCache.list.filter(function (x) { return x.key === key; })[0];
    if (!sn) return;
    box.textContent = "";
    var qp = document.createElement("p");
    qp.appendChild(snapSpan("Restore the snapshot from"));
    qp.appendChild(document.createTextNode(" "));
    qp.appendChild(snapTime(sn));
    qp.appendChild(snapSpan("? Your trips, trash and edit history go back to how they were then. The way they are now is saved as a snapshot first, so nothing is lost."));
    box.appendChild(qp);
    var row = document.createElement("div"); row.className = "form-actions";
    row.appendChild(mkBtn("Restore this snapshot", false, function () { box.hidden = true; restoreSnapshot(key); }));
    row.appendChild(mkBtn("Cancel", true, function () { box.hidden = true; box.textContent = ""; }));
    box.appendChild(row);
    box.hidden = false;
  }
  function restoreSnapshot(key) {
    var say = function (t) { var o = byId("log-snap-status"); if (o) { putText(o, t); o.hidden = false; } };
    if (mem.mode !== "idb") { say("Automatic snapshots aren't available in this browser."); return Promise.resolve(); }
    return takeSnapshot(true).then(function () { return refreshMem(); }).then(function () {
      return snapAll().then(function (list) {
        var sn = list.filter(function (x) { return x.key === key; })[0];
        if (!sn) { say("That snapshot isn't there any more."); return; }
        var st = readState(), tr = readTrash();
        if (st.status === "unreadable" || st.status === "blocked") { say("The saved trips can't be read, so nothing was restored."); return; }
        var trips = parseList(sn.trips === undefined ? null : sn.trips), trash = parseList(sn.trash === undefined ? null : sn.trash);
        if (trips.status === "unreadable" || trash.status === "unreadable") { say("That snapshot can't be read, so nothing was restored."); return; }
        var hist = sn.history && typeof sn.history === "object" && !Array.isArray(sn.history) ? sn.history : null;
        return writeList(TRASH_KEY, trash.entries, tr.raw).then(function (w1) {
          if (w1) { say("Nothing was restored. Try again."); return; }
          return saveEntries(trips.entries, undefined, hist).then(function (sv) {
            if (!sv.ok) { say(failText(sv.reason, "restore")); return; }
            // Slice 7: a snapshot taken by this version carries the tackle box; an older one leaves it as it is
            var tkBack = sn.tackle === undefined ? Promise.resolve("") : refreshMem().then(function () {
              var cur = tackleRaw();
              if (cur === sn.tackle) return "";
              return writeTackle(sn.tackle === null ? tackleText([], {}) : sn.tackle, cur);
            });
            return tkBack.then(function () {
            noteChanged(); renderList(); renderTrash(); renderGear(); renderQuickTackle(); renderFormTackle();
            var so = byId("log-snap-status");
            if (so) {
              so.textContent = "";
              so.appendChild(snapSpan("Restored the snapshot from"));
              so.appendChild(document.createTextNode(" "));
              so.appendChild(snapTime(sn));
              so.appendChild(document.createTextNode(". "));
              so.appendChild(snapSpan("The trips from just before are saved as a snapshot, so you can go back."));
              so.hidden = false;
            }
            return takeSnapshot(false).then(function () { renderSnapshots(); });
            });
          });
        });
      });
    });
  }

  /* ---------- history from a Night Bite Log File ---------- */
  function mergeZipHistory(h) {
    if (!h || typeof h !== "object" || !Object.keys(h).length || mem.mode !== "idb") return Promise.resolve();
    return refreshMem().then(function () {
      var cur = cloneTrip(historyAll()), changed = false;
      var ids = {};
      loadEntries().forEach(function (e) { ids[String(e.id)] = 1; });
      var tr = readTrash(); if (tr.status === "ok") tr.entries.forEach(function (e) { ids[String(e.id)] = 1; });
      Object.keys(h).forEach(function (id) {
        if (!ids[id] || !Array.isArray(h[id])) return;
        var mine = Array.isArray(cur[id]) ? cur[id] : [];
        var have = mine.map(function (v) { return JSON.stringify(v); });
        h[id].forEach(function (v) { if (v && v.trip && have.indexOf(JSON.stringify(v)) < 0) { mine.push(v); have.push(JSON.stringify(v)); changed = true; } });
        mine.sort(function (a, b) { return String(b.at || "").localeCompare(String(a.at || "")); });
        cur[id] = mine.slice(0, HIST_MAX);
      });
      if (!changed) return;
      return idbRun("readwrite", function (st) { st.put(cur, "history"); }).then(function () { mem.history = cur; });
    }).catch(function () {});
  }
  function initBackup() {
    var out = document.getElementById("log-export"), btn = document.getElementById("log-import-btn"),
      input = document.getElementById("log-import"), status = document.getElementById("log-io-status"),
      acts = document.getElementById("log-io-actions");
    function say(t) { if (status) { putText(status, t); status.hidden = false; } }
    function buttons(list) {
      if (!acts) return;
      acts.replaceChildren(); acts.removeAttribute("data-dry");
      list.forEach(function (b) { acts.appendChild(settle(mkBtn(b[0], b[1], b[2]))); });
      acts.hidden = !list.length;
    }
    function offerUndo(r) {
      buttons([["Undo this import", true, function () {
        undoImport(r.ids).then(function (u) {
        if (!u.error && u.removed) noteChanged();
        say(u.error || (u.removed ? ["Undid that import.", plural(u.removed, "trip") + (u.removed === 1 ? " is" : " are") + " in the trash."] : ["Nothing to undo. Those trips are already gone from the log."])
          .concat(r.trashAdded ? ["The " + plural(r.trashAdded, "trip") + " from the file's trash " + (r.trashAdded === 1 ? "is" : "are") + " still in your trash."] : []));
        buttons([]);
        });
      }]]);
    }
    if (out) out.addEventListener("click", function () { buttons([]); doExportZip(say); });
    var jsonBtn = byId("log-export-json"), shareBtn = byId("log-share");
    if (jsonBtn) jsonBtn.addEventListener("click", function () { buttons([]); doExport(say); });
    if (shareBtn) {
      shareBtn.hidden = !canShareFiles();
      shareBtn.addEventListener("click", function () { buttons([]); doShareZip(say); });
    }
    var stepSave = byId("log-hs-save");
    if (stepSave) stepSave.addEventListener("click", function () { doExportZip(function (t) { var o = byId("log-hs-status"); if (o) { putText(o, t); o.hidden = false; } }); });
    showHomeScreenNudge();
    if (btn && input) {
      btn.addEventListener("click", function () { input.value = ""; input.click(); });
      input.addEventListener("change", function () {
        var f = input.files && input.files[0];
        if (!f) return;
        buttons([]);
        if (f.size > MAX_ZIP_BYTES) { say(TOO_BIG); return; }
        input.value = "";
        readPicked(f).then(function (got) {
          if (got.error) { say(got.error); return; }
          var text = got.zip ? "" : got.text;
          if (!got.zip && f.size > MAX_CHARS * 4) { say(TOO_BIG); return; }
          planWithPhotos(text, got.zip || null).then(function (p) {
            text = null;
            var photosOnly = !p.changes && p.photosHere > 0;   // no new trips, but photos for trips already here
            var tackleOnly = !p.changes && !photosOnly && p.tackleNew > 0;   // no new trips, but tackle not here yet
            if (p.error || (!p.changes && !photosOnly && !tackleOnly)) { say(summary(p)); return; }
            say(tackleOnly ? [p.tackleNew === 1 ? "That file has 1 tackle item that isn't in your tackle box." : "That file has " + p.tackleNew + " tackle items that aren't in your tackle box.", "Nothing is saved until you tap Add."] : photosOnly ? notes(p).concat(["Nothing is saved until you tap Add."]) : previewText(p));
            buttons([
              [tackleOnly ? "Add tackle" : photosOnly ? "Add " + plural(p.photosHere, "photo") : p.added ? "Add " + plural(p.added, "trip") : "Add " + plural(p.trashAdded, "trashed trip"), false, function () {
                buttons([]);
                // the plan the dry run showed; refused if the saved trips changed since, in any tab
                var zh = p.zipHistory;
                applyWithPhotos(p).then(function (res) {
                  if (!res.error) { stripPlan(res); noteChanged(); renderList(); if (zh) mergeZipHistory(zh).then(renderList); }
                  return (res.error ? Promise.resolve(0) : mergeFileTackle(p.fileTackle)).then(function (n) {
                  var msg = [].concat(summary(res));
                  if (!res.error && n) msg.push(tackleAddedText(n));
                  say(msg);
                  if (res.error || !res.added) buttons([]); else offerUndo(res);
                });
});
              }],
              ["Cancel", true, function () { say("Nothing was added."); buttons([]); p = null; }]
            ]);
            acts.setAttribute("data-dry", "");
          });
        }, function () { say("Couldn't read that file."); });
      });
    }
  }
  // Slice 10: folder auto-backup and CSV import (js/log-more.js) use these. Nothing here sends anything.
  window.NightBiteLogHooks = {
    buildZip: buildZip, readZip: function (f) { return ZF ? ZF.read(f) : Promise.reject(new Error("nozip")); },
    noteBackup: function (name) { var ok = noteCreated(name); renderBackupStatus(); return ok; },
    snapshotBefore: function () { return takeSnapshot(true); },
    plan: function (text) { return planWithPhotos(text, null); },
    apply: function (r) { return applyWithPhotos(r); },
    summary: summary,
    changed: function () { noteChanged(); renderList(); renderBackupStatus(); },
    waters: waterIds, spots: spotsFor, nearestSpot: nearestSpot,
    lakeName: function (id) { var c = LAKES && LAKES.all && own(LAKES.all, id) ? LAKES.all[id] : null; return c ? { name: c.name || id, short: c.short || "", aliases: Array.isArray(c.aliases) ? c.aliases : [] } : null; },
    pageLake: LAKE, spotName: spotName, entries: function () { return loadEntries(); }
  };
  window.NightBiteLogIO = { exportData: exportData, exportText: exportText, importText: importText, previewImport: previewImport, undoImport: undoImport,
    fileName: fileName, summary: summary, limits: { chars: MAX_CHARS, trips: MAX_TRIPS } };


  /* ---------- backup status and persist() ---------- */
  // Its own small key: { v: 1, created?: { at, name }, checked?: { at, trips: [[id, contentKey], ...] } }.
  // "created" means a backup file was made (the page can't know it reached the disk). "checked" means Test my backup
  // passed on a file the user picked. An unreadable status key is never written over.
  var BACKUP_KEY = "nightbite-log-backup-v1";
  function readBackupStatus() {
    var raw;
    try { raw = localStorage.getItem(BACKUP_KEY); } catch (e) { return { status: "blocked" }; }
    if (raw === null) return { status: "empty", data: {} };
    var d;
    try { d = JSON.parse(raw); } catch (e) { return { status: "unreadable" }; }
    if (!d || typeof d !== "object" || Array.isArray(d) || d.v !== 1) return { status: "unreadable" };
    if (d.checked !== undefined && (!d.checked || typeof d.checked !== "object" || !Array.isArray(d.checked.trips))) return { status: "unreadable" };
    return { status: "ok", data: d };
  }
  function writeBackupStatus(data) {
    var st = readBackupStatus();
    if (st.status === "unreadable" || st.status === "blocked") return false;
    try {
      var text = JSON.stringify(data);
      localStorage.setItem(BACKUP_KEY, text);
      return localStorage.getItem(BACKUP_KEY) === text;
    } catch (e) { return false; }
  }
  // [id, a short hash of the content]: small to store. Same id and same content give the same pair.
  function pairOf(e) { return [String(e.id), hash(contentKey(e))]; }
  function countPairs(list, into) {
    var c = new Map();
    list.forEach(function (e) { var k = JSON.stringify(pairOf(e)); c.set(k, (c.get(k) || 0) + 1); });
    c.forEach(function (n, k) { into.set(k, Math.max(into.get(k) || 0, n)); });   // a trip in both log and trash counts once
  }
  // every trip on this phone, log and trash, as [id, hash] pairs. Copies inside one list count one for one; a trip that is
  // in both lists counts once. Returns an array of pairs, or null when the log can't be read.
  function currentPairs() {
    var st = readState(), tr = readTrash(), counts = new Map(), out = [];
    if (st.status === "unreadable" || st.status === "blocked") return null;
    countPairs(st.entries, counts);
    if (tr.status === "ok") countPairs(tr.entries.map(stripTrash), counts);
    counts.forEach(function (n, k) { var p = JSON.parse(k); for (var i = 0; i < n; i++) out.push(p); });
    out.trashUnreadable = tr.status === "unreadable" || tr.status === "blocked";
    out.copiesKept = copyKeys(COPY_PREFIX).length + copyKeys(TRASH_COPY_PREFIX).length > 0;
    return out;
  }
  // how many of `want` are not matched in `pool`, counting copies one for one (same id and same content)
  function missingCount(want, pool) {
    var left = new Map(), n = 0;
    pool.forEach(function (p) { var k = JSON.stringify(p); left.set(k, (left.get(k) || 0) + 1); });
    want.forEach(function (p) { var k = JSON.stringify(p), c = left.get(k) || 0; if (c > 0) left.set(k, c - 1); else n++; });
    return n;
  }
  function renderBackupStatus() {
    var box = byId("log-backup-status");
    if (!box) return;
    box.textContent = "";
    if (movedState() === "moved") { box.appendChild(mkP(MOVED_NOTE)); return; }   // no "checked" claim about trips this page no longer holds
    var lbl = byId("log-export-photos-row");
    if (lbl) { var ls = readState(), lt = readTrash(); lbl.hidden = !PH || !photoIdsIn([ls.entries, lt.status === "ok" ? lt.entries : []]).length; }
    var bs = readBackupStatus(), cur;
    try { cur = currentPairs(); } catch (e) { cur = undefined; }
    if (bs.status === "blocked") { box.appendChild(mkP("This browser won't let the page read the record of your backups.")); return; }
    if (bs.status === "unreadable") { box.appendChild(mkP("The record of your backups can't be read, so this page can't say whether your trips are in a checked backup. Your trips are not affected.")); return; }
    if (!cur) { box.appendChild(mkP("The saved trips can't be read, so this page can't say whether they are in a backup.")); return; }
    var caveat = cur.trashUnreadable || cur.copiesKept;
    var d = bs.data, total = cur.length;
    if (!total) {
      box.appendChild(mkP(caveat ? "No trips this page can read are saved on this phone." : "No trips saved on this phone yet."));
      if (cur.trashUnreadable) box.appendChild(mkP("The trash can't be read, so trips in it are not counted.", "meta"));
      if (cur.copiesKept) box.appendChild(mkP("Unreadable text kept on this phone is not in any backup.", "meta"));
      return;
    }
    var lines = [];
    if (d.checked) {
      var missing = missingCount(cur, d.checked.trips);
      lines.push(missing ? plural(missing, "trip") + (missing === 1 ? " is" : " are") + " not in a checked backup."
        : caveat ? "Every trip this page can read is in a checked backup." : "All " + plural(total, "trip") + " " + (total === 1 ? "is" : "are") + " in a checked backup.");
      lines.push("Last checked backup: " + whenText(d.checked.at) + ".");
    } else {
      lines.push(plural(total, "trip") + (total === 1 ? " is" : " are") + " not in a checked backup. No backup has been checked yet.");
    }
    if (d.created) lines.push("Last backup file created: " + whenText(d.created.at) + ". Creating a file is not a check.");
    lines.forEach(function (t) { box.appendChild(mkP(t)); });
    if (cur.trashUnreadable) box.appendChild(mkP("The trash can't be read, so trips in it are not counted.", "meta"));
    if (cur.copiesKept) box.appendChild(mkP("Unreadable text kept on this phone is not in any backup.", "meta"));
    // photos: read from the store after the lines above, so the line comes a moment later
    var token = ++statusToken, checkedPhotos = d.checked && Array.isArray(d.checked.photos) ? d.checked.photos : [];
    currentPhotoPairs().then(function (mine) {
      if (token !== statusToken || !mine.length) return;
      var miss = missingCount(mine, checkedPhotos);
      var line = mkP(miss ? (miss === 1 ? "1 photo is not in a checked backup." : miss + " photos are not in a checked backup.")
        : mine.length === 1 ? "The 1 photo is in a checked backup." : "All " + mine.length + " photos are in a checked backup.");
      line.setAttribute("data-photo-status", "");
      box.insertBefore(line, box.children[1] || null);
    }, function () {});
    renderChip();
  }
  var statusToken = 0;
  function whenText(iso) {
    var m0 = typeof iso === "string" && /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    var d = m0 ? new Date(+m0[1], +m0[2] - 1, +m0[3], 12) : new Date(iso);
    if (isNaN(d.getTime())) return "unknown";
    var months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
    var h = d.getHours(), m = d.getMinutes();
    return months[d.getMonth()] + " " + d.getDate() + ", " + d.getFullYear() + ", " + ((h % 12) || 12) + ":" + (m < 10 ? "0" : "") + m + (h < 12 ? " AM" : " PM");
  }
  function noteCreated(name) {
    var bs = readBackupStatus();
    if (bs.status !== "ok" && bs.status !== "empty") return false;
    var d = bs.data; d.v = 1; d.created = { at: new Date().toISOString(), name: name };
    try { var cp = currentPairs(); if (cp) d.chip = { at: d.created.at, pairs: Array.prototype.slice.call(cp) }; } catch (e) { /* the chip uses the time */ }
    return writeBackupStatus(d);
  }
  // Read a picked file and say whether every current trip, log and trash, is in it. Saves no trips.
  function testBackupText(text, zipData) {
    if (typeof text !== "string" || text.length > MAX_CHARS) return { error: TOO_BIG };
    if (movedState() === "moved") return { error: MOVED_NOTE };   // this page's copy of the trips is out of date
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    var data;
    if (zipData) data = zipData;
    else { try { data = JSON.parse(text); } catch (e) { return { error: "That file isn't a Night Bite backup (it isn't JSON)." }; } }
    var list = Array.isArray(data) ? data : (data && typeof data === "object" && Array.isArray(data.entries) ? data.entries : null);
    if (!list || (data && data.app && data.app !== "the-night-bite")) return { error: "That file isn't a Night Bite backup." };
    if (!Array.isArray(data) && data.version !== undefined) {
      if (typeof data.version !== "number" || !isFinite(data.version) || data.version < 1) return { error: "That file isn't a Night Bite backup." };
      if (data.version > FILE_VERSION) return { error: "That backup was made by a newer version of the Log. This backup can't be checked. Reload this page to get the latest version, then try again." };
    }
    var fileTrash = !Array.isArray(data) && Array.isArray(data.trash) ? data.trash : [];
    if (list.length + fileTrash.length > MAX_TRIPS) return { error: "That backup has more trips than this page can open." };
    var cur = currentPairs();
    if (!cur) return { error: "The saved trips can't be read, so this file can't be tested against them." };
    var pool = [];
    list.concat(fileTrash).forEach(function (raw) {
      var c = clean(raw);
      if (c) pool.push(pairOf(c.entry));
    });
    var missing = missingCount(cur, pool);
    // the file's photos as [id, sum], each checked against its own bytes (a damaged photo counts as not there)
    var fp = !Array.isArray(data) && data.photos && typeof data.photos === "object" && !Array.isArray(data.photos) ? data.photos : null, photoPool = [];
    if (fp && PH) Object.keys(fp).forEach(function (id) { var sum = PH.fileSum(fp[id]); if (sum) photoPool.push([id, sum]); });
    return { total: cur.length, missing: missing, ok: missing === 0 && !cur.trashUnreadable && !cur.copiesKept, cur: cur,
      trashUnreadable: !!cur.trashUnreadable, copiesKept: !!cur.copiesKept, photoPool: photoPool };
  }
  // every photo the log and the trash name that is in the store here, as [id, sum]. Photos named but not here can't be in
  // any backup made on this phone, so they aren't counted.
  var photoSums = new Map();
  function currentPhotoPairs() {
    var st = readState(), tr = readTrash();
    if (!PH || st.status !== "ok" && st.status !== "empty") return Promise.resolve([]);
    var ids = photoIdsIn([st.entries, tr.status === "ok" ? tr.entries.map(stripTrash) : []]);
    if (!ids.length) return Promise.resolve([]);
    // a photo's sum never changes for its id, so sums already read are kept in memory: typing in the search box redraws
    // the list on every key, and reading every picture again each time would be slow. Ids not found are asked again.
    var need = ids.filter(function (id) { return !photoSums.has(id); });
    var pairs = function () { var out = []; ids.forEach(function (id) { if (photoSums.has(id)) out.push([id, photoSums.get(id)]); }); return out; };
    if (!need.length) return Promise.resolve(pairs());
    return PH.info(need).then(function (m) { m.forEach(function (x, id) { photoSums.set(id, x.sum); }); return pairs(); });
  }
  // Test my backup on a Night Bite Log File: its checksums were checked while reading; then the same trip and photo checks
  function testZip(z) {
    var r = testBackupText("", z.data);
    if (r.error) return Promise.resolve(r);
    r.tripOk = r.ok;
    var pool = [];
    Object.keys(z.photos).forEach(function (id) { var o = z.photos[id]; if (o.sum && PH && PH.sumOf(o.full) === o.sum) pool.push([id, o.sum]); });
    return currentPhotoPairs().then(function (mine) {
      r.photoTotal = mine.length; r.photoMissing = missingCount(mine, pool); r.photoPairs = mine;
      if (r.photoMissing) r.ok = false;
      delete r.photoPool;
      return r;
    }, function () { r.ok = false; r.photoError = true; delete r.photoPool; return r; });
  }
  // Test my backup with photos: the trips as before, and every photo here must be in the file with the same bytes
  function testBackupWithPhotos(text) {
    var r = testBackupText(text);
    if (r.error) return Promise.resolve(r);
    r.tripOk = r.ok;
    return currentPhotoPairs().then(function (mine) {
      r.photoTotal = mine.length; r.photoMissing = missingCount(mine, r.photoPool); r.photoPairs = mine;
      if (r.photoMissing) r.ok = false;
      delete r.photoPool;
      return r;
    }, function () { r.ok = false; r.photoError = true; delete r.photoPool; return r; });
  }
  function testResultText(r) {
    var base = testTripText(r);
    if (r.error || !r.total) return base;
    if (r.photoError) return r.tripOk ? ["All " + plural(r.total, "trip") + " on this phone, trash included, " + (r.total === 1 ? "is" : "are") + " in that file.", "The photos on this phone couldn't be read, so this backup can't be checked."]
      : [base, "The photos on this phone couldn't be read, so this backup can't be checked."];
    if (!r.photoTotal) return base;
    if (!r.photoMissing) return r.ok ? [base, r.photoTotal === 1 ? "The 1 photo is in it too." : "All " + r.photoTotal + " photos are in it too."] : base;
    var ph = r.photoMissing === 1 ? "1 photo on this phone is not in that file." : r.photoMissing + " photos on this phone are not in that file.";
    if (!r.missing && !r.trashUnreadable && !r.copiesKept) return ["All " + plural(r.total, "trip") + " on this phone, trash included, " + (r.total === 1 ? "is" : "are") + " in that file.", ph, "This backup is not checked.", "Save a new backup with the photos in it."];
    return [base, ph];
  }
  function testTripText(r) {
    if (r.tripOk !== undefined) { var c = {}; Object.keys(r).forEach(function (k) { c[k] = r[k]; }); c.ok = r.tripOk; delete c.tripOk; r = c; }
    if (r.error) return r.error;
    if (!r.total) return "There are no trips on this phone to check.";
    if (r.missing && (r.trashUnreadable || r.copiesKept)) return plural(r.missing, "trip") + " on this phone " + (r.missing === 1 ? "is" : "are") + " not in that file. " +
      (r.trashUnreadable ? "The trash can't be read" : "Unreadable text is kept on this phone") + ", so this backup can't be checked.";
    if (!r.ok && !r.missing && (r.trashUnreadable || r.copiesKept)) return "Every trip this page can read is in that file, but " +
      (r.trashUnreadable ? "the trash can't be read" : "unreadable text is kept on this phone") + ", so this backup can't be checked.";
    if (r.ok) return "All " + plural(r.total, "trip") + " on this phone, trash included, " + (r.total === 1 ? "is" : "are") + " in that file. This backup is checked.";
    return plural(r.missing, "trip") + " on this phone " + (r.missing === 1 ? "is" : "are") + " not in that file. This backup is not checked. Save a new backup.";
  }

  // persist(): ask the browser to try to keep this site's storage. Only after the first saved trip or a tap. The answer is
  // shown as the browser gave it. It is not a backup, and whether a browser grants it is up to the browser.
  var persistAsked = false;
  function showPersist(text) { var el = byId("log-persist"); if (el) { el.textContent = text; el.hidden = false; } }
  function askPersist() {
    var s = navigator.storage;
    persistAsked = true;
    if (!s || typeof s.persist !== "function") { showPersist("This browser can't tell us whether it will keep your trips. Keep a backup file."); return; }
    var done = function (granted) {
      showPersist(granted
        ? "The browser agreed to try to keep your trips on this phone. It can still clear them, so this is not a backup. Keep a backup file."
        : "The browser did not agree to keep your trips on this phone. It may clear them. Keep a backup file.");
    };
    try { s.persist().then(done, function () { showPersist("This browser couldn't answer whether it will keep your trips. Keep a backup file."); }); }
    catch (e) { showPersist("This browser couldn't answer whether it will keep your trips. Keep a backup file."); }
  }
  function askPersistOnce() { if (!persistAsked) askPersist(); }
  var testShown = null;   // the saved texts when the last test result was shown
  // hide the last test result once the trips or the trash changed, so it can't say "checked" about trips that changed
  function staleTestResult() {
    var out = byId("log-test-status");
    if (!testShown || !out || out.hidden) return;
    if (movedState() === "moved" || rawOf(STORAGE_KEY).raw !== testShown.list || rawOf(TRASH_KEY).raw !== testShown.trash) { out.hidden = true; out.textContent = ""; testShown = null; }
  }
  function initBackupStatus() {
    var testBtn = byId("log-test-btn"), testInput = byId("log-test-input"), pBtn = byId("log-persist-btn");
    if (testBtn && testInput) {
      testBtn.addEventListener("click", function () { testInput.value = ""; testInput.click(); });
      testInput.addEventListener("change", function () {
        var f = testInput.files && testInput.files[0];
        if (!f) return;
        var out = byId("log-test-status");
        var say = function (t) { if (out) { putText(out, t); out.hidden = false; } };
        if (f.size > MAX_ZIP_BYTES) { say(TOO_BIG); return; }
        testInput.value = "";
        readPicked(f).then(function (got) {
          if (got.error) { say(got.error); return; }
          var asked = { list: rawOf(STORAGE_KEY).raw, trash: rawOf(TRASH_KEY).raw };
          var run = got.zip ? testZip(got.zip) : testBackupWithPhotos(String(got.text));
          run.then(function (res) {
            var msg = [].concat(testResultText(res));
            // the trips changed while the photos were being read: say so rather than record a check of other trips
            if (rawOf(STORAGE_KEY).raw !== asked.list || rawOf(TRASH_KEY).raw !== asked.trash) { say("The saved trips changed while the file was being checked. Test it again."); return; }
            if (!res.error && res.ok && res.total) {
              var bs = readBackupStatus();
              if (bs.status === "unreadable" || bs.status === "blocked") msg.push("The record of your backups can't be read, so this result wasn't saved.");
              else {
                var cur = Array.prototype.slice.call(res.cur), d = bs.data; d.v = 1; d.checked = { at: new Date().toISOString(), trips: cur, photos: res.photoPairs || [] };
                if (!writeBackupStatus(d)) msg.push("The result couldn't be saved.");
              }
            }
            say(msg);
            testShown = asked;
            renderBackupStatus();
          });
        }, function () { say("Couldn't read that file."); });
      });
    }
    if (pBtn) pBtn.addEventListener("click", askPersist);
    renderBackupStatus();
  }


  /* ---------- edit a trip and its history (Slice 2) ---------- */
  function field(labelText, input) {
    var row = document.createElement("div"); row.className = "form-row";
    var id = "edit-" + input.name + "-" + Math.random().toString(36).slice(2, 7);
    input.id = id;
    var l = document.createElement("label"); l.htmlFor = id; l.textContent = labelText;
    row.appendChild(l); row.appendChild(input);
    return row;
  }
  function opt(sel, value, text) { var o = document.createElement("option"); o.value = value; o.textContent = text; sel.appendChild(o); }
  function waterIds() {
    if (!LAKES || !LAKES.all) return [LAKE];
    var order = Array.isArray(LAKES.order) ? LAKES.order.filter(function (id) { return own(LAKES.all, id); }) : Object.keys(LAKES.all);
    return order;
  }
  function spotsFor(lake) {
    var c = LAKES && LAKES.all && own(LAKES.all, lake) ? LAKES.all[lake] : null;
    return c && Array.isArray(c.spots) ? c.spots.slice() : [];
  }
  function fillSpots(sel, lake, current) {
    sel.textContent = "";
    opt(sel, "", "Choose…");
    var names = spotsFor(lake), cur = current || "";
    if (cur && names.indexOf(cur) < 0 && names.indexOf(spotName({ lake: lake, location: cur })) < 0) names.push(cur);
    names.concat(["Other public area"]).filter(function (n, i, a) { return a.indexOf(n) === i; }).forEach(function (n) { opt(sel, n, n); });
    var want = cur && names.indexOf(cur) < 0 ? spotName({ lake: lake, location: cur }) : cur;
    sel.value = want || "";
    if (sel.value !== (want || "")) sel.value = "";
  }
  function speciesNames() {
    var names = LAKES && LAKES.speciesNames ? LAKES.speciesNames : {};
    return Object.keys(names).map(function (k) { return names[k]; }).concat(OHIO_EXTRA, ["Other"]).filter(function (n, i, a) { return a.indexOf(n) === i; })
      .sort(function (a, b) { return a.localeCompare(b, "en"); });
  }
  function cardOf(el) { return el.closest(".trip-card"); }

  function openEdit(btn) {
    var card = cardOf(btn), panel = card && card.querySelector("[data-edit-panel]");
    if (!panel) return;
    if (!panel.hidden) { closeEdit(panel); return; }
    var id = btn.getAttribute("data-edit");
    refreshMem().then(function () {
      var st = readState(), at = findTrip(st, id);
      if (st.status !== "ok" || at < 0) { showSaveStatus("That trip isn't in the log any more."); renderList(); return; }
      buildEdit(panel, st.entries[at], st.raw);
      panel.hidden = false;
      btn.setAttribute("aria-expanded", "true");
      var f = panel.querySelector("select, input"); if (f) f.focus();
    });
  }
  function closeEdit(panel) {
    panel.hidden = true; panel.textContent = "";
    var card = cardOf(panel), b = card && card.querySelector("[data-edit]");
    if (b) { b.setAttribute("aria-expanded", "false"); b.focus(); }
  }
  function buildEdit(panel, e, raw) {
    panel.textContent = "";
    var form = document.createElement("form"); form.className = "form-block trip-edit"; form.noValidate = true;
    var h = document.createElement("h4"); h.textContent = "Edit this trip"; form.appendChild(h);

    var water = document.createElement("select"); water.name = "lake";
    var ids = waterIds();
    if (ids.indexOf(e.lake) < 0) ids = [e.lake].concat(ids);
    ids.forEach(function (id) { opt(water, id, lakeShort(id)); });
    water.value = e.lake;
    form.appendChild(field("Water", water));

    var date = document.createElement("input"); date.type = "date"; date.name = "date"; date.value = DAY_RE.test(e.date || "") ? e.date : "";
    form.appendChild(field("Date", date));

    var spot = document.createElement("select"); spot.name = "location";
    fillSpots(spot, e.lake, e.location);
    form.appendChild(field("Ramp or bank", spot));
    water.addEventListener("change", function () { fillSpots(spot, water.value, ""); });

    var bait = document.createElement("input"); bait.type = "text"; bait.name = "bait"; bait.maxLength = 120; bait.value = e.bait || "";
    form.appendChild(field("Bait", bait));
    var tacklePick = editTacklePicker(bait, e);
    if (tacklePick) form.appendChild(tacklePick);

    var sp = document.createElement("select"); sp.name = "species";
    opt(sp, "", "Choose…");
    var sn = speciesNames();
    if (e.species && sn.indexOf(e.species) < 0) sn.unshift(e.species);
    sn.forEach(function (n) { opt(sp, n, n); });
    sp.value = e.species || "";
    var spRow = field("Species", sp);
    var search = document.createElement("input"); search.type = "search"; search.className = "trip-edit-search";
    search.setAttribute("aria-label", "Search species"); search.placeholder = "Search species";
    search.autocomplete = "off";
    search.addEventListener("input", function () {
      var q = search.value.trim().toLowerCase();
      [].forEach.call(sp.options, function (o) { o.hidden = !!q && !!o.value && o.value !== sp.value && o.textContent.toLowerCase().indexOf(q) < 0; });
    });
    spRow.insertBefore(search, sp);
    form.appendChild(spRow);

    var pair = document.createElement("div"); pair.className = "form-row form-pair";
    var pl = document.createElement("span"); pl.className = "form-label"; pl.textContent = "Fish size, if you measured it"; pair.appendChild(pl);
    var pin = document.createElement("div"); pin.className = "form-pair-in"; pair.appendChild(pin);
    [["length", "Length, inches", "0.25", "99", "0.25"], ["weight", "Weight, pounds", "0.01", "200", "0.01"], ["girth", "Girth, inches", "0.25", "99", "0.25"]].forEach(function (d) {
      var w = document.createElement("div");
      var inp = document.createElement("input"); inp.type = "number"; inp.name = d[0]; inp.inputMode = "decimal"; inp.min = d[2]; inp.max = d[3]; inp.step = d[4];
      var v = sizeOf(e, d[0]); if (v) inp.value = String(v);
      var id = "edit-" + d[0] + "-" + Math.random().toString(36).slice(2, 7); inp.id = id;
      var l = document.createElement("label"); l.htmlFor = id; l.textContent = d[1];
      w.appendChild(l); w.appendChild(inp); pin.appendChild(w);
    });
    form.appendChild(pair);

    var disp = document.createElement("select"); disp.name = "disposition";
    opt(disp, "", "Choose…");
    var dn = ["Released", "Kept (1)", "Kept (2)", "Kept (other)", "No fish"];
    if (e.disposition && dn.indexOf(e.disposition) < 0) dn.push(e.disposition);
    dn.forEach(function (n) { opt(disp, n, n); });
    disp.value = e.disposition || "";
    form.appendChild(field("Keep / release", disp));

    var notes = document.createElement("textarea"); notes.name = "notes"; notes.maxLength = 500; notes.value = e.notes || "";
    form.appendChild(field("Notes", notes));

    // photos: the ones on the trip, each with Remove, plus new ones
    var keepPhotos = photoIdsOf(e).slice(), newRecs = [], removedPhotos = [];
    var prow = document.createElement("div"); prow.className = "form-row log-photo-row";
    var ph = document.createElement("span"); ph.className = "form-label"; ph.textContent = "Photos"; prow.appendChild(ph);
    var grid = document.createElement("div"); grid.className = "log-photo-pending trip-edit-photos"; prow.appendChild(grid);
    var pstat = document.createElement("p"); pstat.className = "meta log-io-status"; pstat.setAttribute("role", "status");
    var addLab = document.createElement("label"); addLab.className = "btn btn-ghost log-photo-pick"; addLab.textContent = "Add photos";
    var file = document.createElement("input"); file.type = "file"; file.accept = "image/*"; file.multiple = true; file.className = "log-photo-file"; file.tabIndex = -1;
    var fid = "edit-photos-" + Math.random().toString(36).slice(2, 7); file.id = fid; addLab.htmlFor = fid; addLab.setAttribute("role", "button"); addLab.tabIndex = 0;
    addLab.addEventListener("keydown", function (ev) { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); file.value = ""; file.click(); } });
    function drawPhotos() {
      grid.textContent = "";
      keepPhotos.forEach(function (pid, i) {
        var fig = document.createElement("figure"); fig.setAttribute("data-edit-photo", pid);
        var img = document.createElement("img"); img.alt = "Photo " + (i + 1); img.width = 72; img.height = 72; fig.appendChild(img);
        if (PH) PH.get([pid]).then(function (m) { var r = m.get(pid); if (r) img.src = PH.dataUrl(r.thumb || r.full, "image/jpeg"); }, function () {});
        var rm = mkBtn("Remove", true, function () { keepPhotos.splice(keepPhotos.indexOf(pid), 1); removedPhotos.push(pid); drawPhotos(); });
        rm.setAttribute("aria-label", "Remove photo " + (i + 1));
        fig.appendChild(rm); grid.appendChild(fig);
      });
      newRecs.forEach(function (rec, i) {
        var fig = document.createElement("figure");
        var img = document.createElement("img"); img.src = PH.dataUrl(rec.thumb, "image/jpeg"); img.alt = "New photo " + (i + 1); img.width = 72; img.height = 72; fig.appendChild(img);
        var rm = mkBtn("Remove", true, function () { newRecs.splice(newRecs.indexOf(rec), 1); drawPhotos(); });
        rm.setAttribute("aria-label", "Remove new photo " + (i + 1));
        fig.appendChild(rm); grid.appendChild(fig);
      });
      grid.hidden = !keepPhotos.length && !newRecs.length;
    }
    drawPhotos();
    if (PH && PH.supported()) { prow.appendChild(addLab); prow.appendChild(file); }
    var hints = document.createElement("div"); hints.className = "log-photo-hints"; hints.setAttribute("role", "status"); hints.hidden = true;
    prow.appendChild(hints);
    prow.appendChild(pstat); pstat.hidden = true;
    file.addEventListener("change", function () {
      var files = Array.prototype.slice.call(file.files || []); file.value = "";
      var over = 0;
      files.reduce(function (pr, f) {
        return pr.then(function () {
          if (keepPhotos.length + newRecs.length >= MAX_PHOTOS) { over++; return; }
          return PH.prepare(f, new Set(keepPhotos.concat(newRecs.map(function (r) { return r.id; }))), prepOpts()).then(function (rec) { newRecs.push(rec); }, function () {
            pstat.textContent = "1 photo couldn't be read, so it wasn't added."; pstat.hidden = false;
          });
        });
      }, Promise.resolve()).then(function () {
        if (over) { pstat.textContent = "A trip can have up to 6 photos."; pstat.hidden = false; }
        drawPhotos();
        suggestFromPhotos({ date: date, spot: spot, lake: function () { return water.value; }, dateTouched: function () { return true; }, box: hints }, newRecs);
      });
    });
    form.appendChild(prow);

    var err = document.createElement("p"); err.className = "meta log-io-status"; err.setAttribute("role", "alert"); err.hidden = true;
    var acts = document.createElement("div"); acts.className = "form-actions";
    var save = document.createElement("button"); save.type = "submit"; save.className = "btn"; save.textContent = "Save changes";
    var cancel = mkBtn("Cancel", true, function () { closeEdit(panel); });
    acts.appendChild(save); acts.appendChild(cancel);
    form.appendChild(acts); form.appendChild(err);
    panel.appendChild(form);

    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      if (save.disabled) return;
      function bad(t) { err.textContent = t; err.hidden = false; }
      if (!date.value) { bad("Choose a date."); return; }
      if (!sp.value) { bad("Choose a species."); return; }
      save.disabled = true;
      var vals = {
        lake: water.value, date: date.value, location: spot.value, bait: bait.value.trim(), species: sp.value,
        disposition: disp.value, notes: notes.value.trim()
      };
      vals.lureId = tacklePick ? tacklePick.picked() : (e.lureId && vals.bait === (e.bait || "") ? e.lureId : null);
      if (vals.lureId && vals.lureId !== e.lureId) markTackleUsed(vals.lureId);
      ["length", "weight", "girth"].forEach(function (k) {
        var inp = form.querySelector('[name="' + k + '"]');
        vals[k] = sizeOf({ v: String(inp.value || "") }, "v");
      });
      var put = newRecs.length ? PH.put(newRecs) : Promise.resolve();
      put.then(function () {
        return saveEdit(String(e.id), vals, keepPhotos.concat(newRecs.map(function (r) { return r.id; })), raw);
      }, function () { return { ok: false, photo: true }; }).then(function (res) {
        save.disabled = false;
        if (!res.ok) {
          if (newRecs.length) removeLoosePhotos(newRecs.map(function (r) { return r.id; }));
          if (res.photo) bad("The photos couldn't be saved, so the trip wasn't changed.");
          else putText(err, failText(res.reason, "edit")), err.hidden = false;
          return;
        }
        if (removedPhotos.length) removeLoosePhotos(removedPhotos);
        showSaveStatus("");
        renderList();
        showToast(res.same ? "Nothing was changed." : "Changes saved.");
      });
    });
  }

  // Save an edited trip: same id and createdAt, updatedAt set, the old state kept in its history.
  function saveEdit(id, vals, photos, raw) {
    return refreshMem().then(function () {
      var st = readState();
      if (st.status === "unreadable" || st.status === "blocked") return { ok: false, reason: st.status };
      if (raw !== undefined && st.raw !== raw) return { ok: false, reason: "changed" };
      var at = findTrip(st, id);
      if (at < 0) return { ok: false, reason: "changed" };
      var old = st.entries[at], next = cloneTrip(old);
      ["lake", "date", "location", "bait", "species", "disposition", "notes"].forEach(function (k) { next[k] = vals[k]; });
      ["length", "weight", "girth"].forEach(function (k) { if (vals[k]) next[k] = vals[k]; else delete next[k]; });
      if (photos.length) next.photos = photos.slice(); else delete next.photos;
      if (own(vals, "lureId")) { if (vals.lureId) next.lureId = vals.lureId; else delete next.lureId; }
      if (own(next, "fate")) next.fate = keptOf(next) ? "kept" : "released";
      if (next.needsDetails && (next.bait || photoIdsOf(next).length || next.notes || next.length || next.weight || next.girth)) delete next.needsDetails;
      var restamp = false;
      if (COND && (next.lake !== old.lake || next.date !== old.date)) {
        // the date or water changed: the old conditions belong to the old date and water, so work them out again
        next.conditions = COND.fresh(next.lake, next.date, timeForEdit(next, old), next.location || "", next.spotFrom === "gps" && next.lake === old.lake ? "gps" : null);
        next.conditions.stamp = newId(null);
        restamp = true;
      } else if (next.conditions && typeof next.conditions === "object" && next.location !== old.location) {
        next.conditions = cloneTrip(next.conditions); next.conditions.spot = next.location || "";
        if (next.spotFrom === "gps" && next.location !== old.location) { delete next.conditions.spotFrom; delete next.spotFrom; }
      }
      if (JSON.stringify(next) === JSON.stringify(old)) return { ok: true, same: true };
      next.updatedAt = new Date().toISOString();
      var list = st.entries.slice(); list[at] = next;
      return saveEntries(list, st.raw, historyWith(old, "edit")).then(function (r) { if (r.ok) { noteChanged(); if (restamp) fillLater(id); } return r; });
    });
  }

  function toggleHistory(btn) {
    var card = cardOf(btn), panel = card && card.querySelector("[data-history-panel]");
    if (!panel) return;
    if (!panel.hidden) { panel.hidden = true; panel.textContent = ""; btn.setAttribute("aria-expanded", "false"); return; }
    var id = btn.getAttribute("data-history");
    refreshMem().then(function () {
      var vs = historyOf(id);
      panel.textContent = "";
      var h = document.createElement("h4"); h.textContent = "Earlier versions"; panel.appendChild(h);
      if (!vs.length) panel.appendChild(mkP("No earlier versions."));
      vs.forEach(function (v, i) {
        var row = document.createElement("div"); row.className = "trip-version";
        var t = v.trip;
        row.appendChild(mkP(whenText(v.at), "trip-version-when"));
        var bits = [lakeShort(t.lake), dateLabel(t.date), t.species || "Unknown"];
        var sz = [sizeOf(t, "length") ? sizeOf(t, "length") + " in" : "", sizeOf(t, "weight") ? sizeOf(t, "weight") + " lb" : ""].filter(Boolean).join(", ");
        if (sz) bits.push(sz);
        var nph = photoIdsOf(t).length;
        var sum = mkP(bits.join(" · "));
        if (nph) { sum.appendChild(document.createTextNode(" · ")); var ps = document.createElement("span"); ps.textContent = nph === 1 ? "1 photo" : nph + " photos"; sum.appendChild(ps); }
        row.appendChild(sum);
        if (t.notes) row.appendChild(mkP(t.notes, "meta"));
        var rb = mkBtn("Restore", true, function () { restoreVersion(id, i); });
        rb.setAttribute("aria-label", "Restore");
        row.appendChild(rb);
        panel.appendChild(row);
      });
      panel.hidden = false;
      btn.setAttribute("aria-expanded", "true");
    });
  }
  // Roll back to an earlier version. The state before the rollback goes into the history first, so nothing is lost.
  function restoreVersion(id, i) {
    return refreshMem().then(function () {
      var st = readState();
      if (st.status === "unreadable" || st.status === "blocked") { showSaveStatus(failText(st.status, "edit")); return; }
      var at = findTrip(st, id), vs = historyOf(id);
      if (at < 0 || !vs[i]) { showSaveStatus("That version isn't there any more."); renderList(); return; }
      var cur = st.entries[at], back = cloneTrip(vs[i].trip);
      back.id = cur.id;
      if (own(cur, "createdAt")) back.createdAt = cur.createdAt; else delete back.createdAt;
      back.updatedAt = new Date().toISOString();
      var list = st.entries.slice(); list[at] = back;
      return saveEntries(list, st.raw, historyWith(cur, "restore")).then(function (r) {
        if (!r.ok) { showSaveStatus(failText(r.reason, "edit")); renderList(); return; }
        noteChanged();
        showSaveStatus("");
        renderList();
        showToast("Earlier version restored.");
      });
    });
  }

  /* ---------- backup and storage status chip (Slice 2) ---------- */
  var CHANGED_KEY = "nightbite-log-changed-v1";   // when a trip was last edited, removed, brought back or imported
  function noteChanged() { try { localStorage.setItem(CHANGED_KEY, new Date().toISOString()); } catch (e) { /* the chip falls back to updatedAt */ } }
  function chipState() {
    var st = readState(), tr = readTrash();
    if (storeError || st.status === "blocked") return ["red", "Storage warning"];
    if (st.status === "unreadable") return ["red", "Storage warning"];
    var trips = st.entries.concat(tr.status === "ok" ? tr.entries : []);
    if (!trips.length) return ["none", "No trips saved yet"];
    var bs = readBackupStatus(), d = bs.status === "ok" || bs.status === "empty" ? bs.data : {};
    var at = d.created && d.created.at ? Date.parse(d.created.at) : NaN;
    if (d.checked && d.checked.at && !(at >= Date.parse(d.checked.at))) at = Date.parse(d.checked.at);
    if (!(at > 0)) return ["red", "Not backed up"];
    if (Date.now() - at > 30 * 86400000) return ["amber", "Backup needed"];
    var changed = Date.parse(lsRaw(CHANGED_KEY) || "");
    trips.forEach(function (e) { var u = Date.parse(e.updatedAt || ""); if (u > changed || !(changed > 0)) changed = u > 0 ? Math.max(u, changed > 0 ? changed : 0) : changed; });
    if (changed > at) return ["amber", "Backup needed"];
    // a trip added after the backup has an id with its time: user-<time>-<random>
    var newer = trips.some(function (e) { var m = /^user-(\d{12,14})-/.exec(String(e.id)); return m && +m[1] > at; });
    if (newer) return ["amber", "Backup needed"];
    if (d.chip && Array.isArray(d.chip.pairs)) {
      var cur = currentPairs();
      if (cur && (missingCount(cur, d.chip.pairs) || missingCount(d.chip.pairs, cur))) return ["amber", "Backup needed"];
    }
    return ["green", "Backed up"];
  }
  function renderChip() {
    var c = byId("log-chip");
    if (!c) return;
    var s = chipState();
    c.setAttribute("data-state", s[0]);
    c.textContent = s[1];
  }
  function showStoreNote() {
    var n = byId("log-store-note");
    if (!n) return;
    if (mem.mode === "idb") { n.hidden = true; n.textContent = ""; return; }
    n.textContent = mem.stale
      ? "This browser won't open the larger storage where your trips were moved, so this page shows the older copy saved before the move. Nothing can be changed until the larger storage opens again."
      : "This browser won't let the Log use its larger storage, so your trips are kept in the smaller storage instead. Everything works, but a very large log can fill it. Save a backup now and then.";
    n.hidden = false;
  }
  function initChip() {
    var c = byId("log-chip");
    if (!c) return;
    c.addEventListener("click", function () {
      var b = byId("log-backup");
      if (!b) return;
      if (byId("my-trips") && byId("my-trips").hidden) selectTab("logbook");
      b.open = true;
      b.scrollIntoView({ block: "start" });
      var sm = b.querySelector("summary"); if (sm) sm.focus({ preventScroll: true });
    });
  }
  // Boot
  // "This lake" and "All lakes" chips: one filter for the community list and your private trips
  function initLakeFilter() {
    var chips = document.querySelectorAll("[data-log-filter]");
    chips.forEach(function (c) {
      c.addEventListener("click", function () {
        window.NightBiteLogFilter = c.getAttribute("data-log-filter");
        chips.forEach(function (o) { o.setAttribute("aria-pressed", o === c ? "true" : "false"); });
        renderList();
        try { document.dispatchEvent(new CustomEvent("nightbite:log-filter")); } catch (e) {}
      });
    });
  }
  // the spot list follows the lake (Hoover keeps the list in the page markup)
  function lakeSpots() {
    if (LAKE === "hoover" || !LK) return;
    [["location", "Other / not sure"], ["c-ramp", "Other public / not sure"]].forEach(function (pair) {
      var sel = document.getElementById(pair[0]);
      if (!sel) return;
      sel.textContent = "";
      var o = document.createElement("option"); o.value = ""; o.textContent = "Choose…"; sel.appendChild(o);
      LK.cfg.spots.concat([pair[1]]).forEach(function (name) {
        var op = document.createElement("option"); op.textContent = name; sel.appendChild(op);
      });
    });
    ["c-species"].forEach(function (id) {
      var sel = document.getElementById(id);
      if (!sel || !LAKES.speciesNames) return;
      sel.textContent = "";
      var o = document.createElement("option"); o.value = ""; o.textContent = "Choose…"; sel.appendChild(o);
      LK.cfg.species.map(function (k) { return LAKES.speciesNames[k]; }).concat(["Other"]).forEach(function (name) {
        var op = document.createElement("option"); op.value = name; op.textContent = name; sel.appendChild(op);
      });
    });
  }

  // Species picker on the Add a trip form (Slice 1b). The <select id="species"> stays the form's field, so saving,
  // required checks and old trips work as before; with JavaScript the picker below replaces it on screen.
  // Order: this water's species (from its list in js/lakes.js), then every Ohio species the site knows, then Other.
  // "Trout" comes from the site's Trout species page; it isn't in any water's list. Species names stay in English.
  var OHIO_EXTRA = ["Trout"];
  function speciesPicker() {
    var sel = byId("species"), pick = byId("species-pick");
    if (!sel || !pick || !LK || !LK.cfg || !LAKES || !LAKES.speciesNames) return;
    var names = LAKES.speciesNames;
    var lake = (LK.cfg.species || []).map(function (k) { return names[k]; }).filter(Boolean);
    var all = Object.keys(names).map(function (k) { return names[k]; }).concat(OHIO_EXTRA)
      .filter(function (n, i, a) { return a.indexOf(n) === i; }).sort(function (a, b) { return a.localeCompare(b, "en"); });
    var rest = all.filter(function (n) { return lake.indexOf(n) < 0; });

    // the select holds every choice, this water's first, then the others, Other last
    var keep = sel.value;
    sel.textContent = "";
    var o = document.createElement("option"); o.value = ""; o.textContent = "Choose…"; sel.appendChild(o);
    lake.concat(rest, ["Other"]).forEach(function (name) { var op = document.createElement("option"); op.value = name; op.textContent = name; sel.appendChild(op); });
    sel.value = keep;

    var btn = byId("species-pick-btn"), val = byId("species-pick-val"), panel = byId("species-pick-panel");
    var lakeList = byId("species-lake-list"), allList = byId("species-all-list"), otherList = byId("species-other-list");
    var search = byId("species-search"), none = byId("species-none"), lakeH = byId("species-lake-h");
    var label = document.querySelector('label[for="species"]');
    if (label && !label.id) label.id = "species-label";
    // the label points at the visible picker button, not the unseen select (which sits at the top of the page)
    if (label) label.htmlFor = "species-pick-btn";
    btn.setAttribute("aria-labelledby", (label ? "species-label " : "") + "species-pick-val");

    function option(name) {
      var b = document.createElement("button");
      b.type = "button"; b.className = "species-opt"; b.setAttribute("aria-pressed", "false");
      b.setAttribute("data-species", name);
      // species names stay English, so they read left to right; "Other" is translated, so it follows the page
      if (name !== "Other") { b.setAttribute("dir", "ltr"); b.lang = "en"; }
      b.textContent = name;
      b.addEventListener("click", function () { choose(name); });
      return b;
    }
    lake.forEach(function (n) { lakeList.appendChild(option(n)); });
    rest.forEach(function (n) { allList.appendChild(option(n)); });
    otherList.appendChild(option("Other"));

    function mark() {
      var v = sel.value;
      pick.querySelectorAll(".species-opt").forEach(function (b) { b.setAttribute("aria-pressed", b.getAttribute("data-species") === v ? "true" : "false"); });
      val.textContent = v || "Choose…";
      btn.classList.toggle("is-empty", !v);
    }
    function shown() {
      return [].slice.call(pick.querySelectorAll(".species-opt")).filter(function (b) { return !b.hidden && !b.parentNode.hidden; });
    }
    function norm(s) { return String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim(); }
    function filter() {
      var q = norm(search.value), words = q ? q.split(" ") : [], n = 0;
      [].forEach.call(lakeList.children, function (b) {
        var t = norm(b.textContent); b.hidden = !words.every(function (w) { return t.indexOf(w) >= 0; });
      });
      [].forEach.call(allList.children, function (b) {
        var t = norm(b.textContent); b.hidden = !words.every(function (w) { return t.indexOf(w) >= 0; }); if (!b.hidden) n++;
      });
      var lakeShown = [].some.call(lakeList.children, function (b) { return !b.hidden; });
      lakeList.hidden = !lakeShown; lakeH.hidden = !lakeShown;
      allList.hidden = n === 0;
      // the note stays in the page and only its text changes, so screen readers read it out
      none.textContent = words.length && n === 0 && !lakeShown ? "No species match that search." : "";
    }
    function open(focusFirst) {
      panel.hidden = false; btn.setAttribute("aria-expanded", "true");
      if (focusFirst) search.focus();
    }
    function close(refocus) {
      panel.hidden = true; btn.setAttribute("aria-expanded", "false");
      if (refocus) btn.focus();
    }
    function choose(name) {
      sel.value = name;
      try { sel.dispatchEvent(new Event("change", { bubbles: true })); } catch (e) {}
      mark(); close(true);
    }
    btn.addEventListener("click", function () { if (panel.hidden) open(false); else close(false); });
    btn.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && !panel.hidden) { e.preventDefault(); close(false); return; }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); open(false); var s = shown(); var t = s.filter(function (b) { return b.getAttribute("aria-pressed") === "true"; })[0] || (e.key === "ArrowDown" ? s[0] : s[s.length - 1]); if (t) t.focus(); }
    });
    search.addEventListener("input", filter);
    search.addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); var s = shown().filter(function (b) { return b.getAttribute("data-species") !== "Other"; }); if (s.length === 1) choose(s[0].getAttribute("data-species")); }
      else if (e.key === "ArrowDown") { e.preventDefault(); var f = shown().filter(function (b) { return !lakeList.contains(b); })[0] || shown()[0]; if (f) f.focus(); }
    });
    panel.addEventListener("keydown", function (e) {
      var s = shown(), i = s.indexOf(document.activeElement);
      if (e.key === "Escape") { e.preventDefault(); close(true); }
      else if (i >= 0 && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); var t = s[e.key === "ArrowDown" ? Math.min(i + 1, s.length - 1) : i - 1]; if (t) t.focus(); else search.focus(); }
      else if (i >= 0 && e.key === "Home") { e.preventDefault(); s[0].focus(); }
      else if (i >= 0 && e.key === "End") { e.preventDefault(); s[s.length - 1].focus(); }
    });
    pick.addEventListener("focusout", function (e) { if (!panel.hidden && e.relatedTarget && !pick.contains(e.relatedTarget)) close(false); });
    document.addEventListener("click", function (e) { if (!panel.hidden && !pick.contains(e.target)) close(false); });
    sel.addEventListener("change", mark);
    // saving with no species: a short line under the picker, read out as an alert, cleared once a species is picked
    var err = byId("species-err");
    function clearErr() { if (err) err.textContent = ""; btn.removeAttribute("aria-describedby"); }
    function showErr() { if (!err) return; err.textContent = ""; err.textContent = "Choose a species"; btn.setAttribute("aria-describedby", "species-err"); }
    sel.addEventListener("invalid", function (e) { e.preventDefault(); btn.setAttribute("aria-invalid", "true"); showErr(); btn.focus(); });
    var form = byId("trip-form");
    if (form) form.addEventListener("reset", function () { setTimeout(function () { search.value = ""; filter(); mark(); btn.removeAttribute("aria-invalid"); clearErr(); close(false); }, 0); });
    sel.addEventListener("change", function () { if (sel.value) { btn.removeAttribute("aria-invalid"); clearErr(); } });

    sel.classList.add("species-native"); sel.setAttribute("tabindex", "-1"); sel.setAttribute("aria-hidden", "true");
    pick.hidden = false;
    filter(); mark();
  }

  // the GitHub trip form opens with this lake already picked (its Lake dropdown uses the full lake names)
  function issueLake() {
    var name = LK && LK.cfg && LK.cfg.name;
    if (!name) return;
    document.querySelectorAll('a[href*="template=trip-report.yml"]').forEach(function (a) {
      try { var u = new URL(a.href); u.searchParams.set("lake", name); a.href = u.href; } catch (e) {}
    });
  }

  // log.html and js/log.js are one release. If an old copy of the page (from a cache) is running this script, the places that
  // show a failure, a question, the undo or the trash aren't there, so nothing that changes trips is wired: the page only
  // shows the trips and says to reload.
  var NEEDED_MARKUP = ["log-guard", "log-save-status", "log-toast", "log-io-actions", "log-trash", "log-trash-list", "log-ask-clear",
    "log-photo-input", "log-photo-pending", "log-photo-viewer", "log-ask-photo"];
  function staleMarkup() {
    return NEEDED_MARKUP.some(function (id) { return !byId(id); });
  }
  function holdOutOfDatePage() {
    var list = byId("log-list");
    if (list && list.parentNode) {
      var note = document.createElement("p"); note.className = "meta"; note.setAttribute("role", "alert");
      note.textContent = "This page is out of date. Reload it before you change your trips.";
      list.parentNode.insertBefore(note, list);
    }
    ["clear-user-entries", "log-import-btn", "log-export", "log-test-btn", "log-persist-btn", "log-photo-btn"].forEach(function (id) { var b = byId(id); if (!b) return; if (b.tagName === "LABEL") { b.setAttribute("aria-disabled", "true"); b.removeAttribute("for"); b.tabIndex = -1; } else b.disabled = true; });
    var form = byId("trip-form");
    if (form) {
      form.addEventListener("submit", function (e) { e.preventDefault(); });
      [].forEach.call(form.querySelectorAll("button, input[type=submit]"), function (b) { b.disabled = true; });
    }
  }
  function bootLog() {
    window.NightBiteLogFilter = window.NightBiteLogFilter || "lake";
    lakeSpots();
    speciesPicker();
    issueLake();
    initLakeFilter();
    initFind();
    snapAll().then(function (l) { snapRemember(l); }, function () {}).then(function () { renderSnapshots(); sweepPhotos(); });
    renderList();
    if (staleMarkup()) holdOutOfDatePage();
    else { initForm(); initPhotoPicker(); initPhotoSettings(); initGallery(); initViewer(); initBackup(); initBackupStatus(); initChip();  initQuick(); initSpots(); initGear(); initStats(); initShareTrip(); openCatchFromLakePage(); }
    catchUpSoon(1500);
  }
  if (document.getElementById("log-list")) storeReady().then(bootLog, bootLog);
  document.addEventListener("nb-lang", function () { if (document.getElementById("log-list")) renderList(); });

  /* ---------- Slice 5: quick catch, fishing trips, Trips tab ---------- */
  // A quick catch is an ordinary entry (same list, same card) with a few extra fields: quick, caughtAt, count,
  // tripId, tripStart, needsDetails. A fishing trip is the set of entries with the same tripId; when it is ended, tripEnd
  // is written on each of them. A trip with no fish is one entry with disposition "No fish", noFish true and its own
  // tripId. So trips ride along with the entries through edit, history, trash, snapshots and both backups, and older
  // readers keep the extra fields without showing them. Old entries are never rewritten; the Trips tab groups the ones
  // without a tripId by water and day for display only.
  var QUICK_KEY = "nightbite-log-quick-prefs", NOW_KEY = "nightbite-log-fishing-now";
  var UNDO_MS = 8000, TRIP_GAP_MS = 12 * 60 * 60 * 1000;
  var quickLast = null, undoTimer = null;

  function quickPrefs() {
    var p = { fate: "released", recent: [] };
    try {
      var v = JSON.parse(localStorage.getItem(QUICK_KEY) || "null");
      if (v && typeof v === "object") {
        if (v.fate === "kept" || v.fate === "released") p.fate = v.fate;
        if (Array.isArray(v.recent)) p.recent = v.recent.filter(function (s) { return typeof s === "string" && s; }).slice(0, 6);
      }
    } catch (e) { /* defaults */ }
    return p;
  }
  function saveQuickPrefs(p) {
    try {
      var next = JSON.stringify({ fate: p.fate === "kept" ? "kept" : "released", recent: (p.recent || []).slice(0, 6) });
      if (localStorage.getItem(QUICK_KEY) !== next) localStorage.setItem(QUICK_KEY, next);
    } catch (e) { /* not remembered; still works on this visit */ }
  }
  function nowTrip() {
    try {
      var v = JSON.parse(localStorage.getItem(NOW_KEY) || "null");
      return v && typeof v.id === "string" && v.id ? v : null;
    } catch (e) { return null; }
  }
  function setNowTrip(v) {
    try {
      if (v) { var t = JSON.stringify(v); if (localStorage.getItem(NOW_KEY) !== t) localStorage.setItem(NOW_KEY, t); }
      else if (localStorage.getItem(NOW_KEY) !== null) localStorage.removeItem(NOW_KEY);
    } catch (e) { /* the trip still groups by tripId on the entries */ }
  }
  function localIso(d) {
    var off = -d.getTimezoneOffset(), a = Math.abs(off);
    return d.getFullYear() + "-" + z2(d.getMonth() + 1) + "-" + z2(d.getDate()) + "T" + z2(d.getHours()) + ":" + z2(d.getMinutes()) + ":" + z2(d.getSeconds()) +
      (off >= 0 ? "+" : "-") + z2(Math.floor(a / 60)) + ":" + z2(a % 60);
  }
  function timeLabel(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    try { return d.toLocaleTimeString(document.documentElement.lang || "en", { hour: "numeric", minute: "2-digit" }); }
    catch (e) { return z2(d.getHours()) + ":" + z2(d.getMinutes()); }
  }
  function span(text, keep) {
    var s = document.createElement("span"); s.textContent = text;
    if (keep) s.setAttribute("data-nb-keep", "");
    return s;
  }
  // a sentence made of pieces, each its own text node so each piece can be translated
  function putParts(el, parts) {
    el.textContent = "";
    parts.forEach(function (p, i) {
      if (i && p.t !== "." && p.t.charAt(0) !== "," && p.t !== ")") el.appendChild(document.createTextNode(" "));
      el.appendChild(span(p.t, p.keep));
    });
  }
  function fateText(fate, count) {
    if (fate === "kept") return count === 1 ? "Kept (1)" : count === 2 ? "Kept (2)" : "Kept (other)";
    return "Released";
  }
  // kept or released lives in disposition, the field every entry, the Edit form and the cards already use
  function keptOf(e) { return /^kept/i.test(String(e && e.disposition || "")); }
  function isNoFish(e) { return e && (e.noFish === true || e.disposition === "No fish"); }
  function countOf(e) { var n = e && e.count; return typeof n === "number" && n >= 1 ? Math.floor(n) : 1; }

  // lake and spot for a new quick catch: what the last entry used, else the water this page is for
  function lastPlace() {
    var list = loadEntries(), last = null;
    list.forEach(function (e) { if (!last || String(e.caughtAt || e.createdAt || e.date || "") >= String(last.caughtAt || last.createdAt || last.date || "")) last = e; });
    if (!last && list.length) last = list[list.length - 1];
    var lake = last && typeof last.lake === "string" && knownLake(last.lake) ? last.lake : LAKE;
    return { lake: lake, spot: last && last.lake === lake && typeof last.location === "string" ? last.location : "" , last: last };
  }
  function fillLakeSelect(sel, lake) {
    sel.textContent = "";
    var ids = waterIds();
    if (ids.indexOf(lake) < 0) ids = [lake].concat(ids);
    ids.forEach(function (id) { opt(sel, id, lakeShort(id)); });
    sel.value = lake;
  }
  function lakeSpecies(lake) {
    var c = LAKES && LAKES.all && own(LAKES.all, lake) ? LAKES.all[lake] : null;
    var names = LAKES && LAKES.speciesNames ? LAKES.speciesNames : {};
    return c && Array.isArray(c.species) ? c.species.map(function (k) { return names[k]; }).filter(Boolean) : [];
  }
  function chip(name, onPick) {
    var b = document.createElement("button");
    b.type = "button"; b.className = "log-species-chip"; b.setAttribute("data-species", name);
    if (name !== "Other") { b.setAttribute("dir", "ltr"); b.lang = "en"; }
    b.textContent = name;
    b.addEventListener("click", function () { onPick(name); });
    return b;
  }
  function renderQuickChips() {
    var box = byId("log-quick-chips"), more = byId("log-quick-chips-more"), lakeSel = byId("log-quick-lake");
    if (!box || !more) return;
    var lake = lakeSel.value || LAKE, p = quickPrefs();
    var mine = lakeSpecies(lake), all = speciesNames();
    var top = p.recent.filter(function (n) { return all.indexOf(n) >= 0; });
    var first = top.concat(mine.filter(function (n) { return top.indexOf(n) < 0; }));
    if (!first.length) first = all.filter(function (n) { return n !== "Other"; }).slice(0, 8);
    var rest = all.filter(function (n) { return first.indexOf(n) < 0; });
    box.textContent = ""; more.textContent = "";
    first.forEach(function (n) { box.appendChild(chip(n, quickSave)); });
    rest.forEach(function (n) { more.appendChild(chip(n, quickSave)); });
  }
  var quickHereLake = false;   // Slice 9: opened from a lake page's "Log a catch here", so use this page's lake
  function openQuick() {
    var panel = byId("log-catch-panel"), btn = byId("log-catch");
    if (!panel) return;
    var lp = lastPlace(), lakeSel = byId("log-quick-lake"), spotSel = byId("log-quick-spot");
    if (quickHereLake) lp = { lake: LAKE, spot: lp.lake === LAKE ? lp.spot : "" };
    quickHereLake = false;
    fillLakeSelect(lakeSel, lp.lake);
    fillSpots(spotSel, lp.lake, lp.spot);
    renderQuickChips();
    quickTackle = null; renderQuickTackle();
    panel.hidden = false; btn.setAttribute("aria-expanded", "true");
    var first = byId("log-quick-chips").querySelector("button");
    if (first) first.focus({ preventScroll: true });
  }
  function closeQuick() {
    var panel = byId("log-catch-panel"), btn = byId("log-catch");
    if (panel) panel.hidden = true;
    if (btn) btn.setAttribute("aria-expanded", "false");
  }

  // which fishing trip a new catch joins: the open one, if it is on the same water and was started in the last 12 hours
  function tripForCatch(lake, now) {
    var t = nowTrip();
    if (t && t.lake === lake && now.getTime() - Date.parse(t.startAt) < TRIP_GAP_MS && Date.parse(t.startAt) <= now.getTime() + 60000) {
      var live = loadEntries().some(function (e) { return e.tripId === t.id; });
      if (live) return { id: t.id, startAt: t.startAt, fresh: false };
    }
    var taken = idSet(loadEntries());
    return { id: "trip-" + newId(taken), startAt: localIso(now), fresh: true };
  }

  function quickSave(species) {
    var lakeSel = byId("log-quick-lake"), spotSel = byId("log-quick-spot");
    var lake = lakeSel.value || LAKE, spot = spotSel.value || "", p = quickPrefs(), now = new Date();
    closeQuick();
    return refreshMem().then(function () {
      var st = readState();
      if (st.status === "unreadable" || st.status === "blocked") { showSaveStatus(failText(st.status, "save")); return; }
      var trip = tripForCatch(lake, now);
      var entries = st.entries, taken = idSet(entries), tr = readTrash();
      if (tr.status === "ok") tr.entries.forEach(function (t) { taken.add(t.id); });
      var e = {
        id: newId(taken), sample: false, lake: lake, date: dayKey(now), location: spot, bait: "", species: species,
        disposition: fateText(p.fate, 1), notes: "",
        quick: true, needsDetails: true, caughtAt: localIso(now), count: 1,
        tripId: trip.id, tripStart: trip.startAt, createdAt: now.toISOString()
      };
      var qpick = quickTackle && tackleById(quickTackle);
      if (qpick) { e.bait = tackleLabel(qpick); e.lureId = qpick.id; markTackleUsed(qpick.id); }
      quickTackle = null;
      // local only: IndexedDB (or localStorage), no network, no GPS, no photo
      var stamped = stampNew(e, now);
      return saveEntries(entries.concat([e]), st.raw).then(function (res) {
        if (res.ok && stamped) fillLater(stamped);
        if (!res.ok) { showSaveStatus(failText(res.reason, "save")); return; }
        setNowTrip({ id: trip.id, startAt: trip.startAt, lake: lake });
        p.recent = [species].concat(p.recent.filter(function (s) { return s !== species; }));
        saveQuickPrefs(p);
        noteChanged();
        renderList();
        quickLast = { id: e.id, freshTrip: trip.fresh };
        showAfter(e);
      });
    });
  }

  function showAfter(e) {
    var box = byId("log-catch-after");
    if (!box) return;
    renderAfter(e);
    box.hidden = false;
    clearTimeout(undoTimer);
    undoTimer = setTimeout(function () { var u = byId("log-catch-undo"); if (u) u.hidden = true; }, UNDO_MS);
    renderFishing();
  }
  function renderAfter(e) {
    var saved = byId("log-catch-saved");
    putParts(saved, [{ t: "Saved on this phone:" }, { t: e.species, keep: e.species !== "Other" }, { t: "at" }, { t: timeLabel(e.caughtAt), keep: true }, { t: "." }]);
    byId("log-count").textContent = String(countOf(e));
    byId("log-count-minus").disabled = countOf(e) <= 1;
    byId("log-fate-released").setAttribute("aria-pressed", keptOf(e) ? "false" : "true");
    byId("log-fate-kept").setAttribute("aria-pressed", keptOf(e) ? "true" : "false");
    byId("log-catch-undo").hidden = false;
  }
  function hideAfter() { var b = byId("log-catch-after"); if (b) b.hidden = true; clearTimeout(undoTimer); quickLast = null; }

  function adjustLast(change) {
    if (!quickLast) return Promise.resolve();
    var id = quickLast.id;
    return refreshMem().then(function () {
      var st = readState(), at = findTrip(st, id);
      if (at < 0) { hideAfter(); return; }
      var old = st.entries[at], next = cloneTrip(old);
      var kept = keptOf(next);
      change(next, function (k) { kept = k; });
      next.count = Math.max(1, Math.min(999, countOf(next)));
      next.disposition = fateText(kept ? "kept" : "released", next.count);
      delete next.fate;
      if (JSON.stringify(next) === JSON.stringify(old)) return;
      next.updatedAt = new Date().toISOString();
      var list = st.entries.slice(); list[at] = next;
      // a quick adjustment right after saving is part of the same catch, so it doesn't fill the version history
      return saveEntries(list, st.raw).then(function (r) {
        if (!r.ok) { showSaveStatus(failText(r.reason, "edit")); return; }
        noteChanged(); renderList();
        if (quickLast && quickLast.id === id) renderAfter(next);
        var p = quickPrefs(); p.fate = keptOf(next) ? "kept" : "released"; saveQuickPrefs(p);
      });
    });
  }
  function undoQuick() {
    if (!quickLast) return Promise.resolve();
    var id = quickLast.id;
    hideAfter();
    return moveToTrash([id]).then(function (r) {
      if (!r || !r.ok) { showSaveStatus(failText(r && r.reason, "remove")); return; }
      noteChanged(); renderList();
      var left = loadEntries().some(function (e) { var t = nowTrip(); return t && e.tripId === t.id; });
      if (!left) setNowTrip(null);
      renderFishing(); renderTrips();
      showToast("Catch undone. It is in the trash.");
    });
  }
  function addDetails() {
    if (!quickLast) return;
    var id = quickLast.id;
    selectTab("logbook");
    var card = document.querySelector('#log-list .trip-card[data-id="' + (window.CSS && CSS.escape ? CSS.escape(id) : id) + '"]');
    if (!card) {
      // not on this page of the list: show every lake and clear filters
      var all = document.querySelector('[data-log-filter="all"]'); if (all && !showAll()) all.click();
      var clr = byId("log-find-clear"); if (clr && !clr.hidden) clr.click();
      card = document.querySelector('#log-list .trip-card[data-id="' + (window.CSS && CSS.escape ? CSS.escape(id) : id) + '"]');
    }
    var btn = card && card.querySelector("[data-edit]");
    if (btn) { openEdit(btn); card.scrollIntoView({ block: "start" }); var f = card.querySelector("[data-edit-panel] input, [data-edit-panel] select"); if (f) f.focus({ preventScroll: true }); }
  }

  function renderFishing() {
    var box = byId("log-fishing"), text = byId("log-fishing-text");
    if (!box) return;
    var t = nowTrip();
    var mine = t ? loadEntries().filter(function (e) { return e.tripId === t.id; }) : [];
    if (!t || !mine.length) { box.hidden = true; return; }
    var fish = 0;
    mine.forEach(function (e) { if (!isNoFish(e)) fish += countOf(e); });
    var parts = [{ t: "Fishing now:" }, { t: lakeShort(t.lake), keep: true }, { t: ", started" }, { t: timeLabel(t.startAt), keep: true }, { t: "." }];
    if (fish === 1) parts.push({ t: "1 fish" }); else parts.push({ t: String(fish), keep: true }, { t: "fish" });
    putParts(text, parts);
    box.hidden = false;
  }
  function endTrip() {
    var t = nowTrip();
    if (!t) return Promise.resolve();
    return refreshMem().then(function () {
      var st = readState(), end = localIso(new Date()), changed = false;
      var list = st.entries.map(function (e) {
        if (e.tripId !== t.id || e.tripEnd) return e;
        var n = cloneTrip(e); n.tripEnd = end; changed = true; return n;
      });
      var done = changed ? saveEntries(list, st.raw) : Promise.resolve({ ok: true });
      return done.then(function (r) {
        if (!r.ok) { showSaveStatus(failText(r.reason, "edit")); return; }
        setNowTrip(null);
        if (changed) noteChanged();
        hideAfter();
        renderList();
        showToast("Trip ended.");
      });
    });
  }

  /* ---------- Trips tab ---------- */
  function tripGroups() {
    var groups = {}, order = [];
    var add = function (key, g, e) { if (!groups[key]) { g.items = []; groups[key] = g; order.push(key); } groups[key].items.push(e); };
    loadEntries().forEach(function (e) {
      if (typeof e.tripId === "string" && e.tripId) add("t:" + e.tripId, { kind: "trip", id: e.tripId, lake: e.lake || "hoover" }, e);
      else add("d:" + (e.lake || "hoover") + ":" + e.date, { kind: "day", lake: e.lake || "hoover", date: e.date }, e);
    });
    var out = order.map(function (k) {
      var g = groups[k];
      g.items.sort(function (a, b) { return String(a.caughtAt || "").localeCompare(String(b.caughtAt || "")); });
      var first = g.items[0];
      g.start = g.kind === "trip" ? (first.tripStart || first.caughtAt || first.date) : first.date;
      g.date = first.date;
      g.end = ""; g.items.forEach(function (e) { if (e.tripEnd && String(e.tripEnd) > g.end) g.end = e.tripEnd; });
      g.fish = 0; g.items.forEach(function (e) { if (!isNoFish(e)) g.fish += countOf(e); });
      g.noFish = g.fish === 0;
      return g;
    });
    out.sort(function (a, b) { return String(b.start).localeCompare(String(a.start)); });
    return out;
  }
  function renderTrips() {
    var list = byId("log-trips-list"), empty = byId("log-trips-empty");
    if (!list) return;
    var st = readState();
    list.textContent = "";
    if (st.status === "unreadable" || st.status === "blocked") { if (empty) empty.hidden = true; return; }
    var groups = tripGroups(), t = nowTrip();
    if (empty) empty.hidden = groups.length > 0;
    groups.forEach(function (g) {
      var card = document.createElement("article"); card.className = "paper-card trip-card log-trip-card";
      if (g.kind === "trip") card.setAttribute("data-trip-id", g.id);
      var top = document.createElement("div"); top.className = "trip-top";
      top.appendChild(span(dateLabel(g.date), true)); top.appendChild(document.createTextNode(" "));
      var tag = span(lakeShort(g.lake), true); tag.className = "lake-tag"; top.appendChild(tag);
      card.appendChild(top);
      var h = document.createElement("h3"), parts = [];
      if (g.noFish) parts.push({ t: "No fish" });
      else if (g.fish === 1) parts.push({ t: "1 fish" });
      else parts.push({ t: String(g.fish), keep: true }, { t: "fish" });
      putParts(h, parts); card.appendChild(h);
      var meta = document.createElement("p"); meta.className = "meta";
      var mp = [];
      if (g.kind === "day") mp.push({ t: "Earlier entries, grouped by day" });
      else {
        mp.push({ t: "Started" }, { t: timeLabel(g.start), keep: true });
        if (t && t.id === g.id) mp.push({ t: "," }, { t: "fishing now" });
        else if (g.end) mp.push({ t: "," }, { t: "ended" }, { t: timeLabel(g.end), keep: true });
      }
      putParts(meta, mp); card.appendChild(meta);
      var ul = document.createElement("ul"); ul.className = "log-trip-catches";
      g.items.forEach(function (e) {
        var li = document.createElement("li"), lp = [];
        if (isNoFish(e)) lp.push({ t: "No fish" });
        else {
          if (countOf(e) > 1) lp.push({ t: String(countOf(e)) + " ×", keep: true });
          lp.push({ t: e.species || "Unknown", keep: !!e.species && e.species !== "Other" });
          if (e.disposition && e.disposition !== "No fish") lp.push({ t: e.disposition });
        }
        if (spotName(e)) lp.push({ t: "·", keep: true }, { t: spotName(e), keep: true });
        if (e.caughtAt) lp.push({ t: "·", keep: true }, { t: timeLabel(e.caughtAt), keep: true });
        if (e.needsDetails) lp.push({ t: "·", keep: true }, { t: "Add details" });
        putParts(li, lp); ul.appendChild(li);
      });
      card.appendChild(ul);
      list.appendChild(card);
    });
  }

  function selectTab(which) {
    var book = byId("log-tab-logbook"), trips = byId("log-tab-trips"), mine = byId("my-trips"), tv = byId("log-trips");
    if (!book || !trips || !mine || !tv) return;
    var gearTab = byId("log-tab-gear"), gv = byId("log-gear");
    var statsTab = byId("log-tab-stats"), sv = byId("log-stats");
    var onTrips = which === "trips", onGear = which === "gear" && !!gearTab && !!gv, onStats = which === "stats" && !!statsTab && !!sv;
    var onBook = !onTrips && !onGear && !onStats;
    book.setAttribute("aria-selected", onBook ? "true" : "false"); book.tabIndex = onBook ? 0 : -1;
    trips.setAttribute("aria-selected", onTrips ? "true" : "false"); trips.tabIndex = onTrips ? 0 : -1;
    if (gearTab) { gearTab.setAttribute("aria-selected", onGear ? "true" : "false"); gearTab.tabIndex = onGear ? 0 : -1; }
    if (statsTab) { statsTab.setAttribute("aria-selected", onStats ? "true" : "false"); statsTab.tabIndex = onStats ? 0 : -1; }
    mine.hidden = !onBook; tv.hidden = !onTrips;
    if (gv) gv.hidden = !onGear;
    if (sv) sv.hidden = !onStats;
    if (onTrips) renderTrips();
    if (onGear) renderGear();
    if (onStats) renderStats();
  }
  function initNoFish() {
    var btn = byId("log-nofish-btn"), form = byId("log-nofish-form");
    if (!btn || !form) return;
    btn.addEventListener("click", function () {
      var open = form.hidden;
      form.hidden = !open; btn.setAttribute("aria-expanded", open ? "true" : "false");
      if (open) {
        var lp = lastPlace();
        byId("log-nofish-date").value = today();
        fillLakeSelect(byId("log-nofish-lake"), lp.lake);
        fillSpots(byId("log-nofish-spot"), lp.lake, lp.spot);
        byId("log-nofish-date").focus({ preventScroll: true });
      }
    });
    byId("log-nofish-lake").addEventListener("change", function () { fillSpots(byId("log-nofish-spot"), this.value, ""); });
    byId("log-nofish-cancel").addEventListener("click", function () { form.hidden = true; btn.setAttribute("aria-expanded", "false"); btn.focus(); });
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var date = byId("log-nofish-date").value;
      if (!DAY_RE.test(date)) { byId("log-nofish-date").focus(); return; }
      var lake = byId("log-nofish-lake").value || LAKE, spot = byId("log-nofish-spot").value || "", notes = byId("log-nofish-notes").value.trim();
      refreshMem().then(function () {
        var st = readState();
        if (st.status === "unreadable" || st.status === "blocked") { showSaveStatus(failText(st.status, "save")); return; }
        var taken = idSet(st.entries), tr = readTrash();
        if (tr.status === "ok") tr.entries.forEach(function (t) { taken.add(t.id); });
        var now = new Date();
        var e = { id: newId(taken), sample: false, lake: lake, date: date, location: spot, bait: "", species: "", disposition: "No fish", notes: notes,
          noFish: true, tripId: "trip-" + newId(taken), tripStart: date === dayKey(now) ? localIso(now) : date + "T12:00:00", tripEnd: "", createdAt: now.toISOString() };
        e.tripEnd = e.tripStart;
        var stamped = stampNew(e, now);
        return saveEntries(st.entries.concat([e]), st.raw).then(function (r) {
          if (r.ok && stamped) fillLater(stamped);
          if (!r.ok) { showSaveStatus(failText(r.reason, "save")); return; }
          noteChanged(); renderList(); renderTrips();
          form.hidden = true; btn.setAttribute("aria-expanded", "false"); form.reset();
          showToast("Trip with no fish saved.");
        });
      });
    });
  }
  function initQuick() {
    if (!byId("log-quick")) return;
    byId("log-catch").addEventListener("click", function () { if (byId("log-catch-panel").hidden) { hideAfter(); openQuick(); } else closeQuick(); });
    byId("log-quick-close").addEventListener("click", function () { closeQuick(); byId("log-catch").focus(); });
    byId("log-quick-lake").addEventListener("change", function () { fillSpots(byId("log-quick-spot"), this.value, ""); renderQuickChips(); });
    byId("log-count-minus").addEventListener("click", function () { adjustLast(function (n) { n.count = countOf(n) - 1; }); });
    byId("log-count-plus").addEventListener("click", function () { adjustLast(function (n) { n.count = countOf(n) + 1; }); });
    byId("log-fate-released").addEventListener("click", function () { adjustLast(function (n, setKept) { setKept(false); }); });
    byId("log-fate-kept").addEventListener("click", function () { adjustLast(function (n, setKept) { setKept(true); }); });
    byId("log-catch-undo").addEventListener("click", function () { undoQuick(); });
    byId("log-catch-details").addEventListener("click", function () { addDetails(); });
    byId("log-catch-done").addEventListener("click", function () { hideAfter(); byId("log-catch").focus(); });
    byId("log-fishing-end").addEventListener("click", function () { endTrip(); });
    var book = byId("log-tab-logbook"), trips = byId("log-tab-trips"), gearTab = byId("log-tab-gear");
    var statsTab = byId("log-tab-stats");
    book.addEventListener("click", function () { selectTab("logbook"); });
    trips.addEventListener("click", function () { selectTab("trips"); });
    if (gearTab) gearTab.addEventListener("click", function () { selectTab("gear"); });
    if (statsTab) statsTab.addEventListener("click", function () { selectTab("stats"); });
    byId("log-tabs").addEventListener("keydown", function (ev) {
      if (ev.key !== "ArrowLeft" && ev.key !== "ArrowRight") return;
      var order = ["logbook", "trips"].concat(statsTab ? ["stats"] : [], gearTab ? ["gear"] : []);
      var cur = order.filter(function (n) { return byId("log-tab-" + n).getAttribute("aria-selected") === "true"; })[0] || "logbook";
      var next = order[(order.indexOf(cur) + (ev.key === "ArrowRight" ? 1 : order.length - 1)) % order.length];
      selectTab(next); byId("log-tab-" + next).focus(); ev.preventDefault();
    });
    // a link or another script that opens something inside the logbook brings the logbook back
    document.addEventListener("click", function (ev) {
      var a = ev.target.closest && ev.target.closest('a[href^="#"]');
      if (!a || !byId("my-trips").hidden) return;
      var t = document.getElementById(a.getAttribute("href").slice(1));
      if (t && byId("my-trips").contains(t)) selectTab("logbook");
    }, true);
    initNoFish();
    renderFishing();
  }

  /* ---------- other tabs ---------- */
  // Another tab (or window) changed the log, the trash or the store-moved marker: redraw from the saved text, and close any
  // open question, dry run or undo, because each was tied to the text as it was. Nothing is written here.
  function onOtherTabChange(ev) {
    if (mem.mode === "idb" && !(ev && ev.nightbiteRefreshed)) {
      refreshMem().then(function () { onOtherTabChange({ key: ev.key === PING_KEY ? STORAGE_KEY : ev.key, oldValue: ev.oldValue, newValue: ev.newValue, nightbiteRefreshed: true }); });
      return;
    }
    if (ev.key !== null && ev.key !== STORAGE_KEY && ev.key !== TRASH_KEY && ev.key !== MOVED_KEY && ev.key !== BACKUP_KEY && ev.key !== PING_KEY && ev.key !== HIST_LS_KEY && ev.key !== CHANGED_KEY) return;
    if (ev.key !== null && ev.oldValue === ev.newValue) return;
    if (ev.key === BACKUP_KEY) { renderBackupStatus(); return; }   // only the backup record changed: no trip changed
    var closed = false;
    if (viewer.trip) {   // the open photo may be gone now
      var vs = readState(), va = findTrip(vs, viewer.trip);
      if (va < 0 || photoIdsOf(vs.entries[va]).indexOf(viewer.ids[viewer.i]) < 0) { closeViewer(); closed = true; }
      else if (!byId("log-ask-photo").hidden) { closeAsk("log-ask-photo"); closed = true; }
    }
    ["log-ask-clear", "log-ask-trash", "log-ask-new-log", "log-ask-new-trash"].forEach(function (id) { var b = byId(id); if (b && !b.hidden) { closeAsk(id); closed = true; } });
    askClearRaw = null; askTrashRaw = null; askFreshRaw = {};
    var acts = byId("log-io-actions");
    if (acts && !acts.hidden && acts.children.length) {
      acts.replaceChildren(); acts.hidden = true; closed = true;
      var io = byId("log-io-status"); if (io) { io.hidden = true; io.textContent = ""; }
    }
    var toast = byId("log-toast");
    if (toast && !toast.hidden) { hideToast(); closed = true; }
    markHintDirty();
    renderList();
    showSaveStatus(["The log changed in another tab. This page shows the latest."].concat(closed ? ["A question, preview or Undo that was open here is closed, so nothing is done on old information."] : []));
  }
  window.addEventListener("storage", onOtherTabChange);
  // this tab changed the saved trips itself (add, remove, clear, restore, import, undo): an open import dry run was worked
  // out before that, so close it
  function dropDryRun() {
    var acts = byId("log-io-actions");
    if (!acts || acts.hidden || !acts.children.length || !acts.hasAttribute("data-dry")) return;   // marked, not matched on the button's words (they can be translated)
    acts.replaceChildren(); acts.hidden = true;
    var io = byId("log-io-status");
    if (io) { io.textContent = "The saved trips changed after this file was checked, so the preview was closed. Open the file again."; io.hidden = false; }
  }
  // a page brought back from the back/forward cache may have missed storage events: treat it like a change in another tab
  window.addEventListener("pageshow", function (ev) { if (ev.persisted) onOtherTabChange({ key: null, oldValue: undefined, newValue: 1 }); });

  /* ---------- Slice 6: official conditions on a saved catch or trip ---------- */
  // The stamp lives on the entry as entry.conditions, so edit, history, trash, snapshots and both backups carry it.
  // Saving never waits on the network: the entry is saved with moon and sun worked out on the device and the readings
  // marked pending, then the readings are asked for afterwards and written in a separate save that adds no history
  // version. Entries saved before Slice 6 have no conditions and are never stamped unless their date or water is edited.
  var COND = window.NightBiteLogConditions || null;
  var spotGps = {};   // select id -> spot name picked by the "Use my location" button
  function localDayOf(iso) {
    var ms = Date.parse(iso);
    return isFinite(ms) ? dayKey(new Date(ms)) : "";
  }
  // the catch time: caughtAt when it falls on the entry's date; otherwise the save time when the entry is for today;
  // otherwise only the date is known
  // the photo's own time (EXIF, local clock, no zone) when a photo set or matches the entry date
  var formPhotoTaken = "";
  function photoTakenOf(recs) {
    var v = "";
    (recs || []).forEach(function (r) { if (!v && r && r.exif && r.exif.takenAt && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(r.exif.takenAt)) v = r.exif.takenAt.slice(0, 16); });
    return v;
  }
  function timeForNew(e, now) {
    if (e.caughtAt && localDayOf(e.caughtAt) === e.date) return e.caughtAt;
    if (formPhotoTaken && formPhotoTaken.slice(0, 10) === e.date) {
      var pm = Date.parse(formPhotoTaken);
      if (isFinite(pm) && pm <= now.getTime() + 60000) return localIso(new Date(pm));
    }
    if (e.date === dayKey(now)) return localIso(now);
    return null;
  }
  function timeForEdit(next, old) {
    if (next.date === old.date) {
      if (old.conditions && old.conditions.at && localDayOf(old.conditions.at) === next.date) return old.conditions.at;
      return timeForNew(next, new Date());
    }
    if (next.caughtAt && localDayOf(next.caughtAt) === next.date) return next.caughtAt;
    return null;   // moved to another day: the time of day on that day is not known
  }
  function stampNew(e, now) {
    if (!COND) return null;
    var from = e.location && spotGps.saved === e.location ? "gps" : null;
    e.conditions = COND.fresh(e.lake || "hoover", e.date, timeForNew(e, now), e.location || "", from);
    e.conditions.stamp = newId(null);
    if (from) e.spotFrom = "gps";
    spotGps.saved = null;
    return e.id;
  }
  // write conditions on one entry only if it is still the same catch (same water and date). Starts from the latest
  // saved list, so a change made in another tab is kept. No history version. Retries a few times if another write lands.
  function writeConditions(id, cond, expect, tries) {
    tries = tries || 0;
    return refreshMem().then(function () {
      var st = readState();
      if (st.status !== "ok" && st.status !== "empty") return false;
      var at = findTrip(st, id);
      if (at < 0) return false;
      var cur = st.entries[at];
      if ((cur.lake || "hoover") !== expect.lake || cur.date !== expect.date) return false;
      if (!cur.conditions || cur.conditions.stamp !== expect.stamp) return false;   // stamped again since (edited): leave it
      var list = st.entries.slice(), next = cloneTrip(cur);
      next.conditions = cond;
      list[at] = next;
      return saveEntries(list, st.raw).then(function (r) {
        if (r.ok) { renderList(); return true; }
        if (r.reason === "changed" && tries < 4) return writeConditions(id, cond, expect, tries + 1);
        return false;
      });
    });
  }
  var filling = {};
  function fillLater(id, force) {
    if (!COND || filling[id]) return Promise.resolve();
    filling[id] = true;
    return refreshMem().then(function () {
      var st = readState(), at = findTrip(st, id);
      if (at < 0) return;
      var e = st.entries[at], c = e.conditions;
      if (!c || !COND.hasPending(c)) return;
      if (!force && COND.due && !COND.due(c)) return;   // waiting out the backoff between tries
      var expect = { lake: c.lake, date: c.date, stamp: c.stamp };
      var before = JSON.stringify(c);
      return COND.fill(c, e.lake || "hoover").then(function (out) {
        if (JSON.stringify(out) === before) return;
        return writeConditions(id, out, expect);
      });
    }).then(function () { delete filling[id]; }, function () { delete filling[id]; });
  }
  var catchUpTimer = null, catchUpBusy = false;
  function catchUp() {
    if (!COND || catchUpBusy || navigator.onLine === false) return Promise.resolve();
    catchUpBusy = true;
    return refreshMem().then(function () {
      var st = readState();
      if (st.status !== "ok") return;
      // only stamps whose backoff has passed; entries of the same lake close in time share one fetch (js/log-conditions.js)
      var ids = st.entries.filter(function (e) { return e && e.conditions && (COND.due ? COND.due(e.conditions) : COND.hasPending(e.conditions)); })
        .sort(function (a, b) { return String(a.lake).localeCompare(String(b.lake)) || String(a.conditions.at).localeCompare(String(b.conditions.at)); })
        .slice(0, 20).map(function (e) { return e.id; });
      var chain = Promise.resolve();
      ids.forEach(function (id) { chain = chain.then(function () { return fillLater(id); }); });
      return chain;
    }).then(function () { catchUpBusy = false; }, function () { catchUpBusy = false; });
  }
  function catchUpSoon(ms) { clearTimeout(catchUpTimer); catchUpTimer = setTimeout(catchUp, ms || 500); }
  window.addEventListener("online", function () { catchUpSoon(800); });
  document.addEventListener("visibilitychange", function () { if (!document.hidden) catchUpSoon(800); });

  function condTime(iso) {
    var ms = Date.parse(iso);
    if (!isFinite(ms)) return "";
    try { return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(ms)); }
    catch (e) { return new Date(ms).toLocaleString(); }
  }
  function compass(d) {
    if (typeof d !== "number") return "";
    return ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(d / 45) % 8];
  }
  function srcText(f) {
    var who = f.src === "NWS" ? "NWS " + (f.stationName || f.station) : (f.src === "USACE" ? "US Army Corps " : "USGS ") + f.gauge;
    return who + ", " + condTime(f.at);
  }
  // pieces: a string is a translatable English phrase, [text] is a value kept as written, {t: iso} is a time
  function condParts(parts) {
    return parts.map(function (x) {
      if (Array.isArray(x)) return '<span data-nb-keep="">' + escapeHtml(x[0]) + "</span>";
      if (x && typeof x === "object") return '<time datetime="' + escapeAttr(x.t) + '">' + escapeHtml(condTime(x.t)) + "</time>";
      return "<span>" + escapeHtml(x) + "</span>";
    }).join(" ");
  }
  var MOON_WORDS = { "New": "New moon", "Full": "Full moon", "First quarter": "First quarter", "Last quarter": "Last quarter" };
  function condBlock(e) {
    var c = e && e.conditions;
    if (!c || typeof c !== "object") return "";
    var rows = [];
    function row(label, f, parts) {
      if (!f) return;
      var v = f.s === "ok" ? condParts(parts(f)) : "<span>" + (f.s === "pending" ? "Pending" : "Not recorded") + "</span>";
      var src = "";
      if (f.s === "ok" && f.src) {
        var who = f.src === "NWS" ? ["NWS", f.stationName || f.station] : [f.src === "USACE" ? "US Army Corps" : "USGS", f.gauge];
        src = ' <span class="trip-cond-src">' + condParts([[who[0] + " " + who[1]], [","], { t: f.at }]) + "</span>";
      }
      rows.push("<dt><span>" + label + "</span></dt><dd>" + v + src + "</dd>");
    }
    row("Water level", c.level, function (f) { return [[f.v.toFixed(2) + " ft"]]; });
    row("Level vs full pool", c.vsFull, function (f) {
      var a = Math.abs(f.v).toFixed(2);
      if (f.v === 0) return ["At full pool", "(calculated from the official level)"];
      return [[a + " ft"], f.v < 0 ? "below full pool" : "above full pool", "(calculated from the official level)"];
    });
    row("Water temp", c.waterTemp, function (f) { return [[f.v.toFixed(1) + "\u00b0F"]]; });
    row("Outflow water temp", c.outflowTemp, function (f) { return [[f.v.toFixed(1) + "\u00b0F"], "outflow"]; });
    row("Air temp", c.airTemp, function (f) { return [[f.v + "\u00b0F"]]; });
    row("Wind", c.wind, function (f) { return f.mph === 0 ? ["Calm"] : [[f.mph + " mph"], [compass(f.dir)]].filter(function (x) { return x[0]; }); });
    row("Sky", c.sky, function (f) { return [[f.text]]; });
    row("Pressure", c.pressure, function (f) { return [[f.v.toFixed(2) + " inHg"]]; });
    row("Moon", c.moon, function (f) { return [MOON_WORDS[f.name] || f.name, [f.lit + "%"], "lit", "(calculated)"]; });
    row("Sunrise, sunset", c.sun, function (f) {
      return [f.rise ? { t: f.rise } : "none", [" · "], f.set ? { t: f.set } : "none", "(calculated)"];
    });
    var spot = c.spot ? '<span data-nb-keep="">' + escapeHtml(spotName({ lake: e.lake, location: c.spot })) + "</span>" + (c.spotFrom === "gps" ? ' <span>(nearest spot to my location)</span>' : "") : "<span>Not listed</span>";
    rows.push('<dt><span>Spot</span></dt><dd>' + spot + "</dd>");
    var when = c.timeKnown && c.at ? condParts(["Readings for", { t: c.at }]) : "<span>No time of day saved, so readings are not recorded</span>";
    return '<details class="trip-cond"><summary>Conditions</summary><p class="trip-cond-when">' + when + '</p><dl class="trip-dl trip-cond-dl">' + rows.join("") + "</dl></details>";
  }

  // Optional: snap the device location to a named spot of the chosen water. Only runs when the button is tapped.
  // The location stays on the device; only the spot name is saved.
  function putNote(note, parts) {
    note.textContent = "";
    parts.forEach(function (x, i) {
      if (i && !(Array.isArray(x) && /^[.,]/.test(x[0])) && x !== ",") note.appendChild(document.createTextNode(" "));
      var s = document.createElement("span");
      if (Array.isArray(x)) s.setAttribute("data-nb-keep", "");
      s.textContent = Array.isArray(x) ? x[0] : x;
      note.appendChild(s);
    });
  }
  function spotButton(selId, lakeOf) {
    var sel = byId(selId);
    if (!sel || !navigator.geolocation || byId(selId + "-gps")) return;
    var b = document.createElement("button");
    b.type = "button"; b.className = "btn btn-ghost log-spot-gps"; b.id = selId + "-gps";
    b.textContent = "Use my location for the spot";
    var note = document.createElement("p"); note.className = "meta log-spot-note"; note.id = selId + "-gps-note"; note.setAttribute("role", "status"); note.hidden = true;
    sel.parentNode.appendChild(b); sel.parentNode.appendChild(note);
    b.addEventListener("click", function () {
      note.hidden = false; putNote(note, ["Finding the nearest spot\u2026"]);
      navigator.geolocation.getCurrentPosition(function (pos) {
        var lake = lakeOf();
        nearestSpot(lake, pos.coords.latitude, pos.coords.longitude).then(function (best) {
          if (!best) { putNote(note, ["No named spot of this water is within about 0.6 miles. Pick the spot yourself."]); return; }
          if (best.close) { putNote(note, ["Two spots are close by:", [best.name], "and", [best.other + "."], "Pick the spot yourself."]); return; }
          fillSpots(sel, lake, best.name);
          spotGps[selId] = best.name;
          putNote(note, ["Spot set to", [best.name], ", the nearest named spot. Change it if that's wrong."]);
        });
      }, function () { putNote(note, ["Location isn't available. Pick the spot yourself."]); }, { enableHighAccuracy: false, timeout: 15000, maximumAge: 60000 });
    });
  }
  function initSpots() {
    spotButton("log-quick-spot", function () { var s = byId("log-quick-lake"); return (s && s.value) || LAKE; });
    spotButton("location", function () { return LAKE; });
    ["log-quick-spot", "location"].forEach(function (id) {
      var s = byId(id);
      if (s) s.addEventListener("change", function (ev) { if (ev.isTrusted && spotGps[id] !== s.value) delete spotGps[id]; });
    });
    var q = byId("log-quick-chips");
    if (q) q.addEventListener("click", function () { spotGps.saved = spotGps["log-quick-spot"] && byId("log-quick-spot").value === spotGps["log-quick-spot"] ? spotGps["log-quick-spot"] : null; }, true);
    var qm = byId("log-quick-chips-more");
    if (qm) qm.addEventListener("click", function () { spotGps.saved = spotGps["log-quick-spot"] && byId("log-quick-spot").value === spotGps["log-quick-spot"] ? spotGps["log-quick-spot"] : null; }, true);
    var f = byId("trip-form");
    if (f) f.addEventListener("submit", function () { var s = byId("location"); spotGps.saved = s && spotGps.location && s.value === spotGps.location ? s.value : null; }, true);
  }

  /* ---------- Slice 7: tackle box, personal bests, life list (Gear tab) ----------
   * The tackle box is its own record, { v: 1, items: [{ id, name, type, color, size, rod, addedAt, usedAt }], gone: { id: at } },
   * kept as JSON text in IndexedDB (key nightbite-log-tackle-v1) or, when the page has to use localStorage, under that key.
   * gone remembers removed items, so an older backup does not bring them back on import. A snapshot keeps the record as it was.
   * Backups: the JSON backup gets an optional top-level "tackle"; the .zip gets tackle.json named in manifest.tackle.
   * Older readers ignore both. Import adds tackle items that are not here and never replaces or removes one that is.
   * A picked tackle item fills the entry's bait text and notes its id in entry.lureId. Removing the item leaves bait as it was.
   * Personal bests and the life list are worked out from the saved entries each time; nothing extra is stored. */
  var TACKLE_KEY = "nightbite-log-tackle-v1";
  var TACKLE_LIMITS = { name: 60, type: 40, color: 40, size: 30, rod: 60 };
  var tackleEditId = null, quickTackle = null, formTackle = null;

  function tackleRaw() {
    if (mem.mode === "idb") return mem.tackle === undefined ? null : mem.tackle;
    var r = rawOf(TACKLE_KEY); return r.ok ? r.raw : null;
  }
  function tackleState() {
    var raw = tackleRaw();
    if (raw === null || raw === undefined || raw === "") return { status: "empty", raw: raw === undefined ? null : raw, items: [], gone: {} };
    try {
      var o = JSON.parse(raw);
      if (!o || typeof o !== "object" || Array.isArray(o) || !Array.isArray(o.items)) return { status: "unreadable", raw: raw, items: [], gone: {} };
      var gone = o.gone && typeof o.gone === "object" && !Array.isArray(o.gone) ? o.gone : {};
      return { status: "ok", raw: raw, items: o.items.filter(function (x) { return x && typeof x === "object" && typeof x.id === "string"; }), gone: gone };
    } catch (e) { return { status: "unreadable", raw: raw, items: [], gone: {} }; }
  }
  function tackleText(items, gone) { return JSON.stringify({ v: 1, items: items, gone: gone || {} }); }
  function cleanTackleItem(x) {
    if (!x || typeof x !== "object" || Array.isArray(x)) return null;
    var out = { id: typeof x.id === "string" && /^[\w-]{1,100}$/.test(x.id) ? x.id : "" };
    for (var k in TACKLE_LIMITS) out[k] = typeof x[k] === "string" ? x[k].trim().slice(0, TACKLE_LIMITS[k]) : "";
    if (!out.name) return null;
    if (typeof x.addedAt === "string") out.addedAt = x.addedAt.slice(0, 40);
    if (typeof x.usedAt === "string") out.usedAt = x.usedAt.slice(0, 40);
    return out;
  }
  // write the record if it is still prevRaw. Resolves "" or "changed" / "failed" / "moved".
  function writeTackle(text, prevRaw) {
    if (movedState() === "moved" && mem.mode !== "idb") return Promise.resolve("moved");
    if (mem.mode !== "idb") {
      try { localStorage.setItem(TACKLE_KEY, text); if (localStorage.getItem(TACKLE_KEY) !== text) throw new Error("readback"); return Promise.resolve(""); }
      catch (e) { return Promise.resolve("failed"); }
    }
    var why = "";
    return idbRun("readwrite", function (st) {
      var q = st.get(TACKLE_KEY);
      q.onsuccess = function () {
        var cur = q.result && q.result.text !== undefined ? q.result.text : null;
        if (prevRaw !== undefined && cur !== prevRaw) { why = "changed"; return; }
        st.put({ text: text }, TACKLE_KEY);
      };
    }).then(function () {
      if (why) return refreshMem().then(function () { return why; });
      mem.tackle = text; ping(); scheduleSnapshotSoon();
      return "";
    }, function () { storeError = true; return "failed"; });
  }
  function tackleSay(t) { var o = byId("log-gear-status"); if (!o) return; if (t) { o.textContent = t; o.hidden = false; } else { o.textContent = ""; o.hidden = true; } }
  function tackleFail(why) {
    return why === "changed" ? "The tackle box changed in another tab, so nothing was saved here. This page shows the latest. Try again."
      : why === "moved" ? "The saved log moved to another kind of storage, so nothing was saved. Reload this page."
      : "This browser wouldn't save the tackle box. Try again.";
  }
  function tackleLabel(it) { return [it.name, it.color, it.size].filter(Boolean).join(", ").slice(0, 80); }
  function tackleSorted(items) {
    return items.slice().sort(function (a, b) {
      var ua = String(a.usedAt || ""), ub = String(b.usedAt || "");
      if (ua !== ub) return ua < ub ? 1 : -1;
      return String(a.name).localeCompare(String(b.name));
    });
  }
  function tackleById(id) { return tackleState().items.filter(function (x) { return x.id === id; })[0] || null; }
  function markTackleUsed(id) {
    var ts = tackleState(); if (ts.status === "unreadable") return Promise.resolve();
    var hit = false, items = ts.items.map(function (x) { if (x.id === id) { hit = true; var c = cloneTrip(x); c.usedAt = new Date().toISOString(); return c; } return x; });
    return hit ? writeTackle(tackleText(items, ts.gone), ts.raw) : Promise.resolve();
  }

  // one tap chips that fill a bait field
  function renderTackleChips(boxId, wrapId, picked, onPick) {
    var box = byId(boxId), wrap = wrapId ? byId(wrapId) : box;
    if (!box) return;
    var items = tackleSorted(tackleState().items);
    box.textContent = "";
    if (wrap) wrap.hidden = !items.length;
    items.forEach(function (it) {
      var b = document.createElement("button");
      b.type = "button"; b.className = "log-tackle-chip"; b.setAttribute("data-lure", it.id);
      b.setAttribute("aria-pressed", picked === it.id ? "true" : "false");
      b.textContent = tackleLabel(it);
      b.addEventListener("click", function () { onPick(it, b); });
      box.appendChild(b);
    });
  }
  function renderQuickTackle() { renderTackleChips("log-quick-tackle-chips", "log-quick-tackle", quickTackle, function (it) { quickTackle = quickTackle === it.id ? null : it.id; renderQuickTackle(); }); }
  function renderFormTackle() {
    var bait = byId("bait");
    renderTackleChips("log-tackle-pick-chips", "log-tackle-pick", formTackle, function (it) {
      if (formTackle === it.id) { formTackle = null; }
      else { formTackle = it.id; if (bait) { bait.value = tackleLabel(it); bait.dispatchEvent(new Event("input", { bubbles: true })); } }
      renderFormTackle();
    });
  }
  function editTacklePicker(bait, e) {
    var items = tackleSorted(tackleState().items);
    if (!items.length) return null;
    var wrap = document.createElement("div"); wrap.className = "log-tackle-pick";
    var h = document.createElement("p"); h.className = "form-label"; h.textContent = "From your tackle box"; wrap.appendChild(h);
    var box = document.createElement("div"); box.className = "log-tackle-chips"; box.setAttribute("role", "group"); box.setAttribute("aria-label", "From your tackle box"); wrap.appendChild(box);
    var picked = e && typeof e.lureId === "string" ? e.lureId : null;
    function draw() {
      box.textContent = "";
      items.forEach(function (it) {
        var b = document.createElement("button"); b.type = "button"; b.className = "log-tackle-chip"; b.setAttribute("data-lure", it.id);
        b.setAttribute("aria-pressed", picked === it.id ? "true" : "false"); b.textContent = tackleLabel(it);
        b.addEventListener("click", function () { if (picked === it.id) picked = null; else { picked = it.id; bait.value = tackleLabel(it); } draw(); });
        box.appendChild(b);
      });
    }
    draw();
    wrap.picked = function () { var it = picked && items.filter(function (x) { return x.id === picked; })[0]; return it && bait.value.trim() === tackleLabel(it) ? it.id : (picked && e && e.lureId === picked && bait.value.trim() === (e.bait || "") ? picked : null); };
    return wrap;
  }

  /* Gear tab: tackle list and form */
  function tackleDetail(it) { return [["Type", it.type], ["Color", it.color], ["Lure size", it.size], ["Rod setup", it.rod]].filter(function (p) { return p[1]; }); }
  function renderTackleList() {
    var ul = byId("log-tackle-list"), empty = byId("log-tackle-empty"); if (!ul) return;
    var ts = tackleState();
    ul.textContent = "";
    if (ts.status === "unreadable") { if (empty) { empty.hidden = false; empty.textContent = "The saved tackle box can't be read, so it isn't shown. It hasn't been changed."; } return; }
    if (empty) { empty.hidden = ts.items.length > 0; empty.textContent = "No tackle saved yet. Add a lure below, and it shows up as a one tap pick on the Catch button and the trip form."; }
    tackleSorted(ts.items).forEach(function (it) {
      var li = document.createElement("li"); li.className = "log-tackle-item"; li.setAttribute("data-lure", it.id);
      var n = document.createElement("p"); n.className = "log-tackle-name"; n.textContent = it.name; li.appendChild(n);
      tackleDetail(it).forEach(function (p) { var d = document.createElement("p"); d.className = "log-tackle-detail"; var dl = document.createElement("span"); dl.textContent = p[0]; d.appendChild(dl); d.appendChild(document.createTextNode(": "));
      var dv = document.createElement("span"); dv.textContent = p[1]; dv.setAttribute("data-nb-keep", ""); d.appendChild(dv); li.appendChild(d); });
      var acts = document.createElement("div"); acts.className = "log-tackle-actions";
      acts.appendChild(mkBtn("Edit", true, function () { startTackleEdit(it.id); }));
      acts.appendChild(mkBtn("Remove", true, function () { askTackleRemove(li, it.id); }));
      li.appendChild(acts);
      ul.appendChild(li);
    });
  }
  function askTackleRemove(li, id) {
    if (li.querySelector(".log-tackle-ask")) return;
    var it = tackleById(id); if (!it) return;
    var ask = document.createElement("div"); ask.className = "log-tackle-ask";
    var p = document.createElement("p");
    var r1 = document.createElement("span"); r1.textContent = "Remove"; p.appendChild(r1); p.appendChild(document.createTextNode(" "));
    var rn = document.createElement("span"); rn.textContent = it.name; rn.setAttribute("data-nb-keep", ""); p.appendChild(rn);
    var r2 = document.createElement("span"); r2.textContent = "from your tackle box?"; p.appendChild(r2); p.appendChild(document.createTextNode(" "));
    var r3 = document.createElement("span"); r3.textContent = "Catches that already name it keep what they recorded."; p.appendChild(r3);
    ask.appendChild(p);
    var row = document.createElement("div"); row.className = "log-tackle-actions";
    row.appendChild(mkBtn("Remove it", false, function () { removeTackle(id); }));
    row.appendChild(mkBtn("Keep it", true, function () { ask.remove(); }));
    ask.appendChild(row); li.appendChild(ask);
  }
  function removeTackle(id) {
    return refreshMem().then(function () {
      var ts = tackleState();
      if (ts.status === "unreadable") { tackleSay("The saved tackle box can't be read, so nothing was removed."); return; }
      var gone = cloneTrip(ts.gone); gone[id] = new Date().toISOString();
      return writeTackle(tackleText(ts.items.filter(function (x) { return x.id !== id; }), gone), ts.raw).then(function (w) {
        if (w) { tackleSay(tackleFail(w)); renderGear(); return; }
        if (tackleEditId === id) resetTackleForm();
        if (quickTackle === id) quickTackle = null;
        if (formTackle === id) formTackle = null;
        tackleSay("Removed from your tackle box. Catches that already name it keep what they recorded.");
        renderGear(); renderQuickTackle(); renderFormTackle();
      });
    });
  }
  function resetTackleForm() {
    tackleEditId = null;
    var f = byId("log-tackle-form"); if (f) f.reset();
    var h = byId("log-tackle-form-h"); if (h) h.textContent = "Add tackle";
    var s = byId("log-tackle-save"); if (s) s.textContent = "Save tackle";
    var c = byId("log-tackle-cancel"); if (c) c.hidden = true;
    var er = byId("log-tackle-err"); if (er) er.hidden = true;
  }
  function startTackleEdit(id) {
    var it = tackleById(id); if (!it) return;
    tackleEditId = id;
    ["name", "type", "color", "size", "rod"].forEach(function (k) { byId("log-tackle-" + k).value = it[k] || ""; });
    byId("log-tackle-form-h").textContent = "Edit tackle";
    byId("log-tackle-save").textContent = "Save changes";
    byId("log-tackle-cancel").hidden = false;
    byId("log-tackle-name").focus({ preventScroll: true });
  }
  function submitTackle(ev) {
    ev.preventDefault();
    var err = byId("log-tackle-err");
    var vals = {};
    ["name", "type", "color", "size", "rod"].forEach(function (k) { vals[k] = String(byId("log-tackle-" + k).value || "").trim().slice(0, TACKLE_LIMITS[k]); });
    if (!vals.name) { err.textContent = "Give the lure a name."; err.hidden = false; return; }
    err.hidden = true;
    var editId = tackleEditId;
    return refreshMem().then(function () {
      var ts = tackleState();
      if (ts.status === "unreadable") { err.textContent = "The saved tackle box can't be read, so nothing was saved."; err.hidden = false; return; }
      var items = ts.items.map(cloneTrip), gone = cloneTrip(ts.gone);
      if (editId) {
        var at = -1; items.forEach(function (x, i) { if (x.id === editId) at = i; });
        if (at < 0) { err.textContent = "That tackle isn't in the box any more."; err.hidden = false; resetTackleForm(); renderGear(); return; }
        ["name", "type", "color", "size", "rod"].forEach(function (k) { items[at][k] = vals[k]; });
      } else {
        var taken = new Set(items.map(function (x) { return x.id; }));
        var id; do { id = "lure-" + Date.now().toString(36) + "-" + randomTail(); } while (taken.has(id));
        items.push({ id: id, name: vals.name, type: vals.type, color: vals.color, size: vals.size, rod: vals.rod, addedAt: new Date().toISOString() });
        // adding the same lure again by hand after removing it is fine; it gets a new id
      }
      return writeTackle(tackleText(items, gone), ts.raw).then(function (w) {
        if (w) { err.textContent = tackleFail(w); err.hidden = false; renderGear(); return; }
        resetTackleForm();
        tackleSay(editId ? "Tackle changes saved." : "Saved to your tackle box.");
        renderGear(); renderQuickTackle(); renderFormTackle();
      });
    });
  }



  /* ---------- Slice 9: share a private entry through the existing public trip form ----------
   * "Share a trip" on a saved entry fills the public "Share a trip" form with only the fields that form already has:
   * date, species, ramp, time window, bait and keep or release. Private notes, photos, conditions and location data are
   * never copied. A preview lists exactly what the form holds, and updates if the user edits the form. Nothing is sent
   * until the user taps "Send for review" (or uses Build email or GitHub issue) as before. */
  var shareFrom = null;
  function shareTimeWindow(e) {
    var t = statsTime(e);
    if (!t) return "";
    var d = new Date(t); if (isNaN(d.getTime())) return "";
    var h = d.getHours() + d.getMinutes() / 60;
    var sun = e.conditions && e.conditions.sun && e.conditions.sun.s === "ok" ? e.conditions.sun : null;
    function hm(x) { var m = /^(\d{1,2}):(\d{2})/.exec(String(x || "")); return m ? +m[1] + +m[2] / 60 : null; }
    var rise = sun ? hm(sun.rise) : null, set = sun ? hm(sun.set) : null;
    if (rise !== null && Math.abs(h - rise) <= 1) return "Dawn / dusk";
    if (set !== null && Math.abs(h - set) <= 1) return "Dawn / dusk";
    if (rise === null && h >= 5 && h < 8) return "Dawn / dusk";
    if (set === null && h >= 18 && h < 21) return "Dawn / dusk";
    if (h >= 21 || h < 5) return "Night";
    return "Day";
  }
  function shareKeep(e) {
    var d = String(e.disposition || "");
    if (isNoFish(e)) return "No fish";
    if (/^released/i.test(d)) return "Released";
    if (/^kept \(1\)/i.test(d)) return "Kept (1)";
    if (/^kept \(2\)/i.test(d)) return "Kept (2)";
    if (/^kept/i.test(d)) return "Kept (other)";
    return "";
  }
  function shareRamp(e) {
    var sel = byId("c-ramp"), want = spotName(e) || "";
    if (!sel) return "";
    for (var i = 0; i < sel.options.length; i++) if (sel.options[i].value === want || sel.options[i].textContent === want) return sel.options[i].value || sel.options[i].textContent;
    return "";
  }
  function shareSpecies(e) {
    var sel = byId("c-species"), want = String(e.species || "");
    if (!sel || !want) return "";
    for (var i = 0; i < sel.options.length; i++) if (sel.options[i].value === want) return want;
    return "Other";
  }
  function sharePreview() {
    var box = byId("log-share-preview");
    if (!box || box.hidden) return;
    var form = byId("community-trip-form");
    if (!form) return;
    var fd = new FormData(form);
    var rows = [["Water", lakeShort(LAKE)], ["Date", fd.get("date")], ["Species", fd.get("species")], ["Ramp / area (public)", fd.get("ramp")],
      ["Time window", fd.get("time_window")], ["Bait / lure", fd.get("bait")], ["Keep / release", fd.get("keep_release")], ["Notes", fd.get("notes")]];
    var dl = byId("log-share-preview-list"); dl.textContent = "";
    rows.forEach(function (r) {
      var dt = document.createElement("dt"); dt.appendChild(span(r[0]));
      var dd = document.createElement("dd"), v = String(r[1] || "").trim();
      dd.appendChild(v ? span(v, r[0] !== "Water" && r[0] !== "Time window" && r[0] !== "Keep / release" ? false : false) : span("Not filled in yet"));
      if (!v) dd.firstChild.removeAttribute("data-nb-keep");
      dl.appendChild(dt); dl.appendChild(dd);
    });
  }
  function splitShareToast(name) {
    ["log-toast-text", "log-viewer-toast-text"].forEach(function (id) {
      var tx = byId(id);
      if (!tx || tx.textContent.indexOf("This trip is from ") !== 0) return;
      tx.textContent = "";
      tx.appendChild(span("This trip is from")); tx.appendChild(document.createTextNode(" "));
      tx.appendChild(span(name, true)); tx.appendChild(document.createTextNode(". "));
      tx.appendChild(span("Open the Log for that water to share it."));
    });
  }
  // Option values follow their text, which the language picker translates, so pick by position in the English list.
  function pickShareOption(id, english) {
    var sel = byId(id);
    if (!sel) return;
    sel.value = english;
    if (!english || sel.value === english) return;
    var lists = { "c-keep": ["", "Released", "Kept (1)", "Kept (2)", "Kept (other)", "No fish"], "c-time": ["", "Day", "Night", "Dawn / dusk", "Mixed"] };
    var i = (lists[id] || []).indexOf(english);
    if (i > 0 && sel.options.length === lists[id].length) sel.selectedIndex = i;
  }
  function openShareTrip(id) {
    var e = loadEntries().filter(function (x) { return x.id === id; })[0];
    var fold = byId("add-trip"), form = byId("community-trip-form");
    if (!e || !fold || !form) return;
    var lake = e.lake || "hoover";
    if (lake !== LAKE) {
      showToast("This trip is from " + lakeShort(lake) + ". Open the Log for that water to share it.");
      splitShareToast(lakeShort(lake));
      return;
    }
    fold.open = true;
    form.reset();
    byId("c-date").value = /^\d{4}-\d{2}-\d{2}$/.test(e.date || "") ? e.date : "";
    byId("c-species").value = shareSpecies(e);
    byId("c-ramp").value = shareRamp(e);
    pickShareOption("c-time", shareTimeWindow(e));
    byId("c-bait").value = isNoFish(e) ? "" : String(e.bait || "").slice(0, 120);
    pickShareOption("c-keep", shareKeep(e));
    byId("c-notes").value = "";
    shareFrom = id;
    var box = byId("log-share-preview");
    if (box) box.hidden = false;
    sharePreview();
    fold.scrollIntoView({ block: "start" });
    var st = byId("log-share-preview-h"); if (st) st.focus({ preventScroll: true });
  }
  function initShareTrip() {
    var list = byId("log-list"), form = byId("community-trip-form");
    if (!list || !form || !byId("log-share-preview")) return;
    list.addEventListener("click", function (ev) {
      var b = ev.target.closest && ev.target.closest("[data-share-trip]");
      if (b) openShareTrip(b.getAttribute("data-share-trip"));
    });
    form.addEventListener("input", sharePreview);
    form.addEventListener("change", sharePreview);
    form.addEventListener("reset", function () { setTimeout(sharePreview, 0); });
  }
  function openCatchFromLakePage() {
    if (location.hash !== "#catch" || !byId("log-catch")) return;
    quickHereLake = true;
    selectTab("logbook");
    if (byId("log-catch-panel").hidden) openQuick();
    try { history.replaceState(null, "", location.pathname + location.search); } catch (e) { /* hash stays; harmless */ }
  }
  /* ---------- Slice 8: Stats tab ----------
   * Worked out from the saved entries each time the tab is drawn; nothing is stored and nothing is sent.
   * Samples are dropped when entries load and trashed entries live in the trash, so neither is counted.
   * A catch entry counts its quick catch count (count, else 1). A fishing trip is a tripId group, or, for older entries
   * without a tripId, the entries of one water on one day (the same grouping as the Trips tab). A trip with no fish is a
   * fishing trip whose entries are all no fish. Pending or not recorded conditions are left out of that breakdown and
   * the number left out is shown. Every row shows the catches and trips behind it; under 10 catches it says
   * "too few to call a pattern". Rows are counts only and never say why. */
  var statsPick = { water: "", month: "" };
  var STATS_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  var STATS_FEW = 10;

  function statsEntries() { return loadEntries().filter(function (e) { return e && !e.sample; }); }
  function statsTripKey(e) {
    return typeof e.tripId === "string" && e.tripId ? "t:" + e.tripId : "d:" + (e.lake || "hoover") + ":" + e.date;
  }
  function statsTime(e) {
    if (e.caughtAt && localDayOf(e.caughtAt) === e.date) return e.caughtAt;
    var c = e.conditions;
    if (c && typeof c === "object" && c.timeKnown && c.at && localDayOf(c.at) === e.date) return c.at;
    return "";
  }
  function statsHour(e) { var t = statsTime(e); if (!t) return -1; var d = new Date(t); return isNaN(d.getTime()) ? -1 : d.getHours(); }
  function condOk(e, k) { var c = e && e.conditions, f = c && typeof c === "object" ? c[k] : null; return f && f.s === "ok" && typeof f.v === "number" && isFinite(f.v) ? f : null; }
  function monthName(m) { var i = parseInt(m, 10); return STATS_MONTHS[i - 1] || m; }

  // groups: [{ key, label, order }] chosen per entry by fn, which returns null when the entry has no value for it
  function statsBreakdown(catches, fn, opts) {
    opts = opts || {};
    var rows = {}, left = { catches: 0, trips: {} };
    catches.forEach(function (e) {
      var g = fn(e), n = countOf(e);
      if (!g) { left.catches += n; left.trips[statsTripKey(e)] = 1; return; }
      var r = rows[g.key] || (rows[g.key] = { key: g.key, label: g.label, order: g.order, keep: g.keep, parts: g.parts, suffix: g.suffix, catches: 0, trips: {}, kept: 0 });
      r.catches += n; r.trips[statsTripKey(e)] = 1;
      if (keptOf(e)) r.kept += n;
    });
    var list = Object.keys(rows).map(function (k) { var r = rows[k]; r.tripCount = Object.keys(r.trips).length; return r; });
    if (opts.byCount) list.sort(function (a, b) { return b.catches - a.catches || b.tripCount - a.tripCount || a.label.localeCompare(b.label); });
    else list.sort(function (a, b) { return a.order - b.order || a.label.localeCompare(b.label); });
    if (opts.top) list = list.slice(0, opts.top);
    return { rows: list, leftCatches: left.catches, leftTrips: Object.keys(left.trips).length };
  }

  function statsEl(tag, cls, text) { var x = document.createElement(tag); if (cls) x.className = cls; if (text !== undefined) x.textContent = text; return x; }
  function statsParts(el, parts) { putParts(el, parts); return el; }
  function nCatches(n) { return n === 1 ? [{ t: "1" , keep: true }, { t: "catch" }] : [{ t: String(n), keep: true }, { t: "catches" }]; }
  function nTrips(n) { return n === 1 ? [{ t: "1", keep: true }, { t: "trip" }] : [{ t: String(n), keep: true }, { t: "trips" }]; }

  function statsSection(body, id, title, bd, leftWhat) {
    var sec = statsEl("section", "log-stat"); sec.setAttribute("data-stat", id);
    sec.appendChild(statsEl("h3", "", title));
    if (!bd.rows.length) {
      sec.appendChild(statsEl("p", "meta", "Nothing logged for this yet."));
    } else {
      var max = 1; bd.rows.forEach(function (r) { if (r.catches > max) max = r.catches; });
      var ul = statsEl("ul", "log-stat-rows");
      bd.rows.forEach(function (r) {
        var li = statsEl("li", "log-stat-row"); li.setAttribute("data-key", r.key);
        var top = statsEl("p", "log-stat-label"); if (r.parts) r.parts.forEach(function (pt) { top.appendChild(span(pt[0], pt[1])); }); else top.appendChild(span(r.label, !!r.keep)); if (r.suffix) { top.appendChild(document.createTextNode(" ")); top.appendChild(span(r.suffix)); } li.appendChild(top);
        var bar = statsEl("div", "log-stat-bar"); bar.setAttribute("aria-hidden", "true");
        var fill = statsEl("span", "log-stat-fill"); fill.style.width = Math.max(2, Math.round(r.catches / max * 100)) + "%";
        bar.appendChild(fill); li.appendChild(bar);
        var line = statsEl("p", "meta log-stat-n");
        statsParts(line, nCatches(r.catches).concat([{ t: "from" }], nTrips(r.tripCount)));
        li.appendChild(line);
        if (r.catches < STATS_FEW) li.appendChild(statsEl("p", "meta log-stat-few", "Too few to call a pattern."));
        ul.appendChild(li);
      });
      sec.appendChild(ul);
    }
    if (leftWhat && bd.leftCatches) {
      var lp = statsEl("p", "meta log-stat-left");
      statsParts(lp, nCatches(bd.leftCatches).concat([{ t: "left out:" }, { t: leftWhat }]));
      sec.appendChild(lp);
    }
    body.appendChild(sec);
  }

  function fillStatsSelect(sel, first, values, label, want) {
    var key = JSON.stringify(values);
    if (sel.getAttribute("data-opts") !== key) {
      sel.textContent = "";
      [""].concat(values).forEach(function (v) { var o = document.createElement("option"); o.value = v; o.textContent = v ? label(v) : first; sel.appendChild(o); });
      sel.setAttribute("data-opts", key);
    }
    sel.value = values.indexOf(want) >= 0 ? want : "";
    return sel.value;
  }

  function renderStats() {
    var body = byId("log-stats-body");
    if (!body) return;
    var t0 = (window.performance && performance.now) ? performance.now() : 0;
    var st = readState();
    body.textContent = "";
    var scope = byId("log-stats-scope"), sum = byId("log-stats-sum"), empty = byId("log-stats-empty");
    scope.textContent = ""; sum.textContent = "";
    if (st.status === "unreadable" || st.status === "blocked") { if (empty) empty.hidden = true; return; }
    var all = statsEntries();
    if (empty) empty.hidden = all.length > 0;
    var waters = []; all.forEach(function (e) { var l = e.lake || "hoover"; if (waters.indexOf(l) < 0) waters.push(l); });
    waters.sort(function (a, b) { return lakeShort(a).localeCompare(lakeShort(b)); });
    statsPick.water = fillStatsSelect(byId("log-stats-water"), "All waters", waters, lakeShort, statsPick.water);
    var months = []; all.forEach(function (e) { var m = String(e.date || "").slice(5, 7); if (/^(0[1-9]|1[0-2])$/.test(m) && months.indexOf(m) < 0) months.push(m); });
    months.sort();
    statsPick.month = fillStatsSelect(byId("log-stats-month"), "Any month", months, monthName, statsPick.month);
    if (!all.length) return;

    var picked = all.filter(function (e) {
      if (statsPick.water && (e.lake || "hoover") !== statsPick.water) return false;
      if (statsPick.month && String(e.date || "").slice(5, 7) !== statsPick.month) return false;
      return true;
    });
    var where = [];
    if (statsPick.water) where.push({ t: lakeShort(statsPick.water), keep: true });
    if (statsPick.month) where.push({ t: monthName(statsPick.month) });
    statsParts(scope, where.length ? [{ t: "Showing" }].concat(where.length === 2 ? [where[0], { t: "in" }, where[1]] : where) : [{ t: "Showing all your saved trips" }]);

    // trips in view, and which of them had no fish
    var trips = {}, order = [];
    picked.forEach(function (e) { var k = statsTripKey(e); if (!trips[k]) { trips[k] = { fish: 0 }; order.push(k); } if (!isNoFish(e)) trips[k].fish += countOf(e); });
    var noFishTrips = order.filter(function (k) { return trips[k].fish === 0; }).length;
    var catches = picked.filter(function (e) { return !isNoFish(e); });
    var nCatch = 0, kept = 0;
    catches.forEach(function (e) { nCatch += countOf(e); if (keptOf(e)) kept += countOf(e); });
    var sp = [{ t: String(nCatch), keep: true }, { t: nCatch === 1 ? "catch" : "catches" }, { t: "from" }, { t: String(order.length), keep: true },
      { t: order.length === 1 ? "fishing trip" : "fishing trips" }, { t: "," }, { t: String(noFishTrips), keep: true }, { t: "with no fish" }, { t: "." }];
    if (nCatch) sp.push({ t: String(kept), keep: true }, { t: "kept" }, { t: "," }, { t: String(nCatch - kept), keep: true }, { t: "released" }, { t: "." });
    statsParts(sum, sp);
    if (nCatch && nCatch < STATS_FEW) body.appendChild(statsEl("p", "meta log-stat-few", "Under 10 catches in this view, too few to call a pattern."));
    if (!picked.length) { body.appendChild(statsEl("p", "meta", "No trips match this water and month.")); return; }

    statsSection(body, "species", "Species", statsBreakdown(catches, function (e) {
      var s = typeof e.species === "string" ? e.species.trim() : "";
      return s ? { key: norm(s), label: s, keep: true, order: 0 } : null;
    }, { byCount: true }), "no species written");
    if (!statsPick.water) statsSection(body, "lake", "By water", statsBreakdown(catches, function (e) {
      var l = e.lake || "hoover"; return { key: l, label: lakeShort(l), keep: true, order: 0 };
    }, { byCount: true }));
    if (!statsPick.month) statsSection(body, "month", "By month", statsBreakdown(catches, function (e) {
      var m = String(e.date || "").slice(5, 7); return /^(0[1-9]|1[0-2])$/.test(m) ? { key: m, label: monthName(m), order: parseInt(m, 10) } : null;
    }), "no date saved");
    statsSection(body, "year", "By year and month", statsBreakdown(catches, function (e) {
      var d = String(e.date || ""); if (!DAY_RE.test(d)) return null;
      return { key: d.slice(0, 7), label: monthName(d.slice(5, 7)) + " " + d.slice(0, 4), parts: [[monthName(d.slice(5, 7)), false], [" " + d.slice(0, 4), true]], order: parseInt(d.slice(0, 4) + d.slice(5, 7), 10) };
    }), "no date saved");
    var TOD = [["night", "Night, 9 PM to 5 AM", 0], ["morning", "Morning, 5 AM to 11 AM", 1], ["midday", "Midday, 11 AM to 4 PM", 2], ["evening", "Evening, 4 PM to 9 PM", 3]];
    statsSection(body, "time", "Time of day", statsBreakdown(catches, function (e) {
      var h = statsHour(e); if (h < 0) return null;
      var i = h >= 21 || h < 5 ? 0 : h < 11 ? 1 : h < 16 ? 2 : 3;
      return { key: TOD[i][0], label: TOD[i][1], order: TOD[i][2] };
    }), "no time of day saved");
    var MOONS = ["New moon", "Waxing crescent", "First quarter", "Waxing gibbous", "Full moon", "Waning gibbous", "Last quarter", "Waning crescent"];
    statsSection(body, "moon", "Moon phase", statsBreakdown(catches, function (e) {
      var c = e.conditions, m = c && typeof c === "object" ? c.moon : null;
      if (!m || m.s !== "ok" || !m.name) return null;
      var label = MOON_WORDS[m.name] || m.name, i = MOONS.indexOf(label);
      return { key: label, label: label, order: i < 0 ? 99 : i };
    }), "moon not worked out");
    var TB = [[50, "Under 50°F", [["Under", false], [" 50°F", true]]], [60, "50 to 59°F", [["50", true], [" to ", false], ["59°F", true]]],
      [70, "60 to 69°F", [["60", true], [" to ", false], ["69°F", true]]], [80, "70 to 79°F", [["70", true], [" to ", false], ["79°F", true]]], [Infinity, "80°F and up", [["80°F", true], [" and up", false]]]];
    statsSection(body, "watertemp", "Water temp", statsBreakdown(catches, function (e) {
      var f = condOk(e, "waterTemp"); if (!f) return null;
      for (var i = 0; i < TB.length; i++) if (f.v < TB[i][0]) return { key: "t" + i, label: TB[i][1], order: i };
      return null;
    }), "water temp pending or not recorded");
    var LB = [[-1, "More than 1 ft below full pool", [["More than", false], [" 1 ft ", true], ["below full pool", false]]],
      [-0.25, "0.25 to 1 ft below full pool", [["0.25", true], [" to ", false], ["1 ft ", true], ["below full pool", false]]],
      [0.25, "Within 0.25 ft of full pool", [["Within", false], [" 0.25 ft ", true], ["of full pool", false]]], [Infinity, "Above full pool"]];
    statsSection(body, "level", "Level vs full pool", statsBreakdown(catches, function (e) {
      var f = condOk(e, "vsFull"); if (!f) return null;
      for (var i = 0; i < LB.length; i++) if (i === 2 ? f.v <= LB[i][0] : f.v < LB[i][0] || i === 3) return { key: "l" + i, label: LB[i][1], order: i };
      return null;
    }), "level pending or not recorded");
    var PB = [[29.8, "Below 29.80 inHg"], [30.2, "29.80 to 30.20 inHg"], [Infinity, "Above 30.20 inHg"]];
    statsSection(body, "pressure", "Pressure", statsBreakdown(catches, function (e) {
      var f = condOk(e, "pressure"); if (!f) return null;
      for (var i = 0; i < PB.length; i++) if (f.v < PB[i][0]) return { key: "p" + i, label: PB[i][1], order: i };
      return null;
    }), "pressure pending or not recorded");
    statsSection(body, "lures", "Top lures and bait", statsBreakdown(catches, function (e) {
      var b = typeof e.bait === "string" ? e.bait.trim() : "";
      return b ? { key: norm(b), label: b, keep: true, order: 0 } : null;
    }, { byCount: true, top: 10 }), "no lure or bait written");
    statsSection(body, "tackle", "Top tackle box items", statsBreakdown(catches, function (e) {
      if (typeof e.lureId !== "string" || !e.lureId) return null;
      var it = tackleById(e.lureId);
      if (it) return { key: e.lureId, label: tackleLabel(it), keep: true, order: 0 };
      var b = typeof e.bait === "string" ? e.bait.trim() : "";
      return { key: e.lureId, label: b || "Removed from your tackle box", suffix: b ? "(removed from your tackle box)" : "", keep: !b, order: 0 };
    }, { byCount: true, top: 10 }), "no tackle box item picked");
    statsSection(body, "spots", "Top spots", statsBreakdown(catches, function (e) {
      var s = spotName(e); s = typeof s === "string" ? s.trim() : "";
      return s ? { key: (e.lake || "hoover") + ":" + norm(s), label: statsPick.water ? s : s + ", " + lakeShort(e.lake || "hoover"), keep: true, order: 0 } : null;
    }, { byCount: true, top: 10 }), "no spot written");
    if (t0) body.setAttribute("data-ms", String(Math.round(performance.now() - t0)));
  }

  function initStats() {
    if (!byId("log-stats")) return;
    byId("log-stats-water").addEventListener("change", function () { statsPick.water = this.value; renderStats(); });
    byId("log-stats-month").addEventListener("change", function () { statsPick.month = this.value; renderStats(); });
    byId("log-stats-gear").addEventListener("click", function () { selectTab("gear"); byId("log-tab-gear").focus(); });
  }

  /* Personal bests and life list, from saved non-sample entries */
  function gearEntries() { return loadEntries().filter(function (e) { return e && !e.sample && !e.noFish && typeof e.species === "string" && e.species.trim() && e.species.trim() !== "Other"; }); }
  function bestsBySpecies() {
    var by = {};
    gearEntries().forEach(function (e) {
      var k = norm(e.species);
      var g = by[k] || (by[k] = { species: e.species.trim(), length: 0, weight: 0, lenIds: [], wtIds: [] });
      var len = sizeOf(e, "length"), wt = sizeOf(e, "weight");
      if (len > g.length) { g.length = len; g.lenIds = [e.id]; } else if (len && len === g.length) g.lenIds.push(e.id);
      if (wt > g.weight) { g.weight = wt; g.wtIds = [e.id]; } else if (wt && wt === g.weight) g.wtIds.push(e.id);
    });
    return by;
  }
  function pbMarks(entries) {
    var by = bestsBySpecies(), marks = {};
    Object.keys(by).forEach(function (k) {
      by[k].lenIds.forEach(function (id) { (marks[id] = marks[id] || []).push(by[k].lenIds.length > 1 ? "Tied personal best length" : "Personal best length"); });
      by[k].wtIds.forEach(function (id) { (marks[id] = marks[id] || []).push(by[k].wtIds.length > 1 ? "Tied personal best weight" : "Personal best weight"); });
    });
    return marks;
  }
  function entryById(id) { return loadEntries().filter(function (e) { return e.id === id; })[0] || null; }
  function bestLine(label, ids, value, unit) {
    var li = document.createElement("li");
    var dates = ids.map(function (id) { var e = entryById(id); return e ? formatDate(e.date) : ""; }).filter(Boolean);
    var add = function (txt, keep) { var sp = document.createElement("span"); sp.textContent = txt; if (keep) sp.setAttribute("data-nb-keep", ""); li.appendChild(sp); };
    add(label); li.appendChild(document.createTextNode(": ")); add(value + " " + unit, true);
    if (ids.length > 1) { li.appendChild(document.createTextNode(", ")); add("tied by " + ids.length + " trips"); }
    if (dates.length) { li.appendChild(document.createTextNode(" (")); dates.forEach(function (dt, i) { if (i) li.appendChild(document.createTextNode(", ")); var tm = document.createElement("time"); tm.textContent = dt; li.appendChild(tm); }); li.appendChild(document.createTextNode(")")); }
    return li;
  }
  function renderBests() {
    var ul = byId("log-bests"), empty = byId("log-bests-empty"); if (!ul) return;
    var by = bestsBySpecies(), keys = Object.keys(by).filter(function (k) { return by[k].length || by[k].weight; }).sort(function (a, b) { return by[a].species.localeCompare(by[b].species); });
    ul.textContent = "";
    if (empty) empty.hidden = keys.length > 0;
    keys.forEach(function (k) {
      var g = by[k], li = document.createElement("li"); li.setAttribute("data-species", g.species);
      var n = document.createElement("p"); n.className = "log-best-species"; n.textContent = g.species; li.appendChild(n);
      var sub = document.createElement("ul"); sub.className = "log-best-lines";
      if (g.length) sub.appendChild(bestLine("Longest", g.lenIds, g.length, "in"));
      if (g.weight) sub.appendChild(bestLine("Heaviest", g.wtIds, g.weight, "lb"));
      li.appendChild(sub); ul.appendChild(li);
    });
  }
  function renderLife() {
    var ul = byId("log-life"), empty = byId("log-life-empty"); if (!ul) return;
    var by = {};
    gearEntries().forEach(function (e) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date || "")) return;
      var k = norm(e.species);
      if (!by[k] || e.date < by[k].date) by[k] = { species: e.species.trim(), date: e.date };
    });
    var keys = Object.keys(by).sort(function (a, b) { return by[a].date === by[b].date ? by[a].species.localeCompare(by[b].species) : (by[a].date < by[b].date ? -1 : 1); });
    ul.textContent = "";
    if (empty) empty.hidden = keys.length > 0;
    keys.forEach(function (k) {
      var li = document.createElement("li"); li.setAttribute("data-species", by[k].species);
      var n = document.createElement("span"); n.className = "log-life-species"; n.textContent = by[k].species;
      li.appendChild(n); li.appendChild(document.createTextNode(", ")); var fl = document.createElement("span"); fl.textContent = "first logged"; li.appendChild(fl); li.appendChild(document.createTextNode(" "));
      var t = document.createElement("time"); t.dateTime = by[k].date; t.textContent = formatDate(by[k].date); li.appendChild(t);
      ul.appendChild(li);
    });
  }
  function renderGear() { renderTackleList(); renderBests(); renderLife(); }

  /* backups */
  function tackleForBackup() {
    var ts = tackleState();
    if (ts.status !== "ok" || (!ts.items.length && !Object.keys(ts.gone).length)) return null;
    return { v: 1, items: ts.items, gone: ts.gone };
  }
  function fileTackle(x) {
    if (!x || typeof x !== "object" || Array.isArray(x) || !Array.isArray(x.items)) return null;
    var items = x.items.map(cleanTackleItem).filter(Boolean);
    var gone = {};
    if (x.gone && typeof x.gone === "object" && !Array.isArray(x.gone)) Object.keys(x.gone).forEach(function (k) { if (/^[\w-]{1,100}$/.test(k)) gone[k] = typeof x.gone[k] === "string" ? x.gone[k] : ""; });
    return { items: items, gone: gone };
  }
  // add the file's tackle items that are not here and were not removed here. Resolves the number added.
  function mergeFileTackle(ft) {
    if (!ft) return Promise.resolve(0);
    return refreshMem().then(function () {
      var ts = tackleState();
      if (ts.status === "unreadable") return 0;
      var have = {}; ts.items.forEach(function (x) { have[x.id] = true; });
      var add = [], seen = {};
      ft.items.forEach(function (it) {
        if (!it.id) it.id = "lure-" + hash(JSON.stringify([it.name, it.type, it.color, it.size, it.rod]));
        if (have[it.id] || seen[it.id] || own(ts.gone, it.id)) return;
        seen[it.id] = true; add.push(it);
      });
      var gone = cloneTrip(ts.gone), goneChanged = false;
      Object.keys(ft.gone).forEach(function (k) { if (!have[k] && !own(gone, k)) { gone[k] = ft.gone[k]; goneChanged = true; } });
      if (!add.length && !goneChanged) return 0;
      return writeTackle(tackleText(ts.items.concat(add), gone), ts.raw).then(function (w) { if (!w) { renderGear(); renderQuickTackle(); renderFormTackle(); } return w ? 0 : add.length; });
    });
  }
  function tackleAddedText(n) { return n === 1 ? "1 tackle item from the file was added to your tackle box." : n + " tackle items from the file were added to your tackle box."; }

  function initGear() {
    if (!byId("log-gear")) return;
    var f = byId("log-tackle-form");
    if (f) f.addEventListener("submit", submitTackle);
    var c = byId("log-tackle-cancel"); if (c) c.addEventListener("click", function () { resetTackleForm(); });
    var bait = byId("bait");
    if (bait) bait.addEventListener("input", function () { var it = formTackle && tackleById(formTackle); if (it && bait.value.trim() !== tackleLabel(it)) { formTackle = null; renderFormTackle(); } });
    var tf = byId("trip-form");
    if (tf) tf.addEventListener("reset", function () { formTackle = null; setTimeout(renderFormTackle, 0); });
    renderGear(); renderQuickTackle(); renderFormTackle();
  }
})();
