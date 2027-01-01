/* Night Bite Log CSV import (Slice 10). ES5, no network. Reads a CSV on this device and turns rows into Log entries.
 * Adapted from the log research importer (06-log-overhaul-tech/code/importer/core.js).
 *   decode(buf) -> text            UTF-8 (BOM dropped), UTF-16 with a BOM, else Windows-1252
 *   kindOf(buf) -> zip|json|gpx|kml|html|xml|csv
 *   parseCsv(text, delim, limit) -> { rows, bad }
 *   sniff(text) -> { d, skip } | null
 *   suggest(headers) -> { map: {field: column}, units: {length, weight} }
 *   dateOrder(values) -> none|mixed|DMY|MDY|ask
 *   build(rows, opts) -> { entries, problems, notes }
 * Coordinates are never put on an entry. Photo links are never fetched. */
(function (root) {
  "use strict";
  function norm(s) { return String(s == null ? "" : s).normalize("NFKC").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); }

  function decode(buf) {
    var b = new Uint8Array(buf);
    if (b[0] === 0xFF && b[1] === 0xFE) return new TextDecoder("utf-16le").decode(b);
    if (b[0] === 0xFE && b[1] === 0xFF) return new TextDecoder("utf-16be").decode(b);
    try { return new TextDecoder("utf-8", { fatal: true }).decode(b); }
    catch (e) { return new TextDecoder("windows-1252").decode(b); }
  }
  function kindOf(buf) {
    var b = new Uint8Array(buf, 0, Math.min(4, buf.byteLength));
    if (b[0] === 0x50 && b[1] === 0x4B) return "zip";
    var t = decode(buf.slice(0, 2048)).replace(/^(?:\u00ef\u00bb\u00bf|\s)+/, "");
    if (t.charAt(0) === "{" || t.charAt(0) === "[") return "json";
    if (t.charAt(0) === "<") return /<gpx[\s>]/i.test(t) ? "gpx" : /<kml[\s>]/i.test(t) ? "kml" : /<html|<!doctype html/i.test(t) ? "html" : "xml";
    return "csv";
  }
  // RFC 4180: quoted commas, doubled quotes, line breaks inside quotes; CRLF, LF or CR
  function parseCsv(t, d, limit) {
    var rows = [], row = [], cell = "", q = false, i = 0, n = t.length, c, bad = false;
    function endCell() { row.push(cell); cell = ""; }
    function endRow() { endCell(); if (row.length > 1 || row[0] !== "") rows.push(row); row = []; }
    for (; i < n; i++) {
      c = t.charAt(i);
      if (q) { if (c === '"') { if (t.charAt(i + 1) === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
      else if (c === '"' && cell === "") q = true;
      else if (c === d) endCell();
      else if (c === "\n" || c === "\r") { if (c === "\r" && t.charAt(i + 1) === "\n") i++; endRow(); if (limit && rows.length >= limit) return { rows: rows, bad: false }; }
      else cell += c;
    }
    if (q) bad = true;
    if (cell !== "" || row.length) endRow();
    return { rows: rows, bad: bad };
  }
  function sniff(t) {
    var sep = /^sep=(.)\r?\n/i.exec(t); if (sep) return { d: sep[1], skip: sep[0].length };
    var best = null;
    [",", ";", "\t", "|"].forEach(function (d) {
      var r = parseCsv(t.slice(0, 65536), d, 20).rows; if (!r.length || r[0].length < 2) return;
      var same = r.filter(function (x) { return x.length === r[0].length; }).length / r.length, score = same * 100 + Math.min(r[0].length, 50);
      if (!best || score > best.score) best = { d: d, skip: 0, score: score };
    });
    return best;
  }
  function dateOrder(values) {
    var a12 = 0, b12 = 0, n = 0;
    values.forEach(function (v) { var m = /^\s*(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4}|\d{2})\b/.exec(v); if (!m) return; n++; if (+m[1] > 12) a12++; if (+m[2] > 12) b12++; });
    if (!n) return "none"; if (a12 && b12) return "mixed"; if (a12) return "DMY"; if (b12) return "MDY"; return "ask";
  }
  var MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  function p2(n) { return (n < 10 ? "0" : "") + n; }
  function ymd(y, m, d) { var x = new Date(Date.UTC(y, m - 1, d)); return x.getUTCMonth() === m - 1 && x.getUTCDate() === d && y >= 1900 && y <= 2100 ? y + "-" + p2(m) + "-" + p2(d) : ""; }
  // -> { date, time } or null. A time with Z or an offset is turned into the device's own time zone.
  function parseWhen(v, order) {
    var s = String(v == null ? "" : v).trim(), m, y, d = "", rest = "";
    if (!s) return null;
    if ((m = /^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})(?:[T ](.*))?$/.exec(s))) {
      rest = m[4] || "";
      if (/(?:Z|UTC|[+\-]\d{2}:?\d{2})$/i.test(rest)) {
        var iso = m[1] + "-" + p2(+m[2]) + "-" + p2(+m[3]) + "T" + rest.replace(/\s*UTC$/i, "Z").replace(/\s+([+\-]\d{2}):?(\d{2})$/, "$1:$2").replace(/([+\-]\d{2})(\d{2})$/, "$1:$2");
        var t = new Date(iso); if (isNaN(t)) return null;
        return { date: t.getFullYear() + "-" + p2(t.getMonth() + 1) + "-" + p2(t.getDate()), time: p2(t.getHours()) + ":" + p2(t.getMinutes()) };
      }
      d = ymd(+m[1], +m[2], +m[3]);
    } else if ((m = /^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4}|\d{2})(?:,?\s+(.*))?$/.exec(s))) {
      if (order !== "MDY" && order !== "DMY") return null;
      y = +m[3]; if (y < 100) y += 2000;
      d = order === "MDY" ? ymd(y, +m[1], +m[2]) : ymd(y, +m[2], +m[1]); rest = m[4] || "";
    } else if ((m = /^(?:[a-z]{3,9},?\s+)?([a-z]{3})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})(?:,?\s+(?:at\s+)?(.*))?$/i.exec(s)) && MON[m[1].toLowerCase()]) {
      d = ymd(+m[3], MON[m[1].toLowerCase()], +m[2]); rest = m[4] || "";
    } else if ((m = /^(\d{1,2})[ \-]([a-z]{3})[a-z]*\.?[ \-](\d{4})(?:,?\s+(.*))?$/i.exec(s)) && MON[m[2].toLowerCase()]) {
      d = ymd(+m[3], MON[m[2].toLowerCase()], +m[1]); rest = m[4] || "";
    }
    return d ? { date: d, time: parseTime(rest) } : null;
  }
  function parseTime(v) {
    var m = /^\s*(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?\s*(?:([ap])\.?\s?m\.?)?\s*$/i.exec(String(v || "").replace(/[\u202f\u00a0]/g, " "));
    if (!m) return ""; var h = +m[1]; if (+m[2] > 59) return "";
    if (m[3]) { if (h < 1 || h > 12) return ""; h = h % 12 + (/p/i.test(m[3]) ? 12 : 0); }
    return h > 23 ? "" : p2(h) + ":" + m[2];
  }
  var FR = { "\u215b": .125, "\u00bc": .25, "\u215c": .375, "\u00bd": .5, "\u215d": .625, "\u00be": .75, "\u215e": .875 };
  function num(s) {
    s = String(s).trim(); var add = 0, m;
    s = s.replace(/\s*([\u215b\u00bc\u215c\u00bd\u215d\u00be\u215e])$/, function (_, c) { add = FR[c]; return ""; });
    if ((m = /^(?:(\d+)[ \-])?(\d+)\/(\d+)$/.exec(s))) return +m[3] ? (+(m[1] || 0)) + m[2] / m[3] : NaN;
    if (s === "" && add) return add;
    if (/^\d+,\d{1,2}$/.test(s)) s = s.replace(",", ".");
    return /^\d+(\.\d+)?$/.test(s) ? parseFloat(s) + add : NaN;
  }
  function r2(n) { return Math.round(n * 100) / 100; }
  // inches, or null when it can't be read. unit is used only when the cell has none.
  function inches(v, unit) {
    var s = String(v == null ? "" : v).trim().toLowerCase().replace(/[\u2032\u2019]/g, "'").replace(/[\u2033\u201d]|''/g, '"'), m, n;
    if (!s) return null;
    if ((m = /^(.+?)\s*(?:'|ft\.?|feet|foot)\s*(?:(.+?)\s*(?:"|in\.?|inch|inches)?)?$/.exec(s))) { n = num(m[1]) * 12 + (m[2] ? num(m[2]) : 0); }
    else if ((m = /^(.+?)\s*("|in\.?|inch|inches|cm|mm|m)$/.exec(s))) { n = num(m[1]); n = /cm/.test(m[2]) ? n / 2.54 : m[2] === "mm" ? n / 25.4 : m[2] === "m" ? n / .0254 : n; }
    else { n = num(s); n = unit === "in" ? n : unit === "cm" ? n / 2.54 : unit === "mm" ? n / 25.4 : NaN; }
    return isFinite(n) && n > 0 && n <= 99 ? r2(n) : null;
  }
  function pounds(v, unit) {
    var s = String(v == null ? "" : v).trim().toLowerCase(), m, n;
    if (!s) return null;
    if ((m = /^(.+?)\s*(?:lbs?\.?|pounds?|#)\s*(?:(.+?)\s*(?:oz\.?|ounces?)?)?$/.exec(s))) n = num(m[1]) + (m[2] ? num(m[2]) / 16 : 0);
    else if ((m = /^(.+?)\s*(oz\.?|ounces?|kgs?|kilograms?|g|grams?)$/.exec(s))) { n = num(m[1]); n = /^o/.test(m[2]) ? n / 16 : /^k/.test(m[2]) ? n / .45359237 : n / 453.59237; }
    else { n = num(s); n = unit === "lb" ? n : unit === "oz" ? n / 16 : unit === "kg" ? n / .45359237 : unit === "g" ? n / 453.59237 : NaN; }
    return isFinite(n) && n > 0 && n <= 200 ? r2(n) : null;
  }
  var HINT = {
    date: ["date", "catch date", "date caught", "caught on", "observed on", "start date", "eventdate", "event date", "trip date", "fishing date"],
    time: ["time", "catch time", "start time", "eventtime", "time caught"],
    when: ["date and time", "datetime", "timestamp", "caught at", "time observed at", "created at", "caught"],
    species: ["species", "fish species", "fish", "common name", "vernacularname", "species name", "fish type"],
    length: ["length", "fish length", "size", "length in", "total length"],
    weight: ["weight", "fish weight", "weight lb", "weight lbs"],
    bait: ["bait", "baits", "lure", "bait lure", "bait used", "lure bait", "tackle"],
    water: ["body of water", "bodies of water", "water body", "waterbody", "lake", "fishing water", "water", "lake name", "reservoir"],
    spot: ["fishing spot", "location", "spot", "place guess", "locality", "ramp", "spot name", "location name"],
    released: ["catch and release", "released", "catch release", "kept released", "kept or released", "release", "disposition", "kept"],
    count: ["quantity", "count", "number caught", "individualcount", "number", "qty", "amount"],
    notes: ["notes", "note", "comments", "comment", "description", "occurrenceremarks"],
    lat: ["latitude", "lat", "decimallatitude", "gps latitude"],
    lng: ["longitude", "lon", "lng", "long", "decimallongitude", "gps longitude"],
    photo: ["photo", "photos", "image", "images", "image url", "photo url", "picture"]
  };
  function unitIn(h) {
    var m = /[\(\[]\s*(in|inch|inches|cm|mm|lbs?|oz|kgs?|g)\s*[\)\]]\s*$/i.exec(h) || /[_ ](in|inches|cm|mm|lbs?|oz|kgs?)$/i.exec(h);
    return m ? m[1].toLowerCase().replace(/^inch.*/, "in").replace(/^lbs$/, "lb").replace(/^kgs$/, "kg") : "";
  }
  function suggest(headers) {
    var map = {}, units = {}, used = {};
    Object.keys(HINT).forEach(function (f) {
      for (var i = 0; i < headers.length; i++) {
        var u = unitIn(headers[i]);
        var h = norm(u ? headers[i].replace(/[\(\[][^\)\]]*[\)\]]\s*$/, "").replace(new RegExp("[_ ]" + u.replace(/s$/, "") + "s?$", "i"), "") : headers[i]);
        if (!used[i] && HINT[f].indexOf(h) >= 0) { map[f] = i; used[i] = true; if (u && (f === "length" || f === "weight")) units[f] = u; return; }
      }
    });
    return { map: map, units: units };
  }
  // kept or released text -> "released" | "kept" | ""
  function fate(v, headerIsKept) {
    var k = norm(v);
    if (!k) return "";
    if (/^(released|release|yes|y|true|1|catch and release|c r|returned)$/.test(k)) return headerIsKept ? "kept" : "released";
    if (/^(kept|keep|no|n|false|0|harvested|harvest)$/.test(k)) return headerIsKept ? "released" : "kept";
    if (/^released/.test(k)) return "released";
    if (/^kept|^harvest/.test(k)) return "kept";
    return "";
  }
  function looksLikeCoords(s) { return /^\s*[+\-]?\d{1,3}(\.\d+)?\s*[,; ]\s*[+\-]?\d{1,3}(\.\d+)?\s*$/.test(s); }
  function coord(v, max) { var n = parseFloat(String(v || "").trim()); return isFinite(n) && Math.abs(n) <= max && /^\s*[+\-]?\d/.test(String(v)) ? n : null; }

  /* rows: data rows (no header). opts:
   *   map {field: column}, units {length: in|cm|mm, weight: lb|kg|oz|g}, order MDY|DMY,
   *   lakeFor(text) -> id or "", spotFor(lake, text) -> spot name or "", defaultLake,
   *   headers (for a "Kept" column, where yes means kept)
   * -> { entries: [{ row, entry, lat, lng, waterText, spotText, unmatchedWater }], problems: [{row, field, value}], skipped }
   * lat/lng ride beside the entry only, for snapping to a named spot; the caller drops them. */
  function build(rows, o) {
    var out = [], problems = [], skipped = 0;
    var keptHeader = o.map.released != null && o.headers && /^kept$/i.test(norm(o.headers[o.map.released]));
    rows.forEach(function (r, i) {
      function g(f) { var c = o.map[f]; return c == null || r[c] == null ? "" : String(r[c]).trim(); }
      var rowNo = i + 2;
      if (!r.some(function (c) { return String(c).trim() !== ""; })) { skipped++; return; }
      var w = parseWhen(g("when") || g("date"), o.order);
      if (!w && g("when") && g("date")) w = parseWhen(g("date"), o.order);
      if (!w) { problems.push({ row: rowNo, field: "date", value: g("when") || g("date") }); skipped++; return; }
      var waterText = g("water"), spotText = g("spot");
      if (looksLikeCoords(spotText)) spotText = "";
      var lake = o.lakeFor(waterText) || (waterText ? "" : o.lakeFor(spotText));
      var unmatched = false;
      if (!lake) { lake = o.defaultLake; unmatched = !!waterText || !!spotText; }
      var sp = g("species").slice(0, 80);
      var len = inches(g("length"), o.units.length || "in"), wt = pounds(g("weight"), o.units.weight || "lb");
      if (g("length") && len === null) problems.push({ row: rowNo, field: "length", value: g("length") });
      if (g("weight") && wt === null) problems.push({ row: rowNo, field: "weight", value: g("weight") });
      var f = fate(g("released"), keptHeader);
      var q = /^\d{1,3}$/.test(g("count")) ? Math.max(1, Math.min(999, +g("count"))) : 1;
      var disp = f === "released" ? "Released" : f === "kept" ? (q === 1 ? "Kept (1)" : q === 2 ? "Kept (2)" : "Kept (other)") : "";
      if (!sp && /^no fish$/i.test(norm(g("released")))) disp = "No fish";
      var loc = o.spotFor(lake, spotText) || spotText;
      var e = { sample: false, lake: lake, date: w.date, location: String(loc || "").slice(0, 120), bait: g("bait").slice(0, 120), species: sp, disposition: disp, notes: g("notes").slice(0, 500) };
      if (disp === "No fish") e.noFish = true;
      if (len) e.length = len;
      if (wt) e.weight = wt;
      if (q > 1) e.count = q;
      var tm = w.time || parseTime(g("time"));
      if (tm) e.caughtAt = w.date + "T" + tm + ":00";
      if (!e.species && !e.location && !e.bait && !e.notes) { problems.push({ row: rowNo, field: "empty", value: "" }); skipped++; return; }
      out.push({ row: rowNo, entry: e, lat: coord(g("lat"), 90), lng: coord(g("lng"), 180), waterText: waterText, spotText: spotText, unmatchedWater: unmatched, spotMatched: !!(spotText && loc !== spotText) });
    });
    return { entries: out, problems: problems, skipped: skipped };
  }
  root.NightBiteLogCsv = { decode: decode, kindOf: kindOf, parseCsv: parseCsv, sniff: sniff, dateOrder: dateOrder, parseWhen: parseWhen, parseTime: parseTime,
    inches: inches, pounds: pounds, suggest: suggest, build: build, norm: norm, fate: fate };
})(typeof window !== "undefined" ? window : globalThis);
