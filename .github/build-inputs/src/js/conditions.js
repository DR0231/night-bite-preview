/**
 * The Night Bite: "Tonight at Hoover" conditions card (home page).
 * Data: National Weather Service API (api.weather.gov, free, no key), fetched by the browser.
 *   Hourly forecast: gridpoint ILN 89,88 (from /points/40.11,-82.88; Hoover Reservoir at Central College).
 *   Barometer and its trend: station KCMH (John Glenn Columbus Intl), the first station NWS lists for that gridpoint.
 * Wind gusts: the hourly period's windGust when NWS sends one, otherwise the highest raw gridpoint windGust (km/h)
 * over tonight's hours (sunset, or now if later, to 2 AM), otherwise the latest KCMH observation gust. No gust from NWS, no gust shown.
 * Sunset, last light, moonrise, moonset and tonight's moon phase come from js/astro.js (computed locally, so they work offline).
 * Also on the card: tonight's hourly strip (sunset to 2 AM), a storm heads up (hourly shortForecast plus the raw gridpoint
 * weather and probabilityOfThunder), feels like and dew point (from the hourly period), which bank the wind pushes into,
 * and a rule of thumb "Tonight's bite" line (rules in biteRating below and in DATA-SOURCES.md).
 * The NWS requests retry twice with a short backoff (getJson). If they still fail and nothing is saved on the phone:
 * "No forecast right now. Check weather.gov." with a link to the lake's NWS page (nws.page). Never invents values.
 */
(function () {
  var card = document.getElementById("conditions");
  if (!card || !window.fetch) return;
  // lake settings from js/lakes.js. Hoover's original values are the fallback only on a Hoover page.
  // If lakes.js did not load, any other page shows "No forecast right now" with no lake-specific link:
  // no Hoover forecast, station, cache keys, or bite input from KCMH.
  function pageLake() {
    var id = (window.NightBitePageLake || document.documentElement.getAttribute("data-lake") || "").toLowerCase();
    if (id) return id;
    var m = document.querySelector('meta[name="nb-home"]');
    return ((m && m.getAttribute("content")) || "").toLowerCase();
  }
  var LK = window.NightBiteLake;
  if (!LK && pageLake() !== "hoover") {
    var statusEl = card.querySelector(".cond-status");
    var grid = card.querySelector(".cond-grid");
    card.setAttribute("data-state", "error");
    if (statusEl) {
      statusEl.textContent = "No forecast right now. Check ";   // pg.no_forecast_check
      var gl = document.createElement("a");
      gl.href = "https://www.weather.gov/"; gl.target = "_blank"; gl.rel = "noopener"; gl.textContent = "weather.gov";
      statusEl.appendChild(gl); statusEl.appendChild(document.createTextNode("."));
    }
    ["wind", "air", "rain", "pressure"].forEach(function (k) {
      var c = grid && grid.querySelector('[data-cond="' + k + '"]');
      if (c) c.hidden = true;
    });
    return;
  }
  var LC = (LK && LK.cfg) || null, NW = (LC && LC.nws) || {};
  var LAT = LC ? LC.lat : 40.11, LNG = LC ? LC.lng : -82.88;
  var HOURLY = NW.hourly || "https://api.weather.gov/gridpoints/ILN/89,88/forecast/hourly";
  var POINT = NW.point || "https://api.weather.gov/points/40.11,-82.88";
  var GRID = NW.grid || "https://api.weather.gov/gridpoints/ILN/89,88";
  var STATION = NW.station || "KCMH";
  var STATION_NAME = NW.stationName || "Columbus airport (KCMH)";
  var usedName = STATION_NAME;   // the station the barometer on screen came from (a fallback station when the lake's own is stale)
  var usedId = STATION;
  var WX_PAGE = NW.page || "https://forecast.weather.gov/MapClick.php?lat=40.11&lon=-82.88";
  var LAKE_SHORT = (LC && LC.short) || "Hoover";
  var CACHE_KEY = LK ? LK.key("nb-cond-v3") : "nb-cond-v3", CACHE_MS = 10 * 60 * 1000;   // shorter than the 15 minute refresh, and refreshes skip it

  var grid = card.querySelector(".cond-grid");
  var statusEl = card.querySelector(".cond-status");
  var summaryEl = card.querySelector(".cond-summary");
  var stormEl = card.querySelector(".cond-storm");
  var biteEl = card.querySelector(".cond-bite");
  var stripEl = card.querySelector(".cond-hours");
  var extraEl = card.querySelector(".cond-extra");
  var lineEl = card.querySelector(".cond-line");
  // what the derived lines (strip, storm, bite, extras) are built from; each loader fills its part, then render() redraws
  var st = { periods: null, p3: null, thunder: null, waterF: null, waterAt: null, stormAlert: false };
  // the gauge water temp counts only while it is fresh: a lake surface reading from the last 3 hours (D'Angelo, Nov. 12, 2026).
  // js/usgs.js sends it with its reading time and never sends an outflow, saved or old reading.
  var WATER_MAX = 3 * 36e5;
  function waterF() {
    var t = st.waterAt ? Date.parse(st.waterAt) : NaN;
    return typeof st.waterF === "number" && isFinite(t) && Date.now() - t <= WATER_MAX ? st.waterF : null;
  }

  function timeEt(d, withDay) {
    if (!d) return null;
    var o = { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" };
    var t = new Intl.DateTimeFormat("en-US", o).format(d);       // "6:42 PM"
    var m = /^(\d{1,2}:\d{2})\s*([AP]M)$/.exec(t);
    var day = withDay ? new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short" }).format(d) : "";
    return m ? { value: m[1], unit: m[2] + (day ? " " + day : "") } : { value: t, unit: day };
  }

  // Retries: a dropped connection (net::ERR_HTTP2_PROTOCOL_ERROR, a reset) or an NWS 5xx often clears on the next try.
  // Each try has its own timeout. Two retries at most, after 0.8 s and then 2 s. Nothing is retried while the phone is
  // offline, and a 4xx other than 408/429 is not retried. Only what NWS returns is ever shown.
  var RETRY_MS = [800, 2000];
  function wait(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }
  function retryable(e) {
    if (navigator.onLine === false) return false;
    if (e && e.timedOut) return false;   // a request that hung for its whole timeout is not retried, so the message is not held back
    var s = e && e.status;
    if (s && s >= 400 && s < 500 && s !== 408 && s !== 429) return false;
    return true;
  }
  function getJsonOnce(url, ms) {
    var ctrl = window.AbortController ? new AbortController() : null;
    var timedOut = false;
    var timer = ctrl ? setTimeout(function () { timedOut = true; ctrl.abort(); }, ms || 9000) : null;
    return fetch(url, { headers: { Accept: "application/geo+json" }, signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) {
        if (!r.ok) { var err = new Error("nws " + r.status); err.status = r.status; throw err; }
        return r.json();
      })
      .then(function (j) { if (timer) clearTimeout(timer); return j; },
            function (e) {
              if (timer) clearTimeout(timer);
              if (timedOut) { var te = new Error("nws timeout"); te.timedOut = true; throw te; }
              throw e;
            });
  }
  function getJson(url, ms, attempt) {
    attempt = attempt || 0;
    return getJsonOnce(url, ms).catch(function (e) {
      if (attempt >= RETRY_MS.length || !retryable(e)) throw e;
      return wait(RETRY_MS[attempt]).then(function () { return getJson(url, ms, attempt + 1); });
    });
  }

  function setCell(key, value, unit, sub) {
    var cell = grid.querySelector('[data-cond="' + key + '"]');
    if (!cell) return;
    var v = cell.querySelector(".cond-value");
    var s = cell.querySelector(".cond-sub");
    v.textContent = value;
    if (unit) {
      var u = document.createElement("span");
      u.className = "cond-unit";
      u.textContent = unit;
      v.appendChild(u);
    }
    if (s) s.textContent = sub || "";
    cell.removeAttribute("data-empty");
    cell.removeAttribute("data-noreading");
  }

  /* ---- sun and moon: always available, no network ---- */
  function sunMoon() {
    var A = window.NightBiteAstro;
    if (!A) return;
    var now = new Date();
    var mid = A.etMidnight(now);
    var set = A.sunset(new Date(mid.valueOf() + 12 * 36e5), LAT, LNG);
    var setTomorrow = false;
    if (set && set < now) { set = A.sunset(new Date(mid.valueOf() + 36 * 36e5), LAT, LNG); setTomorrow = true; }
    var rise = A.moonrise(mid, LAT, LNG);
    if (!rise || rise < now) rise = A.moonrise(new Date(mid.valueOf() + 24 * 36e5), LAT, LNG);
    if (!rise || rise < now) rise = A.moonrise(new Date(mid.valueOf() + 48 * 36e5), LAT, LNG);
    var s = timeEt(set, setTomorrow);
    var dusk = A.lastLight && A.lastLight(new Date(mid.valueOf() + (setTomorrow ? 36 : 12) * 36e5), LAT, LNG);
    var dk = timeEt(dusk);
    if (s) setCell("sunset", s.value, s.unit, dk ? "Last light " + dk.value + " " + dk.unit : (setTomorrow ? "Next sunset" : "Today"));
    var sameDay = rise && A.etMidnight(rise).valueOf() === mid.valueOf();
    var r = timeEt(rise, !sameDay);
    if (r) setCell("moonrise", r.value, r.unit, sameDay ? "Today" : "Next moonrise");
    // next moonset from now (tucked into the extras row)
    st.moonset = null;
    if (A.moonset) {
      for (var k = 0; k < 3 && !st.moonset; k++) {
        var ms = A.moonset(new Date(mid.valueOf() + k * 24 * 36e5), LAT, LNG);
        if (ms && ms > now) st.moonset = ms;
      }
    }
    // tonight's phase name, illumination and the matching 13 px sprite (0 New ... 7 Waning crescent)
    if (A.moonTonight) {
      var mt = A.moonTonight(now);
      st.moon = mt;
      setCell("moon", mt.name === "New" || mt.name === "Full" ? mt.name + " moon" : mt.name, "", Math.round(mt.fraction * 100) + "% lit");
      var mc = grid.querySelector('[data-cond="moon"]');
      if (mc) {
        mc.setAttribute("data-phase-index", String(mt.index));
        var sp = mc.querySelector(".moon-sprite");
        if (sp) sp.style.setProperty("--moon-i", String(mt.index));
      }
    }
  }

  function currentPeriod(periods) {
    if (!periods || !periods.length) return null;
    var now = Date.now();
    for (var i = 0; i < periods.length; i++) {
      if (new Date(periods[i].endTime).valueOf() > now) return periods[i];
    }
    return null;   // every saved hour has already ended
  }
  function showForecastCells(on) {
    ["wind", "air", "rain"].forEach(function (k) {
      var c = grid.querySelector('[data-cond="' + k + '"]');
      if (c) c.hidden = !on;
    });
  }

  /* ---- hourly forecast ---- */
  function applyHourly(json, subNow) {
    subNow = subNow || "Now";
    var periods = json && json.properties && json.properties.periods;
    if (!periods || !periods.length) throw new Error("no periods");
    st.periods = periods;
    var p = currentPeriod(periods);
    st.now = p;
    if (!p) {
      windNow = null;
      showForecastCells(false);
      if (summaryEl) summaryEl.textContent = "";
      return true;
    }
    var start = periods.indexOf(p);
    windNow = { p: p, sub: subNow };
    applyWind(null);
    var f = tempF(p);
    if (f !== null) {
      var fl = feelsLike(f, windHi(p), p.relativeHumidity && p.relativeHumidity.value);
      setCell("air", String(Math.round(f)), "°F", subNow === "Now" ? "Feels like " + Math.round(fl) + "°" : subNow + ", feels " + Math.round(fl) + "°");   // pg.feels / pg.feels_at
    }
    var maxPop = null;
    for (var j = start; j < Math.min(periods.length, start + 12); j++) {
      var pop = periods[j].probabilityOfPrecipitation && periods[j].probabilityOfPrecipitation.value;
      if (typeof pop === "number") maxPop = maxPop === null ? pop : Math.max(maxPop, pop);
    }
    if (maxPop !== null) setCell("rain", String(Math.round(maxPop)), "%", "Next 12 hours");
    if (summaryEl && p.shortForecast) summaryEl.textContent = p.shortForecast + ".";
    showForecastCells(true);
    return true;
  }

  /* ---- wind: NWS hourly speed and direction, gusts from the hourly period, the raw gridpoint windGust, or the latest KCMH observation ----
     The arrow points where the wind blows TO (a southwest wind points northeast): 8 drawn sprites, plus calm and
     variable frames, so it stays pixel crisp. Sprite sheet order: N NE E SE S SW W NW, calm, variable. */
  var windNow = null, windObs = null;
  var DIRS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
  var WORDS = { N: "north", E: "east", S: "south", W: "west" };
  function dirWords(d) {   // "SSW" -> "south southwest"
    if (d.length === 3) return dirWords(d.charAt(0)) + " " + dirWords(d.slice(1));
    return d.split("").map(function (c) { return WORDS[c]; }).join("");
  }
  function mphFrom(v) {    // "15 mph", "10 to 15 mph" (top of the range), or an NWS quantity in km/h or m/s
    if (v === null || v === undefined) return null;
    if (typeof v === "string") { var m = /(\d+)(?:\s*to\s*(\d+))?\s*mph/i.exec(v); return m ? +(m[2] || m[1]) : null; }
    if (typeof v === "object" && typeof v.value === "number") {
      if (/km_h/.test(v.unitCode || "")) return v.value * 0.621371;
      if (/m_s/.test(v.unitCode || "")) return v.value * 2.236936;
    }
    return null;
  }
  function obsGust(json) {  // newest KCMH gust within 90 minutes, in mph
    var feats = (json && json.features) || [], best = null;
    feats.forEach(function (f) {
      var g = f && f.properties && mphFrom(f.properties.windGust), t = f && f.properties && new Date(f.properties.timestamp).valueOf();
      if (g !== null && g > 0 && (!best || t > best.t)) best = { t: t, mph: g };
    });
    return best && Date.now() - best.t <= 90 * 6e4 ? best.mph : null;
  }
  function gridGustMph() {   // highest raw gridpoint windGust over tonight's hours, in mph; null when NWS gives none
    var win = st.gusts && tonight(Date.now()), best = null;
    if (!win) return null;
    st.gusts.forEach(function (g) {
      if (!(g[1] > win.from && g[0] < win.to)) return;
      var mph = g[3] === "kmh" ? g[2] / 1.609344 : g[3] === "ms" ? g[2] * 2.236936 : g[3] === "mph" ? g[2] : null;
      if (mph !== null && mph > 0 && (best === null || mph > best)) best = mph;
    });
    return best;
  }
  function applyWind(obs) {
    if (obs !== null) windObs = obs;
    if (!windNow) return;
    var p = windNow.p, cell = grid.querySelector('[data-cond="wind"]');
    var m = /(\d+)(?:\s*to\s*(\d+))?\s*mph/i.exec(p.windSpeed || ""), calmWord = /calm/i.test(p.windSpeed || "");
    if (!m && !calmWord) return;
    var lo = m ? +m[1] : 0, hi = m ? +(m[2] || m[1]) : 0;
    var dir = String(p.windDirection || "").toUpperCase(), gust = mphFrom(p.windGust);
    if (gust === null) gust = gridGustMph();
    if (gust === null && windObs) gust = obsGust(windObs);
    gust = gust !== null && Math.round(gust) > hi ? Math.round(gust) : null;   // only gusts above the sustained wind
    var idx, label, sub = windNow.sub;
    if (hi === 0) {
      setCell("wind", "Calm", "", sub);
      idx = 8; label = "Wind calm";
    } else {
      var k = DIRS.indexOf(dir), speed = lo === hi ? String(hi) : lo + " to " + hi;
      setCell("wind", speed, "mph " + (k < 0 ? "Var" : dir), gust ? sub + ", gusts " + gust : sub);
      if (k < 0) { idx = 9; label = "Wind variable, " + speed + " mph"; }
      else { idx = (Math.round(k / 2) + 4) % 8; label = "Wind from " + dirWords(dir) + ", " + speed + " mph"; }
      if (gust) label += ", gusts " + gust;
    }
    if (!cell) return;
    cell.setAttribute("data-wind-i", String(idx));
    var sp = cell.querySelector(".wind-sprite");
    if (sp) { sp.style.setProperty("--wind-i", String(idx)); sp.setAttribute("aria-label", label); }
  }

  /* ---- barometer at KCMH: current reading in inHg and the change over the last 3 hours ----
     Which NWS field: seaLevelPressure first. It is the METAR sea level pressure, the number forecasts quote, but KCMH
     only sends it on the hourly report (about :51 past). So it is used when an hourly value is within 90 minutes of
     the newest observation; otherwise the reading falls back to barometricPressure, which every 5 minute report has.
     The 3 hour change is worked out from the same field as the reading, so switching fields can't fake a trend.
     1 inHg = 3386.389 Pa. */
  var PA_PER_INHG = 3386.389, pressureAt = null;
  function pressureSeries(feats, field) {
    var pts = [];
    feats.forEach(function (f) {
      var pr = f && f.properties && f.properties[field];
      if (pr && typeof pr.value === "number" && isFinite(pr.value) && pr.value > 0) {
        pts.push({ t: new Date(f.properties.timestamp).valueOf(), pa: pr.value });
      }
    });
    return pts.sort(function (a, b) { return b.t - a.t; });
  }
  function noReading(sub) {
    setCell("pressure", "No reading", "", sub);
    var c = grid.querySelector('[data-cond="pressure"]');
    if (c) c.setAttribute("data-noreading", "");
    card.removeAttribute("data-pressure-trend");
    card.removeAttribute("data-pressure-field");
    pressureAt = null;
    st.p3 = null;
    asOf(null);
    return false;
  }
  /* "as of 8:51 AM" under the barometer when the KCMH reading is more than 60 minutes old */
  function asOf(t) {
    var el = grid.querySelector('[data-cond="pressure"] .cond-asof');
    if (!el) return;
    var old = t !== null && Date.now() - t > 60 * 6e4, w = old && timeEt(new Date(t), !sameEtDay(t));
    el.textContent = old ? "as of " + w.value + " " + w.unit : "";
    el.hidden = !old;
  }
  function sameEtDay(t) {
    var A = window.NightBiteAstro;
    return !A || A.etMidnight(new Date(t)).valueOf() === A.etMidnight(new Date()).valueOf();
  }
  /* Stale station fallback (D'Angelo, Dec 15, 2026: every lake). When the lake's station has no pressure reading
     from the last 6 hours, try the next nearest stations from the NWS list for the lake's point
     (points -> observationStations), skipping ones that are also stale. The station list is kept on the phone for 7 days. */
  var STALE_MS = 6 * 36e5, FALLBACK_MAX = 4, LIST_MAX = 7 * 864e5;
  function newestPressure(json) {
    var feats = (json && json.features) || [];
    var sl = pressureSeries(feats, "seaLevelPressure"), bp = pressureSeries(feats, "barometricPressure");
    var t = Math.max(sl.length ? sl[0].t : 0, bp.length ? bp[0].t : 0);
    return t || null;
  }
  function isFresh(json) { var t = newestPressure(json); return t !== null && Date.now() - t <= STALE_MS; }
  function stationLabel(id, nwsName) {
    var all = (window.NightBiteLakes && window.NightBiteLakes.all) || {}, found = null;
    Object.keys(all).forEach(function (k) {
      var n = all[k] && all[k].nws;
      if (!found && n && n.station === id && n.stationName) found = n.stationName;
    });
    if (found) return found;
    // "Dayton, Dayton-Wright Brothers Airport" -> "Dayton airport (KMGY)"; "Chillicothe Ross County Airport" -> "Chillicothe airport (KRZT)"
    var nm = String(nwsName || ""), city = nm.indexOf(",") >= 0 ? nm.split(",")[0] : nm.replace(/\s+\S+\s+County\b.*$/i, "").replace(/\s+(County\s+)?Airport.*$/i, "");
    city = city.trim();
    if (/county/i.test(city)) city = "";   // no county names on the site
    return city ? city + " airport (" + id + ")" : id;
  }
  function stationList() {
    var key = "nb-nws-stations-" + POINT.replace(/^.*points\//, "");
    try {
      var c = JSON.parse(localStorage.getItem(key) || "null");
      if (c && c.list && c.list.length && Date.now() - c.at < LIST_MAX) return Promise.resolve(c.list);
    } catch (e) {}
    return getJson(POINT).then(function (pt) { return getJson(pt.properties.observationStations); }).then(function (d) {
      var list = (d.features || []).map(function (f) { return { id: f.properties.stationIdentifier, name: f.properties.name }; });
      if (!list.length) list = (d.observationStations || []).map(function (u) { return { id: String(u).split("/").pop(), name: "" }; });
      if (list.length) { try { localStorage.setItem(key, JSON.stringify({ at: Date.now(), list: list })); } catch (e) {} }
      return list;
    });
  }
  function obsUrl(id, startIso) { return "https://api.weather.gov/stations/" + id + "/observations?start=" + encodeURIComponent(startIso); }
  // resolves { o: observations, id: station, name: label } from the first fresh fallback, or null
  function findFallback(startIso) {
    return stationList().then(function (list) {
      var at = -1;
      list.forEach(function (x, i) { if (at < 0 && x.id === STATION) at = i; });
      var next = list.slice(at + 1).filter(function (x) { return x.id && x.id !== STATION; }).slice(0, FALLBACK_MAX);
      var chain = Promise.resolve(null);
      next.forEach(function (x) {
        chain = chain.then(function (hit) {
          if (hit) return hit;
          return getJson(obsUrl(x.id, startIso)).then(function (o) {
            return isFresh(o) ? { o: o, id: x.id, name: stationLabel(x.id, x.name) } : null;
          }).catch(function () { return null; });
        });
      });
      return chain;
    }).catch(function () { return null; });
  }
  function useStation(id, name) { usedId = id || STATION; usedName = name || STATION_NAME; }

  /* returns true when a reading is on screen; `saved` skips the age check for the offline copy */
  function applyPressure(json, saved) {
    if (!json) return noReading(STATION + " unavailable");
    var feats = json.features || [];
    var sl = pressureSeries(feats, "seaLevelPressure"), bp = pressureSeries(feats, "barometricPressure");
    var newest = Math.max(sl.length ? sl[0].t : 0, bp.length ? bp[0].t : 0);
    var field = sl.length && newest - sl[0].t <= 90 * 6e4 ? "seaLevelPressure" : "barometricPressure";
    var pts = field === "seaLevelPressure" ? sl : bp;
    if (!pts.length) return noReading(STATION + " sent no pressure");
    var latest = pts[0];
    // NWS can post KCMH a few hours late; past 6 hours the number is no use for tonight
    if (!saved && Date.now() - latest.t > 6 * 36e5) return noReading(STATION + " reading too old");
    pressureAt = new Date(latest.t);
    /* change over the last 3 hours: the reading closest to 3 h before the newest one, if it is 2 to 4 h older.
       Steady band +/- 0.02 inHg (about 0.7 hPa); 0.06 inHg or more in 3 h counts as fast (about 2 hPa, a front moving through). */
    var target = latest.t - 3 * 36e5, old = null;
    pts.forEach(function (q) { if (q !== latest && (!old || Math.abs(q.t - target) < Math.abs(old.t - target))) old = q; });
    var spanH = old ? (latest.t - old.t) / 36e5 : 0;
    var trend, sub;
    if (old && spanH >= 2 && spanH <= 4) {
      var dIn = (latest.pa - old.pa) / PA_PER_INHG, a = Math.abs(dIn), hrs = Math.round(spanH);
      // Readings arrive in whole Pa, so an exact 0.02 inHg step can come out as 0.0200000000000003 and read as a change.
      // A tiny tolerance (0.000001 inHg, far below any real step) keeps that step steady without widening the band:
      // a real 0.0207 inHg change (0.7 hPa) is still a change.
      var P_TOL = 1e-6;
      trend = a <= RULES.pressure.steady + P_TOL ? "Steady" : dIn > 0 ? "Rising" : "Falling";
      var dirWord = a < 0.005 ? "Flat" : dIn > 0 ? "Up" : "Down";
      sub = (dirWord === "Flat" ? "No change" : dirWord + " " + a.toFixed(2)) + " in " + hrs + "\u00a0hrs, " + trend.toLowerCase();
      st.p3 = { d: dIn, hrs: hrs, trend: trend.toLowerCase(), fast: a >= RULES.pressure.fast - P_TOL };
    } else {
      trend = "unknown";
      sub = "Trend needs more readings";
      st.p3 = null;
    }
    setCell("pressure", (latest.pa / PA_PER_INHG).toFixed(2), "inHg", sub);
    card.setAttribute("data-pressure-trend", trend.toLowerCase());
    card.setAttribute("data-pressure-field", field);
    asOf(latest.t);
    return true;
  }
  // the 3-hour trend counts toward the bite only while the newest reading is from the last 6 hours
  // (the same live limit as the pool card). waterF() already drops a gauge temp after 3 hours.
  var PRESSURE_MAX = 6 * 36e5;
  function pressureFresh() {
    var t = pressureAt ? pressureAt.valueOf() : NaN;
    return st.p3 && isFinite(t) && Date.now() - t <= PRESSURE_MAX ? st.p3 : null;
  }

  /* ---- shared helpers for the derived lines ---- */
  function tempF(p) {
    if (!p || typeof p.temperature !== "number") return null;
    return p.temperatureUnit === "C" ? p.temperature * 9 / 5 + 32 : p.temperature;
  }
  function windHi(p) {   // sustained wind in mph (top of a "5 to 10 mph" range), 0 for calm, null if unknown
    if (!p) return null;
    if (/calm/i.test(p.windSpeed || "")) return 0;
    var m = /(\d+)(?:\s*to\s*(\d+))?\s*mph/i.exec(p.windSpeed || "");
    return m ? +(m[2] || m[1]) : null;
  }
  function cToF(c) { return c * 9 / 5 + 32; }
  /* Feels like, computed from the same hourly period as the Air value so the two always agree.
     Wind chill (NWS formula) at 50 F or below with wind over 3 mph; heat index (NWS Rothfusz regression) at 80 F and up;
     otherwise the air temperature itself. */
  function feelsLike(t, v, rh) {
    if (t <= 50 && v > 3) {
      var p = Math.pow(v, 0.16);
      return 35.74 + 0.6215 * t - 35.75 * p + 0.4275 * t * p;
    }
    if (t >= 80 && typeof rh === "number") {
      var hi = 0.5 * (t + 61 + (t - 68) * 1.2 + rh * 0.094);
      if ((hi + t) / 2 < 80) return hi;
      hi = -42.379 + 2.04901523 * t + 10.14333127 * rh - 0.22475541 * t * rh - 0.00683783 * t * t - 0.05481717 * rh * rh +
        0.00122874 * t * t * rh + 0.00085282 * t * rh * rh - 0.00000199 * t * t * rh * rh;
      if (rh < 13 && t <= 112) hi -= ((13 - rh) / 4) * Math.sqrt((17 - Math.abs(t - 95)) / 17);
      else if (rh > 85 && t <= 87) hi += ((rh - 85) / 10) * ((87 - t) / 5);
      return hi;
    }
    return t;
  }
  function hourEt(d) { return new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric" }).format(d); }  // "9 PM"

  /* Tonight's window, ET: from sunset (or from now, once the sun is down) to 2 AM.
     Between midnight and 2 AM it is still "tonight"; after 2 AM it is the coming evening. */
  function tonight(nowMs) {
    var A = window.NightBiteAstro, now = new Date(nowMs);
    if (!A) return null;
    var mid = A.etMidnight(now).valueOf();
    var twoToday = mid + 2 * 36e5;
    if (nowMs < twoToday) return { from: nowMs, to: twoToday, started: true };
    var set = A.sunset(new Date(mid + 12 * 36e5), LAT, LNG);
    var to = A.etMidnight(new Date(mid + 36 * 36e5)).valueOf() + 2 * 36e5;
    var from = set ? set.valueOf() : mid + 19 * 36e5;
    return { from: Math.max(from, nowMs), to: to, started: nowMs >= from };
  }
  // hourly periods that overlap [from, to], including the one that starts at 2 AM
  function periodsIn(periods, from, to) {
    return (periods || []).filter(function (p) {
      var s = new Date(p.startTime).valueOf(), e = new Date(p.endTime).valueOf();
      return e > from && s <= to;
    });
  }

  /* ---- 1. hourly strip: hour, temp, wind, rain chance ---- */
  function renderStrip() {
    if (!stripEl) return;
    var win = tonight(Date.now());
    var list = win && periodsIn(st.periods, win.from, win.to);
    var ol = stripEl.querySelector("ol");
    if (!list || !list.length || !ol) { stripEl.hidden = true; return; }
    ol.textContent = "";
    var thunderAt = st.thunderHours || {};
    list.forEach(function (p, i) {
      var t = new Date(p.startTime), f = tempF(p), w = windHi(p), dir = String(p.windDirection || "").toUpperCase();
      var pop = p.probabilityOfPrecipitation && typeof p.probabilityOfPrecipitation.value === "number" ? Math.round(p.probabilityOfPrecipitation.value) : null;
      var li = document.createElement("li");
      li.className = "cond-hour";
      var nowHour = Date.now() >= t.valueOf() && Date.now() < new Date(p.endTime).valueOf();
      if (nowHour) li.setAttribute("data-now", "");
      var storm = /thunder/i.test(p.shortForecast || "") || thunderAt[t.valueOf()];
      if (storm) li.setAttribute("data-storm", "");
      var windTxt = w === null ? "--" : w === 0 ? "Calm" : (DIRS.indexOf(dir) < 0 ? "Var" : dir) + " " + w;
      var label = (nowHour ? "Now" : hourEt(t));
      li.innerHTML = '<span class="cond-hour-t"></span><span class="cond-hour-temp"></span><span class="cond-hour-wind"></span><span class="cond-hour-pop"></span>';
      li.children[0].textContent = label;
      li.children[1].textContent = f === null ? "--" : Math.round(f) + "°";
      li.children[2].textContent = windTxt;
      li.children[3].textContent = storm ? "Storm" : pop === null ? "" : pop + "%";
      li.setAttribute("aria-label", hourEt(t) + ", " + (f === null ? "" : Math.round(f) + " degrees, ") +
        (w === 0 ? "calm" : w === null ? "" : "wind " + (DIRS.indexOf(dir) < 0 ? "variable" : dirWords(dir)) + " " + w + " mph") +
        (pop === null ? "" : ", " + pop + " percent chance of rain") + (storm ? ", thunderstorms possible" : ""));
      ol.appendChild(li);
    });
    var head = stripEl.querySelector(".cond-hours-label");
    if (head) head.textContent = tr(win.started ? "Tonight, hour by hour" : "Sunset to 2 AM");
    stripEl.hidden = false;
  }

  /* ---- 5. storms: any thunder from now through 2 AM ----
     Sources: an hourly period whose shortForecast mentions thunder, or a raw gridpoint interval whose weather is
     "thunderstorms" or whose probabilityOfThunder is 25% or more. */
  function isoSpan(validTime) {   // "2026-10-23T14:00:00+00:00/PT6H" -> [startMs, endMs]
    var parts = String(validTime || "").split("/"), s = new Date(parts[0]).valueOf();
    var m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/.exec(parts[1] || "");
    if (isNaN(s) || !m) return null;
    return [s, s + ((+m[1] || 0) * 24 + (+m[2] || 0)) * 36e5 + (+m[3] || 0) * 6e4];
  }
  function gridThunder(json) {   // slim list of [startMs, endMs] spans with thunder in the raw gridpoint forecast
    var pr = json && json.properties, out = [];
    if (!pr) return null;
    ((pr.weather && pr.weather.values) || []).forEach(function (v) {
      var hit = (v.value || []).some(function (w) { return w && /thunder/i.test(w.weather || ""); });
      var sp = hit && isoSpan(v.validTime);
      if (sp) out.push(sp);
    });
    ((pr.probabilityOfThunder && pr.probabilityOfThunder.values) || []).forEach(function (v) {
      var sp = typeof v.value === "number" && v.value >= 25 && isoSpan(v.validTime);
      if (sp) out.push(sp);
    });
    return out;
  }
  function gridGusts(json) {   // slim list of [startMs, endMs, value, unit] from the raw gridpoint windGust series
    var pr = json && json.properties, g = pr && pr.windGust, out = [];
    if (!g) return null;
    var u = g.uom || "", unit = /km_h/.test(u) ? "kmh" : /m_s/.test(u) ? "ms" : /mi_h/.test(u) ? "mph" : null;
    if (!unit) return null;   // unknown unit: do not guess
    (g.values || []).forEach(function (v) {
      var sp = typeof v.value === "number" && isoSpan(v.validTime);
      if (sp) out.push([sp[0], sp[1], v.value, unit]);
    });
    return out.length ? out : null;
  }
  function gridKeep(json) {   // what the page keeps from the raw gridpoint: thunder spans and the gust series
    var t = gridThunder(json);
    return t === null ? null : { thunder: t, gusts: gridGusts(json) };
  }
  function takeGrid(g) {   // g: gridKeep result, or the old saved thunder span list
    if (Array.isArray(g)) { st.thunder = g; st.gusts = null; }
    else { st.thunder = (g && g.thunder) || null; st.gusts = (g && g.gusts) || null; }
  }
  function renderStorm() {
    if (!stormEl) return;
    var now = Date.now(), win = tonight(now), first = null;
    st.thunderHours = {};
    if (win && st.periods) {
      periodsIn(st.periods, now, win.to).forEach(function (p) {
        var s = new Date(p.startTime).valueOf();
        if (/thunder/i.test(p.shortForecast || "")) { st.thunderHours[s] = 1; if (first === null || s < first) first = s; }
      });
      (st.thunder || []).forEach(function (sp) {
        if (sp[1] <= now || sp[0] > win.to) return;
        var s = Math.max(sp[0], now);
        if (first === null || s < first) first = s;
        periodsIn(st.periods, sp[0], sp[1] - 1).forEach(function (p) { st.thunderHours[new Date(p.startTime).valueOf()] = 1; });
      });
    }
    st.storm = first !== null;
    if (!st.storm) { stormEl.hidden = true; stormEl.textContent = ""; return; }
    var when = first <= now + 10 * 6e4 ? "Thunderstorms possible now." : "Thunderstorms possible after " + hourEt(new Date(Math.ceil(first / 36e5) * 36e5)) + ".";
    // the site wide NWS banner already names any storm Watch or Warning, so point at it instead of repeating it
    stormEl.textContent = when + (st.stormAlert ? " See the alert up top." : "") + " Get off the water at first thunder.";
    stormEl.hidden = false;
  }

  /* ---- 2. Tonight's bite: a rule of thumb score, not a forecast ----
     Every number lives in RULES below. biteRating() scores from it and the "How the bite is rated" explainer on the
     page (tools/lake-home.html, #bite-how) prints the same numbers with data-r paths that tools/check-glance.cjs
     compares against window.NightBiteBiteRules, so the two can't drift.
     Pressure, last 3 h at the lake's NWS station: falling slowly (0.02 to 0.06 inHg) +2, steady (within 0.02) +1,
       rising slowly 0, falling fast (0.06 or more) 0, rising fast (0.06 or more) -1, unknown 0.
     Wind, tonight's average sustained NWS hourly speed: under 3 mph 0 (glassy), 3 to 12 mph +1 (a little chop),
       13 to 18 mph 0, over 18 mph -2 (rough for a 10 hp boat and hard on the bank).
     Moon: new or full moon (the principal phase falls tonight, or the disc is under 10% or over 90% lit) +1, otherwise 0.
     Water, the lake's USGS gauge temp when it sends one: 55 to 80 F +1, 45 to 54 or 81 to 86 F 0, colder or warmer -1.
     Total 4 or more: Good. 2 or 3: Fair. 1 or less: Tough. Thunder in tonight's window always makes it Tough. */
  var RULES = {
    inputs: ["pressure", "wind", "moon", "water", "storm"],
    pressure: { steady: 0.02, fast: 0.06, pts: { fallSlow: 2, steady: 1, riseSlow: 0, fallFast: 0, riseFast: -1 } },
    wind: { calm: 3, chop: 12, breezy: 18, pts: { calm: 0, chop: 1, breezy: 0, strong: -2 } },
    moon: { dark: 0.1, bright: 0.9, pts: { major: 1, other: 0 } },
    water: { goodLo: 55, goodHi: 80, okLo: 45, okHi: 86, pts: { good: 1, ok: 0, bad: -1 } },
    rate: { good: 4, fair: 2 }
  };
  window.NightBiteBiteRules = RULES;
  var PP = RULES.pressure.pts, WP = RULES.wind.pts;
  /* each input's part tonight: null when it isn't loaded, else { pts, word } */
  function biteParts() {
    var parts = { pressure: null, wind: null, moon: null, water: null, storm: !!st.storm };
    var p3 = pressureFresh();   // only a barometer reading from the last 6 hours
    if (p3) {
      if (p3.trend === "falling") parts.pressure = p3.fast ? { pts: PP.fallFast, word: "pressure dropping fast" } : { pts: PP.fallSlow, word: "pressure falling slowly" };
      else if (p3.trend === "steady") parts.pressure = { pts: PP.steady, word: "steady pressure" };
      else parts.pressure = p3.fast ? { pts: PP.riseFast, word: "pressure rising fast" } : { pts: PP.riseSlow, word: "pressure rising" };
    }
    var win = tonight(Date.now()), list = win && periodsIn(st.periods, win.from, win.to);
    if (list && list.length) {
      var sum = 0, n = 0;
      list.forEach(function (p) { var w = windHi(p); if (w !== null) { sum += w; n++; } });
      if (n) {
        var W = RULES.wind, avg = Math.round(sum / n), dir = String(list[0].windDirection || "").toUpperCase();
        var d = DIRS.indexOf(dir) < 0 ? "" : dir + " ";
        if (avg < W.calm) parts.wind = { pts: WP.calm, word: "calm water", avg: avg };
        else if (avg <= W.chop) parts.wind = { pts: WP.chop, word: (avg <= 7 ? "light " : "moderate ") + d + "wind", avg: avg };
        else if (avg <= W.breezy) parts.wind = { pts: WP.breezy, word: "breezy " + d + "wind", avg: avg };
        else parts.wind = { pts: WP.strong, word: "strong " + d + "wind", avg: avg };
      }
    }
    var mt = st.moon, M = RULES.moon;
    if (mt) {
      var major = mt.name === "New" || mt.name === "Full" || mt.fraction < M.dark || mt.fraction > M.bright;
      parts.moon = major ? { pts: M.pts.major, word: mt.fraction > 0.5 ? "full moon" : "new moon" } : { pts: M.pts.other, word: "" };
    }
    if (waterF() !== null) {
      var T = RULES.water, w = Math.round(waterF());   // counts toward the score but can't carry the line alone
      parts.water = { pts: w >= T.goodLo && w <= T.goodHi ? T.pts.good : w < T.okLo || w > T.okHi ? T.pts.bad : T.pts.ok, word: w + "°F water" };
    }
    return parts;
  }
  function biteRating() {
    var parts = biteParts(), score = 0, why = [];
    if (!parts.pressure && !parts.wind) return null;   // only pressure or wind can make a rating
    ["pressure", "wind", "moon", "water"].forEach(function (k) {
      var p = parts[k];
      if (!p) return;
      score += p.pts;
      if (p.word) why.push(p.word);
    });
    var rate = score >= RULES.rate.good ? "Good" : score >= RULES.rate.fair ? "Fair" : "Tough";
    if (parts.storm) { rate = "Tough"; why.unshift("storms possible"); }
    return { rate: rate, score: score, why: why.slice(0, 4), parts: parts };
  }
  function signed(n) { return n > 0 ? "+" + n : n < 0 ? "\u2212" + Math.abs(n) : "0"; }
  /* the explainer's "Tonight" notes: what each input gave, and which ones were missing */
  function renderHow(b) {
    var how = document.getElementById("bite-how");
    if (!how) return;
    var src = how.querySelector('[data-bite-src="station"]');
    if (src) src.textContent = usedName;
    var parts = (b && b.parts) || biteParts(), missing = [];
    var NAMES = { pressure: "barometer trend", wind: "wind", moon: "moon", water: "water temp" };
    ["pressure", "wind", "moon", "water"].forEach(function (k) {
      var el = how.querySelector('[data-bite-now="' + k + '"]'), p = parts[k];
      if (!p) missing.push(NAMES[k]);
      if (!el) return;
      el.textContent = p ? "Tonight: " + (p.word || "not new or full") + ", " + signed(p.pts) + "." : "Tonight: no reading, so 0.";
      el.setAttribute("data-have", p ? "yes" : "no");
      el.hidden = false;
    });
    var se = how.querySelector('[data-bite-now="storm"]');
    if (se) { se.textContent = parts.storm ? "Tonight: thunder in the forecast, so Tough." : (st.periods ? "Tonight: no thunder in the forecast." : "Tonight: no forecast loaded."); se.hidden = false; }
    var tot = how.querySelector("[data-bite-tonight]");
    if (tot) {
      var t = b ? "Tonight: " + signed(b.score) + " points, " + b.rate + "." : "Tonight: no rating yet. It needs the barometer trend or tonight's wind.";
      if (missing.length) t += " Missing tonight: " + missing.join(", ") + ".";
      tot.textContent = tr(t);
      tot.hidden = false;
    }
  }
  function renderBite() {
    if (!biteEl) return;
    var b = biteRating();
    try { renderHow(b); } catch (e) {}
    if (!b) { biteEl.hidden = true; return; }
    biteEl.querySelector(".cond-bite-rate").textContent = b.rate;
    var why = b.why.join(", ");
    biteEl.querySelector(".cond-bite-why").textContent = why ? why.charAt(0).toUpperCase() + why.slice(1) + "." : "";
    biteEl.setAttribute("data-rate", b.rate.toLowerCase());
    biteEl.hidden = false;
  }
  /* links to #bite-how (the glance Bite cell) open the explainer */
  (function () {
    function openAncestors(el) {
      var node = el;
      while (node) {
        if (node.tagName === "DETAILS") node.open = true;
        node = node.parentElement;
      }
    }
    function openHow() { var d = document.getElementById("bite-how"); if (d && location.hash === "#bite-how") openAncestors(d); }
    window.addEventListener("hashchange", openHow);
    document.addEventListener("click", function (e) {
      var a = e.target && e.target.closest && e.target.closest('a[href$="#bite-how"]'), d = document.getElementById("bite-how");
      if (a && d) openAncestors(d);
    });
    openHow();
  })();

  /* ---- 6 and 7, plus moonset: the compact extras row ----
     Wind on the water: the wind piles bait (and fish) on the shore it blows toward, the opposite of where it comes from.
     Hoover runs north to south, so east and west winds name a bank and north and south winds name an end. */
  var PUSH = ["toward the south end", "into the southwest bank", "into the west bank", "into the northwest bank",
    "toward the north end", "into the northeast bank", "into the east bank", "into the southeast bank"];   // wind FROM N, NE, E ...
  if (LC && LC.push) PUSH = LC.push;   // lakes that don't run north to south (Buckeye Lake) name their own shores
  function tr(s) {
    var I = window.NB_I18N;
    return I && I.t ? I.t(s) : s;
  }
  function extra(key, label, value) {
    var row = extraEl && extraEl.querySelector('[data-x="' + key + '"]');
    if (!row) return;
    row.hidden = !value;
    if (value) { row.querySelector(".cond-x-label").textContent = label; row.querySelector(".cond-x-value").textContent = value; }
  }
  function renderExtras() {
    if (!extraEl) return;
    var p = st.now, push = null, dew = null;
    if (p) {
      var w = windHi(p), k = DIRS.indexOf(String(p.windDirection || "").toUpperCase());
      if (w !== null && w >= 3 && k >= 0) push = "Pushing " + PUSH[Math.round(k / 2) % 8];
      if (p.dewpoint && typeof p.dewpoint.value === "number") {
        dew = Math.round(/degF/.test(p.dewpoint.unitCode || "") ? p.dewpoint.value : cToF(p.dewpoint.value)) + "°F";
      }
    }
    extra("water", tr("On the water"), push);
    extra("dew", tr("Dew point"), dew);
    var ms = st.moonset && timeEt(st.moonset, window.NightBiteAstro && window.NightBiteAstro.etMidnight(st.moonset).valueOf() !== window.NightBiteAstro.etMidnight(new Date()).valueOf());
    extra("moonset", tr("Moonset"), ms ? ms.value + " " + ms.unit : null);
    var any = Array.prototype.some.call(extraEl.querySelectorAll("[data-x]"), function (r) { return !r.hidden; });
    extraEl.hidden = !any;
  }


  /* ---- Tonight, in short: one plain line built only from numbers already on this page ----
     Sunset (or "after dark"), tonight's NWS wind range and top rain chance, storms, the KCMH pressure trend,
     gauge water temp, and the pool line and 7 day trend from the pool card. No score and no prediction. */
  function poolBits() {
    var out = [], line = document.getElementById("correction-line");
    // only a live level: a snapshot, saved, old or failed reading has its own time on the card, and this line has none
    if (!line || line.getAttribute("data-source") !== "live" || line.hasAttribute("data-refresh-failed") || line.hasAttribute("data-offline")) return [];
    var checked = document.getElementById("correction-checked");
    var at = checked && checked.querySelector("time") && new Date(checked.querySelector("time").getAttribute("datetime")).valueOf();
    if (!isFinite(at) || Date.now() - at > 6 * 36e5) return [];   // same 6 hour live limit as the pool card
    var m = /~?\s*([\d.]+)\s*ft\s+(below|above)\s+full pool/i.exec((line.getAttribute("data-nb-out") === line.textContent && line.getAttribute("data-en") || line.textContent || ""));
    if (m) out.push("pool " + m[1] + " ft " + m[2].toLowerCase() + " full");
    var tr = document.getElementById("pool-trend"), w = document.getElementById("pool-trend-word");
    var word = tr && !tr.hidden && !tr.hasAttribute("data-old") && !tr.hasAttribute("data-offline") && w && (w.getAttribute("data-en") || w.textContent || "").trim().toLowerCase();
    if (word && /^(rising|falling|steady)$/.test(word)) out.push(word + " over 7 days");
    return out.length ? [out.join(", ")] : [];
  }
  function renderLine() {
    if (!lineEl) return;
    var bits = [], now = Date.now(), win = tonight(now);
    if (win && !win.started) {
      var sv = grid.querySelector('[data-cond="sunset"] .cond-value');
      if (sv && !/--/.test(sv.textContent)) bits.push("Sunset " + sv.textContent.replace(/(\d)\s*([AP]M)/, "$1 $2").replace(/\s+/g, " ").trim());
    } else if (win) bits.push("After dark now");
    var list = win && periodsIn(st.periods, win.from, win.to);
    card.removeAttribute("data-wind-tonight");   // js/glance.js mirrors tonight's range: "lo|hi|dir"
    if (list && list.length) {
      var lo = null, hi = null, pop = null;
      list.forEach(function (p) {
        var w = windHi(p);
        if (w !== null) { lo = lo === null ? w : Math.min(lo, w); hi = hi === null ? w : Math.max(hi, w); }
        var r = p.probabilityOfPrecipitation && p.probabilityOfPrecipitation.value;
        if (typeof r === "number") pop = pop === null ? r : Math.max(pop, r);
      });
      var dir = String(list[0].windDirection || "").toUpperCase();
      if (hi !== null) card.setAttribute("data-wind-tonight", lo + "|" + hi + "|" + (DIRS.indexOf(dir) < 0 ? "" : dir));
      if (hi === 0) bits.push("calm wind");
      else if (hi !== null) bits.push((DIRS.indexOf(dir) < 0 ? "" : dir + " ") + "wind " + (lo === hi ? hi : lo + " to " + hi) + " mph");
      if (pop !== null) bits.push(Math.round(pop) + "% rain chance");
    }
    if (st.storm) bits.push("storms possible");
    var p3 = pressureFresh();
    if (p3) bits.push("pressure " + (p3.trend === "steady" ? "steady" : p3.trend));
    if (waterF() !== null) bits.push(Math.round(waterF()) + "°F water");
    bits = bits.concat(poolBits());
    if (!bits.length) { lineEl.hidden = true; return; }
    var txt = bits.join(", ");
    var lt = lineEl.querySelector(".cond-line-text"), en = txt.charAt(0).toUpperCase() + txt.slice(1) + ".";
    // same English as last time: keep it (js/i18n.js may have translated it; rewriting would flap back to English)
    if (lt.__nbEn !== en || !lt.textContent) { lt.__nbEn = en; lt.textContent = en; }
    lineEl.hidden = false;
  }

  // storm first: the strip and the bite both read what it found
  function render() {
    try { renderStorm(); } catch (e) { if (stormEl) stormEl.hidden = true; }
    try { renderStrip(); } catch (e) { if (stripEl) stripEl.hidden = true; }
    try { renderBite(); } catch (e) { if (biteEl) biteEl.hidden = true; }
    try { renderExtras(); } catch (e) { if (extraEl) extraEl.hidden = true; }
    try { renderLine(); } catch (e) { if (lineEl) lineEl.hidden = true; }
  }
  // the pool card fills in on its own schedule; redraw the bite and the short line when it changes
  (function () {
    var t = null, again = function () { clearTimeout(t); t = setTimeout(function () { try { render(); } catch (e) {} }, 50); };
    ["correction-line", "pool-trend"].forEach(function (id) {
      var el = document.getElementById(id);
      if (el && window.MutationObserver) new MutationObserver(again).observe(el, { childList: true, subtree: true, characterData: true, attributes: true });
    });
  })();

  // water temp from js/usgs.js (pool card) and storm alerts from js/alerts.js arrive on their own schedule
  document.addEventListener("nb:usgs", function (e) {
    var f = e.detail && e.detail.tempF;
    st.waterF = typeof f === "number" && isFinite(f) ? f : null;
    st.waterAt = st.waterF !== null ? (e.detail.at || null) : null;
    render();
  });
  document.addEventListener("nb:alerts", function (e) {
    var list = (e.detail && e.detail.list) || [];
    st.stormAlert = list.some(function (a) { return /thunder|tornado/i.test(a.event || ""); });
    render();
  });
  if (typeof window.NightBiteWaterF === "number") { st.waterF = window.NightBiteWaterF; st.waterAt = window.NightBiteWaterAt || null; }
  if (window.NightBiteAlertsShown) st.stormAlert = window.NightBiteAlertsShown.some(function (a) { return /thunder|tornado/i.test(a.event || ""); });

  // final failure with no forecast on screen and nothing saved: a plain line and the lake's own NWS forecast page.
  // Built from text nodes, so the sentence and the link text stay separate pieces for js/i18n.js (pg.no_forecast_check).

  var saidWx = false, saidWxFail = false;
  function sayWx(kind) {
    var el = document.getElementById("live-say");
    if (!el) return;
    if (kind === "ok") {
      if (saidWx) return;
      saidWx = true;
      el.textContent = "Forecast updated.";
    } else {
      if (saidWxFail) return;
      saidWxFail = true;
      el.textContent = "Forecast unavailable.";
    }
  }

  function setNoForecast() {
    if (!statusEl) return;
    statusEl.textContent = "No forecast right now. Check ";   // pg.no_forecast_check
    var a = document.createElement("a");
    a.href = WX_PAGE; a.target = "_blank"; a.rel = "noopener"; a.textContent = "weather.gov";
    statusEl.appendChild(a);
    statusEl.appendChild(document.createTextNode("."));
  }

  function fail() {
    sayWx("fail");
    card.setAttribute("data-state", "error");
    if (statusEl) {
      setNoForecast();
    }
    ["wind", "air", "rain", "pressure"].forEach(function (k) {
      var c = grid.querySelector('[data-cond="' + k + '"]');
      if (c) c.hidden = true;
    });
    st.periods = null; st.now = null; st.p3 = null;
    render();   // the strip, storm line and wind extras hide; the bite line stays only if water temp alone can carry it
  }

  function stamp(when) {
    var t = timeEt(when || new Date());
    if (statusEl) {
      var b = pressureAt && timeEt(pressureAt);
      sayWx("ok");
      statusEl.innerHTML = "NWS hourly forecast for " + LAKE_SHORT + ", barometer from " + usedName + (b ? " at " + b.value + " " + b.unit : "") +
        ". Checked " + t.value + " " + t.unit +
        ' ET. <a href="' + WX_PAGE + '" target="_blank" rel="noopener">Full forecast</a>.';
    }
  }

  function readCache() {
    try {
      var c = JSON.parse(sessionStorage.getItem(CACHE_KEY) || "null");
      if (c && Date.now() - c.at < CACHE_MS) return c;
    } catch (e) {}
    return null;
  }
  function writeCache(h, o, g) {
    try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), hourly: h, obs: o, thunder: g, gusts: st.gusts, stn: usedId, stnName: usedName })); } catch (e) {}
  }

  var hasData = false, lastOk = null;
  var SAVE_KEY = LK ? LK.key("nb-cond-last") : "nb-cond-last", SAVE_MAX = 3 * 864e5;   // last good forecast, for offline visits
  var OFF = window.NightBiteOffline;

  // offline (or NWS down on the very first load): show the last saved forecast, labelled with its time
  function showSaved() {
    var saved = OFF && OFF.load(SAVE_KEY, SAVE_MAX);
    if (!saved) return false;
    try { applyHourly(saved.hourly, "Saved"); } catch (e) { return false; }
    useStation(saved.stn, saved.stnName);
    try { applyPressure(saved.obs, true); } catch (e) { noReading(usedId + " unavailable"); }
    st.thunder = saved.thunder || null;
    st.gusts = saved.gusts || null;
    try { applyWind(saved.obs || {}); } catch (e) {}
    render();
    var pc = grid.querySelector('[data-cond="pressure"]');
    if (pc) pc.hidden = false;
    hasData = true;
    lastOk = new Date(saved.savedAt);
    card.setAttribute("data-state", "ok");
    card.setAttribute("data-saved", "1");
    if (saved.savedAt) card.setAttribute("data-saved-at", String(saved.savedAt));   // js/glance.js: "Saved NWS, 3h ago"
    return true;
  }

  function failRefresh() {
    // keep the last good numbers on screen and say how old they are; js/glance.js reads the two attributes
    card.setAttribute("data-refresh-failed", "1");
    if (lastOk) card.setAttribute("data-checked-at", String(lastOk.valueOf()));
    // re-pick the current hour from the last forecast; hide air/wind/rain if every period has ended,
    // and drop a pressure reading older than 6 hours so it is not left up as current
    var saved = card.hasAttribute("data-saved") || (OFF && OFF.isOffline());
    if (st.periods) {
      try { applyHourly({ properties: { periods: st.periods } }, saved ? "Saved" : "Now"); } catch (e) {}
    }
    if (pressureAt && Date.now() - pressureAt.valueOf() > PRESSURE_MAX) noReading(STATION + " reading too old");
    else if (pressureAt) asOf(pressureAt.valueOf());
    if (OFF && OFF.isOffline()) {
      card.setAttribute("data-offline", "1");
      if (statusEl) statusEl.textContent = OFF.label(lastOk);
      render();   // drop a bite built from pressure older than 6 h or water older than 3 h
      return;
    }
    if (statusEl) {
      // OFF.when carries the weekday and date when the last good fetch was not today in Ohio
      var when = lastOk && OFF && OFF.when ? OFF.when(lastOk) : null;
      sayWx("fail");
      statusEl.innerHTML = "Weather update failed, check " + '<a href="' + WX_PAGE + '" target="_blank" rel="noopener">weather.gov</a>.' +
        (when ? " Showing the " + when + " reading." : "");
    }
    render();
  }

  /* force: skip the session cache (the 15 minute auto refresh always forces) */
  function load(force) {
    sunMoon();
    var cached = force ? null : readCache();
    var startIso = new Date(Date.now() - 18 * 36e5).toISOString().replace(/\.\d{3}Z$/, "Z");
    var hourlyP = cached ? Promise.resolve(cached.hourly) : getJson(HOURLY).catch(function (e) {
      // gridpoint ids can change: rediscover from /points once, but only when NWS answered with an error status.
      // A dropped connection, timeout or offline phone fails the same way on /points, so skip that extra wait.
      if (!e || !e.status) throw e;
      return getJson(POINT).then(function (pt) { return getJson(pt.properties.forecastHourly); });
    });
    var obsP = cached ? Promise.resolve({ o: cached.obs, id: cached.stn, name: cached.stnName }) : getJson(obsUrl(STATION, startIso))
      .catch(function () { return null; }).then(function (o) {
        if (isFresh(o) || (OFF && OFF.isOffline())) return { o: o, id: STATION, name: STATION_NAME };
        return findFallback(startIso).then(function (fb) { return fb || { o: o, id: STATION, name: STATION_NAME }; });
      });
    // raw gridpoint, for thunder (weather and probabilityOfThunder) and windGust; optional, so a failure just leaves it out
    var gridP = cached ? Promise.resolve(cached.gusts ? { thunder: cached.thunder || [], gusts: cached.gusts } : (cached.thunder || null))
      : getJson(GRID, 12000).then(gridKeep).catch(function () { return null; });

    return hourlyP.then(function (h) {
      applyHourly(h, window.NightBiteOffline && window.NightBiteOffline.isOffline() ? "Saved" : "Now");
      card.setAttribute("data-state", "ok");
      var pc = grid.querySelector('[data-cond="pressure"]');
      if (pc) pc.hidden = false;
      hasData = true;
      lastOk = cached ? new Date(cached.at) : new Date();
      card.removeAttribute("data-offline");
      card.removeAttribute("data-refresh-failed");
      card.removeAttribute("data-checked-at");
      card.removeAttribute("data-saved");
      card.removeAttribute("data-saved-at");
      stamp(lastOk);
      render();
      var offline = OFF && OFF.isOffline();
      if (offline) {
        // offline but answered from the session copy or the browser's HTTP cache: label it with the last real fetch time
        var sv = OFF.load(SAVE_KEY);
        if (!cached && sv) lastOk = new Date(sv.savedAt);
        failRefresh();
      }
      return Promise.all([obsP, gridP]).then(function (r) {
        var pick = r[0] || {}, o = pick.o, obs = null;
        useStation(pick.id, pick.name);
        takeGrid(r[1]);
        try {
          // a session-cache hit still has to pass the 6 hour age check; only the offline copy may skip it
          var pressureOk = applyPressure(o, offline);
          applyWind(o || {});
          if (!offline) stamp(lastOk);   // adds the KCMH reading time
          if (o && pressureOk) obs = slimObs(o);
          if (!cached && obs) writeCache(slimHourly(h), obs, st.thunder);
        } catch (e) {
          noReading(usedId + " unavailable");
        }
        render();
        if (!cached && !offline && OFF) OFF.save(SAVE_KEY, { hourly: slimHourly(h), obs: obs, thunder: st.thunder, gusts: st.gusts, stn: usedId, stnName: usedName });
      });
    }).catch(function () {
      if (hasData) failRefresh();
      // offline, or NWS blocked or down on the first load: the last forecast saved on this phone (3 days at most), labelled
      else if (OFF && showSaved()) failRefresh();
      else fail();
    });
  }

  // first load once the tab is visible (js/refresh.js), then every 15 minutes while visible
  if (window.NightBiteRefresh && window.NightBiteRefresh.first) window.NightBiteRefresh.first(function () { load(false); }); else load(false);
  if (window.NightBiteRefresh) window.NightBiteRefresh.add("conditions", load);
  document.addEventListener("nb-lang", function () { try { render(); } catch (e) {} });

  function slimHourly(h) {
    // 28 hours: enough to reach 2 AM tomorrow from any time today, for the strip and the storm check
    return { properties: { periods: (h.properties.periods || []).slice(0, 28).map(function (p) {
      return { startTime: p.startTime, endTime: p.endTime, windSpeed: p.windSpeed, windDirection: p.windDirection, windGust: p.windGust,
        temperature: p.temperature, temperatureUnit: p.temperatureUnit, probabilityOfPrecipitation: p.probabilityOfPrecipitation,
        shortForecast: p.shortForecast, dewpoint: p.dewpoint, relativeHumidity: p.relativeHumidity };
    }) } };
  }
  function slimObs(o) {
    return { features: (o.features || []).map(function (f) {
      return { properties: { timestamp: f.properties.timestamp, seaLevelPressure: f.properties.seaLevelPressure,
        barometricPressure: f.properties.barometricPressure, windGust: f.properties.windGust } };
    }) };
  }
})();
