/* Night Bite Log, Slice 9: "Your history here" on lake pages, read only.
 * Reads the private log on this device and never writes: it does not create the IndexedDB database (it first asks
 * indexedDB.databases() whether nightbite-log exists, and opens it read only), and it never writes localStorage.
 * If the browser cannot list databases, it opens nightbite-log and aborts the upgrade, so a missing database is
 * never created; then it reads the trips, or the old localStorage list when the database was never moved.
 * Nothing is sent anywhere. No js/log.js on lake pages. */
(function () {
  var box = document.getElementById("nb-history");
  if (!box) return;
  var LK = window.NightBiteLake, LAKE = LK ? LK.id : "hoover";
  var MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

  function ls(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function parse(t) { if (!t) return []; try { var v = JSON.parse(t); return Array.isArray(v) ? v : []; } catch (e) { return []; } }

  function readTrips() {
    var idb = null;
    try { idb = window.indexedDB; } catch (e) { idb = null; }
    if (!idb) return Promise.resolve(parse(ls("nightbite-log-v1")));
    function listed() {
      if (typeof idb.databases !== "function") return Promise.resolve(true);
      return idb.databases().then(function (dbs) {
        return (dbs || []).some(function (d) { return d && d.name === "nightbite-log"; });
      }, function () { return true; });
    }
    return listed().then(function (has) {
      if (!has) return parse(ls("nightbite-log-v1"));
      return new Promise(function (res) {
        var req;
        try { req = idb.open("nightbite-log"); } catch (e) { res([]); return; }
        req.onupgradeneeded = function () { try { req.transaction.abort(); } catch (e) {} };
        req.onerror = function () { res(ls("nightbite-log-store-moved") ? [] : parse(ls("nightbite-log-v1"))); };
        req.onsuccess = function () {
          var db = req.result;
          if (!db.objectStoreNames.contains("kv")) { db.close(); res(parse(ls("nightbite-log-v1"))); return; }
          try {
            var st = db.transaction("kv", "readonly").objectStore("kv");
            var m = st.get("meta"), t = st.get("trips");
            st.transaction.oncomplete = function () {
              db.close();
              if (m.result && m.result.migrated) res(parse(t.result && t.result.text));
              else res(parse(ls("nightbite-log-v1")));
            };
            st.transaction.onabort = function () { db.close(); res([]); };
          } catch (e) { db.close(); res([]); }
        };
      });
    }, function () { return parse(ls("nightbite-log-v1")); });
  }

  function isNoFish(e) { return e && (e.noFish === true || e.disposition === "No fish"); }
  function countOf(e) { var n = e && e.count; return typeof n === "number" && n >= 1 ? Math.floor(n) : 1; }
  function tripKey(e) { return typeof e.tripId === "string" && e.tripId ? "t:" + e.tripId : "d:" + e.date; }
  function norm(s) { return String(s || "").trim().toLowerCase().replace(/\s+/g, " "); }
  function span(text, keep) { var s = document.createElement("span"); s.textContent = text; if (keep) s.setAttribute("data-nb-keep", ""); return s; }
  function row(dl, label, parts) {
    var dt = document.createElement("dt"); dt.textContent = label; dl.appendChild(dt);
    var dd = document.createElement("dd");
    parts.forEach(function (x, k) {
      if (k && x.t !== "," && x.t !== ".") dd.appendChild(document.createTextNode(" "));
      dd.appendChild(span(x.t, x.keep));
    });
    dl.appendChild(dd);
  }
  function dateText(d) {
    try { return new Date(d + "T12:00:00").toLocaleDateString(document.documentElement.lang || "en", { month: "short", day: "numeric", year: "numeric" }); }
    catch (e) { return d; }
  }

  function summarize(all) {
    var mine = all.filter(function (e) { return e && typeof e === "object" && !e.sample && (e.lake || "hoover") === LAKE; });
    if (!mine.length) return null;
    var trips = {}, catches = 0, last = "", months = {}, lures = {};
    mine.forEach(function (e) {
      trips[tripKey(e)] = 1;
      if (/^\d{4}-\d{2}-\d{2}$/.test(e.date || "") && e.date > last) last = e.date;
      if (isNoFish(e)) return;
      var n = countOf(e);
      catches += n;
      var m = String(e.date || "").slice(5, 7);
      if (/^(0[1-9]|1[0-2])$/.test(m)) months[m] = (months[m] || 0) + n;
      var b = typeof e.bait === "string" ? e.bait.trim() : "";
      if (b) { var k = norm(b); lures[k] = lures[k] || { label: b, n: 0 }; lures[k].n += n; }
    });
    var bestM = null;
    Object.keys(months).sort().forEach(function (m) { if (!bestM || months[m] > months[bestM]) bestM = m; });
    var topL = null;
    Object.keys(lures).sort().forEach(function (k) { if (!topL || lures[k].n > lures[topL].n) topL = k; });
    return { trips: Object.keys(trips).length, catches: catches, last: last, bestMonth: bestM, bestMonthN: bestM ? months[bestM] : 0, topLure: topL ? lures[topL].label : "", topLureN: topL ? lures[topL].n : 0 };
  }

  function draw(s) {
    var body = box.querySelector(".nb-history-body");
    if (!body || !s) return;
    body.textContent = "";
    var h = document.createElement("p"); h.className = "nb-history-h"; h.textContent = "Your history here"; body.appendChild(h);
    var dl = document.createElement("dl"); dl.className = "nb-history-dl";
    var n = s.trips;
    row(dl, "Trips", [{ t: String(n), keep: true }, { t: n === 1 ? "fishing trip" : "fishing trips" }, { t: "," }, { t: String(s.catches), keep: true }, { t: s.catches === 1 ? "catch" : "catches" }]);
    if (s.last) row(dl, "Last visit", [{ t: dateText(s.last), keep: true }]);
    if (s.bestMonth) row(dl, "Best month", [{ t: MONTHS[parseInt(s.bestMonth, 10) - 1] }, { t: "," }, { t: String(s.bestMonthN), keep: true }, { t: s.bestMonthN === 1 ? "catch" : "catches" }]);
    if (s.topLure) row(dl, "Top lure or bait", [{ t: s.topLure, keep: true }, { t: "," }, { t: String(s.topLureN), keep: true }, { t: s.topLureN === 1 ? "catch" : "catches" }]);
    body.appendChild(dl);
    if (s.catches && s.catches < 10) { var f = document.createElement("p"); f.className = "meta nb-history-few"; f.textContent = "Under 10 catches here, too few to call a pattern."; body.appendChild(f); }
    var note = document.createElement("p"); note.className = "meta nb-history-note"; note.textContent = "From your log on this phone. Nothing is sent."; body.appendChild(note);
    var actions = box.querySelector(".nb-history-actions");
    if (actions) body.appendChild(actions);
    body.hidden = false;
    box.setAttribute("data-has-history", "");
  }

  [].slice.call(document.querySelectorAll("a[data-nb-log]")).forEach(function (a) {
    a.setAttribute("href", "log?lake=" + encodeURIComponent(LAKE) + "#catch");
  });
  readTrips().then(function (all) { try { draw(summarize(all)); } catch (e) { /* the button still works */ } }, function () {});
})();
