/* The Night Bite: dam outflow and at-dam or below-dam water temperature.
 * Separate from the pool line and the snapshot lines. Never passed to the bite rating.
 * One USGS Water Data API call for this lake's extra sites (js/lakes.js usgsLatestMany),
 * or one Corps CWMS release series where the dam reading is a Corps outflow.
 * Hidden when the reading is older than 6 hours or the request fails.
 */
(function () {
  var el = document.getElementById("dam-outflow");
  var LS = window.NightBiteLakes;
  if (!el || !LS || !LS.dam || !LS.usgsLatestMany) return;

  function lakeId() {
    var id = (window.NightBitePageLake || document.documentElement.getAttribute("data-lake") || "").toLowerCase();
    if (id) return id;
    var m = document.querySelector('meta[name="nb-home"]');
    return ((m && m.getAttribute("content")) || "").toLowerCase();
  }

  function formatEt(iso) {
    try {
      var d = new Date(iso);
      if (isNaN(d.getTime())) return "";
      var parts = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", hour12: false
      }).formatToParts(d);
      var get = function (type) {
        for (var i = 0; i < parts.length; i++) if (parts[i].type === type) return parts[i].value;
        return "";
      };
      var months = ["Jan.", "Feb.", "March", "April", "May", "June", "July", "Aug.", "Sept.", "Oct.", "Nov.", "Dec."];
      var hour = parseInt(get("hour"), 10);
      var ampm = hour >= 12 ? "PM" : "AM";
      var h12 = hour % 12;
      if (h12 === 0) h12 = 12;
      return months[parseInt(get("month"), 10) - 1] + " " + parseInt(get("day"), 10) + ", " + h12 + ":" + get("minute") + " " + ampm + " ET";
    } catch (e) { return ""; }
  }

  function fresh(iso) {
    var t = new Date(iso).getTime();
    return isFinite(t) && (Date.now() - t) <= 6 * 3600 * 1000 && t - Date.now() < 3600 * 1000;
  }

  function hide() {
    el.hidden = true;
    el.classList.remove("dam-pending");
    el.textContent = "";
    el.removeAttribute("data-lake");
  }

  function link(site, href, credit) {
    var a = document.createElement("a");
    a.href = href || ("https://waterdata.usgs.gov/monitoring-location/USGS-" + site + "/");
    a.target = "_blank";
    a.rel = "noopener";
    a.textContent = credit || ("USGS " + site);
    return a;
  }

  var seq = 0;
  function load() {
    var id = lakeId();
    var cfg = LS.dam[id];
    var mine = ++seq;
    if (!cfg) { hide(); return; }
    el.hidden = false;
    el.classList.add("dam-pending");
    var sites = [];
    var codes = [];
    var cwmsFlow = cfg.flow && cfg.flow.cwms;
    if (cfg.flow && cfg.flow.site) { sites.push(cfg.flow.site); codes.push("00060"); }
    if (cfg.temp && sites.indexOf(cfg.temp.site) < 0) sites.push(cfg.temp.site);
    if (cfg.temp && codes.indexOf("00010") < 0) codes.push("00010");
    var usgsP = sites.length ? LS.usgsLatestMany(sites, codes) : Promise.resolve({});
    var cwmsP = cwmsFlow && LS.cwmsRelease ? LS.cwmsRelease(cwmsFlow.office, cwmsFlow.ts, 6).catch(function () { return null; }) : Promise.resolve(null);
    Promise.all([usgsP, cwmsP]).then(function (pair) {
      var data = pair[0];
      var release = pair[1];
      if (mine !== seq || lakeId() !== id) return;
      el.textContent = "";
      var shown = 0;
      function add(part, site, text, iso, unit, href, credit) {
        if (shown) el.appendChild(document.createElement("br"));
        var label = document.createElement("span");
        label.textContent = part + ": " + text;
        el.appendChild(label);
        if (unit) {
          var u = document.createElement("span");
          u.textContent = unit;
          el.appendChild(u);
        }
        var rest = document.createElement("span");
        rest.textContent = " · " + formatEt(iso) + " · ";
        el.appendChild(rest);
        el.appendChild(link(site, href, credit));
        shown++;
      }
      if (cfg.flow && cfg.flow.site) {
        var f = data[cfg.flow.site] && data[cfg.flow.site]["00060"];
        if (f && fresh(f.dateTime) && isFinite(f.value)) {
          add(cfg.flow.label, cfg.flow.site, Math.round(f.value) + " cubic feet per second", f.dateTime);
        }
      }
      if (cwmsFlow && release && /^cfs$/i.test(release.units) && fresh(release.dateTime) && isFinite(release.value)) {
        add(cfg.flow.label, "", Math.round(release.value) + " cubic feet per second", release.dateTime, "", cfg.flow.url, cfg.flow.credit || "USACE");
      }
      if (cfg.temp) {
        var tp = data[cfg.temp.site] && data[cfg.temp.site]["00010"];
        if (tp && fresh(tp.dateTime) && isFinite(tp.value)) {
          var c = tp.value;
          var ff = Math.round((c * 9 / 5 + 32) * 10) / 10;
          add(cfg.temp.label, cfg.temp.site, ff.toFixed(1), tp.dateTime, " °F");
        }
      }
      if (!shown) { hide(); return; }
      el.hidden = false;
      el.classList.remove("dam-pending");
      el.setAttribute("data-lake", id);
    }).catch(function () {
      if (mine !== seq || lakeId() !== id) return;
      hide();
    });
  }

  if (window.NightBiteRefresh && window.NightBiteRefresh.first) window.NightBiteRefresh.first(load); else load();
  if (window.NightBiteRefresh) window.NightBiteRefresh.add("dam-outflow", load);
})();
