/* The Night Bite Log, Slice 6: official conditions stamped on a saved catch or trip.
 * Readings come only from the sources the lake pages already use, asked for the same way:
 *   USGS Water Data API (api.waterdata.usgs.gov) only, for USGS lake gauges;
 *   US Army Corps CWMS (cwms-data.usace.army.mil) for Corps lake gauges and Corps outflow water temperature;
 *   National Weather Service observations (api.weather.gov/stations/<lake station>/observations);
 *   moon, sunrise and sunset worked out on the device by js/astro.js.
 * Each request names only the lake's gauge or station and a time range, the same as the lake page requests. No notes,
 * photos, trip details or location are sent. Nothing here asks for the device location.
 * Every value carries its source, gauge or station and reading time. A reading is used only when it is within 90 minutes
 * of the catch's own time; a current reading is never put on a past catch. Missing values say "pending" while a later
 * try can still fill them, otherwise "not recorded". Nothing is estimated.
 * No solunar.
 */
(function () {
  if (window.NightBiteLogConditions) return;
  var LAKES = window.NightBiteLakes;
  var NEAR_MS = 90 * 60000;            // a reading must be within 90 minutes of the catch time
  var WX_WINDOW_MS = 6 * 864e5;        // NWS kept about 7 days of observations (checked Dec. 28, 2026); stay inside that
  var WATER_WINDOW_MS = 30 * 864e5;    // USGS and Corps keep longer history; catch-up stops after 30 days
  var MAX_TRIES = 5;                   // catch-up tries per stamp, then what is still missing says not recorded
  var USGS_API = "https://api.waterdata.usgs.gov/ogcapi/v1/collections/continuous/items?f=json&monitoring_location_id=USGS-";

  function getJson(url, ms, headers) {
    var ctl = window.AbortController ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, ms || 10000) : 0;
    var opts = {};
    if (ctl) opts.signal = ctl.signal;
    if (headers) opts.headers = headers;
    return fetch(url, opts).then(function (r) {
      clearTimeout(timer);
      if (!r.ok) { var err = new Error("http " + r.status); err.status = r.status; throw err; }
      return r.json();
    }, function (e) { clearTimeout(timer); throw e; });
  }
  // A source that rejects a range ending in the future gets the same range ending now.
  // The answer then only reaches now. A missing reading is a real gap only when now is past
  // catch + 90 min and the source has a reading after catch + 90 min (missOrPending).
  function rejectedFuture(e, to) {
    return !!(e && e.status >= 400 && e.status < 500 && to > Date.now());
  }
  function iso(ms) { return new Date(ms).toISOString().replace(/\.\d+Z$/, "Z"); }
  function r2(n) { return Math.round(n * 100) / 100; }
  function r1(n) { return Math.round(n * 10) / 10; }

  // the source has readings after the catch window (catch time + 90 min): a missing value is then really missing.
  // Otherwise the source may still publish a reading near the catch time, so the value stays pending.
  function missOrPending(times, t) { return times.some(function (x) { return x > t + NEAR_MS; }) ? { s: "none" } : { s: "pending" }; }
  // the reading nearest to t, only if within 90 minutes
  function nearest(list, t) {
    var best = null;
    list.forEach(function (p) { if (!best || Math.abs(p.t - t) < Math.abs(best.t - t)) best = p; });
    return best && Math.abs(best.t - t) <= NEAR_MS ? best : null;
  }

  /* One fetch shared by entries of the same lake and nearby times: ranges are widened to 6 hour blocks, and an answer
     (or a failure) is reused for 10 minutes. At most PAGE_CAP requests per page load. */
  var BLOCK = 6 * 36e5, REUSE_MS = 10 * 60000, PAGE_CAP = 8;
  var cache = {}, sent = 0, capped = false;
  function blocks(from, to) { return [Math.floor(from / BLOCK) * BLOCK, Math.ceil(to / BLOCK) * BLOCK]; }
  function shared(key, fn) {
    var hit = cache[key];
    if (hit && Date.now() - hit.at < REUSE_MS) return hit.p;
    if (sent >= PAGE_CAP) { capped = true; return Promise.reject(new Error("cap")); }
    sent++;
    var p = fn();
    cache[key] = { at: Date.now(), p: p };
    return p;
  }
  function usgsRange(site, codes, from, to) {
    var b = blocks(from, to); from = b[0]; to = b[1];
    return shared("u|" + site + "|" + codes.join(",") + "|" + from + "|" + to, function () { return usgsFetch(site, codes, from, to); });
  }
  function usgsFetch(site, codes, from, to) {
    var url = USGS_API + encodeURIComponent(site) + "&parameter_code=" + codes.join(",") + "&datetime=" +
      encodeURIComponent(iso(from) + "/" + iso(to)) + "&skipGeometry=true&properties=parameter_code,time,value,monitoring_location_id&limit=1000";
    return getJson(url, 10000).catch(function (e) {
      if (!rejectedFuture(e, to)) throw e;
      var url2 = USGS_API + encodeURIComponent(site) + "&parameter_code=" + codes.join(",") + "&datetime=" +
        encodeURIComponent(iso(from) + "/" + iso(Date.now())) + "&skipGeometry=true&properties=parameter_code,time,value,monitoring_location_id&limit=1000";
      return getJson(url2, 10000);
    }).then(function (j) {
      var out = {};
      (j.features || []).forEach(function (f) {
        var p = f && f.properties; if (!p) return;
        if (p.monitoring_location_id && p.monitoring_location_id !== "USGS-" + site) return;   // never another gauge
        var n = parseFloat(p.value), t = Date.parse(p.time);
        if (!isFinite(n) || n <= -9999 || !isFinite(t)) return;
        (out[p.parameter_code] = out[p.parameter_code] || []).push({ t: t, v: n });
      });
      return out;
    });
  }

  function cwmsRange(office, ts, from, to, english) {
    var b = blocks(from, to); from = b[0]; to = b[1];
    return shared("c|" + office + "|" + ts + "|" + from + "|" + to, function () { return cwmsFetch(office, ts, from, to, english); });
  }
  function cwmsFetch(office, ts, from, to, english) {
    var url = "https://cwms-data.usace.army.mil/cwms-data/timeseries?office=" + encodeURIComponent(office) + "&name=" + encodeURIComponent(ts) +
      (english ? "&unit=EN" : "") + "&begin=" + iso(from) + "&end=" + iso(to) + "&page-size=1000";
    return getJson(url, 10000, { Accept: "application/json;version=2" }).catch(function (e) {
      if (!rejectedFuture(e, to)) throw e;
      var url2 = "https://cwms-data.usace.army.mil/cwms-data/timeseries?office=" + encodeURIComponent(office) + "&name=" + encodeURIComponent(ts) +
        (english ? "&unit=EN" : "") + "&begin=" + iso(from) + "&end=" + iso(Date.now()) + "&page-size=1000";
      return getJson(url2, 10000, { Accept: "application/json;version=2" });
    }).then(function (j) {
      var c = /^(C|degC|celsius)$/i.test(String(j.units || "")), out = [];
      (j.values || []).forEach(function (row) {
        var v = row && row[1];
        if (typeof v === "number" && isFinite(v)) out.push({ t: row[0], v: v, c: c });
      });
      return out;
    });
  }

  function nwsRange(station, from, to) {
    var b = blocks(from, to); from = b[0]; to = b[1];
    return shared("n|" + station + "|" + from + "|" + to, function () { return nwsFetch(station, from, to); });
  }
  function nwsFetch(station, from, to) {
    var url = "https://api.weather.gov/stations/" + encodeURIComponent(station) + "/observations?start=" + encodeURIComponent(iso(from)) + "&end=" + encodeURIComponent(iso(to));
    return getJson(url, 10000, { Accept: "application/geo+json" }).catch(function (e) {
      if (!rejectedFuture(e, to)) throw e;
      var url2 = "https://api.weather.gov/stations/" + encodeURIComponent(station) + "/observations?start=" + encodeURIComponent(iso(from)) + "&end=" + encodeURIComponent(iso(Date.now()));
      return getJson(url2, 10000, { Accept: "application/geo+json" });
    }).then(function (j) {
      var out = [];
      (j.features || []).forEach(function (f) {
        var p = f && f.properties; if (!p) return;
        var sid = String(p.station || "").split("/").pop();
        if (sid && sid !== station) return;   // never another station
        var t = Date.parse(p.timestamp);
        if (isFinite(t)) out.push({ t: t, p: p });
      });
      return out;
    });
  }
  function qv(q, conv) {
    if (!q || typeof q.value !== "number" || !isFinite(q.value)) return null;
    return conv ? conv(q.value, String(q.unitCode || "")) : q.value;
  }

  function cfgOf(lake) { return LAKES && LAKES.all && Object.prototype.hasOwnProperty.call(LAKES.all, lake) ? LAKES.all[lake] : null; }

  // which water sources this lake has, from the lake config the lake pages use
  function sources(lake) {
    var c = cfgOf(lake), P = (c && c.pool) || {};
    var s = { level: null, temp: null, outflow: null };
    if (P.src === "usgs" && P.site) {
      s.level = { kind: "usgs", site: P.site, code: P.param || "62614", name: "USGS", url: P.gaugeUrl || "" };
      if (P.temp) s.temp = { kind: "usgs", site: P.site, code: P.temp, name: "USGS", url: P.gaugeUrl || "" };
    } else if (P.src === "cwms" && P.office && P.ts) {
      s.level = { kind: "cwms", office: P.office, ts: P.ts, name: "USACE", url: P.gaugeUrl || "" };
    }
    if (!s.temp && P.outflow && P.outflow.office && P.outflow.ts) s.outflow = { kind: "cwms", office: P.outflow.office, ts: P.outflow.ts, name: "USACE", url: P.outflow.url || "" };
    s.fullPool = typeof P.fullPool === "number" && isFinite(P.fullPool) ? P.fullPool : null;
    s.station = c && c.nws && c.nws.station ? c.nws.station : null;
    s.stationName = c && c.nws ? (c.nws.stationName || c.nws.station) : null;
    s.lat = c ? c.lat : null; s.lng = c ? c.lng : null;
    return s;
  }

  var WATER_FIELDS = ["level", "waterTemp", "outflowTemp"];
  var WX_FIELDS = ["airTemp", "wind", "sky", "pressure"];

  function moonAndSun(c, lake, date, at) {
    var A = window.NightBiteAstro, s = sources(lake);
    if (!A) return;
    var when = at ? new Date(at) : new Date(date + "T17:00:00Z");   // midday ET on that date when no time is known
    try {
      var m = A.moonTonight(when);
      c.moon = { s: "ok", name: m.name, lit: Math.round(m.fraction * 100), calc: true };
    } catch (e) { c.moon = { s: "none" }; }
    try {
      if (typeof s.lat === "number" && typeof s.lng === "number") {
        var day = new Date(date + "T17:00:00Z");
        var sr = A.sunrise(day, s.lat, s.lng), ss = A.sunset(day, s.lat, s.lng);
        c.sun = { s: "ok", rise: sr ? new Date(sr).toISOString() : null, set: ss ? new Date(ss).toISOString() : null, calc: true };
      } else c.sun = { s: "none" };
    } catch (e) { c.sun = { s: "none" }; }
  }

  /* A new stamp for an entry. at: the catch time (ISO) or null when only the date is known. */
  function fresh(lake, date, at, spot, spotFrom) {
    var s = sources(lake), known = !!at && isFinite(Date.parse(at));
    var c = { v: 1, lake: lake, date: date, at: known ? at : null, timeKnown: known, spot: spot || "", tries: 0 };
    if (spotFrom) c.spotFrom = spotFrom;
    var miss = known ? "pending" : "none";
    c.level = { s: s.level ? miss : "none" };
    if (s.temp) c.waterTemp = { s: miss };
    else if (s.outflow) c.outflowTemp = { s: miss };
    else c.waterTemp = { s: "none" };
    WX_FIELDS.forEach(function (k) { c[k] = { s: s.station ? miss : "none" }; });
    moonAndSun(c, lake, date, known ? at : null);
    settle(c, lake);
    return c;
  }

  function fullPoolOf(c, lake) {
    var s = sources(lake);
    if (c.level && c.level.s === "ok" && s.fullPool !== null) return { s: "ok", v: r2(c.level.v - s.fullPool), full: s.fullPool, calc: true };
    if (c.level && c.level.s === "pending") return { s: "pending" };
    return { s: "none" };
  }

  // work out the overall status; fields still pending past their window, or after the tries run out, become not recorded
  function settle(c, lake, now) {
    now = now || Date.now();
    var t = c.at ? Date.parse(c.at) : NaN;
    var triesOut = (c.tries || 0) >= MAX_TRIES;
    function close(k, win) {
      if (c[k] && c[k].s === "pending" && (!isFinite(t) || now - t > win || triesOut)) c[k] = { s: "none" };
    }
    WATER_FIELDS.forEach(function (k) { close(k, WATER_WINDOW_MS); });
    WX_FIELDS.forEach(function (k) { close(k, WX_WINDOW_MS); });
    if (sources(lake).fullPool !== null || (c.level && c.level.s !== "ok")) c.vsFull = fullPoolOf(c, lake);
    else delete c.vsFull;
    var keys = ["level", "waterTemp", "outflowTemp"].concat(WX_FIELDS).filter(function (k) { return c[k]; });
    var pend = keys.some(function (k) { return c[k].s === "pending"; });
    var ok = keys.some(function (k) { return c[k].s === "ok"; });
    var none = keys.some(function (k) { return c[k].s === "none"; });
    c.status = pend ? "pending" : ok && none ? "partial" : ok ? "ok" : "unavailable";
    return c;
  }
  function hasPending(c) { return !!c && c.status === "pending"; }
  // growing waits between tries: right away, then 30 min, 2 h, 8 h, 24 h after the previous try
  var BACKOFF_MS = [0, 30 * 60000, 2 * 36e5, 8 * 36e5, 24 * 36e5];
  function due(c, now) {
    if (!hasPending(c)) return false;
    var n = c.nextTry ? Date.parse(c.nextTry) : 0;
    return !(isFinite(n) && n > (now || Date.now()));
  }

  /* Fill pending fields from the sources, for the catch's own time. Resolves a new conditions object. Never rejects. */
  function fill(cond, lake) {
    var c = JSON.parse(JSON.stringify(cond));
    if (!hasPending(c) || !c.at) return Promise.resolve(settle(c, lake));
    var t = Date.parse(c.at), s = sources(lake), now = Date.now();
    if (navigator.onLine === false) return Promise.resolve(settle(c, lake, now));   // offline: no try counted
    var jobs = [], cappedBefore = capped;
    capped = false;
    // the end reaches at least 15 min past the catch window (catch time + 90 min), so a source that has reported past
    // the window can show it even while the catch is recent; a reading past the window is never used as the value
    var from = t - 3 * 36e5, to = Math.max(Math.min(t + 3 * 36e5, now + 60000), t + NEAR_MS + 15 * 60000);

    var levelTimes = [];
    function setLevel(p, src) {
      if (!(c.level && c.level.s === "pending")) return;
      levelTimes = (src.times || []);
      c.level = p ? { s: "ok", v: r2(p.v), src: src.name, gauge: src.kind === "usgs" ? src.site : src.ts.split(".")[0], at: new Date(p.t).toISOString(), url: src.url } : missOrPending(levelTimes, t);
    }
    var waterOpen = now - t <= WATER_WINDOW_MS;
    var lvlPend = !!(s.level && c.level && c.level.s === "pending"), tmpPend = !!(s.temp && c.waterTemp && c.waterTemp.s === "pending");
    if (waterOpen && (lvlPend || tmpPend)) {
      if (s.level && s.level.kind === "usgs") {
        var codes = [];
        if (lvlPend) codes.push(s.level.code);
        if (tmpPend) codes.push(s.temp.code);
        jobs.push(usgsRange(s.level.site, codes, from, to).then(function (o) {
          if (lvlPend) setLevel(nearest(o[s.level.code] || [], t), Object.assign({ times: (o[s.level.code] || []).map(function (x) { return x.t; }) }, s.level));
          if (s.temp && c.waterTemp && c.waterTemp.s === "pending") {
            var p = nearest(o[s.temp.code] || [], t);
            var f = p ? p.v * 9 / 5 + 32 : null;
            c.waterTemp = p && f >= 28 && f <= 100 ? { s: "ok", v: r1(f), src: "USGS", gauge: s.temp.site, at: new Date(p.t).toISOString(), url: s.temp.url } : missOrPending((o[s.temp.code] || []).map(function (x) { return x.t; }), t);
          }
        }, function () { /* failed: stays pending */ }));
      } else {
        jobs.push(cwmsRange(s.level.office, s.level.ts, from, to).then(function (list) {
          var lv = list.filter(function (p) { return p.v > 0; });
          setLevel(nearest(lv, t), Object.assign({ times: lv.map(function (x) { return x.t; }) }, s.level));
        }, function () {}));
      }
    }
    if (waterOpen && s.outflow && c.outflowTemp && c.outflowTemp.s === "pending") {
      jobs.push(cwmsRange(s.outflow.office, s.outflow.ts, from, to, true).then(function (list) {
        var p = nearest(list, t), f = p ? (p.c ? p.v * 9 / 5 + 32 : p.v) : null;
        c.outflowTemp = p && f >= 28 && f <= 100 ? { s: "ok", v: r1(f), src: "USACE", gauge: s.outflow.ts.split(".")[0], at: new Date(p.t).toISOString(), url: s.outflow.url } : missOrPending(list.map(function (x) { return x.t; }), t);
      }, function () {}));
    }
    var wxOpen = now - t <= WX_WINDOW_MS;
    if (wxOpen && s.station && WX_FIELDS.some(function (k) { return c[k] && c[k].s === "pending"; })) {
      jobs.push(nwsRange(s.station, from, to).then(function (list) {
        // each field: the observation nearest the catch time that carries that field, within 90 minutes
        function pick(field, conv) {
          var withIt = list.filter(function (o) { return qv(o.p[field], conv) !== null; });
          var best = null;
          withIt.forEach(function (o) { if (!best || Math.abs(o.t - t) < Math.abs(best.t - t)) best = o; });
          return best && Math.abs(best.t - t) <= NEAR_MS ? { t: best.t, v: qv(best.p[field], conv), p: best.p } : null;
        }
        var base = { src: "NWS", station: s.station, stationName: s.stationName };
        function put(k, hit, extra) {
          if (!(c[k] && c[k].s === "pending")) return;
          if (!hit) { c[k] = missOrPending(list.map(function (x) { return x.t; }), t); return; }
          var o = { s: "ok", src: base.src, station: base.station, stationName: base.stationName, at: new Date(hit.t).toISOString() };
          Object.keys(extra).forEach(function (x) { o[x] = extra[x]; });
          c[k] = o;
        }
        var a = pick("temperature", function (v, u) { return /degC/.test(u) ? v * 9 / 5 + 32 : v; });
        put("airTemp", a && a.v > -60 && a.v < 130 ? a : null, a ? { v: Math.round(a.v) } : {});
        var w = pick("windSpeed", function (v, u) { return /km_h/.test(u) ? v * 0.621371 : /m_s/.test(u) ? v * 2.23694 : v; });
        var dir = w ? qv(w.p.windDirection) : null;
        put("wind", w, w ? { mph: Math.round(w.v), dir: dir === null ? null : Math.round(dir) } : {});
        var skyObs = list.filter(function (o) { return typeof o.p.textDescription === "string" && o.p.textDescription.trim(); });
        var sb = null; skyObs.forEach(function (o) { if (!sb || Math.abs(o.t - t) < Math.abs(sb.t - t)) sb = o; });
        var sky = sb && Math.abs(sb.t - t) <= NEAR_MS ? { t: sb.t, p: sb.p } : null;
        put("sky", sky, sky ? { text: String(sky.p.textDescription).trim().slice(0, 80) } : {});
        var pr = pick("barometricPressure", function (v, u) { return /Pa$/.test(u) ? v / 3386.389 : v; });
        if (!pr) pr = pick("seaLevelPressure", function (v, u) { return /Pa$/.test(u) ? v / 3386.389 : v; });
        put("pressure", pr && pr.v > 25 && pr.v < 33 ? pr : null, pr ? { v: r2(pr.v) } : {});
      }, function () {}));
    }
    return Promise.all(jobs).then(function () {
      // nothing was asked because this page load already used its requests: not a try, try again on the next load
      if (capped && jobs.length) { capped = cappedBefore || capped; return settle(c, lake, now); }
      c.tries = (c.tries || 0) + 1;
      c.lastTry = new Date(now).toISOString();
      c.nextTry = new Date(now + BACKOFF_MS[Math.min(c.tries, BACKOFF_MS.length - 1)]).toISOString();
      c.filledAt = new Date().toISOString();
      return settle(c, lake);
    }, function () { return settle(c, lake); });
  }

  window.NightBiteLogConditions = { fresh: fresh, fill: fill, settle: settle, hasPending: hasPending, due: due, sources: sources, requestsSent: function () { return sent; }, PAGE_CAP: PAGE_CAP,
    NEAR_MS: NEAR_MS, WX_WINDOW_MS: WX_WINDOW_MS, WATER_WINDOW_MS: WATER_WINDOW_MS, MAX_TRIES: MAX_TRIES };
})();
