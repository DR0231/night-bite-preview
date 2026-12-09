/**
 * The Night Bite: your trips on the Log page (localStorage nightbite-log-v1, this device only).
 * Guarded storage: saved text that can't be read is never treated as "no trips" and never written over. The page
 * keeps it, offers it as a download, and freezes saving until you choose "Start a new log" (the old text is copied to
 * a nightbite-log-unreadable-* key first and read back). Nothing is written when the page loads. Every write is checked
 * and says so when it fails.
 * Example (sample) trips are never stored or shown here. Backup: "Save a backup" downloads
 * night-bite-log-YYYY-MM-DD.json; "Open a backup" reads one with FileReader, checks every entry and adds the new
 * ones to what is saved (never replaces). No network. window.NightBiteLogIO is used by tools/check-log-io.cjs.
 */
(function () {
  var STORAGE_KEY = "nightbite-log-v1";
  var COPY_PREFIX = "nightbite-log-unreadable-";
  // lakes (js/lakes.js): every entry carries a lake; entries saved before lakes existed are Hoover trips
  var LK = window.NightBiteLake, LAKES = window.NightBiteLakes;
  var LAKE = LK ? LK.id : "hoover";
  function lakeShort(id) { return (LAKES && LAKES.all[id] && LAKES.all[id].short) || "Hoover"; }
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
  function today() {
    var d = new Date(), z = function (n) { return (n < 10 ? "0" : "") + n; };
    return d.getFullYear() + "-" + z(d.getMonth() + 1) + "-" + z(d.getDate());
  }
  function exportData() {
    return { app: "the-night-bite", kind: "trip-log", version: 1, exported: new Date().toISOString(), entries: loadEntries() };
  }
  function exportText() { return JSON.stringify(exportData(), null, 2); }
  function fileName() { return "night-bite-log-" + today() + ".json"; }
  function key(e) {
    var lake = e.lake || "hoover";
    var n = function (v) { return String(v || "").trim().toLowerCase().replace(/\s+/g, " "); };
    return [lake, e.date, n(LAKES && LAKES.spotName ? LAKES.spotName(lake, e.location) : e.location), n(e.species), n(e.bait), n(e.disposition), n(e.notes)].join("|");
  }
  // one entry from a file -> a clean entry, or null when it isn't a trip
  function clean(e, i) {
    if (!e || typeof e !== "object" || Array.isArray(e) || e.sample) return null;
    if (typeof e.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(e.date)) return null;
    var lake = e.lake == null || e.lake === "" ? "hoover" : e.lake;
    if (typeof lake !== "string" || (LAKES && LAKES.all && !LAKES.all[lake])) return null;
    var out = { id: "", sample: false, lake: lake, date: e.date };
    for (var k in LIMITS) {
      var v = e[k] == null ? "" : e[k];
      if (typeof v !== "string") return null;
      out[k] = v.slice(0, LIMITS[k]);
    }
    if (!out.species && !out.location && !out.bait && !out.notes) return null;
    out.id = typeof e.id === "string" && /^[\w-]{1,64}$/.test(e.id) ? e.id : "user-import-" + Date.now() + "-" + i;
    return out;
  }
  // text of a backup file -> { added, dupes, skipped } or { error }; merges, never replaces
  function importText(text) {
    if (typeof text !== "string" || text.length > 2000000) return { error: "That file is too big to be a Night Bite backup." };
    var data;
    try { data = JSON.parse(text); } catch (e) { return { error: "That file isn't a Night Bite backup (it isn't JSON)." }; }
    var list = Array.isArray(data) ? data : (data && typeof data === "object" && Array.isArray(data.entries) ? data.entries : null);
    if (!list || (data && data.app && data.app !== "the-night-bite")) return { error: "That file isn't a Night Bite backup." };
    if (list.length > 5000) return { error: "That backup has more trips than this page can open." };
    var st = readState();
    if (st.status === "unreadable") return { error: "The saved trips can't be read, so nothing was added. See the note at the top of Your trips." };
    if (st.status === "blocked") return { error: "This browser won't let the Log save anything, so nothing was added." };
    var have = st.entries, keys = {}, ids = {};
    have.forEach(function (e) { keys[key(e)] = 1; ids[e.id] = 1; });
    var added = 0, dupes = 0, skipped = 0;
    list.forEach(function (raw, i) {
      var e = clean(raw, i);
      if (!e) { if (!(raw && raw.sample)) skipped++; return; }
      var k = key(e);
      if (keys[k]) { dupes++; return; }
      while (ids[e.id]) e.id = "user-import-" + Date.now() + "-" + i + "-" + Math.floor(Math.random() * 1e6);
      keys[k] = 1; ids[e.id] = 1; have.push(e); added++;
    });
    if (added && !saveEntries(have).ok) return { error: "This browser wouldn't save the trips (storage is full or blocked)." };
    renderList();
    return { added: added, dupes: dupes, skipped: skipped };
  }
  function plural(n, one) { return n + " " + one + (n === 1 ? "" : "s"); }
  function summary(r) {
    if (r.error) return r.error;
    var parts = [r.added ? "Added " + plural(r.added, "trip") + "." : "No new trips in that file."];
    if (r.dupes) parts.push(plural(r.dupes, "trip") + " " + (r.dupes === 1 ? "was" : "were") + " already here.");
    if (r.skipped) parts.push("Skipped " + r.skipped + " that didn't look like a trip.");
    return parts.join(" ");
  }
  function initBackup() {
    var out = document.getElementById("log-export"), btn = document.getElementById("log-import-btn"),
      input = document.getElementById("log-import"), status = document.getElementById("log-io-status");
    function say(t) { if (status) { status.textContent = t; status.hidden = false; } }
    if (out) out.addEventListener("click", function () {
      var st = readState(), n = st.entries.length;
      if (st.status === "unreadable") { say("The saved trips can't be read. Use Save the unreadable text in the note at the top of Your trips."); return; }
      if (st.status === "blocked") { say("This browser won't let the Log read what's saved, so there's nothing to back up from here."); return; }
      if (!n) { say("No trips saved on this phone yet, so there's nothing to back up."); return; }
      var url = URL.createObjectURL(new Blob([exportText()], { type: "application/json" }));
      var a = document.createElement("a"); a.href = url; a.download = fileName();
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
      say("Saved " + plural(n, "trip") + " to " + fileName() + ".");
    });
    if (btn && input) {
      btn.addEventListener("click", function () { input.value = ""; input.click(); });
      input.addEventListener("change", function () {
        var f = input.files && input.files[0];
        if (!f) return;
        if (f.size > 2000000) { say("That file is too big to be a Night Bite backup."); return; }
        var r = new FileReader();
        r.onload = function () { say(summary(importText(String(r.result)))); input.value = ""; };
        r.onerror = function () { say("Couldn't read that file."); };
        r.readAsText(f);
      });
    }
  }
  window.NightBiteLogIO = { exportData: exportData, exportText: exportText, importText: importText, fileName: fileName, summary: summary };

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
