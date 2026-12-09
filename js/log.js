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
 */
(function () {
  var STORAGE_KEY = "nightbite-log-v1";
  var COPY_PREFIX = "nightbite-log-unreadable-";
  // lakes (js/lakes.js): every entry carries a lake; entries saved before lakes existed are Hoover trips
  var LK = window.NightBiteLake, LAKES = window.NightBiteLakes;
  var LAKE = LK ? LK.id : "hoover";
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
  function readState() {
    var raw;
    try { raw = localStorage.getItem(STORAGE_KEY); } catch (e) { return { status: "blocked", entries: [], raw: null }; }
    if (raw === null) return { status: "empty", entries: [], raw: null };
    var parsed, bad = { status: "unreadable", entries: [], raw: raw };
    try { parsed = JSON.parse(raw); } catch (e) { return bad; }
    if (!Array.isArray(parsed)) return bad;
    for (var i = 0; i < parsed.length; i++) {
      if (!parsed[i] || typeof parsed[i] !== "object" || Array.isArray(parsed[i])) return bad;
    }
    // SAMPLE demos are never shown or kept; entries saved before lakes existed are Hoover trips (in memory only)
    var entries = parsed.filter(function (e) { return !e.sample; }).map(function (e) {
      if (!e.lake) e.lake = "hoover";
      return e;
    });
    return { status: "ok", entries: entries, raw: raw };
  }
  function loadEntries() { return readState().entries; }

  // The only place that writes the trips. Returns { ok: true } or { ok: false, reason: "unreadable" | "blocked" | "failed" }.
  // It re-reads first, so it never writes over text it couldn't read, and reads back after to be sure it stuck.
  function saveEntries(entries) {
    var st = readState();
    if (st.status === "unreadable" || st.status === "blocked") return { ok: false, reason: st.status };
    var text;
    try {
      text = JSON.stringify(entries);
      localStorage.setItem(STORAGE_KEY, text);
      if (localStorage.getItem(STORAGE_KEY) !== text) throw new Error("readback");
    } catch (e) {
      if (st.raw !== null) { try { localStorage.setItem(STORAGE_KEY, st.raw); } catch (e2) { /* nothing more to do */ } }
      return { ok: false, reason: "failed" };
    }
    return { ok: true };
  }

  function entriesToShow(entries) {
    return showAll() ? entries : entries.filter(function (e) { return e.lake === LAKE; });
  }

  function byId(id) { return document.getElementById(id); }
  function failText(reason, what) {
    var head = what === "remove" ? "That trip wasn't removed." : what === "clear" ? "Nothing was cleared." : "That trip wasn't saved.";
    var tail = reason === "unreadable" ? " The saved trips can't be read, so nothing can change until that's sorted out. See the note above."
      : reason === "blocked" ? " This browser won't let the Log save anything."
      : " This browser said no, maybe because its storage is full.";
    return head + tail + (what === "add" ? " Your answers are still in the form." : "");
  }
  function showSaveStatus(text) {
    var el = byId("log-save-status");
    if (!el) return;
    if (!text) { el.hidden = true; el.textContent = ""; return; }
    el.textContent = text; el.hidden = false;
    if (el.scrollIntoView) el.scrollIntoView({ block: "nearest" });
  }

  // the text of the log as a file, for the "Save the unreadable text" button
  function saveTextFile(text, name) {
    var url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    var a = document.createElement("a"); a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
  }
  function copyKeys() {
    var out = [];
    try { for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (k && k.indexOf(COPY_PREFIX) === 0) out.push(k); } } catch (e) { /* storage unavailable */ }
    return out.sort();
  }
  function mkBtn(label, ghost, fn) {
    var b = document.createElement("button"); b.type = "button"; b.className = "btn" + (ghost ? " btn-ghost" : ""); b.textContent = label;
    b.addEventListener("click", fn); return b;
  }
  function mkP(text, cls) { var p = document.createElement("p"); if (cls) p.className = cls; p.textContent = text; return p; }
  // Start a new log: copy the old text to its own key, read it back, and only then reset the log. Never without the copy.
  function startNewLog() {
    var st = readState();
    if (st.status !== "unreadable") return;
    if (!window.confirm("Start a new log? The old text stays on this phone and you can still save it to a file.")) return;
    var key = COPY_PREFIX + new Date().toISOString().replace(/[:.]/g, "-");
    try {
      localStorage.setItem(key, st.raw);
      if (localStorage.getItem(key) !== st.raw) throw new Error("readback");
    } catch (e) {
      try { localStorage.removeItem(key); } catch (e2) { /* nothing more to do */ }
      showSaveStatus("The old text couldn't be copied, so nothing was changed. Save it to a file first.");
      return;
    }
    try { localStorage.setItem(STORAGE_KEY, "[]"); } catch (e) { showSaveStatus("Nothing was changed. This browser said no."); return; }
    showSaveStatus("Started a new log. The old text is kept on this phone.");
    renderList();
  }
  // the note at the top of Your trips: only shown when something is wrong, or an unreadable copy is being kept
  function renderGuard(st) {
    var box = byId("log-guard");
    if (!box) return;
    var copies = copyKeys();
    box.textContent = "";
    if (st.status !== "unreadable" && st.status !== "blocked" && !copies.length) { box.hidden = true; return; }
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


  function renderList() {
    var list = document.getElementById("log-list");
    if (!list) return;
    var st = readState();
    renderGuard(st);
    var entries = entriesToShow(st.entries);
    // Sort by date descending
    entries.sort(function (a, b) {
      return (b.date || "").localeCompare(a.date || "");
    });

    var empty = document.getElementById("log-empty"), add = document.getElementById("add-private");
    var total = st.entries.length;
    if (st.status === "unreadable" || st.status === "blocked") {
      // never say "no trips" about text that couldn't be read
      list.replaceChildren();
      list.hidden = true;
      if (empty) empty.hidden = true;
      return;
    }
    if (entries.length === 0) {
      list.replaceChildren();
      list.hidden = true;
      if (empty) {
        empty.textContent = total && !showAll()
          ? "No " + lakeShort(LAKE) + " trips saved on this phone yet. All lakes shows your other trips."
          : "No trips saved on this phone yet. Add your first one below.";
        empty.hidden = false;
      }
      if (add && !total) add.open = true;
      return;
    }
    list.hidden = false;
    if (empty) empty.hidden = true;

    list.innerHTML = entries.map(function (e) {
      var badge = '<span class="meta">Your trip</span>';
      var delBtn = '<div class="trip-actions"><button type="button" class="btn btn-danger" data-delete="' +
          escapeAttr(e.id) + '" aria-label="Remove ' + escapeAttr((e.species || "trip") + ", " + dateLabel(e.date)) + '">Remove</button></div>';
      return (
        '<article class="paper-card" data-id="' + escapeAttr(e.id) + '">' +
        badge +
        ' <span class="lake-tag">' + escapeHtml(lakeShort(e.lake)) + "</span>" +
        "<h3>" + escapeHtml(e.species || "Unknown") + "</h3>" +
        '<dl class="trip-dl">' +
        "<dt>Date</dt><dd>" + dateTag(e.date) + "</dd>" +
        "<dt>Spot</dt><dd>" + escapeHtml(spotName(e) || "Not listed") + "</dd>" +
        "<dt>Bait</dt><dd>" + escapeHtml(e.bait || "Not listed") + "</dd>" +
        "<dt>Keep?</dt><dd>" + escapeHtml(e.disposition || "Not listed") + "</dd>" +
        "</dl>" +
        (e.notes ? "<p>" + escapeHtml(e.notes) + "</p>" : "") +
        delBtn +
        "</article>"
      );
    }).join("");

    list.querySelectorAll("[data-delete]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        deleteUserEntry(btn.getAttribute("data-delete"));
      });
    });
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
    // Only remove non-sample entries matching id
    var entries = loadEntries().filter(function (e) {
      if (e.id === id && !e.sample) return false;
      return true;
    });
    var res = saveEntries(entries);
    showSaveStatus(res.ok ? "" : failText(res.reason, "remove"));
    renderList();
  }

  function clearUserEntries() {
    var res = saveEntries([]);
    showSaveStatus(res.ok ? "" : failText(res.reason, "clear"));
    renderList();
  }

  function addEntry(data) {
    var entries = loadEntries();
    entries.push({
      id: "user-" + Date.now(),
      sample: false,
      lake: LAKE,
      date: data.date,
      location: data.location,
      bait: data.bait,
      species: data.species,
      disposition: data.disposition,
      notes: data.notes
    });
    var res = saveEntries(entries);
    if (res.ok) renderList();
    return res;
  }

  function initForm() {
    var form = document.getElementById("trip-form");
    if (!form) return;

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var fd = new FormData(form);
      var res = addEntry({
        date: fd.get("date") || "",
        location: fd.get("location") || "",
        bait: fd.get("bait") || "",
        species: fd.get("species") || "",
        disposition: fd.get("disposition") || "",
        notes: fd.get("notes") || ""
      });
      if (!res.ok) { showSaveStatus(failText(res.reason, "add")); return; }   // the form keeps what was typed
      showSaveStatus("");
      form.reset();
      // Set default date to today after reset
      var dateInput = form.querySelector('[name="date"]');
      if (dateInput) {
        dateInput.value = new Date().toISOString().slice(0, 10);
      }
    });

    var clearBtn = document.getElementById("clear-user-entries");
    if (clearBtn) {
      clearBtn.addEventListener("click", function () {
        if (window.confirm("Remove all the trips saved on this phone?")) {
          clearUserEntries();
        }
      });
    }

    var dateInput = form.querySelector('[name="date"]');
    if (dateInput && !dateInput.value) {
      dateInput.value = new Date().toISOString().slice(0, 10);
    }
  }

  /* ---------- backup: export and import (on this device, no network) ---------- */
  var LIMITS = { location: 120, bait: 120, species: 80, disposition: 40, notes: 500 };
  // one pair of limits for both directions: a file this page saves can always be opened again
  var MAX_CHARS = 12000000, MAX_TRIPS = 50000, FILE_VERSION = 1;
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
  function exportData() {
    return { app: "the-night-bite", kind: "trip-log", version: FILE_VERSION, exported: new Date().toISOString(), entries: loadEntries() };
  }
  function exportText() { return JSON.stringify(exportData(), null, 2); }

  function own(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }
  function norm(v) { return String(v == null ? "" : v).trim().toLowerCase().replace(/\s+/g, " "); }
  // what makes two trips "the same trip": lake, date, spot, species, bait, keep and notes. A list is stringified, so no
  // character in the text can run two fields together. The id and any extra fields are not part of it.
  function contentKey(e) {
    var lake = e.lake || "hoover";
    var spot = LAKES && LAKES.spotName ? LAKES.spotName(lake, e.location) : e.location;
    return JSON.stringify([lake, e.date, norm(spot), norm(e.species), norm(e.bait), norm(e.disposition), norm(e.notes)]);
  }
  // 53-bit text hash, so a trip with no id gets the same id every time the same file is opened
  function hash(str) {
    var h1 = 0xdeadbeef, h2 = 0x41c6ce57, i, ch;
    for (i = 0; i < str.length; i++) { ch = str.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
  }
  function altId(id, k) { return id.slice(0, 80) + "-r" + hash(k); }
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
    return { entry: out, trimmed: trimmed };
  }

  // Work out what a backup would do, without saving anything. Returns counts and the new trips, or { error }.
  // A file trip is skipped only when a trip here has the same id AND the same content (each trip here matches at most one
  // file trip, so copies in a file are kept). Look-alikes with another id are kept. A trip whose id belongs to a different
  // trip gets a new id made from its own content, so the same file opened again adds nothing.
  function plan(text) {
    if (typeof text !== "string" || text.length > MAX_CHARS) return { error: TOO_BIG };
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    var data;
    try { data = JSON.parse(text); } catch (e) { return { error: "That file isn't a Night Bite backup (it isn't JSON)." }; }
    var list = Array.isArray(data) ? data : (data && typeof data === "object" && Array.isArray(data.entries) ? data.entries : null);
    if (!list || (data && data.app && data.app !== "the-night-bite")) return { error: "That file isn't a Night Bite backup." };
    if (!Array.isArray(data) && data.version !== undefined) {
      if (typeof data.version !== "number" || !isFinite(data.version) || data.version < 1) return { error: "That file isn't a Night Bite backup." };
      if (data.version > FILE_VERSION) return { error: "That backup was made by a newer version of the Log. Nothing was added. Reload this page to get the latest version, then try again." };
    }
    if (list.length > MAX_TRIPS) return { error: "That backup has more trips than this page can open." };
    var st = readState();
    if (st.status === "unreadable") return { error: "The saved trips can't be read, so nothing was added. See the note at the top of Your trips." };
    if (st.status === "blocked") return { error: "This browser won't let the Log save anything, so nothing was added." };

    var have = st.entries, keyOf = have.map(contentKey), used = [], byIdx = new Map(), taken = new Set(), seen = new Set(keyOf), noId = new Map();
    have.forEach(function (e, i) { taken.add(e.id); if (!byIdx.has(e.id)) byIdx.set(e.id, []); byIdx.get(e.id).push(i); });
    function claim(id, k) {
      var c = byIdx.get(id) || [];
      for (var j = 0; j < c.length; j++) if (!used[c[j]] && keyOf[c[j]] === k) { used[c[j]] = true; return true; }
      return false;
    }
    var r = { added: 0, dupes: 0, skipped: 0, lookalikes: 0, trimmed: 0, newIds: 0, unknownLakes: 0, elsewhere: 0, total: list.length, entries: [], ids: [] };
    list.forEach(function (raw) {
      var c = clean(raw);
      if (!c) { if (!(raw && raw.sample)) r.skipped++; return; }
      var e = c.entry, k = contentKey(e);
      if (!e.id) { var n = noId.get(k) || 0; noId.set(k, n + 1); e.id = "user-import-" + hash(k) + (n ? "-" + (n + 1) : ""); }
      var alt = altId(e.id, k);
      // the trip may be here under its own id or under the ids a repeat of it was given (alt, alt-2, ...)
      var found = claim(e.id, k) || claim(alt, k);
      for (var q = 2; !found && byIdx.has(alt + "-" + q); q++) found = claim(alt + "-" + q, k);
      if (found) { r.dupes++; return; }
      if (taken.has(e.id)) {
        var id = alt, m = 2;
        while (taken.has(id)) id = alt + "-" + m++;
        e.id = id; r.newIds++;
      }
      if (seen.has(k)) r.lookalikes++;
      if (c.trimmed) r.trimmed++;
      if (!knownLake(e.lake)) r.unknownLakes++; else if (e.lake !== LAKE) r.elsewhere++;
      seen.add(k); taken.add(e.id);
      r.entries.push(e); r.ids.push({ id: e.id, key: k }); r.added++;
    });
    r.have = have;
    return r;
  }
  function previewImport(text) {
    var r = plan(text);
    if (r.error) return r;
    delete r.have;
    return r;
  }
  // text of a backup file -> { added, dupes, ... } or { error }; merges, never replaces. Saves only when something is new.
  function importText(text) {
    var r = plan(text);
    if (r.error) return r;
    if (r.added && !saveEntries(r.have.concat(r.entries)).ok) return { error: "This browser wouldn't save the trips (storage is full or blocked)." };
    delete r.have;
    if (r.added) renderList();
    return r;
  }
  // take back what one import added: only those trips, only while they are still as they were added
  function undoImport(ids) {
    var st = readState();
    if (st.status === "unreadable") return { error: "The saved trips can't be read, so nothing was changed." };
    if (st.status === "blocked") return { error: "This browser won't let the Log save anything, so nothing was changed." };
    var want = new Map(ids.map(function (a) { return [a.id, a.key]; })), removed = 0;
    var keep = st.entries.filter(function (e) {
      if (want.has(e.id) && want.get(e.id) === contentKey(e)) { removed++; return false; }
      return true;
    });
    if (removed && !saveEntries(keep).ok) return { error: "This browser wouldn't save that change, so the import is still here." };
    renderList();
    return { removed: removed };
  }

  function plural(n, one) { return n + " " + one + (n === 1 ? "" : "s"); }
  function notes(r) {
    var p = [];
    if (r.lookalikes) p.push(r.lookalikes === 1 ? "1 looks like another trip in the log. It's kept." : r.lookalikes + " look like other trips in the log. They're kept.");
    if (r.trimmed) p.push(r.trimmed === 1 ? "1 had text that was too long, so it was shortened." : r.trimmed + " had text that was too long, so it was shortened.");
    if (r.unknownLakes) p.push(r.unknownLakes === 1 ? "1 is from a water this page doesn't list. It's kept." : r.unknownLakes + " are from waters this page doesn't list. They're kept.");
    if (r.elsewhere && !showAll()) p.push(r.elsewhere === 1 ? "1 is for another water. All lakes shows it." : r.elsewhere + " are for other waters. All lakes shows them.");
    if (r.skipped) p.push("Skipped " + r.skipped + " that didn't look like a trip.");
    return p;
  }
  function dupeLine(r) { return plural(r.dupes, "trip") + " " + (r.dupes === 1 ? "was" : "were") + " already here."; }
  function summary(r) {
    if (r.error) return r.error;
    var parts = [r.added ? "Added " + plural(r.added, "trip") + "." : "No new trips in that file."];
    if (r.dupes) parts.push(dupeLine(r));
    return parts.concat(notes(r)).join(" ");
  }
  // the dry run: what opening the file would do, before anything is written
  function previewText(r) {
    var parts = ["This file has " + plural(r.added, "new trip") + "."];
    if (r.dupes) parts.push(r.dupes + " already here.");
    return parts.concat(notes(r), ["Nothing is saved until you tap Add."]).join(" ");
  }
  function initBackup() {
    var out = document.getElementById("log-export"), btn = document.getElementById("log-import-btn"),
      input = document.getElementById("log-import"), status = document.getElementById("log-io-status"),
      acts = document.getElementById("log-io-actions");
    function say(t) { if (status) { status.textContent = t; status.hidden = false; } }
    function buttons(list) {
      if (!acts) return;
      acts.replaceChildren();
      list.forEach(function (b) { acts.appendChild(mkBtn(b[0], b[1], b[2])); });
      acts.hidden = !list.length;
    }
    function offerUndo(r) {
      buttons([["Undo this import", true, function () {
        var u = undoImport(r.ids);
        say(u.error || "Undid that import. Removed " + plural(u.removed, "trip") + ".");
        buttons([]);
      }]]);
    }
    if (out) out.addEventListener("click", function () {
      buttons([]);
      var st = readState(), n = st.entries.length;
      if (st.status === "unreadable") { say("The saved trips can't be read. Use Save the unreadable text in the note at the top of Your trips."); return; }
      if (st.status === "blocked") { say("This browser won't let the Log read what's saved, so there's nothing to back up from here."); return; }
      if (!n) { say("No trips saved on this phone yet, so there's nothing to back up."); return; }
      var text = exportText(), name = fileName();
      if (n > MAX_TRIPS || text.length > MAX_CHARS) { say("This log is too big for one backup file that this page can open again."); return; }
      var url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
      var a = document.createElement("a"); a.href = url; a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
      say("Saved " + plural(n, "trip") + " to " + name + ".");
    });
    if (btn && input) {
      btn.addEventListener("click", function () { input.value = ""; input.click(); });
      input.addEventListener("change", function () {
        var f = input.files && input.files[0];
        if (!f) return;
        buttons([]);
        if (f.size > MAX_CHARS) { say(TOO_BIG); return; }
        var r = new FileReader();
        r.onload = function () {
          var text = String(r.result), p = previewImport(text);
          input.value = "";
          if (p.error || !p.added) { say(summary(p)); return; }
          say(previewText(p));
          buttons([
            ["Add " + plural(p.added, "trip"), false, function () {
              var res = importText(text);
              say(summary(res));
              if (res.error || !res.added) buttons([]); else offerUndo(res);
            }],
            ["Cancel", true, function () { say("Nothing was added."); buttons([]); }]
          ]);
        };
        r.onerror = function () { say("Couldn't read that file."); };
        r.readAsText(f);
      });
    }
  }
  window.NightBiteLogIO = { exportData: exportData, exportText: exportText, importText: importText, previewImport: previewImport, undoImport: undoImport,
    fileName: fileName, summary: summary, limits: { chars: MAX_CHARS, trips: MAX_TRIPS } };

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
    ["species", "c-species"].forEach(function (id) {
      var sel = document.getElementById(id);
      if (!sel || !LAKES.speciesNames) return;
      sel.textContent = "";
      var o = document.createElement("option"); o.value = ""; o.textContent = "Choose…"; sel.appendChild(o);
      LK.cfg.species.map(function (k) { return LAKES.speciesNames[k]; }).concat(["Other"]).forEach(function (name) {
        var op = document.createElement("option"); op.textContent = name; sel.appendChild(op);
      });
    });
  }

  // the GitHub trip form opens with this lake already picked (its Lake dropdown uses the full lake names)
  function issueLake() {
    var name = LK && LK.cfg && LK.cfg.name;
    if (!name) return;
    document.querySelectorAll('a[href*="template=trip-report.yml"]').forEach(function (a) {
      try { var u = new URL(a.href); u.searchParams.set("lake", name); a.href = u.href; } catch (e) {}
    });
  }

  if (document.getElementById("log-list")) {
    window.NightBiteLogFilter = window.NightBiteLogFilter || "lake";
    lakeSpots();
    issueLake();
    initLakeFilter();
    renderList();
    initForm();
    initBackup();
  }
  document.addEventListener("nb-lang", function () { renderList(); });
})();
