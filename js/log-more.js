/* Night Bite Log, Slice 10: folder auto-backup and CSV import. ES5. Nothing here is uploaded.
 * Folder auto-backup: off by default. The user picks a folder once (File System Access API); the folder handle is kept in
 * the nightbite-log IndexedDB database. After a save, a Night Bite Log File is written there, debounced, and read back to
 * check it. Only files this feature wrote are ever deleted. Where the API is missing, the section says so.
 * CSV import: pick a CSV, match columns, choose units, preview, then add through the normal import path. */
(function () {
  "use strict";
  var H = window.NightBiteLogHooks, CSV = window.NightBiteLogCsv;
  if (!H || !document.getElementById("log-backup")) return;
  function byId(id) { return document.getElementById(id); }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function plural(n, one, many) { return n + " " + (n === 1 ? one : (many || one + "s")); }
  function whenText(iso) {
    var d = new Date(iso); if (isNaN(d.getTime())) return "unknown";
    var months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], h = d.getHours(), m = d.getMinutes();
    return months[d.getMonth()] + " " + d.getDate() + ", " + d.getFullYear() + ", " + ((h % 12) || 12) + ":" + (m < 10 ? "0" : "") + m + (h < 12 ? " AM" : " PM");
  }
  function say(node, lines) {
    if (!node) return;
    node.textContent = "";
    (Array.isArray(lines) ? lines : [lines]).forEach(function (t, i) { if (i) node.appendChild(document.createTextNode(" ")); node.appendChild(document.createTextNode(t)); });
    node.hidden = !lines || !lines.length;
  }

  /* ---------- small IndexedDB access to the Log's own database ---------- */
  function db() {
    return new Promise(function (resolve, reject) {
      var req;
      try { req = indexedDB.open("nightbite-log", 1); } catch (e) { reject(e); return; }
      req.onupgradeneeded = function () { var d = req.result; if (!d.objectStoreNames.contains("kv")) d.createObjectStore("kv"); };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error("idb")); };
    });
  }
  function kvGet(key) {
    return db().then(function (d) {
      return new Promise(function (resolve, reject) {
        var tx = d.transaction("kv", "readonly"), q = tx.objectStore("kv").get(key);
        q.onsuccess = function () { resolve(q.result); }; q.onerror = function () { reject(q.error); };
        tx.oncomplete = function () { d.close(); };
      });
    });
  }
  function kvPut(key, val) {
    return db().then(function (d) {
      return new Promise(function (resolve, reject) {
        var tx = d.transaction("kv", "readwrite");
        if (val === undefined) tx.objectStore("kv").delete(key); else tx.objectStore("kv").put(val, key);
        tx.oncomplete = function () { d.close(); resolve(true); }; tx.onabort = function () { d.close(); reject(tx.error); };
      });
    });
  }

  /* ======================= Folder auto-backup ======================= */
  var FKEY = "folder-backup-v1", KEEP_NEWEST = 3, KEEP_DAYS = 7, WAIT = 4000, MAXWAIT = 60000;
  var NAME_RE = /^night-bite-log-\d{4}-\d{2}-\d{2}-\d{6}(?:-\d+)?\.zip$/;
  var folder = { on: false, handle: null, name: "", files: [], last: null, error: "", perm: "" };
  var supported = typeof window.showDirectoryPicker === "function";
  var fStatus, fActions, timer = null, firstAt = 0, running = null, again = false;

  function saveFolder() {
    return kvPut(FKEY, { v: 1, on: folder.on, handle: folder.handle, name: folder.name, files: folder.files.slice(-80), last: folder.last }).catch(function () { return false; });
  }
  function loadFolder() {
    return kvGet(FKEY).then(function (v) {
      if (v && typeof v === "object" && v.v === 1) {
        folder.on = !!v.on; folder.handle = v.handle || null; folder.name = typeof v.name === "string" ? v.name : "";
        folder.files = Array.isArray(v.files) ? v.files.filter(function (n) { return typeof n === "string" && NAME_RE.test(n); }) : [];
        folder.last = v.last && typeof v.last === "object" ? v.last : null;
      }
    }, function () {});
  }
  function perm(handle, ask) {
    if (!handle) return Promise.resolve("none");
    var opts = { mode: "readwrite" };
    var q = typeof handle.queryPermission === "function" ? handle.queryPermission(opts).catch(function () { return "prompt"; }) : Promise.resolve("granted");
    return q.then(function (p) {
      if (p === "granted" || !ask || typeof handle.requestPermission !== "function") return p;
      return handle.requestPermission(opts).catch(function () { return "denied"; });
    });
  }
  function btn(label, ghost, fn) {
    var b = el("button", ghost ? "btn btn-ghost" : "btn", label); b.type = "button";
    b.addEventListener("click", fn);
    return b;
  }
  function renderFolder() {
    if (!fStatus) return;
    fActions.textContent = "";
    var lines = [];
    if (!supported) {
      lines.push("This browser can't save to a folder by itself. Use Save backup (.zip) above instead.");
      say(fStatus, lines); fActions.hidden = true; return;
    }
    if (!folder.handle) {
      lines.push(folder.on ? "Folder auto-backup is on, but no folder is chosen." : "Folder auto-backup is off.");
      lines.push("Pick a folder once, and the Log saves a Night Bite Log File there after your trips change.");
      fActions.appendChild(btn("Choose a folder", false, chooseFolder));
    } else if (!folder.on) {
      lines.push("Folder auto-backup is off. The folder " + folder.name + " is remembered.");
      fActions.appendChild(btn("Turn folder auto-backup back on", false, function () { reconnect(true); }));
      fActions.appendChild(btn("Choose a different folder", true, chooseFolder));
      fActions.appendChild(btn("Forget this folder", true, forgetFolder));
    } else if (folder.perm === "prompt" || folder.perm === "denied") {
      lines.push("The browser needs your OK to write to " + folder.name + " again.");
      fActions.appendChild(btn("Reconnect folder", false, function () { reconnect(false); }));
      fActions.appendChild(btn("Turn off folder auto-backup", true, turnOff));
    } else if (folder.error === "missing") {
      lines.push("The folder " + folder.name + " can't be found. It may have been moved, renamed or deleted.");
      fActions.appendChild(btn("Choose a folder", false, chooseFolder));
      fActions.appendChild(btn("Turn off folder auto-backup", true, turnOff));
    } else {
      lines.push("Folder auto-backup is on. Folder: " + folder.name + ".");
      if (folder.last && folder.last.at) lines.push("Last saved there: " + folder.last.name + ", " + whenText(folder.last.at) + ".");
      else lines.push("Nothing saved there yet.");
      if (folder.error === "failed") lines.push("The last folder backup didn't finish. It will try again after the next change, or tap Back up to the folder now.");
      if (folder.error === "nothing") lines.push("No trips saved on this phone yet, so there's nothing to back up.");
      fActions.appendChild(btn("Back up to the folder now", true, function () { runFolder(true); }));
      fActions.appendChild(btn("Turn off folder auto-backup", true, turnOff));
      fActions.appendChild(btn("Choose a different folder", true, chooseFolder));
    }
    say(fStatus, lines); fActions.hidden = !fActions.children.length;
  }
  function chooseFolder() {
    var pick;
    try { pick = window.showDirectoryPicker({ id: "night-bite-log", mode: "readwrite", startIn: "documents" }); }
    catch (e) { pick = Promise.reject(e); }
    pick.then(function (h) {
      return perm(h, true).then(function (p) {
        if (p !== "granted") { folder.perm = p; say(fStatus, "The folder wasn't allowed, so folder auto-backup stays as it was."); return; }
        folder.handle = h; folder.name = h.name || "the chosen folder"; folder.files = []; folder.last = null; folder.error = ""; folder.perm = "granted"; folder.on = true;
        return saveFolder().then(function () { renderFolder(); return runFolder(true); });
      });
    }, function (e) {
      if (e && e.name === "AbortError") return;
      say(fStatus, "The folder couldn't be opened. Use Save backup (.zip) instead.");
    });
  }
  function reconnect(turnOn) {
    if (!folder.handle) { chooseFolder(); return; }
    perm(folder.handle, true).then(function (p) {
      folder.perm = p;
      if (p !== "granted") { renderFolder(); say(fStatus, [fStatus.textContent, "The folder still isn't allowed."]); return; }
      if (turnOn) folder.on = true;
      folder.error = "";
      return saveFolder().then(function () { renderFolder(); return runFolder(true); });
    });
  }
  function turnOff() {
    folder.on = false;
    clearTimeout(timer); timer = null;
    saveFolder().then(renderFolder);
  }
  function forgetFolder() {
    folder.on = false; folder.handle = null; folder.name = ""; folder.files = []; folder.last = null; folder.error = "";
    saveFolder().then(renderFolder);
  }
  function listNames(dir) {
    var out = [];
    if (typeof dir.keys !== "function") return Promise.resolve(out);
    var it = dir.keys();
    function step() { return it.next().then(function (r) { if (r.done) return out; out.push(r.value); return step(); }); }
    return step();
  }
  function freeName(dir, base) {
    return dir.getFileHandle(base, { create: false }).then(function () {
      var n = 2;
      function tryN() {
        var nm = base.replace(/\.zip$/, "-" + n + ".zip");
        return dir.getFileHandle(nm, { create: false }).then(function () { n++; return tryN(); }, function () { return nm; });
      }
      return tryN();
    }, function () { return base; });
  }
  function writeAndCheck(dir, name, blob) {
    return dir.getFileHandle(name, { create: true }).then(function (fh) {
      return fh.createWritable().then(function (w) {
        return w.write(blob).then(function () { return w.close(); }, function (e) { return Promise.resolve(w.abort()).catch(function () {}).then(function () { throw e; }); });
      }).then(function () { return fh.getFile(); });
    }).then(function (f) {
      if (f.size !== blob.size) throw new Error("size");
      return H.readZip(f).then(function () { return true; });
    });
  }
  function dayOf(n) { var m = /^night-bite-log-(\d{4}-\d{2}-\d{2})-/.exec(n); return m ? m[1] : ""; }
  // Retention: the newest 3 files this feature wrote, plus the newest one from each of up to 7 earlier days (days before
  // the newest file's day). Five saves in a few minutes after a mistake therefore don't push out the earlier days.
  // Only names this feature recorded, and only names that look like our backups, are ever deleted.
  function keepSet(mine) {
    var sorted = mine.slice().sort(), keep = {}, i;
    sorted.slice(-KEEP_NEWEST).forEach(function (n) { keep[n] = true; });
    var newestDay = sorted.length ? dayOf(sorted[sorted.length - 1]) : "";
    var byDay = {};
    sorted.forEach(function (n) { var d = dayOf(n); if (d && d < newestDay) byDay[d] = n; });   // later name wins: newest of that day
    Object.keys(byDay).sort().slice(-KEEP_DAYS).forEach(function (d) { keep[byDay[d]] = true; });
    return keep;
  }
  function prune(dir) {
    var mine = folder.files.filter(function (n) { return NAME_RE.test(n); });
    var keep = keepSet(mine);
    var drop = mine.filter(function (n) { return !keep[n]; });
    return drop.reduce(function (p, n) {
      return p.then(function () {
        return dir.removeEntry(n).catch(function () {}).then(function () { folder.files = folder.files.filter(function (x) { return x !== n; }); });
      });
    }, Promise.resolve());
  }
  function runFolder(manual) {
    if (running) { again = true; return running; }
    if (!folder.on || !folder.handle) return Promise.resolve(false);
    // this write covers whatever was waiting, so a pending timer must not write the same thing again later
    clearTimeout(timer); timer = null; firstAt = 0;
    running = perm(folder.handle, false).then(function (p) {
      folder.perm = p;
      if (p !== "granted") { renderFolder(); return false; }
      var msgs = [];
      return H.buildZip(function (t) { msgs = [].concat(t); }).then(function (b) {
        if (!b) { folder.error = msgs.join(" ").indexOf("No trips saved") >= 0 ? "nothing" : "failed"; renderFolder(); return false; }
        var dir = folder.handle;
        return freeName(dir, b.ready.name).then(function (name) {
          folder.files.push(name);   // remembered before writing, so a half-written file is still ours to clean up
          return saveFolder().then(function () { return writeAndCheck(dir, name, b.ready.file); }).then(function () {
            folder.last = { at: new Date().toISOString(), name: name }; folder.error = "";
            H.noteBackup(name);
            return prune(dir);
          }).then(function () { return saveFolder(); }, function (e) {
            var nm = e && e.name;
            folder.error = nm === "NotFoundError" ? "missing" : nm === "NotAllowedError" || nm === "SecurityError" ? "" : "failed";
            if (nm === "NotAllowedError" || nm === "SecurityError") folder.perm = "prompt";
            return saveFolder();
          });
        });
      }).then(function () { renderFolder(); return !folder.error; });
    }).catch(function () { folder.error = "failed"; renderFolder(); return false; }).then(function (ok) {
      running = null;
      if (again) { again = false; scheduleFolder(); }
      return ok;
    });
    return running;
  }
  function scheduleFolder() {
    if (!folder.on || !folder.handle) return;
    var now = Date.now();
    if (!firstAt) firstAt = now;
    clearTimeout(timer);
    var wait = Math.max(0, Math.min(WAIT, firstAt + MAXWAIT - now));
    timer = setTimeout(function () { timer = null; firstAt = 0; runFolder(false); }, wait);
  }
  function initFolder() {
    var body = byId("log-backup").querySelector(".how-to-read-body");
    if (!body) return;
    var d = el("details", "how-to-read log-subfold"); d.id = "log-folder";
    d.appendChild(el("summary", "", "Folder auto-backup"));
    var b = el("div", "how-to-read-body");
    b.appendChild(el("p", "meta", "On a computer with Chrome or Edge, the Log can keep a Night Bite Log File in a folder you pick, after your trips change. If that folder is in your Drive, Dropbox or iCloud app, that app syncs it. It is off until you choose a folder."));
    fStatus = el("p", "meta log-io-status"); fStatus.id = "log-folder-status"; fStatus.setAttribute("role", "status"); fStatus.setAttribute("aria-live", "polite");
    fActions = el("div", "form-actions"); fActions.id = "log-folder-actions";
    b.appendChild(fStatus); b.appendChild(fActions);
    b.appendChild(el("p", "meta", "It keeps the newest 3 files it saved there, plus the newest one from each of up to 7 earlier days, and removes only its own older ones. Other files in the folder are never touched."));
    d.appendChild(b);
    var snaps = byId("log-snapshots");
    if (snaps && snaps.parentNode === body) body.insertBefore(d, snaps); else body.appendChild(d);
    loadFolder().then(function () {
      if (!supported || !folder.handle) { renderFolder(); return; }
      return perm(folder.handle, false).then(function (p) {
        folder.perm = p;
        renderFolder();
        if (folder.on && p === "granted") scheduleFolder();   // catch up on changes made while the page was closed
      });
    });
    document.addEventListener("nb-log-saved", function () { scheduleFolder(); });
    window.addEventListener("pagehide", function () { if (timer) { clearTimeout(timer); timer = null; firstAt = 0; runFolder(false); } });
  }

  /* ======================= CSV import ======================= */
  var MAX_CSV_BYTES = 10 * 1024 * 1024, MAX_ROWS = 20000;
  var FIELDS = [
    ["date", "Date"], ["when", "Date and time"], ["time", "Time"], ["species", "Species"], ["length", "Length"], ["weight", "Weight"],
    ["bait", "Lure or bait"], ["spot", "Spot"], ["water", "Water"], ["released", "Kept or released"], ["count", "Count"], ["notes", "Notes"],
    ["lat", "Latitude (only to find a named spot)"], ["lng", "Longitude (only to find a named spot)"], ["photo", "Photo link (not imported)"]
  ];
  var csvState = null, cStatus, cBox;

  function lakeIndex() {
    var idx = {};
    H.waters().forEach(function (id) {
      var n = H.lakeName(id) || { name: id, short: "", aliases: [] };
      [id, n.name, n.short].concat(n.aliases).forEach(function (s) { var k = CSV.norm(s); if (k && !idx[k]) idx[k] = id; });
      var k2 = CSV.norm(n.name).replace(/ (lake|reservoir|reservoirs)$/, ""); if (k2 && !idx[k2]) idx[k2] = id;
    });
    return idx;
  }
  function waterMatcher() {
    var idx = lakeIndex();
    return function (text) {
      var k = CSV.norm(text); if (!k) return "";
      if (idx[k]) return idx[k];
      var k2 = k.replace(/ (lake|reservoir)$/, "");
      return idx[k2] || "";
    };
  }
  function spotMatcher(lake, text) {
    var k = CSV.norm(text); if (!k) return "";
    var names = H.spots(lake), hit = "";
    names.forEach(function (n) { if (!hit && (CSV.norm(n) === k || CSV.norm(H.spotName({ lake: lake, location: n })) === k)) hit = n; });
    return hit;
  }
  function lakeLabel(id) { var n = H.lakeName(id); return n ? n.name : id; }

  function resetCsv() { csvState = null; cBox.textContent = ""; cBox.hidden = true; }
  function csvError(msg) { resetCsv(); say(cStatus, msg); }

  function readCsvFile(f) {
    if (f.size > MAX_CSV_BYTES) { csvError("That CSV is too big to import here (over 10 MB)."); return; }
    f.arrayBuffer().then(function (buf) {
      var kind = CSV.kindOf(buf);
      if (kind === "zip") {
        // a Night Bite Log File or another zip: hand it to Open a backup
        csvError(kind === "zip" ? "That is a .zip file, not a CSV. Use Open a backup for a Night Bite Log File." : "");
        return;
      }
      if (kind === "json") { csvError("That is a JSON file, not a CSV. Use Open a backup for a Night Bite backup."); return; }
      if (kind === "gpx") { csvError("That is a GPX file. This import reads CSV files only."); return; }
      var text = CSV.decode(buf).replace(/^\uFEFF/, "");
      var sn = CSV.sniff(text);
      if (!sn) { csvError("That file doesn't look like a CSV with columns."); return; }
      if (sn.skip) text = text.slice(sn.skip);
      var p = CSV.parseCsv(text, sn.d, 0);
      if (p.bad) { csvError("That CSV ends inside a quoted value, so it looks cut short. Nothing was added."); return; }
      if (p.rows.length < 2) { csvError("That CSV has no rows under its header."); return; }
      if (p.rows.length - 1 > MAX_ROWS) { csvError("That CSV has more than " + MAX_ROWS + " rows, too many to import at once."); return; }
      var headers = p.rows[0].map(function (h) { return String(h).trim(); });
      var sg = CSV.suggest(headers);
      csvState = { headers: headers, rows: p.rows.slice(1), map: sg.map, units: { length: sg.units.length === "mm" ? "mm" : sg.units.length === "cm" ? "cm" : "in",
        weight: /kg/.test(sg.units.weight || "") ? "kg" : sg.units.weight === "g" ? "g" : sg.units.weight === "oz" ? "oz" : "lb" }, order: "", defaultLake: H.pageLake, name: f.name };
      say(cStatus, "");
      showMapping();
    }, function () { csvError("Couldn't read that file."); });
  }

  function select(id, options, value) {
    var s = el("select"); if (id) s.id = id;
    options.forEach(function (o) { var op = el("option", "", o[1]); op.value = o[0]; s.appendChild(op); });
    if (value != null) s.value = value;
    return s;
  }
  function row(labelText, input) {
    var r = el("div", "form-row"), l = el("label", "", labelText);
    if (!input.id) input.id = "log-csv-" + Math.random().toString(36).slice(2, 8);
    l.htmlFor = input.id; r.appendChild(l); r.appendChild(input); return r;
  }
  function showMapping() {
    var st = csvState; if (!st) return;
    cBox.textContent = ""; cBox.hidden = false;
    cBox.appendChild(el("h3", "", "Match the columns"));
    cBox.appendChild(el("p", "meta", plural(st.rows.length, "row") + " in " + st.name + ". Check which column holds each detail. Columns left as Not in this file are skipped."));
    var cols = [["", "Not in this file"]].concat(st.headers.map(function (h, i) { return [String(i), h || "Column " + (i + 1)]; }));
    FIELDS.forEach(function (f) {
      var s = select("log-csv-map-" + f[0], cols, st.map[f[0]] != null ? String(st.map[f[0]]) : "");
      s.addEventListener("change", function () { if (s.value === "") delete st.map[f[0]]; else st.map[f[0]] = +s.value; });
      cBox.appendChild(row(f[1], s));
    });
    var lu = select("log-csv-len-unit", [["in", "Inches"], ["cm", "Centimeters"], ["mm", "Millimeters"]], st.units.length);
    lu.addEventListener("change", function () { st.units.length = lu.value; });
    cBox.appendChild(row("Length unit in the file", lu));
    var wu = select("log-csv-wt-unit", [["lb", "Pounds"], ["oz", "Ounces"], ["kg", "Kilograms"], ["g", "Grams"]], st.units.weight);
    wu.addEventListener("change", function () { st.units.weight = wu.value; });
    cBox.appendChild(row("Weight unit in the file", wu));
    cBox.appendChild(el("p", "meta", "A unit written in a value, like 60 cm or 2 kg, is used instead. Everything is saved in inches and pounds."));
    var waters = H.waters().map(function (id) { return [id, lakeLabel(id)]; });
    var dw = select("log-csv-default-water", waters, st.defaultLake);
    dw.addEventListener("change", function () { st.defaultLake = dw.value; });
    cBox.appendChild(row("Water for rows whose water isn't on the site", dw));
    var order = dateOrderOf(st);
    if (order === "ask" || order === "mixed" || st.order) {
      var od = select("log-csv-date-order", [["", "Choose…"], ["MDY", "Month/day/year"], ["DMY", "Day/month/year"]], st.order);
      od.addEventListener("change", function () { st.order = od.value; });
      cBox.appendChild(row("Dates like 03/04/2026 mean", od));
    }
    var acts = el("div", "form-actions");
    acts.appendChild(btn("Preview", false, function () { showPreview(); }));
    acts.appendChild(btn("Cancel", true, function () { resetCsv(); say(cStatus, "Nothing was added."); }));
    cBox.appendChild(acts);
  }
  function dateOrderOf(st) {
    var c = st.map.when != null ? st.map.when : st.map.date;
    if (c == null) return "none";
    return CSV.dateOrder(st.rows.map(function (r) { return String(r[c] == null ? "" : r[c]); }));
  }

  function showPreview() {
    var st = csvState; if (!st) return;
    if (st.map.date == null && st.map.when == null) { say(cStatus, "Pick the column that holds the date first."); return; }
    var order = dateOrderOf(st);
    if ((order === "ask" || order === "mixed") && !st.order) { say(cStatus, "Some dates could be month/day or day/month. Choose which one the file uses."); return; }
    say(cStatus, "");
    var built = CSV.build(st.rows, { map: st.map, units: st.units, order: st.order || (order === "MDY" || order === "DMY" ? order : "MDY"), headers: st.headers,
      lakeFor: waterMatcher(), spotFor: spotMatcher, defaultLake: st.defaultLake });
    // snap coordinates to a named spot of that water, within 1 km, only when the row has no spot of its own
    var jobs = built.entries.map(function (x) {
      if (x.entry.location || x.lat == null || x.lng == null) return Promise.resolve();
      return H.nearestSpot(x.entry.lake, x.lat, x.lng).then(function (best) { if (best && !best.close) { x.entry.location = best.name; x.snapped = true; } }, function () {});
    });
    Promise.all(jobs).then(function () {
      var doc = { app: "the-night-bite", kind: "trip-log", version: 1, entries: built.entries.map(function (x) { return x.entry; }) };
      return H.plan(JSON.stringify(doc)).then(function (p) { renderPreview(built, p); });
    }, function () { say(cStatus, "Couldn't work out what this CSV would add."); });
  }

  function renderPreview(built, p) {
    var st = csvState;
    cBox.textContent = ""; cBox.hidden = false;
    cBox.appendChild(el("h3", "", "Preview"));
    if (p.error) { cBox.appendChild(el("p", "", [].concat(p.error).join(" "))); cBox.appendChild(backButtons()); return; }
    var lines = [];
    lines.push(plural(built.entries.length, "row") + " read.");
    lines.push(p.added ? plural(p.added, "trip") + " would be added." : "No new trips would be added.");
    if (p.dupes) lines.push(plural(p.dupes, "trip") + " already here, skipped.");
    if (p.lookalikes) lines.push(plural(p.lookalikes, "trip") + " look like trips already here but are kept, as with any backup.");
    if (built.skipped) lines.push(plural(built.skipped, "row") + " skipped.");
    var unmatched = built.entries.filter(function (x) { return x.unmatchedWater; }).length;
    if (unmatched) lines.push(plural(unmatched, "row") + " named a water that isn't on the site, so " + (unmatched === 1 ? "it goes" : "they go") + " under " + lakeLabel(st.defaultLake) + ".");
    var snapped = built.entries.filter(function (x) { return x.snapped; }).length;
    if (snapped) lines.push(plural(snapped, "row") + " got the nearest named spot from the coordinates.");
    if (st.map.lat != null || st.map.lng != null) lines.push("Coordinates are not saved.");
    if (st.map.photo != null) lines.push("Photo links are not downloaded.");
    var badDates = built.problems.filter(function (q) { return q.field === "date"; }).length;
    if (badDates) lines.push(plural(badDates, "row") + " had a date that couldn't be read and " + (badDates === 1 ? "is" : "are") + " left out.");
    var badSize = built.problems.filter(function (q) { return q.field === "length" || q.field === "weight"; }).length;
    if (badSize) lines.push(plural(badSize, "size", "sizes") + " couldn't be read and " + (badSize === 1 ? "is" : "are") + " left blank.");
    lines.forEach(function (t) { cBox.appendChild(el("p", "", t)); });
    var table = el("table", "log-csv-preview"); table.id = "log-csv-preview";
    var hr = el("tr"); ["Date", "Water", "Species", "Length", "Weight", "Kept or released"].forEach(function (h) { hr.appendChild(el("th", "", h)); });
    var th = el("thead"); th.appendChild(hr); table.appendChild(th);
    var tb = el("tbody");
    built.entries.slice(0, 8).forEach(function (x) {
      var e = x.entry, tr = el("tr");
      [e.date, lakeLabel(e.lake), e.species, e.length ? e.length + " in" : "", e.weight ? e.weight + " lb" : "", e.disposition].forEach(function (v) { tr.appendChild(el("td", "", v)); });
      tb.appendChild(tr);
    });
    table.appendChild(tb);
    var wrap = el("div", "log-csv-scroll"); wrap.appendChild(table); cBox.appendChild(wrap);
    if (built.entries.length > 8) cBox.appendChild(el("p", "meta", "Showing the first 8."));
    cBox.appendChild(el("p", "meta", "Nothing is saved until you tap Add. A snapshot is saved first, so you can go back."));
    var acts = el("div", "form-actions");
    if (p.changes) {
      var add = btn("Add " + plural(p.added || p.changes, "trip"), false, function () {
        add.disabled = true;
        H.snapshotBefore().catch(function () { return false; }).then(function () { return H.apply(p); }).then(function (res) {
          if (res.error) { say(cStatus, [].concat(res.error)); add.disabled = false; return; }
          H.changed();
          resetCsv();
          say(cStatus, [].concat(H.summary(res), ["A snapshot from before the import is under Automatic snapshots."]));
        }, function () { say(cStatus, "Nothing was added."); add.disabled = false; });
      });
      acts.appendChild(add);
    }
    acts.appendChild(btn("Back to columns", true, showMapping));
    acts.appendChild(btn("Cancel", true, function () { resetCsv(); say(cStatus, "Nothing was added."); }));
    cBox.appendChild(acts);
  }
  function backButtons() {
    var acts = el("div", "form-actions");
    acts.appendChild(btn("Back to columns", true, showMapping));
    acts.appendChild(btn("Cancel", true, function () { resetCsv(); }));
    return acts;
  }
  function initCsv() {
    var body = byId("log-backup").querySelector(".how-to-read-body");
    if (!body || !CSV) return;
    var d = el("details", "how-to-read log-subfold"); d.id = "log-csv";
    d.appendChild(el("summary", "", "Import from a spreadsheet (CSV)"));
    var b = el("div", "how-to-read-body");
    b.appendChild(el("p", "meta", "Bring in catches from another app or a spreadsheet saved as CSV. You match the columns, check a preview, then add them. Trips already here are kept."));
    var inp = el("input"); inp.type = "file"; inp.id = "log-csv-file"; inp.accept = ".csv,text/csv,.txt,text/plain"; inp.hidden = true;
    var pick = btn("Choose a CSV file", true, function () { inp.value = ""; inp.click(); }); pick.id = "log-csv-btn";
    var acts = el("div", "form-actions"); acts.appendChild(pick);
    cStatus = el("p", "meta log-io-status"); cStatus.id = "log-csv-status"; cStatus.setAttribute("role", "status"); cStatus.setAttribute("aria-live", "polite"); cStatus.hidden = true;
    cBox = el("div", "log-csv-box"); cBox.id = "log-csv-box"; cBox.hidden = true;
    inp.addEventListener("change", function () { var f = inp.files && inp.files[0]; if (f) { resetCsv(); readCsvFile(f); } });
    b.appendChild(acts); b.appendChild(inp); b.appendChild(cStatus); b.appendChild(cBox);
    d.appendChild(b);
    var folderBox = byId("log-folder");
    if (folderBox && folderBox.nextSibling) body.insertBefore(d, folderBox.nextSibling); else body.appendChild(d);
  }

  // log.js boots after its store opens. Wait until the saved trips can be read, so the catch-up backup sees them.
  var tries = 0;
  (function wait() {
    var st = "";
    try { st = H.entries().length ? "ready" : ""; } catch (e) { st = ""; }
    if (!st && tries++ < 40) { setTimeout(wait, 100); return; }
    initFolder(); initCsv();
  })();
  window.NightBiteLogMore = { runFolder: runFolder, folder: folder };
})();
