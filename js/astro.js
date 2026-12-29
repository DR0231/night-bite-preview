/**
 * The Night Bite: sunset and moonrise for Hoover Reservoir, computed in the browser.
 * Compact port of the SunCalc formulas (c) Vladimir Agafonkin, BSD 2-Clause
 * (https://github.com/mourner/suncalc). No network, no CDN.
 * Exposes window.NightBiteAstro = { sunset(date, lat, lng), sunrise(date, lat, lng), lastLight(date, lat, lng), moonrise(date, lat, lng),
 *   moonset(date, lat, lng), moonTimes(date, lat, lng), etMidnight(date), moonIllumination(date), moonTonight(now) }.
 * lastLight is the end of civil twilight (Sun 6 degrees below the horizon), the same "end civil twilight" USNO lists.
 * Moon illumination uses extra lunar longitude terms (Meeus, Astronomical Algorithms ch. 47) and refers the Sun to the
 * equinox of date. Principal phase instants, used to name tonight's moon, use Meeus chapter 49.
 */
(function () {
  var PI = Math.PI, sin = Math.sin, cos = Math.cos, tan = Math.tan, asin = Math.asin, atan = Math.atan2, acos = Math.acos;
  var rad = PI / 180, dayMs = 864e5, J1970 = 2440588, J2000 = 2451545, e = rad * 23.4397, J0 = 0.0009;

  function toJulian(date) { return date.valueOf() / dayMs - 0.5 + J1970; }
  function fromJulian(j) { return new Date((j + 0.5 - J1970) * dayMs); }
  function toDays(date) { return toJulian(date) - J2000; }
  function rightAscension(l, b) { return atan(sin(l) * cos(e) - tan(b) * sin(e), cos(l)); }
  function declination(l, b) { return asin(sin(b) * cos(e) + cos(b) * sin(e) * sin(l)); }
  function altitude(H, phi, dec) { return asin(sin(phi) * sin(dec) + cos(phi) * cos(dec) * cos(H)); }
  function siderealTime(d, lw) { return rad * (280.16 + 360.9856235 * d) - lw; }
  function astroRefraction(h) { if (h < 0) h = 0; return 0.0002967 / Math.tan(h + 0.00312536 / (h + 0.08901179)); }
  function solarMeanAnomaly(d) { return rad * (357.5291 + 0.98560028 * d); }
  function eclipticLongitude(M) {
    var C = rad * (1.9148 * sin(M) + 0.02 * sin(2 * M) + 0.0003 * sin(3 * M));
    return M + C + rad * 102.9372 + PI;
  }
  function julianCycle(d, lw) { return Math.round(d - J0 - lw / (2 * PI)); }
  function approxTransit(Ht, lw, n) { return J0 + (Ht + lw) / (2 * PI) + n; }
  function solarTransitJ(ds, M, L) { return J2000 + ds + 0.0053 * sin(M) - 0.0069 * sin(2 * L); }
  function hourAngle(h, phi, d) { return acos((sin(h) - sin(phi) * sin(d)) / (cos(phi) * cos(d))); }

  /* evening instant when the Sun's centre reaches altitude h (degrees) on the solar day nearest `date` */
  function sunDown(date, lat, lng, h) {
    var lw = rad * -lng, phi = rad * lat, d = toDays(date), n = julianCycle(d, lw);
    var ds = approxTransit(0, lw, n), M = solarMeanAnomaly(ds), L = eclipticLongitude(M), dec = declination(L, 0);
    var w = hourAngle(h * rad, phi, dec);
    if (isNaN(w)) return null;
    return fromJulian(solarTransitJ(approxTransit(w, lw, n), M, L));
  }
  function sunset(date, lat, lng) { return sunDown(date, lat, lng, -0.833); }      // upper limb on the horizon, with refraction
  /* morning instant at altitude h (degrees): as far before solar noon as sunDown is after it (SunCalc) */
  function sunUp(date, lat, lng, h) {
    var lw = rad * -lng, phi = rad * lat, d = toDays(date), n = julianCycle(d, lw);
    var ds = approxTransit(0, lw, n), M = solarMeanAnomaly(ds), L = eclipticLongitude(M), dec = declination(L, 0);
    var w = hourAngle(h * rad, phi, dec);
    if (isNaN(w)) return null;
    var noon = solarTransitJ(ds, M, L);
    return fromJulian(noon - (solarTransitJ(approxTransit(w, lw, n), M, L) - noon));
  }
  function sunrise(date, lat, lng) { return sunUp(date, lat, lng, -0.833); }
  function lastLight(date, lat, lng) { return sunDown(date, lat, lng, -6); }       // end of civil twilight

  /* Moon's geocentric altitude minus the standard rise/set altitude h0 = 0.7275 * parallax - 0.5667 degrees
     (Meeus ch. 15: refraction and semi-diameter included), so rise and set are where this crosses zero.
     Position from the Meeus main terms in moonEcliptic below, which keeps moonrise and moonset within a few minutes of USNO. */
  function moonAltitude(date, lat, lng) {
    var lw = rad * -lng, phi = rad * lat, d = toDays(date), m = moonEcliptic(d);
    var ra = rightAscension(m.l, m.b), dec = declination(m.l, m.b);
    var h = altitude(siderealTime(d, lw) - ra, phi, dec);
    var par = asin(6378.14 / m.dist);
    return h - (0.7275 * par - 0.5667 * rad);
  }

  /* Moonrise and moonset during the 24 h that start at `start` (an instant). Either can be null (no rise or no set that day). */
  function moonTimes(start, lat, lng) {
    var t = start.valueOf();
    function alt(hrs) { return moonAltitude(new Date(t + hrs * 36e5), lat, lng); }
    var h0 = alt(0), rise = null, set = null;
    for (var i = 1; i <= 24; i += 2) {
      var h1 = alt(i), h2 = alt(i + 1);
      var a = (h0 + h2) / 2 - h1, b = (h2 - h0) / 2, xe = -b / (2 * a), ye = (a * xe + b) * xe + h1;
      var disc = b * b - 4 * a * h1, roots = 0, x1 = 0, x2 = 0;
      if (disc >= 0) {
        var dx = Math.sqrt(disc) / (Math.abs(a) * 2);
        x1 = xe - dx; x2 = xe + dx;
        if (Math.abs(x1) <= 1) roots++;
        if (Math.abs(x2) <= 1) roots++;
        if (x1 < -1) x1 = x2;
      }
      if (roots === 1) { if (h0 < 0) { if (rise === null) rise = i + x1; } else if (set === null) set = i + x1; }
      else if (roots === 2) {
        if (rise === null) rise = i + (ye < 0 ? x2 : x1);
        if (set === null) set = i + (ye < 0 ? x1 : x2);
      }
      if (rise !== null && set !== null) break;
      h0 = h2;
    }
    return { rise: rise === null ? null : new Date(t + rise * 36e5), set: set === null ? null : new Date(t + set * 36e5) };
  }
  function moonrise(start, lat, lng) { return moonTimes(start, lat, lng).rise; }
  function moonset(start, lat, lng) { return moonTimes(start, lat, lng).set; }

  /* ---- moon phase ---- */
  // Sun's geocentric ecliptic longitude, referred to the equinox of date (adds precession and aberration)
  function sunLongitudeOfDate(d) { return eclipticLongitude(solarMeanAnomaly(d)) + rad * (3.8246e-5 * d - 0.0057); }
  function moonEcliptic(d) {
    var L = rad * (218.316 + 13.176396 * d), M = rad * (134.963 + 13.064993 * d), F = rad * (93.272 + 13.22935 * d);
    var D = rad * (297.850 + 12.190749 * d), Ms = solarMeanAnomaly(d);
    var l = L + rad * (6.288774 * sin(M) + 1.274027 * sin(2 * D - M) + 0.658314 * sin(2 * D) + 0.213618 * sin(2 * M) -
      0.185116 * sin(Ms) - 0.114332 * sin(2 * F) + 0.058793 * sin(2 * D - 2 * M) + 0.057066 * sin(2 * D - Ms - M) +
      0.053322 * sin(2 * D + M) + 0.045758 * sin(2 * D - Ms) - 0.040923 * sin(Ms - M) - 0.034720 * sin(D) - 0.030383 * sin(Ms + M));
    var b = rad * (5.128122 * sin(F) + 0.280602 * sin(M + F) + 0.277693 * sin(M - F) + 0.173237 * sin(2 * D - F) +
      0.055413 * sin(2 * D - M + F) + 0.046271 * sin(2 * D - M - F) + 0.032573 * sin(2 * D + F) + 0.017198 * sin(2 * M + F));
    var dist = 385000.56 - 20905.355 * cos(M) - 3699.111 * cos(2 * D - M) - 2955.968 * cos(2 * D) - 569.925 * cos(2 * M) +
      48.888 * cos(Ms) - 3.149 * cos(2 * F) + 246.158 * cos(2 * D - 2 * M) - 152.138 * cos(2 * D - Ms - M) - 170.733 * cos(2 * D + M);
    return { l: l, b: b, dist: dist };
  }
  /* fraction: lit part of the disc, 0 to 1. phase: 0 new, 0.25 first quarter, 0.5 full, 0.75 last quarter. */
  function moonIllumination(date) {
    var d = toDays(date), ls = sunLongitudeOfDate(d), m = moonEcliptic(d);
    var el = (m.l - ls) % (2 * PI);
    if (el < 0) el += 2 * PI;
    var psi = acos(cos(m.b) * cos(m.l - ls)), sd = 149598000;
    var inc = atan(sd * sin(psi), m.dist - sd * cos(psi));
    return { fraction: (1 + cos(inc)) / 2, phase: el / (2 * PI) };
  }
  /* Instant of the principal phase "target" (0 new, 0.25 first quarter, 0.5 full, 0.75 last quarter)
     nearest "t" (ms), from Meeus, Astronomical Algorithms, chapter 49. The result is UTC.
     Chapter 49 gives Terrestrial Time; TT minus UT is about 69.2 seconds in 2026 and 2027 (USNO). */
  function meeusPhaseUtc(k, q) {
    var T = k / 1236.85;
    var jde = 2451550.09766 + 29.530588861 * k + 0.00015437 * T * T - 0.000000150 * T * T * T + 0.00000000073 * T * T * T * T;
    var E = 1 - 0.002516 * T - 0.0000074 * T * T;
    var M = rad * (2.5534 + 29.10535670 * k - 0.0000014 * T * T - 0.00000011 * T * T * T);
    var Mp = rad * (201.5643 + 385.81693528 * k + 0.0107582 * T * T + 0.00001238 * T * T * T - 0.000000058 * T * T * T * T);
    var F = rad * (160.7108 + 390.67050284 * k - 0.0016118 * T * T - 0.00000227 * T * T * T + 0.000000011 * T * T * T * T);
    var Om = rad * (124.7746 - 1.56375588 * k + 0.0020672 * T * T + 0.00000215 * T * T * T);
    var corr;
    if (q === 0 || q === 0.5) {
      var c = q === 0
        ? [-0.40720, 0.17241, 0.01608, 0.01039, 0.00739, -0.00514, 0.00208, -0.00111, -0.00057, 0.00056, -0.00042, 0.00042, 0.00038, -0.00024, -0.00017, -0.00007, 0.00004, 0.00004, 0.00003, 0.00003, -0.00003, 0.00003, -0.00002, -0.00002, 0.00002]
        : [-0.40614, 0.17302, 0.01614, 0.01043, 0.00734, -0.00515, 0.00209, -0.00111, -0.00057, 0.00056, -0.00042, 0.00042, 0.00038, -0.00024, -0.00017, -0.00007, 0.00004, 0.00004, 0.00003, 0.00003, -0.00003, 0.00003, -0.00002, -0.00002, 0.00002];
      corr = c[0] * sin(Mp) + c[1] * E * sin(M) + c[2] * sin(2 * Mp) + c[3] * sin(2 * F) +
        c[4] * E * sin(Mp - M) + c[5] * E * sin(Mp + M) + c[6] * E * E * sin(2 * M) +
        c[7] * sin(Mp - 2 * F) + c[8] * sin(Mp + 2 * F) + c[9] * E * sin(2 * Mp + M) +
        c[10] * sin(3 * Mp) + c[11] * E * sin(M + 2 * F) + c[12] * E * sin(M - 2 * F) +
        c[13] * E * sin(2 * Mp - M) + c[14] * sin(Om) + c[15] * sin(Mp + 2 * M) +
        c[16] * sin(2 * Mp - 2 * F) + c[17] * sin(3 * M) + c[18] * sin(Mp + M - 2 * F) +
        c[19] * sin(2 * Mp + 2 * F) + c[20] * sin(Mp + M + 2 * F) + c[21] * sin(Mp - M + 2 * F) +
        c[22] * sin(Mp - M - 2 * F) + c[23] * sin(3 * Mp + M) + c[24] * sin(4 * Mp);
    } else {
      corr = -0.62801 * sin(Mp) + 0.17172 * E * sin(M) - 0.01183 * E * sin(Mp + M) +
        0.00862 * sin(2 * Mp) + 0.00804 * sin(2 * F) + 0.00454 * E * sin(Mp - M) +
        0.00204 * E * E * sin(2 * M) - 0.00180 * sin(Mp - 2 * F) - 0.00070 * sin(Mp + 2 * F) -
        0.00040 * sin(3 * Mp) - 0.00034 * E * sin(2 * Mp - M) + 0.00032 * E * sin(M + 2 * F) +
        0.00032 * E * sin(M - 2 * F) - 0.00028 * E * E * sin(Mp + 2 * M) + 0.00027 * E * sin(2 * Mp + M) -
        0.00017 * sin(Om) - 0.00005 * sin(Mp - M - 2 * F) + 0.00004 * sin(2 * Mp + 2 * F) -
        0.00004 * sin(Mp + M + 2 * F) + 0.00004 * sin(Mp - 2 * M) + 0.00003 * sin(Mp + M - 2 * F) +
        0.00003 * sin(3 * M) + 0.00002 * sin(2 * Mp - 2 * F) + 0.00002 * sin(Mp - M + 2 * F) -
        0.00002 * sin(3 * Mp + M);
      var W = 0.00306 - 0.00038 * E * cos(M) + 0.00026 * cos(Mp) - 0.00002 * (cos(Mp - M) - cos(Mp + M) - cos(2 * F));
      corr += q === 0.25 ? W : -W;
    }
    corr += 0.000325 * sin(rad * (299.77 + 0.107408 * k - 0.009173 * T * T)) +
      0.000165 * sin(rad * (251.88 + 0.016321 * k)) +
      0.000164 * sin(rad * (251.83 + 26.651886 * k)) +
      0.000126 * sin(rad * (349.42 + 36.412478 * k)) +
      0.000110 * sin(rad * (84.66 + 18.206239 * k)) +
      0.000062 * sin(rad * (141.74 + 53.303771 * k)) +
      0.000060 * sin(rad * (207.14 + 2.453732 * k)) +
      0.000056 * sin(rad * (154.84 + 7.306860 * k)) +
      0.000047 * sin(rad * (34.52 + 27.261239 * k)) +
      0.000042 * sin(rad * (207.19 + 0.121824 * k)) +
      0.000040 * sin(rad * (291.34 + 1.844379 * k)) +
      0.000037 * sin(rad * (161.72 + 24.198154 * k)) +
      0.000035 * sin(rad * (239.56 + 25.513099 * k)) +
      0.000023 * sin(rad * (331.55 + 3.592518 * k));
    var ut = jde + corr - 69.2 / 86400;
    return (ut - 2440587.5) * dayMs;
  }
  function phaseInstant(t, target) {
    var y = new Date(t).getUTCFullYear();
    var start = Date.UTC(y, 0, 1), end = Date.UTC(y + 1, 0, 1);
    var year = y + (t - start) / (end - start);
    var k0 = Math.floor((year - 2000) * 12.3685 - target + 0.5) + target;
    var best = null;
    for (var dk = -1; dk <= 1; dk++) {
      var at = meeusPhaseUtc(k0 + dk, target);
      if (best === null || Math.abs(at - t) < Math.abs(best - t)) best = at;
    }
    return best;
  }
  var PRINCIPAL = [[0, "New"], [0.25, "First quarter"], [0.5, "Full"], [0.75, "Last quarter"]];
  /* Tonight's moon for the ET calendar day of `now`.
     A principal phase (New, First quarter, Full, Last quarter) is named on the ET date that holds its exact instant,
     as moon phase calendars (USNO, timeanddate) do; any other date gets the intermediate name.
     Illumination is for the midnight ET that ends this evening. */
  function moonTonight(now) {
    now = now || new Date();
    var from = etMidnight(now).valueOf(), to = etMidnight(new Date(from + 36 * 36e5)).valueOf(), mid = to;  // DST safe
    var ill = moonIllumination(new Date(mid)), name = null, index;
    for (var i = 0; i < PRINCIPAL.length && !name; i++) {
      var dp = ill.phase - PRINCIPAL[i][0];
      if (dp > 0.5) dp -= 1;
      if (dp < -0.5) dp += 1;
      if (Math.abs(dp) > 0.06) continue;
      var at = phaseInstant(mid, PRINCIPAL[i][0]);
      if (at !== null && at >= from && at < to) { name = PRINCIPAL[i][1]; index = i * 2; }
    }
    if (!name) {
      var p = ill.phase;
      index = p < 0.25 ? 1 : p < 0.5 ? 3 : p < 0.75 ? 5 : 7;
      name = ["", "Waxing crescent", "", "Waxing gibbous", "", "Waning gibbous", "", "Waning crescent"][index];
    }
    return { name: name, index: index, fraction: ill.fraction, phase: ill.phase, at: new Date(mid) };
  }

  /* The instant of 00:00 America/New_York on the ET calendar day of `date`. */
  var ET_PARTS = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  function etParts(ms) {
    var p = {};
    ET_PARTS.formatToParts(new Date(ms)).forEach(function (x) { p[x.type] = x.value; });
    return p;
  }
  /* Ohio's UTC offset (ms, negative) in force at the instant `ms`. */
  function etOffset(ms) {
    var p = etParts(ms);
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute) - Math.floor(ms / 6e4) * 6e4;
  }
  function etMidnight(date) {
    var p = etParts(date.valueOf());   // the Ohio calendar date of `date`
    var wall = Date.UTC(+p.year, +p.month - 1, +p.day);   // 00:00 that date, read as if it were UTC
    /* The offset at `date` can differ from the offset at midnight on a clock change day, so use the offset
       in force at midnight itself: guess with the offset at 00:00 UTC, then correct with the offset at the guess. */
    var guess = wall - etOffset(wall);
    return new Date(wall - etOffset(guess));
  }

  window.NightBiteAstro = { sunset: sunset, sunrise: sunrise, lastLight: lastLight, moonrise: moonrise, moonset: moonset, moonTimes: moonTimes, etMidnight: etMidnight,
    moonIllumination: moonIllumination, moonTonight: moonTonight };
})();
