/**
 * The Night Bite: the baked pool snapshot for lakes other than Hoover.
 * The pool card's markup carries Hoover's last checked reading (written by the weekly routine). On Alum Creek or
 * Buckeye Lake this swaps in that lake's own last checked reading from js/lakes.js (pool.snapshot) before js/usgs.js
 * runs, so the card never shows Hoover's numbers under another lake's name. js/usgs.js then refreshes it live.
 * Lakes with no public gauge (pool.src null) get a plain "No public lake level gauge" line and the ODNR map pool instead.
 * A lake whose USGS gauge stopped reporting (pool.stale, Pymatuning) says so, with the last date and a link, and never
 * shows that old reading as the current level.
 * Placed inline right after #usgs-live-status. Does nothing on Hoover.
 */
(function () {
  var LK = window.NightBiteLake;
  if (!LK || LK.id === "hoover") return;
  /* /water ships Hoover's reading in this card. css/styles.css keeps it hidden on any other water until this
     script has put that water's own text in, so Hoover's level and temp never show under another water's name. */
  var box = document.getElementById("pool-correction");
  if (box) box.removeAttribute("data-baked-lake");
  var P = LK.cfg.pool, S = P.snapshot;
  var NOGAUGE = !P.src;   // Madison Lake, Knox Lake, Clear Fork: no public lake level or temp gauge
  var line = document.getElementById("correction-line");
  var checked = document.getElementById("correction-checked");
  var status = document.getElementById("usgs-live-status");
  var temp = document.getElementById("water-temp");
  function a(href, text) {
    var n = document.createElement("a");
    n.href = href; n.target = "_blank"; n.rel = "noopener"; n.textContent = text;
    return n;
  }
  if (NOGAUGE && P.stale) {
    var G = P.stale;
    if (line) line.textContent = "USGS gauge not reporting";
    if (checked) {
      checked.textContent = "ODNR fishing map pool: " + P.fullPool + " ft. USGS gauge " + G.site + " last reported " + G.last + " on " + G.lastWhen + " and has posted nothing since, so there is no current reading to show. ";
      checked.appendChild(a(G.url, "USGS gauge page"));
      checked.appendChild(document.createTextNode("."));
    }
    if (temp) temp.textContent = "No public water temp gauge";
    if (status) status.textContent = "The USGS lake level gauge here is not reporting right now. No water temp gauge. Never invented.";
    return;
  }
  if (NOGAUGE) {
    if (line) line.textContent = "No public lake level gauge";
    if (checked) checked.textContent = (P.fullPool != null ? "ODNR fishing map pool: " + P.fullPool + " ft. " : "No ODNR fishing map pool is posted for this lake. ") + "No USGS or Corps gauge posts this lake's level or water temp, so there is no live reading to show.";
    if (temp) temp.textContent = "No public water temp gauge";
    if (status) status.textContent = "No public lake level or water temp gauge on this lake. Never invented.";
    return;
  }
  /* A saved reading older than 72 hours is never shown as the current level: the line stays words and the old
     reading appears only as a dated sentence, the same text tools/glance_bake.py bakes into the lake pages. */
  var OLD = !S || !(Date.now() - new Date(S.at).valueOf() <= 72 * 36e5);
  var MON = ["Jan.", "Feb.", "Mar.", "Apr.", "May", "June", "July", "Aug.", "Sept.", "Oct.", "Nov.", "Dec."];
  function whenEt(iso) {
    try {
      var p = {}, d = new Date(iso);
      new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit", hour12: true })
        .formatToParts(d).forEach(function (x) { p[x.type] = x.value; });
      return MON[+p.month - 1] + " " + p.day + ", " + p.hour + (p.minute === "00" ? "" : ":" + p.minute) + " " + String(p.dayPeriod || "").toUpperCase() + " ET";
    } catch (e) { return ""; }
  }
  if (line && S && !OLD) line.textContent = S.line;
  if (line && S && OLD) line.textContent = "Check the live gauge";
  if (checked && S && !OLD) {
    checked.textContent = "Checked: ";
    var t = document.createElement("time");
    t.setAttribute("datetime", S.at);
    t.textContent = S.when;
    checked.appendChild(t);
    checked.appendChild(document.createTextNode(". "));
    checked.appendChild(a(P.gaugeUrl, "Live " + P.srcName + " gauge"));
    checked.appendChild(document.createTextNode("."));
  }
  if (checked && S && OLD) {
    var ft = /^\s*([\d.]+)\s*ft/.exec(S.line);
    checked.textContent = "Last saved reading: " + (ft ? ft[1] : "") + " ft on ";
    var t2 = document.createElement("time");
    t2.setAttribute("datetime", S.at);
    t2.textContent = whenEt(S.at);
    checked.appendChild(t2);
    checked.appendChild(document.createTextNode(". "));
    checked.appendChild(a(P.gaugeUrl, "Live " + P.srcName + " gauge"));
    checked.appendChild(document.createTextNode("."));
  }
  var DAMTEMP = !!(window.NightBiteLakes && window.NightBiteLakes.dam && window.NightBiteLakes.dam[LK.id] && window.NightBiteLakes.dam[LK.id].temp);
  var note = P.temp ? "" : P.outflow ? " USACE outflow temp; it is not lake surface temperature." :
    DAMTEMP ? " No public lake surface temperature gauge on this lake." :
    P.profile ? " No live water temp; the Corps posts a temperature profile." : " No public water temp gauge on this lake.";
  if (temp && !P.temp) temp.textContent = P.outflow ? "USACE outflow temp, not lake surface" : DAMTEMP ? "No public lake surface temperature gauge" : P.profile ? "No live water temp" : "No public water temp gauge";
  // a lake with its own temp gauge (Griggs, Indian Lake): its own snapshot temp with its time, never the page's baked
  // Hoover reading (water.html shows this line)
  if (temp && P.temp) {
    var tm = S && /·\s*(-?\d+(?:\.\d+)?)\s*°F\s*·/.exec(S.line);
    if (tm && !OLD) {
      temp.textContent = "";
      var b = document.createElement("strong");
      b.textContent = tm[1] + " °F";
      temp.appendChild(b);
      temp.appendChild(document.createTextNode(" · "));
      var tt = document.createElement("time");
      tt.setAttribute("datetime", S.at);
      tt.textContent = S.when;
      temp.appendChild(tt);
    } else {
      temp.textContent = "No water temp in the last check";   // pg.no_temp_check
    }
  }
  if (status) {
    status.textContent = "Provisional snapshot; your browser may refresh it from " + P.srcName + "." + note + " Never invented.";
  }
})();
