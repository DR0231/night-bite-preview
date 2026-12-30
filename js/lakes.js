/**
 * The Night Bite: per-lake settings and the active lake.
 * The tiny head boot (js/lakes-boot.js, sync) sets html[data-lake] and hides other lakes' blocks before first paint,
 * and sends a saved pick from the water picker to that lake's home. This file is deferred: the full lake list, gauge
 * helpers and Home-link rewriting. It still does the same boot work if the tiny script is missing, so the two stay
 * in step.
 *
 * Active lake: ?lake=<id> in the URL first, then localStorage "nb-lake" (the last water chosen on this device, the id
 * only), then Hoover for pages that need a lake before one is chosen.
 * Home pages have their own address per lake: <id>/ for every lake, Hoover too (hoover/, alum/, buckeye/ ...). Those
 * index.html files are built from tools/lake-home.html by tools/build-lake-pages.py and carry
 * <meta name="nb-home" content="<id>">. On a lake's own home page that lake always wins and becomes the saved lake, so a
 * shared link like berlin/ opens Berlin and remembers it.
 * The site root (<meta name="nb-root">) is the water picker. With a saved lake (or a ?lake= link) it goes straight to that
 * lake's home page (location.replace, here in <head>, before anything paints); ?pick keeps the picker open instead.
 * "Just browsing" (hoover/?browse) opens Hoover's home page without saving it; see "browsing" below.
 * Other pages keep ?lake= in the address bar for every lake but Hoover, a clean URL for Hoover, and once a lake is
 * chosen their Home links point at that lake's home page.
 *
 * Also the shared gauge fetchers: USGS (usgsLatest, usgsSeries: new Water Data API first, legacy IV as fallback) and the
 * Corps CWMS API (cwmsFor, Alum Creek, Delaware Lake, Deer Creek Lake, Dillon Lake and Burr Oak Lake), plus the Corps outflow water
 * temperature where pool.outflow is set (outflowTemp: Alum Creek, Deer Creek Lake), always labelled outflow, never lake surface. Madison Lake, Knox Lake,
 * Clear Fork Reservoir, Lake Logan, Salt Fork Lake and Dow Lake have no public lake gauge (pool.src null): nothing is fetched and the pool card says so.
 * Pymatuning Lake has a USGS gauge that stopped reporting (pool.src null plus pool.stale): the pool card names the gauge and its last date, never its old reading as current. js/usgs.js, js/pool-trend.js and js/lake-picker.js all use them.
 *
 * Adding a lake: one entry in LAKES plus its id in ORDER. The picker (js/lake-picker.js) reads name, short, aliases
 * (search), region, lat and lng (Near me) and pool (its Live level and Live temp tags) from that entry.
 *
 * Every value below has a source in DATA-SOURCES.md. Hoover's values are exactly the ones the scripts used before
 * this file existed (js/usgs.js, js/pool-trend.js, js/conditions.js, js/alerts.js); those scripts fall back to the
 * same Hoover values if this file is missing.
 */
(function () {
  var LAKES = {
    hoover: {
      id: "hoover",
      name: "Hoover Reservoir",
      short: "Hoover",
      area: "Central Ohio",
      lat: 40.11, lng: -82.88,
      region: "central", owner: "City of Columbus",
      aliases: ["Hoover", "Hoover Dam", "Big Walnut"],
      pool: {
        src: "usgs", srcName: "USGS",
        site: "03228400", param: "62614", temp: "00010",
        fullPool: 894,
        gaugeUrl: "https://waterdata.usgs.gov/monitoring-location/USGS-03228400/"
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/ILN/89,88/forecast/hourly",
        point: "https://api.weather.gov/points/40.11,-82.88",
        grid: "https://api.weather.gov/gridpoints/ILN/89,88",
        station: "KCMH", stationName: "Columbus airport (KCMH)",
        page: "https://forecast.weather.gov/MapClick.php?lat=40.11&lon=-82.88"
      },
      alerts: { zones: "OHC041,OHC049,OHZ046,OHZ055", counties: "the Hoover area" },
      push: null,      // null: js/conditions.js keeps its own Hoover list (north to south lake)
      map: { data: "NightBiteMapData", chart: "assets/hoover-chart.png?v=fe743cba0221" },
      /* nb:hoover-ramps (tools/build-hoover-ramps.py) */ spots: ["Oxbow Road ramp", "Sunbury Road ramp", "Twin Bridges ramp", "Red Bank ramp", "Walnut Street ramp", "Hoover Mudflats Boardwalk"], spotAliases: {"Oxbow (upper ramp)": "Oxbow Road ramp", "Oxbow": "Oxbow Road ramp", "Redbank (middle ramp)": "Red Bank ramp", "Redbank": "Red Bank ramp", "Maxtown": "Red Bank ramp", "Maxtown ramp": "Red Bank ramp", "Walnut Road (lower ramp)": "Walnut Street ramp", "Walnut Road": "Walnut Street ramp", "Walnut Road (public)": "Walnut Street ramp", "Other / not sure": "Other public area", "Other public / not sure": "Other public area"},
      species: ["channel-catfish", "blue-catfish", "flathead-catfish", "largemouth-bass", "smallmouth-bass", "black-crappie", "white-crappie", "bluegill", "white-bass", "hybrid-striped-bass", "saugeye", "walleye", "common-carp", "longnose-gar", "yellow-perch"]   // + yellow perch: ODNR Waterbody Report survey data
    },
    alum: {
      id: "alum",
      name: "Alum Creek Lake",
      short: "Alum Creek",
      area: "Central Ohio",
      lat: 40.24, lng: -82.97,
      region: "central", owner: "US Army Corps of Engineers",
      aliases: ["Alum", "Alum Creek State Park"],
      pool: {
        // no USGS gauge on the lake itself; the Corps of Engineers posts the lake level every 15 minutes
        src: "cwms", srcName: "USACE",
        office: "LRH", ts: "AlumCr-Lake.Elev.Inst.15Minutes.0.OBS",
        temp: null,     // lake surface temperature: none posted
        // USACE outflow water temperature, hourly (CWMS LRH, checked Nov. 9, 2026). Shown labelled "outflow" on the pool
        // card and the glance strip, never as lake surface temperature, and never fed to the bite rating.
        outflow: { office: "LRH", ts: "AlumCr-Outflow.Temp-Water.Inst.1Hour.0.OBS", url: "https://water.usace.army.mil/office/lrh/project/alumcr" },
        fullPool: 888,
        gaugeUrl: "https://water.usace.army.mil/overview/lrh/locations/alumcr",
        snapshot: { line: "886.45 ft · 60°F outflow · ~1.5 ft below full pool", at: "2026-11-09T15:00:00-05:00", when: "2026-11-09 15:00 ET" }
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/ILN/85,94/forecast/hourly",
        point: "https://api.weather.gov/points/40.24,-82.97",
        grid: "https://api.weather.gov/gridpoints/ILN/85,94",
        station: "KDLZ", stationName: "Delaware airport (KDLZ)",
        page: "https://forecast.weather.gov/MapClick.php?lat=40.24&lon=-82.97"
      },
      alerts: { zones: "OHC041,OHZ046", counties: "the Alum Creek area" },
      push: null,      // Alum Creek also runs north to south, so the Hoover wording fits
      map: { data: "NightBiteMapDataAlum", chart: "assets/alum-chart.png?v=c16bd4b47fe9" },
      spots: ["New Galena ramp", "Marina ramp (Hollenback Rd)", "Cheshire ramp", "Howard ramp", "Bank (south, main lake)", "Bank (middle)", "Bank (north, no wake)", "Kayak launch"],
      species: ["saugeye", "walleye", "muskellunge", "largemouth-bass", "smallmouth-bass", "white-crappie", "black-crappie", "white-bass", "bluegill", "channel-catfish", "yellow-perch", "blue-catfish"]   // perch: ODNR Waterbody Report; blue cats: ODNR stocking 2023 to 2025
    },
    buckeye: {
      id: "buckeye",
      name: "Buckeye Lake",
      short: "Buckeye Lake",
      area: "Central Ohio",
      lat: 39.93, lng: -82.49,
      region: "central", owner: "ODNR",
      aliases: ["Buckeye Lake State Park"],
      pool: {
        src: "usgs", srcName: "USGS",
        site: "395540082291600", param: "62614",
        temp: null,     // the USGS lake gauge measures level only
        fullPool: 891.75,
        gaugeUrl: "https://waterdata.usgs.gov/monitoring-location/USGS-395540082291600/",
        snapshot: { line: "891.45 ft · no temp · ~0.3 ft below full pool", at: "2026-10-24T02:30:00-04:00", when: "2026-10-24 02:30 ET" }
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/ILN/103,81/forecast/hourly",
        point: "https://api.weather.gov/points/39.93,-82.49",
        grid: "https://api.weather.gov/gridpoints/ILN/103,81",
        station: "KVTA", stationName: "Newark airport (KVTA)",
        page: "https://forecast.weather.gov/MapClick.php?lat=39.93&lon=-82.49"
      },
      alerts: { zones: "OHC089,OHC045,OHC127,OHZ056,OHZ065,OHZ066", counties: "the Buckeye Lake area" },
      // Buckeye Lake runs west southwest to east northeast: north and south winds name a shore, east and west winds name an end
      push: ["into the south shore", "toward the southwest end", "toward the west end", "into the northwest shore",
        "into the north shore", "toward the northeast end", "toward the east end", "into the southeast shore"],
      map: { data: "NightBiteMapDataBuckeye", chart: "assets/buckeye-chart.png?v=bfe2966578a3" },
      spots: ["North Shore ramp", "Liebs Island ramp", "Fairfield Beach ramp", "Mud Island pier", "Bank (north shore)", "Bank (south shore)", "Canal / Millersport"],
      species: ["saugeye", "largemouth-bass", "white-crappie", "black-crappie", "bluegill", "yellow-perch", "channel-catfish", "bullhead", "hybrid-striped-bass", "white-bass"]   // hybrids and white bass: ODNR Waterbody Report; hybrids also ODNR stocking
    },
    oshaughnessy: {
      id: "oshaughnessy",
      name: "O'Shaughnessy Reservoir",
      short: "O'Shaughnessy",
      area: "Central Ohio",
      lat: 40.20, lng: -83.14,
      region: "central", owner: "City of Columbus",
      aliases: ["OShaughnessy", "O Shaughnessy", "Shaughnessy", "Scioto"],
      pool: {
        src: "usgs", srcName: "USGS",
        site: "03220500", param: "62614",   // Scioto River at O'Shaughnessy Dam near Dublin: reservoir elevation
        temp: null,     // level only; City of Columbus: "Reservoir temperatures are not monitored"
        fullPool: 848.5,  // City of Columbus: O'Shaughnessy Dam crest 848.50 ft (ODNR map depths use 847.9 ft)
        gaugeUrl: "https://waterdata.usgs.gov/monitoring-location/USGS-03220500/",
        snapshot: { line: "848.44 ft · no temp · ~0.1 ft below full pool", at: "2026-10-29T12:00:00-04:00", when: "2026-10-29 12:00 ET" }
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/ILN/79,92/forecast/hourly",
        point: "https://api.weather.gov/points/40.2,-83.14",
        grid: "https://api.weather.gov/gridpoints/ILN/79,92",
        station: "KDLZ", stationName: "Delaware airport (KDLZ)",
        page: "https://forecast.weather.gov/MapClick.php?lat=40.20&lon=-83.14"
      },
      alerts: { zones: "OHC041,OHZ046", counties: "the O'Shaughnessy area" },
      push: null,      // runs north to south like Hoover
      map: { data: "NightBiteMapDataOshaughnessy", chart: "assets/oshaughnessy-chart.png?v=3b40fae44c40" },
      spots: ["Home Road ramp", "Twin Lakes launch", "Bellepoint ramp", "Bank (south, near the dam)", "Bank (middle)", "Bank (north)", "Kayak launch"],
      species: ["hybrid-striped-bass", "saugeye", "blue-catfish", "black-crappie", "white-crappie", "bluegill", "channel-catfish", "largemouth-bass", "smallmouth-bass", "white-bass"]   // ODNR Waterbody Report surveys; hybrids, saugeye and blue cats also ODNR stocking
    },
    griggs: {
      id: "griggs",
      name: "Griggs Reservoir",
      short: "Griggs",
      area: "Central Ohio",
      lat: 40.03, lng: -83.095,
      region: "central", owner: "City of Columbus",
      aliases: ["Griggs", "Scioto"],
      pool: {
        src: "usgs", srcName: "USGS",
        site: "03221500", param: "62614", temp: "00010",   // Scioto River at Griggs Dam: reservoir elevation and water temp
        fullPool: 756.18,  // City of Columbus: Griggs Dam crest 756.18 ft (ODNR map depths use 757 ft)
        gaugeUrl: "https://waterdata.usgs.gov/monitoring-location/USGS-03221500/",
        snapshot: { line: "755.64 ft · 59°F · ~0.5 ft below full pool", at: "2026-10-29T12:45:00-04:00", when: "2026-10-29 12:45 ET" }
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/ILN/81,84/forecast/hourly",
        point: "https://api.weather.gov/points/40.03,-83.095",
        grid: "https://api.weather.gov/gridpoints/ILN/81,84",
        station: "KOSU", stationName: "Ohio State airport (KOSU)",
        page: "https://forecast.weather.gov/MapClick.php?lat=40.03&lon=-83.095"
      },
      alerts: { zones: "OHC049,OHZ055", counties: "the Griggs area" },
      push: null,      // runs north to south like Hoover
      map: { data: "NightBiteMapDataGriggs", chart: "assets/griggs-chart.png?v=8a264a3b7c7d" },
      spots: ["Griggs boat launch (Fishinger Rd)", "Griggs marina docks", "Bank (east side park)", "Bank (west side, south of Fishinger Rd)", "Bank (north)", "Kayak launch"],
      species: ["hybrid-striped-bass", "saugeye", "black-crappie", "white-crappie", "bluegill", "channel-catfish", "largemouth-bass", "smallmouth-bass", "white-bass"]   // ODNR Waterbody Report surveys; hybrids also ODNR stocking and the 2026 central Ohio forecast
    },
    indian: {
      id: "indian",
      name: "Indian Lake",
      short: "Indian Lake",
      area: "West central Ohio",
      lat: 40.49, lng: -83.89,
      region: "central", owner: "ODNR",
      aliases: ["Indian", "Indian Lake State Park", "Russells Point"],
      pool: {
        src: "usgs", srcName: "USGS",
        site: "03260500", param: "62614", temp: "00010",   // Indian Lake at Russells Point: lake elevation and water temp
        fullPool: 996.3,
        gaugeUrl: "https://waterdata.usgs.gov/monitoring-location/USGS-03260500/",
        snapshot: { line: "996.02 ft · 61°F · ~0.3 ft below full pool", at: "2026-10-29T13:00:00-04:00", when: "2026-10-29 13:00 ET" }
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/ILN/52,103/forecast/hourly",
        point: "https://api.weather.gov/points/40.49,-83.89",
        grid: "https://api.weather.gov/gridpoints/ILN/52,103",
        station: "KEDJ", stationName: "Bellefontaine airport (KEDJ)",
        page: "https://forecast.weather.gov/MapClick.php?lat=40.49&lon=-83.89"
      },
      alerts: { zones: "OHC091,OHZ044", counties: "the Indian Lake area" },
      // Indian Lake is a wide, round lake: every wind direction names the shore it blows into
      push: ["into the south shore", "into the southwest shore", "into the west shore", "into the northwest shore",
        "into the north shore", "into the northeast shore", "into the east shore", "into the southeast shore"],
      map: { data: "NightBiteMapDataIndian", chart: "assets/indian-chart.png?v=84b8f17a1d85" },
      spots: ["Moundwood ramp", "Lakeview Harbor ramp", "Blackhawk ramp", "Chippewa ramp", "Cranetown Island ramp", "Old Field Beach jetties", "Bank (other)", "Kayak launch"],
      species: ["saugeye", "black-crappie", "white-crappie", "largemouth-bass", "bluegill", "channel-catfish", "flathead-catfish", "white-bass", "walleye", "yellow-perch", "smallmouth-bass"]   // + smallmouth: ODNR Waterbody Report survey data
    },
    delaware: {
      id: "delaware",
      name: "Delaware Lake",
      short: "Delaware Lake",
      area: "Central Ohio",
      lat: 40.385, lng: -83.055,
      region: "central", owner: "US Army Corps of Engineers",
      aliases: ["Delaware", "Delaware State Park"],
      pool: {
        // no USGS lake gauge; the Corps of Engineers posts the lake level every 15 minutes (same as Alum Creek)
        src: "cwms", srcName: "USACE",
        office: "LRH", ts: "Delaware-Lake.Elev.Inst.15Minutes.0.OBS",
        temp: null,     // no public lake temperature gauge
        fullPool: 915,
        gaugeUrl: "https://water.usace.army.mil/overview/lrh/locations/delaware",
        snapshot: { line: "915.18 ft · no temp · ~0.2 ft above full pool", at: "2026-10-29T13:15:00-04:00", when: "2026-10-29 13:15 ET" }
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/ILN/81,100/forecast/hourly",
        point: "https://api.weather.gov/points/40.385,-83.055",
        grid: "https://api.weather.gov/gridpoints/ILN/81,100",
        station: "KDLZ", stationName: "Delaware airport (KDLZ)",
        page: "https://forecast.weather.gov/MapClick.php?lat=40.385&lon=-83.055"
      },
      alerts: { zones: "OHC041,OHZ046", counties: "the Delaware Lake area" },
      push: null,      // runs north to south like Hoover
      map: { data: "NightBiteMapDataDelaware", chart: "assets/delaware-chart.png?v=c998d5020831" },
      spots: ["Main marina ramp", "Southwest launch", "Sherwood Road ramp (east)", "Bank (dam area)", "Bank (other)", "Kayak launch"],
      species: ["black-crappie", "white-crappie", "largemouth-bass", "smallmouth-bass", "channel-catfish", "bluegill", "white-bass"]
    },
    deercreek: {
      id: "deercreek",
      name: "Deer Creek Lake",
      short: "Deer Creek Lake",
      area: "Central Ohio",
      lat: 39.62, lng: -83.24,
      region: "central", owner: "US Army Corps of Engineers",
      aliases: ["Deer Creek", "Deer Creek State Park", "Deer Creek Reservoir", "Mt. Sterling"],
      pool: {
        // no USGS lake gauge; the Corps of Engineers posts the lake level every 15 minutes (same as Alum Creek).
        // ODNR draws it down about 14 ft to winter pool Oct. 1 to Nov. 30, so fall readings sit well below full pool.
        src: "cwms", srcName: "USACE",
        office: "LRH", ts: "DeerCr-Lake.Elev.Inst.15Minutes.0.OBS",
        temp: null,     // lake surface temperature: none posted
        // USACE outflow water temperature, hourly (CWMS LRH, checked Nov. 9, 2026): labelled "outflow", never lake surface, not in the bite rating
        outflow: { office: "LRH", ts: "DeerCr-Outflow.Temp-Water.Inst.1Hour.0.OBS", url: "https://water.usace.army.mil/office/lrh/project/deercr" },
        fullPool: 810.5,   // ODNR fishing map pool
        gaugeUrl: "https://water.usace.army.mil/overview/lrh/locations/deercr",
        snapshot: { line: "802.19 ft · 53°F outflow · ~8.3 ft below full pool", at: "2026-11-09T15:00:00-05:00", when: "2026-11-09 15:00 ET" }
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/ILN/78,65/forecast/hourly",
        point: "https://api.weather.gov/points/39.62,-83.24",
        grid: "https://api.weather.gov/gridpoints/ILN/78,65",
        station: "KI23", stationName: "Washington Court House airport (KI23)",
        page: "https://forecast.weather.gov/MapClick.php?lat=39.62&lon=-83.24"
      },
      alerts: { zones: "OHC129,OHC047,OHZ064,OHZ063", counties: "the Deer Creek Lake area" },
      // Deer Creek Lake is broad, with no long axis: every wind direction names the shore it blows into, like Indian Lake
      push: ["into the south shore", "into the southwest shore", "into the west shore", "into the northwest shore",
        "into the north shore", "into the northeast shore", "into the east shore", "into the southeast shore"],
      map: { data: "NightBiteMapDataDeercreek", chart: "assets/deercreek-chart.png?v=092a1b944384" },
      spots: ["Marina ramp (west)", "Ramp by the dam", "Below the dam", "Bank (other)", "Kayak launch"],
      species: ["saugeye", "black-crappie", "white-crappie", "largemouth-bass", "smallmouth-bass", "channel-catfish", "bluegill", "white-bass"]
    },
    madison: {
      id: "madison",
      name: "Madison Lake",
      short: "Madison Lake",
      area: "Central Ohio",
      lat: 39.875, lng: -83.376,
      region: "central", owner: "ODNR Ohio State Parks",
      aliases: ["Madison", "Madison Lake State Park", "London"],
      pool: {
        // no public lake level or temperature gauge (USGS or Corps): the pool card says so, nothing is fetched
        src: null, srcName: null,
        temp: null,
        fullPool: 965,     // ODNR fishing map summer pool
        gaugeUrl: null
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/ILN/72,76/forecast/hourly",
        point: "https://api.weather.gov/points/39.875,-83.376",
        grid: "https://api.weather.gov/gridpoints/ILN/72,76",
        station: "KUYF", stationName: "London airport (KUYF)",
        page: "https://forecast.weather.gov/MapClick.php?lat=39.875&lon=-83.376"
      },
      alerts: { zones: "OHC097,OHZ054", counties: "the Madison Lake area" },
      push: null,      // Madison Lake runs north to south like Hoover, so the default wording fits
      map: { data: "NightBiteMapDataMadison", chart: "assets/madison-chart.png?v=d3766badfbd1" },
      spots: ["Launch ramp", "Bank by the ramp", "Bank (other)", "Kayak launch"],
      species: ["largemouth-bass", "black-crappie", "white-crappie", "bluegill", "channel-catfish", "bullhead"]
    },
    knox: {
      id: "knox",
      name: "Knox Lake",
      short: "Knox Lake",
      area: "Central Ohio",
      lat: 40.507, lng: -82.506,
      region: "central", owner: "ODNR Division of Wildlife",
      aliases: ["Knox", "Knox Lake Fishing Area", "Fredericktown", "Kokosing"],
      pool: {
        // no public lake level or temperature gauge (the USGS Kokosing River gauge is on the river, not the lake)
        src: null, srcName: null,
        temp: null,
        fullPool: 1100,    // ODNR fishing map summer pool
        gaugeUrl: null
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/CLE/60,17/forecast/hourly",
        point: "https://api.weather.gov/points/40.507,-82.506",
        grid: "https://api.weather.gov/gridpoints/CLE/60,17",
        station: "KMFD", stationName: "Mansfield airport (KMFD)",
        page: "https://forecast.weather.gov/MapClick.php?lat=40.507&lon=-82.506"
      },
      alerts: { zones: "OHC083,OHZ047", counties: "the Knox Lake area" },
      // Knox Lake runs southwest to northeast: winds across it name a shore, winds along it name an end
      push: ["into the south shore", "toward the southwest end", "into the west shore", "into the northwest shore",
        "into the north shore", "toward the northeast end", "into the east shore", "into the southeast shore"],
      map: { data: "NightBiteMapDataKnox", chart: "assets/knox-chart.png?v=025d6bb15f45" },
      spots: ["Marina ramp (lower lake)", "Upper lake ramp", "Carry-in access", "Bank (other)", "Kayak launch"],
      species: ["largemouth-bass", "flathead-catfish", "black-crappie", "white-crappie", "bluegill", "channel-catfish", "yellow-perch"]
    },
    clearfork: {
      id: "clearfork",
      name: "Clear Fork Reservoir",
      short: "Clear Fork",
      area: "Central Ohio",
      lat: 40.71, lng: -82.63,
      region: "central", owner: "City of Mansfield",
      aliases: ["Clear Fork", "Clearfork", "Clear Fork Lake", "Mansfield", "Lexington"],
      pool: {
        // no public lake level or temperature gauge: the pool card says so, nothing is fetched
        src: null, srcName: null,
        temp: null,
        fullPool: 1202,    // ODNR fishing map summer pool (the City lists the spillway at 1202 ft)
        gaugeUrl: null
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/CLE/55,26/forecast/hourly",
        point: "https://api.weather.gov/points/40.71,-82.63",
        grid: "https://api.weather.gov/gridpoints/CLE/55,26",
        station: "KMFD", stationName: "Mansfield airport (KMFD)",
        page: "https://forecast.weather.gov/MapClick.php?lat=40.71&lon=-82.63"
      },
      alerts: { zones: "OHC139,OHC117,OHZ029,OHZ037", counties: "the Clear Fork Reservoir area" },
      // Clear Fork Reservoir runs northwest to southeast: winds across it name a shore, winds along it name an end
      push: ["into the south shore", "into the southwest shore", "into the west shore", "toward the northwest end",
        "into the north shore", "into the northeast shore", "into the east shore", "toward the southeast end"],
      map: { data: "NightBiteMapDataClearfork", chart: "assets/clearfork-chart.png?v=71d6124a936a" },
      spots: ["Ramp and marina (south side)", "Picnic area pier", "Bank (south shore)", "Bank (other)", "Kayak launch"],
      species: ["muskellunge", "largemouth-bass", "black-crappie", "white-crappie", "channel-catfish"]
    },
    seneca: {
      id: "seneca",
      name: "Seneca Lake",
      short: "Seneca Lake",
      area: "East central Ohio",
      lat: 39.91, lng: -81.4,
      region: "southeast", owner: "Muskingum Watershed Conservancy District",
      aliases: ["Seneca", "Seneca Lake Park", "Senecaville", "Senecaville Lake", "MWCD"],
      pool: {
        src: "usgs", srcName: "USGS",
        site: "03141000", param: "62614", temp: null,   // Seneca Lake near Senecaville: lake elevation only, no water temp
        fullPool: 832,     // ODNR fishing map summer pool
        gaugeUrl: "https://waterdata.usgs.gov/monitoring-location/USGS-03141000/",
        snapshot: { line: "832.74 ft · no temp · ~0.7 ft above full pool", at: "2026-10-31T11:15:00-04:00", when: "2026-10-31 11:15 ET" }
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/PBZ/32,37/forecast/hourly",
        point: "https://api.weather.gov/points/39.91,-81.4",
        grid: "https://api.weather.gov/gridpoints/PBZ/32,37",
        station: "KZZV", stationName: "Zanesville airport (KZZV)",
        page: "https://forecast.weather.gov/MapClick.php?lat=39.91&lon=-81.4"
      },
      alerts: { zones: "OHC121,OHC059,OHZ068,OHZ058", counties: "the Seneca Lake area" },
      // Seneca Lake runs northwest to southeast: winds across it name a shore, winds along it name an end
      push: ["into the south shore", "into the southwest shore", "into the west shore", "toward the northwest end",
        "into the north shore", "into the northeast shore", "into the east shore", "toward the southeast end"],
      map: { data: "NightBiteMapDataSeneca", chart: "assets/seneca-chart.png?v=30b242bf47e0" },
      spots: ["Seneca Lake Marina ramp", "Lake Park ramps", "Bank (other)", "Kayak launch"],
      species: ["saugeye", "blue-catfish", "white-bass", "largemouth-bass", "smallmouth-bass", "white-crappie", "black-crappie", "bluegill", "yellow-perch"]
    },
    dillon: {
      id: "dillon",
      name: "Dillon Lake",
      short: "Dillon Lake",
      area: "East central Ohio",
      lat: 40.02, lng: -82.12,
      region: "southeast", owner: "US Army Corps of Engineers",
      aliases: ["Dillon", "Dillon State Park", "Dillon Reservoir", "Nashport", "Zanesville"],
      pool: {
        // no USGS lake gauge; the Corps of Engineers posts the lake level every 15 minutes
        src: "cwms", srcName: "USACE",
        office: "LRH", ts: "Dillon-Lake.Elev.Inst.15Minutes.0.OBS",
        temp: null,     // no public lake temperature gauge
        fullPool: 737,     // ODNR fishing map summer pool
        gaugeUrl: "https://water.usace.army.mil/overview/lrh/locations/dillon",
        snapshot: { line: "737.38 ft · no temp · ~0.4 ft above full pool", at: "2026-10-31T11:15:00-04:00", when: "2026-10-31 11:15 ET" }
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/PBZ/6,40/forecast/hourly",
        point: "https://api.weather.gov/points/40.02,-82.12",
        grid: "https://api.weather.gov/gridpoints/PBZ/6,40",
        station: "KZZV", stationName: "Zanesville airport (KZZV)",
        page: "https://forecast.weather.gov/MapClick.php?lat=40.02&lon=-82.12"
      },
      alerts: { zones: "OHC119,OHZ057", counties: "the Dillon Lake area" },
      // Dillon Lake runs northwest to southeast: winds across it name a shore, winds along it name an end
      push: ["into the south shore", "into the southwest shore", "into the west shore", "toward the northwest end",
        "into the north shore", "into the northeast shore", "into the east shore", "toward the southeast end"],
      map: { data: "NightBiteMapDataDillon", chart: "assets/dillon-chart.png?v=5acb4d046c23" },
      spots: ["Marina ramp (east arm)", "Big Run ramp", "Bank (other)", "Kayak launch"],
      species: ["saugeye", "hybrid-striped-bass", "blue-catfish", "channel-catfish", "largemouth-bass", "smallmouth-bass", "white-crappie", "black-crappie", "bluegill"]
    },
    logan: {
      id: "logan",
      name: "Lake Logan",
      short: "Lake Logan",
      area: "Southeast Ohio",
      lat: 39.538, lng: -82.466,
      region: "southeast", owner: "ODNR Ohio State Parks",
      aliases: ["Logan", "Lake Logan State Park", "Hocking Lake", "Hocking Hills"],
      pool: {
        // no public lake level or temperature gauge: the pool card says so, nothing is fetched
        src: null, srcName: null,
        temp: null,
        fullPool: 759,     // ODNR fishing map summer pool
        gaugeUrl: null
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/ILN/105,64/forecast/hourly",
        point: "https://api.weather.gov/points/39.538,-82.466",
        grid: "https://api.weather.gov/gridpoints/ILN/105,64",
        station: "KLHQ", stationName: "Lancaster airport (KLHQ)",
        page: "https://forecast.weather.gov/MapClick.php?lat=39.538&lon=-82.466"
      },
      alerts: { zones: "OHC073,OHZ074", counties: "the Lake Logan area" },
      // Lake Logan runs northwest to southeast: winds across it name a shore, winds along it name an end
      push: ["into the south shore", "into the southwest shore", "into the west shore", "toward the northwest end",
        "into the north shore", "into the northeast shore", "into the east shore", "toward the southeast end"],
      map: { data: "NightBiteMapDataLogan", chart: "assets/logan-chart.png?v=f2e49674592a" },
      spots: ["Main ramp (southeast side)", "Beach ramp (north shore)", "Below the dam", "Bank (other)", "Kayak launch"],
      species: ["saugeye", "channel-catfish", "largemouth-bass", "muskellunge", "bluegill", "black-crappie", "white-crappie"]
    },
    saltfork: {
      id: "saltfork",
      name: "Salt Fork Lake",
      short: "Salt Fork Lake",
      area: "East central Ohio",
      lat: 40.11, lng: -81.54,
      region: "southeast", owner: "ODNR Ohio State Parks",
      aliases: ["Salt Fork", "Salt Fork State Park", "Saltfork", "Cambridge", "Kimbolton"],
      pool: {
        // no public lake level or temperature gauge: the pool card says so, nothing is fetched
        src: null, srcName: null,
        temp: null,
        fullPool: 800,     // ODNR fishing map summer pool
        gaugeUrl: null
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/PBZ/26,46/forecast/hourly",
        point: "https://api.weather.gov/points/40.11,-81.54",
        grid: "https://api.weather.gov/gridpoints/PBZ/26,46",
        station: "KZZV", stationName: "Zanesville airport (KZZV)",
        page: "https://forecast.weather.gov/MapClick.php?lat=40.11&lon=-81.54"
      },
      alerts: { zones: "OHC059,OHZ058", counties: "the Salt Fork Lake area" },
      // Salt Fork Lake is broad, with no long axis: every wind direction names the shore it blows into, like Indian Lake
      push: ["into the south shore", "into the southwest shore", "into the west shore", "into the northwest shore",
        "into the north shore", "into the northeast shore", "into the east shore", "into the southeast shore"],
      map: { data: "NightBiteMapDataSaltfork", chart: "assets/saltfork-chart.png?v=00c70968ea52" },
      spots: ["Sugartree Marina ramp", "Morning Glory ramp", "Bank (other)", "Kayak launch"],
      species: ["muskellunge", "saugeye", "walleye", "largemouth-bass", "smallmouth-bass", "white-bass", "white-crappie", "black-crappie", "bluegill", "yellow-perch"]
    },
    burroak: {
      id: "burroak",
      name: "Burr Oak Lake",
      short: "Burr Oak Lake",
      area: "Southeast Ohio",
      lat: 39.535, lng: -82.04,
      region: "southeast", owner: "ODNR Ohio State Parks",
      aliases: ["Burr Oak", "Burr Oak State Park", "Burr Oak Reservoir", "Tom Jenkins Dam", "Glouster"],
      pool: {
        // no USGS lake gauge; the Corps of Engineers posts the level behind Tom Jenkins Dam every 15 minutes
        src: "cwms", srcName: "USACE",
        office: "LRH", ts: "TomJenkins-Lake.Elev.Inst.15Minutes.0.OBS",
        temp: null,     // no public lake temperature gauge
        fullPool: 721,     // ODNR fishing map summer pool
        gaugeUrl: "https://water.usace.army.mil/overview/lrh/locations/tomjenkins",
        snapshot: { line: "721.73 ft · no temp · ~0.7 ft above full pool", at: "2026-10-31T11:30:00-04:00", when: "2026-10-31 11:30 ET" }
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/RLX/43,119/forecast/hourly",
        point: "https://api.weather.gov/points/39.535,-82.04",
        grid: "https://api.weather.gov/gridpoints/RLX/43,119",
        station: "KUNI", stationName: "Ohio University airport, Albany (KUNI)",
        page: "https://forecast.weather.gov/MapClick.php?lat=39.535&lon=-82.04"
      },
      alerts: { zones: "OHC115,OHC009,OHZ067,OHZ075", counties: "the Burr Oak Lake area" },
      // Burr Oak Lake runs southwest to northeast: winds across it name a shore, winds along it name an end
      push: ["into the south shore", "toward the southwest end", "into the west shore", "into the northwest shore",
        "into the north shore", "toward the northeast end", "into the east shore", "into the southeast shore"],
      map: { data: "NightBiteMapDataBurroak", chart: "assets/burroak-chart.png?v=dfd696e071e0" },
      spots: ["Dock 1 ramp", "Lodge ramp", "Dock 4 ramp", "Dock 3 ramp", "Bank (other)", "Kayak launch"],
      species: ["largemouth-bass", "white-crappie", "black-crappie", "channel-catfish", "blue-catfish", "flathead-catfish", "bluegill"]
    },
    dow: {
      id: "dow",
      name: "Dow Lake",
      short: "Dow Lake",
      area: "Southeast Ohio",
      lat: 39.345, lng: -82.03,
      region: "southeast", owner: "ODNR Ohio State Parks",
      aliases: ["Dow", "Strouds Run", "Strouds Run State Park", "Athens"],
      pool: {
        // no public lake level or temperature gauge: the pool card says so, nothing is fetched
        src: null, srcName: null,
        temp: null,
        fullPool: 660,     // ODNR fishing map summer pool
        gaugeUrl: null
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/RLX/44,111/forecast/hourly",
        point: "https://api.weather.gov/points/39.345,-82.03",
        grid: "https://api.weather.gov/gridpoints/RLX/44,111",
        station: "KUNI", stationName: "Ohio University airport, Albany (KUNI)",
        page: "https://forecast.weather.gov/MapClick.php?lat=39.345&lon=-82.03"
      },
      alerts: { zones: "OHC009,OHZ075", counties: "the Dow Lake area" },
      // Dow Lake runs northwest to southeast: winds across it name a shore, winds along it name an end
      push: ["into the south shore", "into the southwest shore", "into the west shore", "toward the northwest end",
        "into the north shore", "into the northeast shore", "into the east shore", "toward the southeast end"],
      map: { data: "NightBiteMapDataDow", chart: "assets/dow-chart.png?v=9dea67521582" },
      spots: ["Boat ramp (northeast edge)", "Bank by the dam", "Bank (other)", "Kayak launch"],
      species: ["saugeye", "largemouth-bass", "white-crappie", "channel-catfish"]
    },
    mosquito: {
      id: "mosquito",
      name: "Mosquito Creek Lake",
      short: "Mosquito Creek Lake",
      area: "Northeast Ohio",
      lat: 41.33, lng: -80.76,
      region: "northeast", owner: "US Army Corps of Engineers",
      aliases: ["Mosquito", "Mosquito Lake", "Mosquito Lake State Park", "Cortland", "Mosquito Creek Reservoir"],
      pool: {
        src: "usgs", srcName: "USGS",
        site: "03095000", param: "62615", temp: null,   // USGS 03095000 Mosquito Creek Lake near Cortland: lake elevation (62615, NAVD88), no water temp
        fullPool: 901,     // ODNR fishing map summer pool
        gaugeUrl: "https://waterdata.usgs.gov/monitoring-location/USGS-03095000/",
        snapshot: { line: "898.77 ft · no temp · ~2.2 ft below full pool", at: "2026-11-03T10:45:00-05:00", when: "2026-11-03 10:45 ET" }
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/CLE/116,61/forecast/hourly",
        point: "https://api.weather.gov/points/41.33,-80.76",
        grid: "https://api.weather.gov/gridpoints/CLE/116,61",
        station: "KYNG",
        stationName: "Youngstown, Youngstown-Warren Regional Airport (KYNG)",
        page: "https://forecast.weather.gov/MapClick.php?lat=41.33&lon=-80.76"
      },
      alerts: { zones: "OHC155,OHZ023", counties: "the Mosquito Creek Lake area" },
      push: null,      // Mosquito Creek Lake runs north to south like Hoover, so the default wording fits
      map: { data: "NightBiteMapDataMosquito", chart: "assets/mosquito-chart.png?v=fbcd2e567bbb" },
      spots: ["SR 305 main ramp", "Causeway ramp (SR 88)", "Marina ramp", "Bank (other)", "Kayak launch"],
      species: ["walleye", "black-crappie", "white-crappie", "yellow-perch", "largemouth-bass", "channel-catfish", "bluegill", "northern-pike"]
    },
    berlin: {
      id: "berlin",
      name: "Berlin Lake",
      short: "Berlin Lake",
      area: "Northeast Ohio",
      lat: 41.02, lng: -81.02,
      region: "northeast", owner: "US Army Corps of Engineers",
      aliases: ["Berlin", "Berlin Reservoir", "Berlin Center", "Deerfield", "Mill Creek"],
      pool: {
        src: "usgs", srcName: "USGS",
        site: "03090000", param: "62615", temp: null,   // USGS 03090000 Berlin Lake near Berlin Center: lake elevation (62615, NAVD88), no water temp
        fullPool: 1024,     // Corps summer pool (top of conservation 1,024.01 ft); the ODNR map's 832 ft label is on another datum
        gaugeUrl: "https://waterdata.usgs.gov/monitoring-location/USGS-03090000/",
        snapshot: { line: "1016.08 ft · no temp · ~7.9 ft below full pool", at: "2026-11-03T11:00:00-05:00", when: "2026-11-03 11:00 ET" }
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/CLE/109,46/forecast/hourly",
        point: "https://api.weather.gov/points/41.02,-81.02",
        grid: "https://api.weather.gov/gridpoints/CLE/109,46",
        station: "KYNG",
        stationName: "Youngstown, Youngstown-Warren Regional Airport (KYNG)",
        page: "https://forecast.weather.gov/MapClick.php?lat=41.02&lon=-81.02"
      },
      alerts: { zones: "OHC133,OHC099,OHC151,OHZ022,OHZ033,OHZ032", counties: "the Berlin Lake area" },
      // Berlin Lake runs southwest to northeast: winds across it name a shore, winds along it name an end
      push: ["into the south shore", "toward the southwest end", "into the west shore", "into the northwest shore",
        "into the north shore", "toward the northeast end", "into the east shore", "into the southeast shore"],
      map: { data: "NightBiteMapDataBerlin", chart: "assets/berlin-chart.png?v=b830fa015fb7" },
      spots: ["Bonner Road ramp", "Mill Creek ramp", "German Church Road ramp", "Bank (other)", "Kayak launch"],
      species: ["walleye", "white-bass", "smallmouth-bass", "largemouth-bass", "black-crappie", "white-crappie", "channel-catfish"]
    },
    westbranch: {
      id: "westbranch",
      name: "West Branch Reservoir",
      short: "West Branch",
      area: "Northeast Ohio",
      lat: 41.14, lng: -81.11,
      region: "northeast", owner: "US Army Corps of Engineers",
      aliases: ["West Branch", "West Branch State Park", "Kirwan", "Michael J. Kirwan Reservoir", "Kirwan Reservoir", "Ravenna"],
      pool: {
        src: "usgs", srcName: "USGS",
        site: "03092450", param: "62615", temp: null,   // USGS 03092450 West Branch Mahoning River at Kirwan Reservoir: lake elevation (62615, NAVD88), no water temp
        fullPool: 985.5,     // ODNR fishing map summer pool (Corps dock map: 985.06 summer, 980.56 winter)
        gaugeUrl: "https://waterdata.usgs.gov/monitoring-location/USGS-03092450/",
        snapshot: { line: "980.44 ft · no temp · ~5.1 ft below full pool", at: "2026-11-03T11:15:00-05:00", when: "2026-11-03 11:15 ET" }
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/CLE/105,51/forecast/hourly",
        point: "https://api.weather.gov/points/41.14,-81.11",
        grid: "https://api.weather.gov/gridpoints/CLE/105,51",
        station: "KAKR",
        stationName: "Akron Fulton airport (KAKR)",
        page: "https://forecast.weather.gov/MapClick.php?lat=41.14&lon=-81.11"
      },
      alerts: { zones: "OHC133,OHZ022", counties: "the West Branch area" },
      // West Branch Reservoir runs roughly east to west: winds across it name a shore, winds along it name an end
      push: ["into the south shore", "toward the southwest end", "toward the west end", "into the northwest shore",
        "into the north shore", "toward the northeast end", "toward the east end", "into the southeast shore"],
      map: { data: "NightBiteMapDataWestbranch", chart: "assets/westbranch-chart.png?v=882121f583eb" },
      spots: ["East ramp", "West ramp", "Knapp Road ramp", "Marina fishing pier", "Bank (other)", "Kayak launch"],
      species: ["muskellunge", "walleye", "blue-catfish", "channel-catfish", "largemouth-bass", "smallmouth-bass", "white-bass", "black-crappie", "white-crappie", "yellow-perch", "bluegill", "bullhead", "northern-pike"]
    },
    pymatuning: {
      id: "pymatuning",
      name: "Pymatuning Lake",
      short: "Pymatuning",
      area: "Northeast Ohio",
      lat: 41.58, lng: -80.525,
      region: "northeast", owner: "Pennsylvania (managed with ODNR)",
      aliases: ["Pymatuning", "Pymatuning Reservoir", "Pymatuning State Park", "Andover", "Jamestown"],
      pool: {
        src: null, srcName: null, temp: null,   // USGS 03100500 at Pymatuning Dam has posted nothing since June 4, 2026: no live level
        fullPool: 1008,    // ODNR fishing map summer pool
        gaugeUrl: null,
        stale: { site: "03100500", last: "1008.12 ft", lastWhen: "June 4, 2026", url: "https://waterdata.usgs.gov/monitoring-location/USGS-03100500/" }
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/CLE/123,73/forecast/hourly",
        point: "https://api.weather.gov/points/41.58,-80.525",
        grid: "https://api.weather.gov/gridpoints/CLE/123,73",
        station: "KHZY",
        stationName: "Ashtabula airport (KHZY)",
        page: "https://forecast.weather.gov/MapClick.php?lat=41.58&lon=-80.525"
      },
      alerts: { zones: "OHC007,OHZ014", counties: "the Pymatuning area" },
      push: null,      // Pymatuning Lake runs north to south like Hoover, so the default wording fits
      map: { data: "NightBiteMapDataPymatuning", chart: "assets/pymatuning-chart.png?v=cc48ee19f208" },
      spots: ["Padanaram ramp", "Birches Landing ramp", "Campground ramp", "Bank (other)", "Kayak launch"],
      species: ["walleye", "muskellunge", "yellow-perch", "black-crappie", "white-crappie", "white-bass", "largemouth-bass", "smallmouth-bass", "channel-catfish", "bluegill"]
    },
    milton: {
      id: "milton",
      name: "Lake Milton",
      short: "Lake Milton",
      area: "Northeast Ohio",
      lat: 41.1, lng: -80.98,
      region: "northeast", owner: "ODNR Ohio State Parks",
      aliases: ["Milton", "Lake Milton State Park", "Milton Reservoir", "Craig Beach", "Pricetown"],
      pool: {
        src: "usgs", srcName: "USGS",
        site: "03091000", param: "62615", temp: null,   // USGS 03091000 Lake Milton at Lake Milton: lake elevation (62615, NAVD88), no water temp
        fullPool: 948,     // ODNR fishing map summer pool; fall drawdown of about 8 ft from Oct. 15
        gaugeUrl: "https://waterdata.usgs.gov/monitoring-location/USGS-03091000/",
        snapshot: { line: "944.02 ft · no temp · ~4.0 ft below full pool", at: "2026-11-03T10:45:00-05:00", when: "2026-11-03 10:45 ET" }
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/CLE/110,50/forecast/hourly",
        point: "https://api.weather.gov/points/41.1,-80.98",
        grid: "https://api.weather.gov/gridpoints/CLE/110,50",
        station: "KYNG",
        stationName: "Youngstown, Youngstown-Warren Regional Airport (KYNG)",
        page: "https://forecast.weather.gov/MapClick.php?lat=41.1&lon=-80.98"
      },
      alerts: { zones: "OHC099,OHZ033", counties: "the Lake Milton area" },
      push: null,      // Lake Milton runs north to south like Hoover, so the default wording fits
      map: { data: "NightBiteMapDataMilton", chart: "assets/milton-chart.png?v=86d5f99e27e1" },
      spots: ["Robinson Point ramp", "Pointview ramp", "Miller's Landing ramp", "Bank (other)", "Kayak launch"],
      species: ["walleye", "muskellunge", "white-bass", "smallmouth-bass", "largemouth-bass", "black-crappie", "white-crappie", "channel-catfish", "bluegill", "yellow-perch", "bullhead"]
    },
    leesville: {
      id: "leesville",
      name: "Leesville Lake",
      short: "Leesville Lake",
      area: "East central Ohio",
      lat: 40.48, lng: -81.17,
      region: "northeast", owner: "Muskingum Watershed Conservancy District",
      aliases: ["Leesville", "Leesville Lake Park", "MWCD", "Bowerston", "North Fork", "South Fork"],
      pool: {
        src: "usgs", srcName: "USGS",
        site: "03120000", param: "62614", temp: null,   // USGS 03120000 Leesville Lake near Bowerston: lake elevation (62614), no water temp
        fullPool: 963,     // Corps summer pool; the ODNR map's 997 ft label is on another datum
        gaugeUrl: "https://waterdata.usgs.gov/monitoring-location/USGS-03120000/",
        snapshot: { line: "962.49 ft · no temp · ~0.5 ft below full pool", at: "2026-11-03T11:15:00-05:00", when: "2026-11-03 11:15 ET" }
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/PBZ/37,64/forecast/hourly",
        point: "https://api.weather.gov/points/40.48,-81.17",
        grid: "https://api.weather.gov/gridpoints/PBZ/37,64",
        station: "KPHD",
        stationName: "Harry Clever Field Airport (KPHD)",
        page: "https://forecast.weather.gov/MapClick.php?lat=40.48&lon=-81.17"
      },
      alerts: { zones: "OHC019,OHZ040", counties: "the Leesville Lake area" },
      // Leesville Lake is broad, with no long axis: every wind direction names the shore it blows into, like Indian Lake
      push: ["into the south shore", "into the southwest shore", "into the west shore", "into the northwest shore",
        "into the north shore", "into the northeast shore", "into the east shore", "into the southeast shore"],
      map: { data: "NightBiteMapDataLeesville", chart: "assets/leesville-chart.png?v=f9e088059c15" },
      spots: ["South Fork Marina ramp", "North Fork Marina ramp", "Bank (other)", "Kayak launch"],
      species: ["muskellunge", "saugeye", "hybrid-striped-bass", "largemouth-bass", "smallmouth-bass", "black-crappie", "white-crappie", "channel-catfish", "bluegill", "yellow-perch"]
    },
    grandlakestmarys: {
      id: "grandlakestmarys",
      name: "Grand Lake St. Marys",
      short: "Grand Lake St. Marys",
      area: "West central Ohio",
      lat: 40.52, lng: -84.5,
      region: "northwest", owner: "ODNR Ohio State Parks",
      aliases: ["Grand Lake", "GLSM", "Grand Lake St Marys", "Grand Lake Saint Marys", "Grand Lake St. Marys State Park", "Celina", "St. Marys", "Montezuma"],
      pool: {
        src: "usgs", srcName: "USGS",
        site: "403204084342601", param: "62614", temp: null,   // USGS 403204084342601 Grand Lake St Marys near Celina: lake elevation (62614, NGVD29), no water temp
        fullPool: 871,     // ODNR fishing map normal summer pool (2 ft contours)
        gaugeUrl: "https://waterdata.usgs.gov/monitoring-location/USGS-403204084342601/",
        snapshot: { line: "870.79 ft · no temp · ~0.2 ft below full pool", at: "2026-11-09T15:15:00-05:00", when: "2026-11-09 15:15 ET" }
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/ILN/31,102/forecast/hourly",
        point: "https://api.weather.gov/points/40.52,-84.5",
        grid: "https://api.weather.gov/gridpoints/ILN/31,102",
        station: "KAXV",
        stationName: "Wapakoneta airport (KAXV)",
        page: "https://forecast.weather.gov/MapClick.php?lat=40.52&lon=-84.5"
      },
      alerts: { zones: "OHC107,OHZ034", counties: "the Grand Lake St. Marys area" },
      // Grand Lake St. Marys runs roughly east to west: winds across it name a shore, winds along it name an end
      push: ["into the south shore", "toward the southwest end", "toward the west end", "into the northwest shore",
        "into the north shore", "toward the northeast end", "toward the east end", "into the southeast shore"],
      map: { data: "NightBiteMapDataGrandlakestmarys", chart: "assets/grandlakestmarys-chart.png?v=b09d980eba98" },
      spots: ["Marina ramp", "Fries Channel ramp", "Boat Club ramp", "Campground ramp", "West Bank ramp", "Its It ramp", "Windy Point ramp", "Mercelina Park ramp", "Montezuma ramp", "Bank (other)", "Kayak launch"],
      species: ["saugeye", "walleye", "black-crappie", "white-crappie", "yellow-perch", "channel-catfish", "flathead-catfish", "largemouth-bass", "bluegill", "bullhead", "common-carp"]
    },
    caesarcreek: {
      id: "caesarcreek",
      name: "Caesar Creek Lake",
      short: "Caesar Creek Lake",
      area: "Southwest Ohio",
      lat: 39.53, lng: -83.99,
      region: "southwest", owner: "US Army Corps of Engineers; ODNR Ohio State Parks",
      aliases: ["Caesar Creek", "Caesar Creek Reservoir", "Caesars Creek", "Caesar Creek State Park", "Waynesville", "Harveysburg"],
      pool: {
        src: "usgs", srcName: "USGS",
        site: "03242340", param: "62614", temp: null,   // USGS 03242340 Caesar Creek Lake near Wellman: lake elevation (62614), no water temp
        // no live lake temperature: the Corps posts a dated temperature profile only (USACE Louisville District, checked Nov. 9, 2026).
        // Named with its date and link on the pool card and the glance strip, never shown as live and never fed to the bite rating.
        // The unlabeled daily CWMS series CaesarCreek.Temp-Water.Inst.~1Day.0.lrldlb-raw is not used.
        profile: { date: "2026-10-19", short: "Oct. 19", long: "Oct. 19, 2026", url: "https://www.lrl-wc.usace.army.mil/reports/wq/CCK.html" },
        fullPool: 849,     // ODNR fishing map normal summer pool; Corps top of conservation 849 ft (846 winter)
        gaugeUrl: "https://waterdata.usgs.gov/monitoring-location/USGS-03242340/",
        snapshot: { line: "846.91 ft · Corps profile Oct. 19 · ~2.1 ft below full pool", at: "2026-11-09T14:45:00-05:00", when: "2026-11-09 14:45 ET" }
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/ILN/52,59/forecast/hourly",
        point: "https://api.weather.gov/points/39.53,-83.99",
        grid: "https://api.weather.gov/gridpoints/ILN/52,59",
        station: "KGDK",
        stationName: "Xenia airport (KGDK)",
        page: "https://forecast.weather.gov/MapClick.php?lat=39.53&lon=-83.99"
      },
      alerts: { zones: "OHC165,OHZ071", counties: "the Caesar Creek Lake area" },
      // Caesar Creek Lake runs southwest to northeast: winds across it name a shore, winds along it name an end
      push: ["into the south shore", "toward the southwest end", "into the west shore", "into the northwest shore",
        "into the north shore", "toward the northeast end", "into the east shore", "into the southeast shore"],
      map: { data: "NightBiteMapDataCaesarcreek", chart: "assets/caesarcreek-chart.png?v=29e57056cc97" },
      spots: ["Wellman Meadows ramp", "Furnas Shores ramp", "North Pool ramp", "Campground ramp", "Haines ramp, Young Rd", "Dam and tailwater (Corps)", "Bank (other)", "Kayak launch"],
      species: ["muskellunge", "saugeye", "blue-catfish", "channel-catfish", "largemouth-bass", "smallmouth-bass", "white-bass", "black-crappie", "white-crappie", "yellow-perch"]
    },
    eastfork: {
      id: "eastfork",
      name: "East Fork Lake",
      short: "East Fork Lake",
      area: "Southwest Ohio",
      lat: 39.02, lng: -84.13,
      region: "southwest", owner: "US Army Corps of Engineers; ODNR Ohio State Parks",
      aliases: ["East Fork", "William H. Harsha Lake", "Harsha Lake", "Lake Harsha", "William H Harsha Lake", "East Fork State Park", "Batavia", "Bethel"],
      pool: {
        src: "usgs", srcName: "USGS",
        site: "03247040", param: "62614", temp: null,   // USGS 03247040 East Fork Lake near Bantam: lake elevation (62614), no water temp
        // USACE outflow water temperature: the William H. Harsha Lake tailwater series, every 15 minutes (CWMS LRL, checked Nov. 9, 2026).
        // Labelled "outflow" everywhere, never lake surface temperature, never fed to the bite rating. The Corps also posts a dated
        // temperature profile (latest Nov. 20, 2026, https://www.lrl-wc.usace.army.mil/reports/wq/EFR.html), named on the pool card.
        outflow: { office: "LRL", ts: "WHHarshaTW.Temp-Water.Inst.15Minutes.0.USGS-raw", url: "https://www.lrl-wc.usace.army.mil/reports/wq/EFR.html" },
        fullPool: 733,     // ODNR fishing map summer pool; ODNR winter pool 729 ft
        gaugeUrl: "https://waterdata.usgs.gov/monitoring-location/USGS-03247040/",
        snapshot: { line: "730.31 ft · 66°F outflow · ~2.7 ft below full pool", at: "2026-11-09T15:30:00-05:00", when: "2026-11-09 15:30 ET" }
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/ILN/49,35/forecast/hourly",
        point: "https://api.weather.gov/points/39.02,-84.13",
        grid: "https://api.weather.gov/gridpoints/ILN/49,35",
        station: "KI69",
        stationName: "Batavia airport (KI69)",
        page: "https://forecast.weather.gov/MapClick.php?lat=39.02&lon=-84.13"
      },
      alerts: { zones: "OHC025,OHZ078", counties: "the East Fork Lake area" },
      // East Fork Lake runs roughly east to west: winds across it name a shore, winds along it name an end
      push: ["into the south shore", "into the southwest shore", "toward the west end", "toward the northwest end",
        "into the north shore", "into the northeast shore", "toward the east end", "toward the southeast end"],
      map: { data: "NightBiteMapDataEastfork", chart: "assets/eastfork-chart.png?v=a13ff7f07bd6" },
      spots: ["North Shore ramp", "Campground ramp", "Slade Road ramp", "Tate ramp", "Reisinger ramp", "Tunnel Mill ramp", "Hand launch (main beach)", "Bank (other)", "Kayak launch"],
      species: ["largemouth-bass", "smallmouth-bass", "black-crappie", "white-crappie", "bluegill", "hybrid-striped-bass", "saugeye", "blue-catfish", "white-bass"]
    },
    cjbrown: {
      id: "cjbrown",
      name: "C.J. Brown Reservoir",
      short: "C.J. Brown",
      area: "Southwest Ohio",
      lat: 39.968, lng: -83.729,
      region: "southwest", owner: "US Army Corps of Engineers; ODNR Ohio State Parks",
      aliases: ["C.J. Brown", "CJ Brown", "Clarence J. Brown Reservoir", "CJ Brown Reservoir", "Buck Creek", "Buck Creek Lake", "Buck Creek State Park", "Springfield"],
      pool: {
        src: "usgs", srcName: "USGS",
        site: "03268090", param: "62614", temp: null,   // USGS 03268090 Clarence J Brown Reservoir near Springfield: lake elevation (62614, NGVD29), no water temp
        // no live lake temperature: the Corps posts a dated temperature profile only (USACE Louisville District, checked Nov. 9, 2026).
        // Named with its date and link on the pool card and the glance strip, never shown as live and never fed to the bite rating.
        // The unlabeled daily CWMS series is not used. USGS 03268100 (Buck Creek below the dam) is a stream gauge and is not used either.
        profile: { date: "2026-10-07", short: "Oct. 7", long: "Oct. 7, 2026", url: "https://www.lrl-wc.usace.army.mil/reports/wq/CBR.html" },
        fullPool: 1012,     // ODNR fishing map normal summer pool (5 ft contours)
        gaugeUrl: "https://waterdata.usgs.gov/monitoring-location/USGS-03268090/",
        snapshot: { line: "1009.89 ft · Corps profile Oct. 7 · ~2.1 ft below full pool", at: "2026-11-09T18:45:00-05:00", when: "2026-11-09 18:45 ET" }
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/ILN/60,79/forecast/hourly",
        point: "https://api.weather.gov/points/39.968,-83.729",
        grid: "https://api.weather.gov/gridpoints/ILN/60,79",
        station: "KSGH",
        stationName: "Springfield airport (KSGH)",
        page: "https://forecast.weather.gov/MapClick.php?lat=39.968&lon=-83.729"
      },
      alerts: { zones: "OHC023,OHZ053", counties: "the C.J. Brown area" },
      // C.J. Brown Reservoir runs southwest to northeast: winds across it name a shore, winds along it name an end
      push: ["into the south shore", "toward the southwest end", "into the west shore", "into the northwest shore",
        "into the north shore", "toward the northeast end", "into the east shore", "into the southeast shore"],
      map: { data: "NightBiteMapDataCjbrown", chart: "assets/cjbrown-chart.png?v=5cd4d674053d" },
      spots: ["Main ramp (Buck Creek Lane)", "Marina ramp", "North End ramp", "Corps area, Grant Rd", "Marina fishing pier", "Bank (other)", "Kayak launch"],
      species: ["walleye", "saugeye", "muskellunge", "largemouth-bass", "smallmouth-bass", "white-bass", "black-crappie", "white-crappie", "bluegill", "channel-catfish"]
    },
    rockyfork: {
      id: "rockyfork",
      name: "Rocky Fork Lake",
      short: "Rocky Fork",
      area: "Southwest Ohio",
      lat: 39.186, lng: -83.482,
      region: "southwest", owner: "ODNR Ohio State Parks",
      aliases: ["Rocky Fork", "Rocky Fork State Park", "Hillsboro"],
      pool: {
        // no public lake level or temperature gauge (USGS 391111083263200 was a 1975 water quality site only)
        src: null, srcName: null,
        temp: null,
        fullPool: 880,    // ODNR fishing map summer pool (3 ft contours)
        gaugeUrl: null
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/ILN/71,45/forecast/hourly",
        point: "https://api.weather.gov/points/39.186,-83.482",
        grid: "https://api.weather.gov/gridpoints/ILN/71,45",
        station: "KILN",
        stationName: "Wilmington airport (KILN)",
        page: "https://forecast.weather.gov/MapClick.php?lat=39.186&lon=-83.482"
      },
      alerts: { zones: "OHC071,OHZ080", counties: "the Rocky Fork area" },
      // Rocky Fork Lake runs roughly east to west: winds across it name a shore, winds along it name an end
      push: ["into the south shore", "toward the southwest end", "toward the west end", "into the northwest shore",
        "into the north shore", "toward the northeast end", "toward the east end", "into the southeast shore"],
      map: { data: "NightBiteMapDataRockyfork", chart: "assets/rockyfork-chart.png?v=d25868daf005" },
      spots: ["North Beach ramp", "Campground ramp", "East Shore ramp", "East Shore Drive ramp", "South Beach ramp", "Fishermans Wharf ramp", "Bank (other)", "Kayak launch"],
      species: ["saugeye", "largemouth-bass", "black-crappie", "white-crappie", "white-bass", "channel-catfish", "flathead-catfish", "bluegill", "yellow-perch", "common-carp"]
    },
    ladue: {
      id: "ladue",
      name: "LaDue Reservoir",
      short: "LaDue",
      area: "Northeast Ohio",
      lat: 41.379, lng: -81.217,
      region: "northeast", owner: "City of Akron; fishery managed by ODNR Division of Wildlife",
      aliases: ["LaDue", "La Due", "Ladue Reservoir", "La Due Reservoir", "Wendell R. LaDue Reservoir", "Auburn"],
      pool: {
        // no public lake level or temperature gauge (USGS 04201900 Ladue Reservoir near Burton posts no data)
        src: null, srcName: null,
        temp: null,
        fullPool: 1127,    // ODNR fishing map summer pool (3 ft contours)
        gaugeUrl: null
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/CLE/100,61/forecast/hourly",
        point: "https://api.weather.gov/points/41.379,-81.217",
        grid: "https://api.weather.gov/gridpoints/CLE/100,61",
        station: "KBKL",
        stationName: "Cleveland Burke Lakefront airport (KBKL)",
        page: "https://forecast.weather.gov/MapClick.php?lat=41.379&lon=-81.217"
      },
      alerts: { zones: "OHC055,OHZ013", counties: "the LaDue area" },
      // LaDue Reservoir runs southwest to northeast: winds across it name a shore, winds along it name an end
      push: ["into the south shore", "toward the southwest end", "into the west shore", "into the northwest shore",
        "into the north shore", "toward the northeast end", "into the east shore", "into the southeast shore"],
      map: { data: "NightBiteMapDataLadue", chart: "assets/ladue-chart.png?v=25c5f2b830a4" },
      spots: ["SR 44 ramp", "Auburn Rd ramp", "Boat house, Valley Rd", "Bank (other)", "Kayak launch"],
      species: ["walleye", "saugeye", "largemouth-bass", "smallmouth-bass", "black-crappie", "white-crappie", "channel-catfish", "bluegill", "yellow-perch"]
    },
    paintcreek: {
      id: "paintcreek",
      name: "Paint Creek Lake",
      short: "Paint Creek",
      area: "Southwest Ohio",
      lat: 39.269, lng: -83.397,
      region: "southwest", owner: "US Army Corps of Engineers; ODNR Ohio State Parks",
      aliases: ["Paint Creek", "Paint Creek State Park", "Bainbridge", "Greenfield"],
      pool: {
        // no live USGS gauge on the lake (USGS 03232460 posts no data); the Corps of Engineers posts the lake level every 15 minutes
        src: "cwms", srcName: "USACE",
        office: "LRH", ts: "PaintCr-Lake.Elev.Inst.15Minutes.0.OBS",
        temp: null,     // lake surface temperature: none posted
        // USACE outflow water temperature, hourly (CWMS LRH, checked Nov. 9, 2026): labelled "outflow", never lake surface, not in the bite rating
        outflow: { office: "LRH", ts: "PaintCr-Outflow.Temp-Water.Inst.1Hour.0.OBS", url: "https://water.usace.army.mil/office/lrh/project/paintcr" },
        fullPool: 798,     // ODNR fishing map normal summer pool; the Corps rule curve holds 798 ft in summer and 787.5 ft in winter
        gaugeUrl: "https://water.usace.army.mil/office/lrh/project/paintcr",
        snapshot: { line: "793.58 ft · 56°F outflow · ~4.4 ft below full pool", at: "2026-11-09T19:30:00-05:00", when: "2026-11-09 19:30 ET" }
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/ILN/74,49/forecast/hourly",
        point: "https://api.weather.gov/points/39.269,-83.397",
        grid: "https://api.weather.gov/gridpoints/ILN/74,49",
        station: "KI23",
        stationName: "Washington Court House airport (KI23)",
        page: "https://forecast.weather.gov/MapClick.php?lat=39.269&lon=-83.397"
      },
      alerts: { zones: "OHC071,OHZ080", counties: "the Paint Creek area" },
      // Paint Creek Lake runs northwest to southeast: winds across it name a shore, winds along it name an end
      push: ["into the south shore", "into the southwest shore", "into the west shore", "toward the northwest end",
        "into the north shore", "into the northeast shore", "into the east shore", "toward the southeast end"],
      map: { data: "NightBiteMapDataPaintcreek", chart: "assets/paintcreek-chart.png?v=5ff440009e16" },
      spots: ["Taylor Rd ramp (campground)", "Deer Park ramp", "Rattlesnake ramp", "Marina", "Bank (other)", "Kayak launch"],
      species: ["saugeye", "largemouth-bass", "white-bass", "black-crappie", "white-crappie", "channel-catfish", "bluegill"]
    },
    portagelakes: {
      id: "portagelakes",
      name: "Portage Lakes",
      short: "Portage Lakes",
      area: "Northeast Ohio",
      lat: 40.985, lng: -81.54,
      region: "northeast", owner: "ODNR Ohio State Parks",
      aliases: ["Portage Lakes", "Turkeyfoot Lake", "Turkeyfoot", "East Reservoir", "West Reservoir", "North Reservoir", "Long Lake", "Rex Lake", "Portage Lakes State Park", "Akron", "New Franklin"],
      pool: {
        // no public lake level or temperature gauge (USGS 405747081321700 was a 1977 water quality site; the Long Lake feeder gauge is on the canal)
        src: null, srcName: null,
        temp: null,
        fullPool: null,    // the ODNR fishing map prints no pool elevation
        gaugeUrl: null
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/CLE/91,42/forecast/hourly",
        point: "https://api.weather.gov/points/40.985,-81.54",
        grid: "https://api.weather.gov/gridpoints/CLE/91,42",
        station: "KAKR",
        stationName: "Akron Fulton airport (KAKR)",
        page: "https://forecast.weather.gov/MapClick.php?lat=40.985&lon=-81.54"
      },
      alerts: { zones: "OHC153,OHZ021", counties: "the Portage Lakes area" },
      push: null,      // Portage Lakes runs north to south like Hoover, so the default wording fits
      map: { data: "NightBiteMapDataPortagelakes", chart: "assets/portagelakes-chart.png?v=30a8f8f2ef6a" },
      spots: ["Turkeyfoot ramp (New Ramp)", "Old State Park ramp", "North Reservoir ramp", "Long Lake ramp", "New Ramp fishing pier", "Bank (other)", "Kayak launch"],
      species: ["largemouth-bass", "black-crappie", "white-crappie", "bluegill", "channel-catfish", "bullhead", "common-carp"]
    },
    mogadore: {
      id: "mogadore",
      name: "Mogadore Reservoir",
      short: "Mogadore",
      area: "Northeast Ohio",
      lat: 41.062, lng: -81.35,
      region: "northeast", owner: "City of Akron; fishery managed by ODNR Division of Wildlife",
      aliases: ["Mogadore", "Mogadore Lake", "Mogadore Reservoir Fishing Area"],
      pool: {
        // no public lake level or temperature gauge (USGS 04203990 Mogadore Reservoir at Mogadore posts no data)
        src: null, srcName: null,
        temp: null,
        fullPool: 1090,    // ODNR fishing map summer pool (3 ft contours)
        gaugeUrl: null
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/CLE/97,46/forecast/hourly",
        point: "https://api.weather.gov/points/41.062,-81.35",
        grid: "https://api.weather.gov/gridpoints/CLE/97,46",
        station: "KAKR",
        stationName: "Akron Fulton airport (KAKR)",
        page: "https://forecast.weather.gov/MapClick.php?lat=41.062&lon=-81.35"
      },
      alerts: { zones: "OHC133,OHZ022", counties: "the Mogadore area" },
      // Mogadore Reservoir runs roughly east to west: winds across it name a shore, winds along it name an end
      push: ["into the south shore", "into the southwest shore", "toward the west end", "toward the northwest end",
        "into the north shore", "into the northeast shore", "toward the east end", "toward the southeast end"],
      map: { data: "NightBiteMapDataMogadore", chart: "assets/mogadore-chart.png?v=d3af6b763190" },
      spots: ["Boat house, SR 43", "Ticknor Rd ramp", "Boat stake area, Lansinger Rd", "Bank (other)", "Kayak launch"],
      species: ["largemouth-bass", "black-crappie", "white-crappie", "bluegill", "channel-catfish"]
    },
    loramie: {
      id: "loramie",
      name: "Lake Loramie",
      short: "Lake Loramie",
      area: "West central Ohio",
      lat: 40.376, lng: -84.323,
      region: "northwest", owner: "ODNR Ohio State Parks",
      aliases: ["Loramie", "Lake Loramie State Park", "Minster", "Fort Loramie"],
      pool: {
        src: "usgs", srcName: "USGS",
        site: "03261800", param: "62615", temp: null,   // USGS 03261800 Lake Loramie near Fort Loramie: lake elevation (62615, NAVD88), no water temp
        fullPool: 955,     // ODNR fishing map normal summer pool (2 ft contours); the map names no datum and USGS reads in NAVD88, so the difference is approximate
        gaugeUrl: "https://waterdata.usgs.gov/monitoring-location/USGS-03261800/",
        snapshot: { line: "953.81 ft · no temp · ~1.2 ft below full pool", at: "2026-11-09T19:00:00-05:00", when: "2026-11-09 19:00 ET" }
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/ILN/38,96/forecast/hourly",
        point: "https://api.weather.gov/points/40.376,-84.323",
        grid: "https://api.weather.gov/gridpoints/ILN/38,96",
        station: "KAXV",
        stationName: "Wapakoneta airport (KAXV)",
        page: "https://forecast.weather.gov/MapClick.php?lat=40.376&lon=-84.323"
      },
      alerts: { zones: "OHC149,OHZ043", counties: "the Lake Loramie area" },
      // Lake Loramie runs southwest to northeast: winds across it name a shore, winds along it name an end
      push: ["into the south shore", "toward the southwest end", "into the west shore", "into the northwest shore",
        "into the north shore", "toward the northeast end", "into the east shore", "into the southeast shore"],
      map: { data: "NightBiteMapDataLoramie", chart: "assets/loramie-chart.png?v=228a1f546d2f" },
      spots: ["Campground ramp", "West Bank ramp", "Earl's Island ramp", "Filburn's ramp", "Luthman Rd ramp", "Schmitmeyer-Baker access", "Fishing pier", "Bank (other)", "Kayak launch"],
      species: ["saugeye", "largemouth-bass", "black-crappie", "white-crappie", "bluegill", "channel-catfish", "bullhead", "common-carp"]
    },
    nimisila: {
      id: "nimisila",
      name: "Nimisila Reservoir",
      short: "Nimisila",
      area: "Northeast Ohio",
      lat: 40.938, lng: -81.523,
      region: "northeast", owner: "ODNR Division of Wildlife (fishery); Summit Metro Parks manages the park land",
      aliases: ["Nimisila", "Nimisila Lake", "Lake Nimisila", "Nimisila Reservoir Fishing Area", "New Franklin"],
      pool: {
        // no public lake level or temperature gauge (USGS 03116400 Nimisila Reservoir near Barberton posts no data); ODNR says the lake is being temporarily drawn down from November 2026 through Spring 2027
        src: null, srcName: null,
        temp: null,
        fullPool: 871,    // ODNR fishing map summer pool (5 ft contours); the lake is drawn down November 2026 through Spring 2027 (ODNR)
        gaugeUrl: null
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/CLE/92,40/forecast/hourly",
        point: "https://api.weather.gov/points/40.938,-81.523",
        grid: "https://api.weather.gov/gridpoints/CLE/92,40",
        station: "KCAK",
        stationName: "Akron Canton airport (KCAK)",
        page: "https://forecast.weather.gov/MapClick.php?lat=40.938&lon=-81.523"
      },
      alerts: { zones: "OHC153,OHZ021", counties: "the Nimisila area" },
      push: null,      // Nimisila Reservoir runs north to south like Hoover, so the default wording fits
      map: { data: "NightBiteMapDataNimisila", chart: "assets/nimisila-chart.png?v=ec73119c7718" },
      spots: ["C1 ramp", "C6 ramp", "CG ramp", "SM2 ramp", "Bank (other)", "Kayak launch"],
      species: ["walleye", "saugeye", "largemouth-bass", "black-crappie", "white-crappie", "bluegill", "channel-catfish"]
    },
    cowan: {
      id: "cowan",
      name: "Cowan Lake",
      short: "Cowan Lake",
      area: "Southwest Ohio",
      lat: 39.388, lng: -83.895,
      region: "southwest", owner: "ODNR Ohio State Parks",
      aliases: ["Cowan", "Cowan Lake State Park", "Wilmington", "Clarksville"],
      pool: {
        // no public lake level or temperature gauge (USGS 03243800 Cowan Lake near Clarksville has one 1980 sample); ODNR is drawing the lake down 13.5 ft from Nov. 1, 2026 for dam work
        src: null, srcName: null,
        temp: null,
        fullPool: 960,    // ODNR fishing map summer pool (5 ft contours); the lake is being drawn down 13.5 ft through 2028 (ODNR)
        gaugeUrl: null
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/ILN/56,53/forecast/hourly",
        point: "https://api.weather.gov/points/39.388,-83.895",
        grid: "https://api.weather.gov/gridpoints/ILN/56,53",
        station: "KILN",
        stationName: "Wilmington airport (KILN)",
        page: "https://forecast.weather.gov/MapClick.php?lat=39.388&lon=-83.895"
      },
      alerts: { zones: "OHC027,OHZ072", counties: "the Cowan Lake area" },
      // Cowan Lake runs roughly east to west: winds across it name a shore, winds along it name an end
      push: ["into the south shore", "into the southwest shore", "toward the west end", "toward the northwest end",
        "into the north shore", "into the northeast shore", "toward the east end", "toward the southeast end"],
      map: { data: "NightBiteMapDataCowan", chart: "assets/cowan-chart.png?v=9705f25dda90" },
      spots: ["West End ramp", "South Shore Marina", "Campground ramp", "East End ramp", "Pine Tree fishing pier", "Bank (other)", "Kayak launch"],
      species: ["largemouth-bass", "saugeye", "black-crappie", "white-crappie", "bluegill", "channel-catfish", "flathead-catfish"]
    },
    acton: {
      id: "acton",
      name: "Acton Lake",
      short: "Acton Lake",
      area: "Southwest Ohio",
      lat: 39.572, lng: -84.751,
      region: "southwest", owner: "ODNR Ohio State Parks",
      aliases: ["Acton", "Hueston Woods", "Hueston Woods State Park", "Oxford", "College Corner"],
      pool: {
        // no public lake level or temperature gauge (USGS 03272450 Acton Lake near Oxford posts no data)
        src: null, srcName: null,
        temp: null,
        fullPool: 863,    // ODNR fishing map summer pool (3 ft contours)
        gaugeUrl: null
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/ILN/26,59/forecast/hourly",
        point: "https://api.weather.gov/points/39.572,-84.751",
        grid: "https://api.weather.gov/gridpoints/ILN/26,59",
        station: "KOXD",
        stationName: "Oxford airport (KOXD)",
        page: "https://forecast.weather.gov/MapClick.php?lat=39.572&lon=-84.751"
      },
      alerts: { zones: "OHC135,OHZ060", counties: "the Acton Lake area" },
      // Acton Lake runs northwest to southeast: winds across it name a shore, winds along it name an end
      push: ["into the south shore", "into the southwest shore", "into the west shore", "toward the northwest end",
        "into the north shore", "into the northeast shore", "into the east shore", "toward the southeast end"],
      map: { data: "NightBiteMapDataActon", chart: "assets/acton-chart.png?v=cf8d50b7fdf2" },
      spots: ["Main ramp", "Marina", "Lodge courtesy docks", "West shore fishing pier", "Bank (other)", "Kayak launch"],
      species: ["saugeye", "largemouth-bass", "white-crappie", "black-crappie", "bluegill"]
    },
    tappan: {
      id: "tappan",
      name: "Tappan Lake",
      short: "Tappan Lake",
      area: "East central Ohio",
      lat: 40.342, lng: -81.173,
      region: "southeast", owner: "Muskingum Watershed Conservancy District",
      aliases: ["Tappan", "Tappan Lake Park", "Deersville", "Scio", "MWCD"],
      pool: {
        src: "usgs", srcName: "USGS",
        site: "03128000", param: "62614", temp: null,   // USGS 03128000 Tappan Lake at Tappan: lake elevation (62614, NGVD29), no water temp
        fullPool: 899.3,     // ODNR fishing map normal summer pool (3 ft contours); MWCD normal pool 899.30 ft
        gaugeUrl: "https://waterdata.usgs.gov/monitoring-location/USGS-03128000/",
        snapshot: { line: "898.95 ft · no temp · ~0.4 ft below full pool", at: "2026-11-09T20:15:00-05:00", when: "2026-11-09 20:15 ET" }
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/PBZ/37,57/forecast/hourly",
        point: "https://api.weather.gov/points/40.342,-81.173",
        grid: "https://api.weather.gov/gridpoints/PBZ/37,57",
        station: "KPHD",
        stationName: "Harry Clever Field Airport (KPHD)",
        page: "https://forecast.weather.gov/MapClick.php?lat=40.342&lon=-81.173"
      },
      alerts: { zones: "OHC067,OHZ049", counties: "the Tappan Lake area" },
      // Tappan Lake runs northwest to southeast: winds across it name a shore, winds along it name an end
      push: ["into the south shore", "into the southwest shore", "into the west shore", "toward the northwest end",
        "into the north shore", "into the northeast shore", "into the east shore", "toward the southeast end"],
      map: { data: "NightBiteMapDataTappan", chart: "assets/tappan-chart.png?v=92ac7e4c0244" },
      spots: ["Tappan Lake Park ramp", "US 250 ramp", "Fire Station ramps", "Tappan Lake Marina", "Fishing piers", "Bank (other)", "Kayak launch"],
      species: ["saugeye", "largemouth-bass", "smallmouth-bass", "white-bass", "white-crappie", "black-crappie", "bluegill", "channel-catfish", "yellow-perch"]
    },
    piedmont: {
      id: "piedmont",
      name: "Piedmont Lake",
      short: "Piedmont Lake",
      area: "East central Ohio",
      lat: 40.146, lng: -81.186,
      region: "southeast", owner: "Muskingum Watershed Conservancy District",
      aliases: ["Piedmont", "Piedmont Marina", "Freeport", "MWCD"],
      pool: {
        src: "usgs", srcName: "USGS",
        site: "03125500", param: "62614", temp: null,   // USGS 03125500 Piedmont Lake at Piedmont: lake elevation (62614, NGVD29), no water temp
        fullPool: 913,     // ODNR fishing map pool (3 ft contours); ODNR and MWCD give 913 ft
        gaugeUrl: "https://waterdata.usgs.gov/monitoring-location/USGS-03125500/",
        snapshot: { line: "912.19 ft · no temp · ~0.8 ft below full pool", at: "2026-11-09T20:15:00-05:00", when: "2026-11-09 20:15 ET" }
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/PBZ/38,49/forecast/hourly",
        point: "https://api.weather.gov/points/40.146,-81.186",
        grid: "https://api.weather.gov/gridpoints/PBZ/38,49",
        station: "KPHD",
        stationName: "Harry Clever Field Airport (KPHD)",
        page: "https://forecast.weather.gov/MapClick.php?lat=40.146&lon=-81.186"
      },
      alerts: { zones: "OHC013,OHZ059", counties: "the Piedmont Lake area" },
      // Piedmont Lake runs northwest to southeast: winds across it name a shore, winds along it name an end
      push: ["into the south shore", "into the southwest shore", "into the west shore", "toward the northwest end",
        "into the north shore", "into the northeast shore", "into the east shore", "toward the southeast end"],
      map: { data: "NightBiteMapDataPiedmont", chart: "assets/piedmont-chart.png?v=22532c56448f" },
      spots: ["Piedmont Marina", "Reynolds Rd ramp and pier", "Kirkwood ramp", "Bank (other)", "Kayak launch"],
      species: ["saugeye", "muskellunge", "walleye", "largemouth-bass", "smallmouth-bass", "white-bass", "white-crappie", "black-crappie", "bluegill"]
    },
    clendening: {
      id: "clendening",
      name: "Clendening Lake",
      short: "Clendening Lake",
      area: "East central Ohio",
      lat: 40.26, lng: -81.218,
      region: "southeast", owner: "Muskingum Watershed Conservancy District",
      aliases: ["Clendening", "Clendening Marina", "Tippecanoe", "Freeport", "MWCD"],
      pool: {
        src: "usgs", srcName: "USGS",
        site: "03126500", param: "62614", temp: null,   // USGS 03126500 Clendening Lake at Tippecanoe: lake elevation (62614, NGVD29), no water temp
        fullPool: 898,     // ODNR fishing map pool (5 ft contours); MWCD normal pool 898.00 ft
        gaugeUrl: "https://waterdata.usgs.gov/monitoring-location/USGS-03126500/",
        snapshot: { line: "897.92 ft · no temp · ~0.1 ft below full pool", at: "2026-11-09T20:15:00-05:00", when: "2026-11-09 20:15 ET" }
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/PBZ/36,54/forecast/hourly",
        point: "https://api.weather.gov/points/40.26,-81.218",
        grid: "https://api.weather.gov/gridpoints/PBZ/36,54",
        station: "KPHD",
        stationName: "Harry Clever Field Airport (KPHD)",
        page: "https://forecast.weather.gov/MapClick.php?lat=40.26&lon=-81.218"
      },
      alerts: { zones: "OHC067,OHZ049", counties: "the Clendening Lake area" },
      // Clendening Lake runs roughly east to west: winds across it name a shore, winds along it name an end
      push: ["into the south shore", "into the southwest shore", "toward the west end", "toward the northwest end",
        "into the north shore", "into the northeast shore", "toward the east end", "toward the southeast end"],
      map: { data: "NightBiteMapDataClendening", chart: "assets/clendening-chart.png?v=8dd4bee562e7" },
      spots: ["Clendening Marina", "Simpson Rd ramp", "County Rd 6 ramp", "Fishing pier", "Bank (other)", "Kayak launch"],
      species: ["saugeye", "blue-catfish", "channel-catfish", "largemouth-bass", "white-bass", "white-crappie"]
    },
    atwood: {
      id: "atwood",
      name: "Atwood Lake",
      short: "Atwood Lake",
      area: "East central Ohio",
      lat: 40.544, lng: -81.239,
      region: "northeast", owner: "Muskingum Watershed Conservancy District",
      aliases: ["Atwood", "Atwood Lake Park", "Dellroy", "Mineral City", "MWCD"],
      pool: {
        src: "usgs", srcName: "USGS",
        site: "03121000", param: "62614", temp: null,   // USGS 03121000 Atwood Lake near New Cumberland: lake elevation (62614, NGVD29), no water temp
        fullPool: 928,     // ODNR fishing map pool (3 ft contours); MWCD normal pool 928.00 ft
        gaugeUrl: "https://waterdata.usgs.gov/monitoring-location/USGS-03121000/",
        snapshot: { line: "927.56 ft · no temp · ~0.4 ft below full pool", at: "2026-11-09T20:15:00-05:00", when: "2026-11-09 20:15 ET" }
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/PBZ/34,66/forecast/hourly",
        point: "https://api.weather.gov/points/40.544,-81.239",
        grid: "https://api.weather.gov/gridpoints/PBZ/34,66",
        station: "KPHD",
        stationName: "Harry Clever Field Airport (KPHD)",
        page: "https://forecast.weather.gov/MapClick.php?lat=40.544&lon=-81.239"
      },
      alerts: { zones: "OHC019,OHZ040", counties: "the Atwood Lake area" },
      // Atwood Lake runs southwest to northeast: winds across it name a shore, winds along it name an end
      push: ["into the south shore", "toward the southwest end", "into the west shore", "into the northwest shore",
        "into the north shore", "toward the northeast end", "into the east shore", "into the southeast shore"],
      map: { data: "NightBiteMapDataAtwood", chart: "assets/atwood-chart.png?v=bd3b66838ed0" },
      spots: ["Shop Rd ramp", "Atwood Marina West", "East marina", "Beach courtesy docks", "Fishing piers", "Bank (other)", "Kayak launch"],
      species: ["saugeye", "blue-catfish", "channel-catfish", "largemouth-bass", "smallmouth-bass", "white-bass", "white-crappie", "black-crappie", "yellow-perch"]
    },
    charlesmill: {
      id: "charlesmill",
      name: "Charles Mill Lake",
      short: "Charles Mill",
      area: "Central Ohio",
      lat: 40.764, lng: -82.378,
      region: "central", owner: "Muskingum Watershed Conservancy District",
      aliases: ["Charles Mill", "Charles Mill Reservoir", "Charles Mill Lake Park", "Mifflin", "Mansfield", "MWCD"],
      pool: {
        // USACE CWMS LRH CharlesMill-Lake.Elev, 15 minute lake elevation (USGS 03129500 posts no data); no water temp
        src: "cwms", srcName: "USACE",
        office: "LRH", ts: "CharlesMill-Lake.Elev.Inst.15Minutes.0.OBS",
        temp: null,     // lake surface temperature: none posted
        fullPool: 997,     // ODNR fishing map pool (3 ft contours); MWCD normal pool 997.00 ft
        gaugeUrl: "https://water.usace.army.mil/office/lrh/basin/mus",
        snapshot: { line: "996.22 ft · no temp · ~0.8 ft below full pool", at: "2026-11-09T20:15:00-05:00", when: "2026-11-09 20:15 ET" }
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/CLE/63,30/forecast/hourly",
        point: "https://api.weather.gov/points/40.764,-82.378",
        grid: "https://api.weather.gov/gridpoints/CLE/63,30",
        station: "KMFD",
        stationName: "Mansfield airport (KMFD)",
        page: "https://forecast.weather.gov/MapClick.php?lat=40.764&lon=-82.378"
      },
      alerts: { zones: "OHC005,OHZ030", counties: "the Charles Mill area" },
      push: null,      // Charles Mill Lake runs north to south like Hoover, so the default wording fits
      map: { data: "NightBiteMapDataCharlesmill", chart: "assets/charlesmill-chart.png?v=768dbb404e8b" },
      spots: ["SR 430 ramp", "Charles Mill Marina", "Fishing pier", "Bank (other)", "Kayak launch"],
      species: ["saugeye", "hybrid-striped-bass", "largemouth-bass", "white-crappie", "black-crappie", "channel-catfish"]
    },
    pleasanthill: {
      id: "pleasanthill",
      name: "Pleasant Hill Lake",
      short: "Pleasant Hill",
      area: "Central Ohio",
      lat: 40.636, lng: -82.349,
      region: "central", owner: "Muskingum Watershed Conservancy District",
      aliases: ["Pleasant Hill", "Pleasant Hill Reservoir", "Pleasant Hill Lake Park", "Perrysville", "Mohican", "MWCD"],
      pool: {
        // USACE CWMS LRH PleasantHill-Lake.Elev, 15 minute lake elevation (USGS 03133000 posts no data); no water temp
        src: "cwms", srcName: "USACE",
        office: "LRH", ts: "PleasantHill-Lake.Elev.Inst.15Minutes.0.OBS",
        temp: null,     // lake surface temperature: none posted
        fullPool: 1020,     // ODNR fishing map pool (3 ft contours); MWCD normal pool 1020.00 ft
        gaugeUrl: "https://water.usace.army.mil/office/lrh/basin/mus",
        snapshot: { line: "1020.80 ft · no temp · ~0.8 ft above full pool", at: "2026-11-09T20:15:00-05:00", when: "2026-11-09 20:15 ET" }
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/CLE/65,24/forecast/hourly",
        point: "https://api.weather.gov/points/40.636,-82.349",
        grid: "https://api.weather.gov/gridpoints/CLE/65,24",
        station: "KMFD",
        stationName: "Mansfield airport (KMFD)",
        page: "https://forecast.weather.gov/MapClick.php?lat=40.636&lon=-82.349"
      },
      alerts: { zones: "OHC139,OHZ029", counties: "the Pleasant Hill area" },
      // Pleasant Hill Lake runs roughly east to west: winds across it name a shore, winds along it name an end
      push: ["into the south shore", "into the southwest shore", "toward the west end", "toward the northwest end",
        "into the north shore", "into the northeast shore", "toward the east end", "toward the southeast end"],
      map: { data: "NightBiteMapDataPleasanthill", chart: "assets/pleasanthill-chart.png?v=28092b8e4ce5" },
      spots: ["Pleasant Hill Marina ramp", "Beach area", "Fishing piers", "Bank (other)", "Kayak launch"],
      species: ["saugeye", "largemouth-bass", "smallmouth-bass", "white-bass", "white-crappie", "black-crappie", "bluegill", "channel-catfish", "bullhead", "yellow-perch", "northern-pike", "rock-bass", "common-carp", "flathead-catfish", "muskellunge"]   // carp, flathead and muskellunge: ODNR Pleasant Hill Reservoir Fishing Area page
    },
    beachcity: {
      id: "beachcity",
      name: "Beach City Lake",
      short: "Beach City",
      area: "East central Ohio",
      lat: 40.632, lng: -81.569,
      region: "northeast", owner: "Muskingum Watershed Conservancy District",
      aliases: ["Beach City", "Beach City Reservoir", "Beach City Dam", "Dundee", "Brewster", "MWCD"],
      pool: {
        // USACE CWMS LRH BeachCity-Lake.Elev, 15 minute lake elevation (USGS 03123500 posts no data); no water temp
        src: "cwms", srcName: "USACE",
        office: "LRH", ts: "BeachCity-Lake.Elev.Inst.15Minutes.0.OBS",
        temp: null,     // lake surface temperature: none posted
        fullPool: 948,     // MWCD conservation (normal) pool; no ODNR contour map
        gaugeUrl: "https://water.usace.army.mil/office/lrh/basin/mus",
        snapshot: { line: "948.37 ft · no temp · ~0.4 ft above full pool", at: "2026-11-09T19:30:00-05:00", when: "2026-11-09 19:30 ET" }
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/PBZ/23,69/forecast/hourly",
        point: "https://api.weather.gov/points/40.632,-81.569",
        grid: "https://api.weather.gov/gridpoints/PBZ/23,69",
        station: "KPHD",
        stationName: "Harry Clever Field Airport (KPHD)",
        page: "https://forecast.weather.gov/MapClick.php?lat=40.632&lon=-81.569"
      },
      alerts: { zones: "OHC157,OHZ039", counties: "the Beach City area" },
      // Beach City Lake runs southwest to northeast: winds across it name a shore, winds along it name an end
      push: ["into the south shore", "toward the southwest end", "into the west shore", "into the northwest shore",
        "into the north shore", "toward the northeast end", "into the east shore", "into the southeast shore"],
      map: { data: "NightBiteMapDataBeachcity", chart: "assets/beachcity-chart.png?v=7116c969b477" },
      spots: ["Dam day use area", "Below the dam", "Bank (other)"],
      species: ["saugeye", "largemouth-bass", "white-crappie", "black-crappie", "bluegill", "bullhead", "common-carp", "northern-pike"]
    },
    wingfoot: {
      id: "wingfoot",
      name: "Wingfoot Lake",
      short: "Wingfoot",
      area: "Northeast Ohio",
      lat: 41.016, lng: -81.36,
      region: "northeast", owner: "ODNR (Division of Wildlife and Ohio State Parks)",
      aliases: ["Wingfoot", "Wingfoot Lake State Park", "Wingfoot Lake Wildlife Area", "Suffield", "Goodyear"],
      pool: {
        // no public lake level or temperature gauge (USGS 410106081222500 Wingfoot Lk Goodyear Tire is a sampling site, no live data)
        src: null, srcName: null,
        temp: null,
        fullPool: 1162,    // ODNR fishing map summer pool (3 ft contours)
        gaugeUrl: null
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/CLE/97,44/forecast/hourly",
        point: "https://api.weather.gov/points/41.016,-81.36",
        grid: "https://api.weather.gov/gridpoints/CLE/97,44",
        station: "KAKR",
        stationName: "Akron Fulton airport (KAKR)",
        page: "https://forecast.weather.gov/MapClick.php?lat=41.016&lon=-81.36"
      },
      alerts: { zones: "OHC133,OHZ022", counties: "the Wingfoot area" },
      // Wingfoot Lake is broad, with no long axis: every wind direction names the shore it blows into, like Indian Lake
      push: ["into the south shore", "into the southwest shore", "into the west shore", "into the northwest shore",
        "into the north shore", "into the northeast shore", "into the east shore", "into the southeast shore"],
      map: { data: "NightBiteMapDataWingfoot", chart: "assets/wingfoot-chart.png?v=2b8e6ff1268a" },
      spots: ["Northeast launch (wildlife area)", "Northwest launch, Farr Ln", "Accessible pier", "Paddle dock", "Bank (other)"],
      species: ["largemouth-bass", "black-crappie", "white-crappie", "bluegill", "channel-catfish"]
    },
    eastbranch: {
      id: "eastbranch",
      name: "East Branch Reservoir",
      short: "East Branch",
      area: "Northeast Ohio",
      lat: 41.52, lng: -81.098,
      region: "northeast", owner: "City of Akron (water supply); Headwaters Park leased to Geauga Park District",
      aliases: ["East Branch", "Headwaters Park", "Cuyahoga River headwaters", "Burton", "Claridon", "Huntsburg"],
      pool: {
        // no public lake level or temperature gauge (USGS 413016081054200 East Branch Re above the dam is a sampling site); not a Corps lake
        src: null, srcName: null,
        temp: null,
        fullPool: null,    // no ODNR fishing map found; no pool elevation
        gaugeUrl: null
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/CLE/104,68/forecast/hourly",
        point: "https://api.weather.gov/points/41.52,-81.098",
        grid: "https://api.weather.gov/gridpoints/CLE/104,68",
        station: "KHZY",
        stationName: "Ashtabula airport (KHZY)",
        page: "https://forecast.weather.gov/MapClick.php?lat=41.52&lon=-81.098"
      },
      alerts: { zones: "OHC055,OHZ013", counties: "the East Branch area" },
      push: null,      // East Branch Reservoir runs north to south like Hoover, so the default wording fits
      map: { data: "NightBiteMapDataEastbranch", chart: "assets/eastbranch-chart.png?v=e1643a053f6a" },
      spots: ["Headwaters Park launch", "West shore, Buckeye Trail", "Bank (other)"],
      species: ["largemouth-bass"]
    },
    guilford: {
      id: "guilford",
      name: "Guilford Lake",
      short: "Guilford",
      area: "Northeast Ohio",
      lat: 40.8, lng: -80.88,
      region: "northeast", owner: "ODNR Ohio State Parks",
      aliases: ["Guilford", "Guilford Lake State Park", "Lisbon", "Hanoverton"],
      pool: {
        // no public lake level or temperature gauge (USGS 404742080522000 and 404746080520900 are sampling sites); ODNR has the lake about 20 ft down for dam work (Nov. 3, 2026 update)
        src: null, srcName: null,
        temp: null,
        fullPool: 1090,    // ODNR fishing map summer pool (3 ft contours); drawn down about 20 ft for dam work (ODNR)
        gaugeUrl: null
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/PBZ/45,79/forecast/hourly",
        point: "https://api.weather.gov/points/40.8,-80.88",
        grid: "https://api.weather.gov/gridpoints/PBZ/45,79",
        station: "KBVI",
        stationName: "Beaver Falls, Pa. airport (KBVI)",
        page: "https://forecast.weather.gov/MapClick.php?lat=40.8&lon=-80.88"
      },
      alerts: { zones: "OHC029,OHZ041", counties: "the Guilford area" },
      // Guilford Lake runs roughly east to west: winds across it name a shore, winds along it name an end
      push: ["into the south shore", "into the southwest shore", "toward the west end", "toward the northwest end",
        "into the north shore", "into the northeast shore", "toward the east end", "toward the southeast end"],
      map: { data: "NightBiteMapDataGuilford", chart: "assets/guilford-chart.png?v=0b2f53702f0a" },
      spots: ["Dam ramp", "Campground ramp", "Red Maple ramp", "Hanna Dr pier", "Bank (other)"],
      species: ["largemouth-bass", "black-crappie", "white-crappie", "bluegill", "channel-catfish", "hybrid-striped-bass"]
    },
    highlandtown: {
      id: "highlandtown",
      name: "Highlandtown Lake",
      short: "Highlandtown",
      area: "Northeast Ohio",
      lat: 40.64, lng: -80.765,
      region: "northeast", owner: "ODNR Division of Wildlife",
      aliases: ["Highlandtown", "Highlandtown Wildlife Area", "Salineville", "Lisbon"],
      pool: {
        // no public lake level or temperature gauge (USGS 403815080450100 Highlandtown Re above the dam is a sampling site)
        src: null, srcName: null,
        temp: null,
        fullPool: 1070,    // ODNR fishing map summer pool (3 ft contours)
        gaugeUrl: null
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/PBZ/50,72/forecast/hourly",
        point: "https://api.weather.gov/points/40.64,-80.765",
        grid: "https://api.weather.gov/gridpoints/PBZ/50,72",
        station: "KBVI",
        stationName: "Beaver Falls, Pa. airport (KBVI)",
        page: "https://forecast.weather.gov/MapClick.php?lat=40.64&lon=-80.765"
      },
      alerts: { zones: "OHC029,OHZ041", counties: "the Highlandtown area" },
      // Highlandtown Lake runs northwest to southeast: winds across it name a shore, winds along it name an end
      push: ["into the south shore", "into the southwest shore", "into the west shore", "toward the northwest end",
        "into the north shore", "into the northeast shore", "into the east shore", "toward the southeast end"],
      map: { data: "NightBiteMapDataHighlandtown", chart: "assets/highlandtown-chart.png?v=484eac6a47f9" },
      spots: ["North ramp", "South ramp", "Bank (other)"],
      species: ["largemouth-bass", "black-crappie", "white-crappie", "bluegill", "yellow-perch", "channel-catfish"]
    },
    punderson: {
      id: "punderson",
      name: "Punderson Lake",
      short: "Punderson",
      area: "Northeast Ohio",
      lat: 41.455, lng: -81.208,
      region: "northeast", owner: "ODNR Ohio State Parks",
      aliases: ["Punderson", "Punderson State Park", "Newbury", "Burton", "Punderson Manor"],
      pool: {
        // no public lake level or temperature gauge (USGS 412718081122600 Punderson Lk at midpoint is a sampling site)
        src: null, srcName: null,
        temp: null,
        fullPool: 1144,    // ODNR fishing map summer pool (5 ft contours)
        gaugeUrl: null
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/CLE/100,65/forecast/hourly",
        point: "https://api.weather.gov/points/41.455,-81.208",
        grid: "https://api.weather.gov/gridpoints/CLE/100,65",
        station: "KBKL",
        stationName: "Cleveland, Burke Lakefront Airport (KBKL)",
        page: "https://forecast.weather.gov/MapClick.php?lat=41.455&lon=-81.208"
      },
      alerts: { zones: "OHC055,OHZ013", counties: "the Punderson area" },
      push: null,      // Punderson Lake runs north to south like Hoover, so the default wording fits
      map: { data: "NightBiteMapDataPunderson", chart: "assets/punderson-chart.png?v=2d4546432478" },
      spots: ["Launch ramp", "Fishing pier", "Bank (other)", "Kayak rental"],
      species: ["largemouth-bass", "bluegill", "channel-catfish"]
    },
    wellington: {
      id: "wellington",
      name: "Wellington Upground Reservoir",
      short: "Wellington",
      area: "Northeast Ohio",
      lat: 41.157, lng: -82.233,
      region: "northeast", owner: "Village of Wellington; ODNR Division of Wildlife fishing agreement",
      aliases: ["Wellington", "Wellington Reservoir", "Wellington Upground", "Jones Road"],
      pool: {
        // no public lake level or temperature gauge (USGS Wellington Re sites are sampling sites)
        src: null, srcName: null,
        temp: null,
        fullPool: 885,    // ODNR fishing map summer pool (3 ft contours)
        gaugeUrl: null
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/CLE/66,48/forecast/hourly",
        point: "https://api.weather.gov/points/41.157,-82.233",
        grid: "https://api.weather.gov/gridpoints/CLE/66,48",
        station: "KLPR",
        stationName: "Lorain / Elyria airport (KLPR)",
        page: "https://forecast.weather.gov/MapClick.php?lat=41.157&lon=-82.233"
      },
      alerts: { zones: "OHC093,OHZ010", counties: "the Wellington area" },
      // Wellington Upground Reservoir is broad, with no long axis: every wind direction names the shore it blows into, like Indian Lake
      push: ["into the south shore", "into the southwest shore", "into the west shore", "into the northwest shore",
        "into the north shore", "into the northeast shore", "into the east shore", "into the southeast shore"],
      map: { data: "NightBiteMapDataWellington", chart: "assets/wellington-chart.png?v=16ed1eac23b1" },
      spots: ["Jones Rd launch", "Bank (other)"],
      species: ["yellow-perch", "largemouth-bass", "smallmouth-bass", "black-crappie", "channel-catfish"]
    },
    kiser: {
      id: "kiser",
      name: "Kiser Lake",
      short: "Kiser",
      area: "West central Ohio",
      lat: 40.19, lng: -83.965,
      region: "central", owner: "ODNR Ohio State Parks",
      aliases: ["Kiser", "Kiser Lake State Park", "St. Paris", "Conover"],
      pool: {
        // no public lake level or temperature gauge (USGS lists sampling sites only, no live data); not a Corps lake
        src: null, srcName: null,
        temp: null,
        fullPool: 1067,    // ODNR fishing map summer pool (3 ft contours)
        gaugeUrl: null
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/ILN/51,89/forecast/hourly",
        point: "https://api.weather.gov/points/40.19,-83.965",
        grid: "https://api.weather.gov/gridpoints/ILN/51,89",
        station: "KI74",
        stationName: "Urbana Grimes Field (KI74)",
        page: "https://forecast.weather.gov/MapClick.php?lat=40.19&lon=-83.965"
      },
      alerts: { zones: "OHC021,OHZ052", counties: "the Kiser area" },
      // Kiser Lake runs northwest to southeast: winds across it name a shore, winds along it name an end
      push: ["into the south shore", "into the southwest shore", "into the west shore", "toward the northwest end",
        "into the north shore", "into the northeast shore", "into the east shore", "toward the southeast end"],
      map: { data: "NightBiteMapDataKiser", chart: "assets/kiser-chart.png?v=6a8043b072f6" },
      spots: ["Main launch ramp", "Nature center launch", "Grandview Heights launch", "Campground launch", "Fishing piers", "Bank (other)"],
      species: ["largemouth-bass", "black-crappie", "white-crappie", "bluegill", "channel-catfish", "hybrid-striped-bass", "yellow-perch"]
    },
    hargus: {
      id: "hargus",
      name: "Hargus Creek Lake",
      short: "Hargus",
      area: "Central Ohio",
      lat: 39.63, lng: -82.882,
      region: "central", owner: "ODNR Ohio State Parks",
      aliases: ["Hargus", "Hargus Lake", "A.W. Marion State Park", "AW Marion", "Circleville"],
      pool: {
        // no public lake level or temperature gauge (USGS lists sampling sites only, no live data); not a Corps lake
        src: null, srcName: null,
        temp: null,
        fullPool: 821.5,    // ODNR fishing map summer pool (5 ft contours)
        gaugeUrl: null
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/ILN/90,67/forecast/hourly",
        point: "https://api.weather.gov/points/39.63,-82.882",
        grid: "https://api.weather.gov/gridpoints/ILN/90,67",
        station: "KLCK",
        stationName: "Rickenbacker Air National Guard Base (KLCK)",
        page: "https://forecast.weather.gov/MapClick.php?lat=39.63&lon=-82.882"
      },
      alerts: { zones: "OHC129,OHZ064", counties: "the Hargus area" },
      // Hargus Creek Lake is broad, with no long axis: every wind direction names the shore it blows into, like Indian Lake
      push: ["into the south shore", "into the southwest shore", "into the west shore", "into the northwest shore",
        "into the north shore", "into the northeast shore", "into the east shore", "into the southeast shore"],
      map: { data: "NightBiteMapDataHargus", chart: "assets/hargus-chart.png?v=f7e976a9db8d" },
      spots: ["Launch ramp", "Marina", "Hargus Lake Trail", "Bank (other)"],
      species: ["largemouth-bass", "black-crappie", "white-crappie", "bluegill", "channel-catfish"]
    },
    stonelick: {
      id: "stonelick",
      name: "Stonelick Lake",
      short: "Stonelick",
      area: "Southwest Ohio",
      lat: 39.22, lng: -84.07,
      region: "southwest", owner: "ODNR Ohio State Parks",
      aliases: ["Stonelick", "Stonelick State Park", "Edenton", "Pleasant Plain"],
      pool: {
        // no public lake level or temperature gauge (USGS lists sampling sites only; the Corps lists a Stonelick location with no data posted)
        src: null, srcName: null,
        temp: null,
        fullPool: 874.2,    // ODNR fishing map summer pool (3 ft contours)
        gaugeUrl: null
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/ILN/51,45/forecast/hourly",
        point: "https://api.weather.gov/points/39.22,-84.07",
        grid: "https://api.weather.gov/gridpoints/ILN/51,45",
        station: "KI69",
        stationName: "Batavia airport (KI69)",
        page: "https://forecast.weather.gov/MapClick.php?lat=39.22&lon=-84.07"
      },
      alerts: { zones: "OHC025,OHZ078", counties: "the Stonelick area" },
      // Stonelick Lake runs roughly east to west: winds across it name a shore, winds along it name an end
      push: ["into the south shore", "toward the southwest end", "toward the west end", "into the northwest shore",
        "into the north shore", "toward the northeast end", "toward the east end", "into the southeast shore"],
      map: { data: "NightBiteMapDataStonelick", chart: "assets/stonelick-chart.png?v=6cae87db00da" },
      spots: ["West ramp", "Campground hand launch", "Accessible pier by the dam", "Sycamore Day Use Area", "Bank (other)"],
      species: ["largemouth-bass", "black-crappie", "white-crappie", "bluegill", "channel-catfish"]
    },
    grant: {
      id: "grant",
      name: "Grant Lake",
      short: "Grant Lake",
      area: "Southwest Ohio",
      lat: 39.006, lng: -83.934,
      region: "southwest", owner: "ODNR Division of Wildlife",
      aliases: ["Grant Lake Wildlife Area", "Mt. Orab", "Mount Orab"],
      pool: {
        // no public lake level or temperature gauge (USGS lists sampling sites only, no live data); not a Corps lake
        src: null, srcName: null,
        temp: null,
        fullPool: null,    // no ODNR fishing map found; no pool elevation
        gaugeUrl: null
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/ILN/56,35/forecast/hourly",
        point: "https://api.weather.gov/points/39.006,-83.934",
        grid: "https://api.weather.gov/gridpoints/ILN/56,35",
        station: "KI69",
        stationName: "Batavia airport (KI69)",
        page: "https://forecast.weather.gov/MapClick.php?lat=39.006&lon=-83.934"
      },
      alerts: { zones: "OHC015,OHZ079", counties: "the Grant Lake area" },
      push: null,      // Grant Lake runs north to south like Hoover, so the default wording fits
      map: { data: "NightBiteMapDataGrant", chart: "assets/grant-chart.png?v=d6c119931438" },
      spots: ["Grant Lake access, SR 68", "Accessible pier, Grant Rd", "Bank (other)"],
      species: ["largemouth-bass", "black-crappie", "white-crappie", "bluegill", "channel-catfish"]
    },
    lakewhite: {
      id: "lakewhite",
      name: "Lake White",
      short: "Lake White",
      area: "Southeast Ohio",
      lat: 39.105, lng: -83.025,
      region: "southeast", owner: "ODNR Ohio State Parks",
      aliases: ["Lake White State Park", "Waverly", "Pee Pee Creek"],
      pool: {
        // no public lake level or temperature gauge (USGS lists sampling sites only, no live data); not a Corps lake
        src: null, srcName: null,
        temp: null,
        fullPool: 573.75,    // ODNR fishing map summer pool (3 ft contours)
        gaugeUrl: null
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/ILN/88,43/forecast/hourly",
        point: "https://api.weather.gov/points/39.105,-83.025",
        grid: "https://api.weather.gov/gridpoints/ILN/88,43",
        station: "KEOP",
        stationName: "Pike airport near Waverly (KEOP)",
        page: "https://forecast.weather.gov/MapClick.php?lat=39.105&lon=-83.025"
      },
      alerts: { zones: "OHC131,OHZ082", counties: "the Lake White area" },
      // Lake White runs northwest to southeast: winds across it name a shore, winds along it name an end
      push: ["into the south shore", "into the southwest shore", "into the west shore", "toward the northwest end",
        "into the north shore", "into the northeast shore", "into the east shore", "toward the southeast end"],
      map: { data: "NightBiteMapDataLakewhite", chart: "assets/lakewhite-chart.png?v=d9f70bf0fff7" },
      spots: ["State park ramp, SR 551", "North launch, SR 552", "Bank (other)"],
      species: ["saugeye", "largemouth-bass", "black-crappie", "white-crappie", "bluegill", "channel-catfish"]
    },
    lakerupert: {
      id: "lakerupert",
      name: "Lake Rupert",
      short: "Rupert",
      area: "Southeast Ohio",
      lat: 39.19, lng: -82.52,
      region: "southeast", owner: "ODNR Division of Wildlife",
      aliases: ["Rupert", "Lake Rupert", "Wellston Wildlife Area", "Hamden", "Wellston"],
      pool: {
        // no public lake level or temperature gauge (USGS lists sampling sites only, no live data); not a Corps lake
        src: null, srcName: null,
        temp: null,
        fullPool: 708,    // ODNR fishing map summer pool (3 ft contours)
        gaugeUrl: null
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/RLX/28,102/forecast/hourly",
        point: "https://api.weather.gov/points/39.19,-82.52",
        grid: "https://api.weather.gov/gridpoints/RLX/28,102",
        station: "KJRO",
        stationName: "Jackson airport (KJRO)",
        page: "https://forecast.weather.gov/MapClick.php?lat=39.19&lon=-82.52"
      },
      alerts: { zones: "OHC163,OHZ084", counties: "the Rupert area" },
      push: null,      // Lake Rupert runs north to south like Hoover, so the default wording fits
      map: { data: "NightBiteMapDataLakerupert", chart: "assets/lakerupert-chart.png?v=575bbb9374a3" },
      spots: ["Wellston Wildlife Area ramp, SR 683", "Bank (other)"],
      species: ["saugeye", "largemouth-bass", "black-crappie", "white-crappie", "channel-catfish", "yellow-perch"]
    },
    jackson: {
      id: "jackson",
      name: "Jackson Lake",
      short: "Jackson Lake",
      area: "Southeast Ohio",
      lat: 38.9, lng: -82.598,
      region: "southeast", owner: "ODNR Ohio State Parks",
      aliases: ["Jackson Lake State Park", "Oak Hill", "McCorkle Rd"],
      pool: {
        // no public lake level or temperature gauge (USGS lists sampling sites only, no live data); not a Corps lake
        src: null, srcName: null,
        temp: null,
        fullPool: 700,    // ODNR fishing map summer pool (3 ft contours)
        gaugeUrl: null
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/RLX/26,89/forecast/hourly",
        point: "https://api.weather.gov/points/38.9,-82.598",
        grid: "https://api.weather.gov/gridpoints/RLX/26,89",
        station: "KJRO",
        stationName: "Jackson airport (KJRO)",
        page: "https://forecast.weather.gov/MapClick.php?lat=38.9&lon=-82.598"
      },
      alerts: { zones: "OHC079,OHZ083", counties: "the Jackson Lake area" },
      push: null,      // Jackson Lake runs north to south like Hoover, so the default wording fits
      map: { data: "NightBiteMapDataJackson", chart: "assets/jackson-chart.png?v=daf394aebdf6" },
      spots: ["State park ramp, McCorkle Rd", "Furnace ramp, SR 279", "Bank (other)"],
      species: ["largemouth-bass", "black-crappie", "white-crappie", "bluegill", "channel-catfish", "muskellunge", "common-carp"]
    },
    wolfrun: {
      id: "wolfrun",
      name: "Wolf Run Lake",
      short: "Wolf Run",
      area: "East central Ohio",
      lat: 39.8, lng: -81.53,
      region: "southeast", owner: "ODNR Ohio State Parks",
      aliases: ["Wolf Run", "Wolf Run State Park", "Caldwell"],
      pool: {
        // no public lake level or temperature gauge (USGS lists sampling sites only, no live data); not a Corps lake
        src: null, srcName: null,
        temp: null,
        fullPool: 798,    // ODNR fishing map summer pool (3 ft contours)
        gaugeUrl: null
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/PBZ/28,32/forecast/hourly",
        point: "https://api.weather.gov/points/39.8,-81.53",
        grid: "https://api.weather.gov/gridpoints/PBZ/28,32",
        station: "KZZV",
        stationName: "Zanesville Municipal Airport (KZZV)",
        page: "https://forecast.weather.gov/MapClick.php?lat=39.8&lon=-81.53"
      },
      alerts: { zones: "OHC121,OHZ068", counties: "the Wolf Run area" },
      // Wolf Run Lake is broad, with no long axis: every wind direction names the shore it blows into, like Indian Lake
      push: ["into the south shore", "into the southwest shore", "into the west shore", "into the northwest shore",
        "into the north shore", "into the northeast shore", "into the east shore", "into the southeast shore"],
      map: { data: "NightBiteMapDataWolfrun", chart: "assets/wolfrun-chart.png?v=93068d6a60fc" },
      spots: ["State park ramp, SR 215", "Bank (other)"],
      species: ["saugeye", "largemouth-bass", "bluegill", "channel-catfish", "yellow-perch"]
    },
    tycoon: {
      id: "tycoon",
      name: "Tycoon Lake",
      short: "Tycoon",
      area: "Southeast Ohio",
      lat: 38.926, lng: -82.351,
      region: "southeast", owner: "ODNR Division of Wildlife",
      aliases: ["Tycoon", "Tycoon Lake Wildlife Area", "Rio Grande", "Tycoon Rd"],
      pool: {
        // no public lake level or temperature gauge (USGS lists sampling sites only, no live data); not a Corps lake
        src: null, srcName: null,
        temp: null,
        fullPool: 616.4,    // ODNR fishing map summer pool (3 ft contours)
        gaugeUrl: null
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/RLX/35,91/forecast/hourly",
        point: "https://api.weather.gov/points/38.926,-82.351",
        grid: "https://api.weather.gov/gridpoints/RLX/35,91",
        station: "KJRO",
        stationName: "Jackson airport (KJRO)",
        page: "https://forecast.weather.gov/MapClick.php?lat=38.926&lon=-82.351"
      },
      alerts: { zones: "OHC053,OHZ086", counties: "the Tycoon area" },
      // Tycoon Lake runs southwest to northeast: winds across it name a shore, winds along it name an end
      push: ["into the south shore", "toward the southwest end", "into the west shore", "into the northwest shore",
        "into the north shore", "toward the northeast end", "into the east shore", "into the southeast shore"],
      map: { data: "NightBiteMapDataTycoon", chart: "assets/tycoon-chart.png?v=a598d96631cd" },
      spots: ["Tycoon Rd ramp and accessible pier", "Bank (other)"],
      species: ["largemouth-bass", "black-crappie", "white-crappie", "bluegill", "channel-catfish"]
    },
    lakehope: {
      id: "lakehope",
      name: "Lake Hope",
      short: "Lake Hope",
      area: "Southeast Ohio",
      lat: 39.328, lng: -82.35,
      region: "southeast", owner: "ODNR Ohio State Parks",
      aliases: ["Lake Hope State Park", "Zaleski", "Zaleski State Forest"],
      pool: {
        // no public lake level or temperature gauge (USGS lists sampling sites only, no live data); not a Corps lake
        src: null, srcName: null,
        temp: null,
        fullPool: null,    // ODNR fishing map (an older scanned map; no pool elevation printed)
        gaugeUrl: null
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/RLX/33,109/forecast/hourly",
        point: "https://api.weather.gov/points/39.328,-82.35",
        grid: "https://api.weather.gov/gridpoints/RLX/33,109",
        station: "KUNI",
        stationName: "Ohio University airport, Albany (KUNI)",
        page: "https://forecast.weather.gov/MapClick.php?lat=39.328&lon=-82.35"
      },
      alerts: { zones: "OHC163,OHZ084", counties: "the Lake Hope area" },
      push: null,      // Lake Hope runs north to south like Hoover, so the default wording fits
      map: { data: "NightBiteMapDataLakehope", chart: "assets/lakehope-chart.png?v=b018be152841" },
      spots: ["SR 278 ramp by the dam", "Bank (other)"],
      species: ["largemouth-bass", "bluegill", "channel-catfish", "yellow-perch"]
    },
    findlayreservoirs: {
      id: "findlayreservoirs",
      name: "Findlay Reservoirs",
      short: "Findlay",
      area: "Northwest Ohio",
      lat: 41.015, lng: -83.575,
      region: "northwest", owner: "City of Findlay",
      aliases: ["Findlay", "Findlay Reservoir", "Findlay Reservoir 1", "Findlay Reservoir 2", "Riverbend"],
      pool: {
        // no public lake level or temperature gauge (USGS lists sampling sites only, no live data); not a Corps lake; the Blanchard River gauge nearby measures the river, not the reservoirs
        src: null, srcName: null,
        temp: null,
        fullPool: 815,    // ODNR fishing map pool (no contour interval printed)
        gaugeUrl: null
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/CLE/21,37/forecast/hourly",
        point: "https://api.weather.gov/points/41.015,-83.575",
        grid: "https://api.weather.gov/gridpoints/CLE/21,37",
        station: "KFDY",
        stationName: "Findlay Airport (KFDY)",
        page: "https://forecast.weather.gov/MapClick.php?lat=41.015&lon=-83.575"
      },
      alerts: { zones: "OHC063,OHZ017", counties: "the Findlay area" },
      // Findlay Reservoirs is broad, with no long axis: every wind direction names the shore it blows into, like Indian Lake
      push: ["into the south shore", "into the southwest shore", "into the west shore", "into the northwest shore",
        "into the north shore", "into the northeast shore", "into the east shore", "into the southeast shore"],
      map: { data: "NightBiteMapDataFindlayreservoirs", chart: "assets/findlayreservoirs-chart.png?v=6c507436c500" },
      spots: ["Reservoir 1 ramp", "Reservoir 2 ramp", "Floating piers", "Dike bank (other)"],
      species: ["walleye", "saugeye", "yellow-perch", "white-bass"]
    },
    bresler: {
      id: "bresler",
      name: "Bresler Reservoir",
      short: "Bresler",
      area: "Northwest Ohio",
      lat: 40.735, lng: -84.235,
      region: "northwest", owner: "City of Lima",
      aliases: ["Bresler", "Lima", "Kemp Rd", "Kemp Road"],
      pool: {
        // no public lake level or temperature gauge (USGS lists sampling sites only, no live data); not a Corps lake
        src: null, srcName: null,
        temp: null,
        fullPool: 850.5,    // ODNR fishing map pool (5 ft contours)
        gaugeUrl: null
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/IWX/101,25/forecast/hourly",
        point: "https://api.weather.gov/points/40.735,-84.235",
        grid: "https://api.weather.gov/gridpoints/IWX/101,25",
        station: "KAOH",
        stationName: "Lima airport (KAOH)",
        page: "https://forecast.weather.gov/MapClick.php?lat=40.735&lon=-84.235"
      },
      alerts: { zones: "OHC003,OHZ025", counties: "the Bresler area" },
      // Bresler Reservoir is broad, with no long axis: every wind direction names the shore it blows into, like Indian Lake
      push: ["into the south shore", "into the southwest shore", "into the west shore", "into the northwest shore",
        "into the north shore", "into the northeast shore", "into the east shore", "into the southeast shore"],
      map: { data: "NightBiteMapDataBresler", chart: "assets/bresler-chart.png?v=09cec0a0120a" },
      spots: ["Kemp Rd ramp", "Agerter Rd lot", "Grubb Rd lots", "Dike bank (other)"],
      species: ["walleye", "yellow-perch", "white-bass"]
    },
    fergusonmetzger: {
      id: "fergusonmetzger",
      name: "Ferguson and Metzger Reservoirs",
      short: "Ferguson & Metzger",
      area: "Northwest Ohio",
      lat: 40.745, lng: -84.04,
      region: "northwest", owner: "City of Lima",
      aliases: ["Ferguson", "Metzger", "Ferguson Reservoir", "Metzger Reservoir", "Lima", "Reservoir Rd"],
      pool: {
        // no public lake level or temperature gauge (USGS lists sampling sites only, no live data); not a Corps lake
        src: null, srcName: null,
        temp: null,
        fullPool: 921,    // ODNR fishing map pool (3 ft contours)
        gaugeUrl: null
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/IWX/108,26/forecast/hourly",
        point: "https://api.weather.gov/points/40.745,-84.04",
        grid: "https://api.weather.gov/gridpoints/IWX/108,26",
        station: "KAOH",
        stationName: "Lima airport (KAOH)",
        page: "https://forecast.weather.gov/MapClick.php?lat=40.745&lon=-84.04"
      },
      alerts: { zones: "OHC003,OHZ025", counties: "the Ferguson & Metzger area" },
      // Ferguson and Metzger Reservoirs is broad, with no long axis: every wind direction names the shore it blows into, like Indian Lake
      push: ["into the south shore", "into the southwest shore", "into the west shore", "into the northwest shore",
        "into the north shore", "into the northeast shore", "into the east shore", "into the southeast shore"],
      map: { data: "NightBiteMapDataFergusonmetzger", chart: "assets/fergusonmetzger-chart.png?v=816292c0879a" },
      spots: ["Reservoir Rd ramps", "North Mumaugh Rd lot", "Bank (other)"],
      species: ["walleye", "saugeye", "yellow-perch", "white-bass", "black-crappie", "largemouth-bass", "smallmouth-bass", "channel-catfish"]
    },
    walborn: {
      id: "walborn",
      name: "Dale Walborn Reservoir",
      short: "Walborn",
      area: "Northeast Ohio",
      lat: 40.9808, lng: -81.1841,
      region: "northeast", owner: "City of Alliance; Stark Parks manages the reservoir; fishery managed by ODNR Division of Wildlife",
      aliases: ["Walborn Reservoir", "Walborn"],
      pool: {
        // no public gauge: the site says so and fetches nothing (tools/new-lake.py)
        src: null,
        srcName: null,
        temp: null,
        fullPool: 1093.5,
        gaugeUrl: null
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/CLE/103,43/forecast/hourly",
        point: "https://api.weather.gov/points/40.9808,-81.1841",
        grid: "https://api.weather.gov/gridpoints/CLE/103,43",
        station: "KCAK",
        stationName: "Akron Canton Regional Airport (KCAK)",
        page: "https://forecast.weather.gov/MapClick.php?lat=40.9808&lon=-81.1841"
      },
      alerts: { zones: "OHC151,OHZ032", counties: "the Walborn area" },
      push: null,
      map: { data: "NightBiteMapDataWalborn", chart: "assets/walborn-chart.png?v=68a6cdd98471" },
      spots: ["Walborn Marina ramp"],
      species: ["hybrid-striped-bass", "channel-catfish", "white-crappie", "black-crappie", "largemouth-bass", "yellow-perch"]
    },
    deercreekalliance: {
      id: "deercreekalliance",
      name: "Deer Creek Reservoir near Alliance",
      short: "Deer Creek near Alliance",
      area: "Northeast Ohio",
      lat: 40.97635, lng: -81.13087,
      region: "northeast", owner: null,
      aliases: ["Deer Creek Reservoir near Alliance", "Deer Creek Reservoir Alliance"],
      pool: {
        // no public gauge: the site says so and fetches nothing (tools/new-lake.py)
        src: null,
        srcName: null,
        temp: null,
        fullPool: 1037,
        gaugeUrl: null
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/CLE/105,43/forecast/hourly",
        point: "https://api.weather.gov/points/40.97635,-81.13087",
        grid: "https://api.weather.gov/gridpoints/CLE/105,43",
        station: "KCAK",
        stationName: "Akron Canton Regional Airport (KCAK)",
        page: "https://forecast.weather.gov/MapClick.php?lat=40.97635&lon=-81.13087"
      },
      alerts: { zones: "OHC151,OHZ032", counties: "the Deer Creek near Alliance area" },
      push: null,
      map: { data: "NightBiteMapDataDeercreekalliance", chart: "assets/deercreekalliance-chart.png?v=8798f0bd2f1b" },
      spots: ["Deer Creek Reservoir boat launch"],
      species: ["largemouth-bass", "black-crappie", "white-crappie", "channel-catfish"]
    },
    belmontlake: {
      id: "belmontlake",
      name: "Belmont Lake",
      short: "Belmont Lake",
      area: "East and Southeast Ohio",
      lat: 40.04257, lng: -81.0193,
      region: "southeast", owner: null,
      aliases: ["Belmont Lake", "Barkcamp State Park"],
      pool: {
        // no public gauge: the site says so and fetches nothing (tools/new-lake.py)
        src: null,
        srcName: null,
        temp: null,
        fullPool: 1085,
        gaugeUrl: null
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/PBZ/44,44/forecast/hourly",
        point: "https://api.weather.gov/points/40.04257,-81.0193",
        grid: "https://api.weather.gov/gridpoints/PBZ/44,44",
        station: "KHLG",
        stationName: "Wheeling airport (KHLG)",
        page: "https://forecast.weather.gov/MapClick.php?lat=40.04257&lon=-81.0193"
      },
      alerts: { zones: "OHC013,OHZ059", counties: "the Belmont Lake area" },
      push: null,
      map: { data: "NightBiteMapDataBelmontlake", chart: "assets/belmontlake-chart.png?v=0674f840f385" },
      spots: ["Belmont Lake boat ramp"],
      species: ["largemouth-bass", "bluegill", "channel-catfish", "white-crappie", "black-crappie", "saugeye", "yellow-perch", "white-bass"]
    },
    chippewalake: {
      id: "chippewalake",
      name: "Chippewa Lake",
      short: "Chippewa Lake",
      area: "Northeast Ohio",
      lat: 41.0665, lng: -81.91048,
      region: "northeast", owner: null,
      aliases: ["Chippewa Lake", "Chippewa Lake Park"],
      pool: {
        // no public gauge: the site says so and fetches nothing (tools/new-lake.py)
        src: null,
        srcName: null,
        temp: null,
        fullPool: 987,
        gaugeUrl: null
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/CLE/78,45/forecast/hourly",
        point: "https://api.weather.gov/points/41.0665,-81.91048",
        grid: "https://api.weather.gov/gridpoints/CLE/78,45",
        station: "KBJJ",
        stationName: "Wooster airport (KBJJ)",
        page: "https://forecast.weather.gov/MapClick.php?lat=41.0665&lon=-81.91048"
      },
      alerts: { zones: "OHC103,OHZ020", counties: "the Chippewa Lake area" },
      push: null,
      map: { data: "NightBiteMapDataChippewalake", chart: "assets/chippewalake-chart.png?v=40116bf07ae4" },
      spots: ["Chippewa Lake boat launch"],
      species: ["largemouth-bass", "bluegill", "black-crappie", "white-crappie", "saugeye"]      // Where to Fish: largemouth bass, bluegill, black crappie, white crappie; saugeye from ODNR stocking 2025 and 2026
    },
    willscreek: {
      id: "willscreek",
      name: "Wills Creek Lake",
      short: "Wills Creek",
      area: "East and Southeast Ohio",
      lat: 40.15626, lng: -81.81438,
      region: "southeast", owner: "Muskingum Watershed Conservancy District",
      aliases: ["Wills Creek", "Wills Creek Lake", "Wills Creek Reservoir"],
      pool: {
        // Army Corps CWMS LRH WillsCr-Lake.Elev.Inst.15Minutes.0.OBS (tools/new-lake.py)
        src: "cwms",
        srcName: "USACE",
        office: "LRH",
        ts: "WillsCr-Lake.Elev.Inst.15Minutes.0.OBS",
        temp: null,
        fullPool: 742,
        gaugeUrl: "https://water.usace.army.mil/overview/lrh/locations/willscr",
        snapshot: { line: "744.67 ft · no temp · ~2.7 ft above full pool", at: "2026-12-29T16:45:00-05:00", when: "2026-12-29 16:45 ET" }
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/PBZ/16,47/forecast/hourly",
        point: "https://api.weather.gov/points/40.15626,-81.81438",
        grid: "https://api.weather.gov/gridpoints/PBZ/16,47",
        station: "KZZV",
        stationName: "Zanesville Municipal Airport (KZZV)",
        page: "https://forecast.weather.gov/MapClick.php?lat=40.15626&lon=-81.81438"
      },
      alerts: { zones: "OHC031,OHZ048", counties: "the Wills Creek area" },
      push: null,
      map: { data: "NightBiteMapDataWillscreek", chart: "assets/willscreek-chart.png?v=82f56ee97b5b" },
      spots: ["Wills Creek boat ramp"],
      species: ["largemouth-bass", "channel-catfish", "black-crappie", "white-crappie", "saugeye", "white-bass"]      // Where to Fish; spotted bass left off, no species page
    },
    findleylake: {
      id: "findleylake",
      name: "Findley Lake",
      short: "Findley Lake",
      area: "Northeast Ohio",
      lat: 41.13144, lng: -82.2114,
      region: "northeast", owner: "ODNR Ohio State Parks",
      aliases: ["Findley Lake", "Findley State Park"],
      pool: {
        // no public gauge: the site says so and fetches nothing (tools/new-lake.py)
        src: null,
        srcName: null,
        temp: null,
        fullPool: 880,
        gaugeUrl: null
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/CLE/67,47/forecast/hourly",
        point: "https://api.weather.gov/points/41.13144,-82.2114",
        grid: "https://api.weather.gov/gridpoints/CLE/67,47",
        station: "KLPR",
        stationName: "Lorain / Elyria airport (KLPR)",
        page: "https://forecast.weather.gov/MapClick.php?lat=41.13144&lon=-82.2114"
      },
      alerts: { zones: "OHC093,OHZ010", counties: "the Findley Lake area" },
      push: null,
      map: { data: "NightBiteMapDataFindleylake", chart: "assets/findleylake-chart.png?v=0c70f7fbc80f" },
      spots: ["Main boat ramp", "Campground boat ramp"],
      species: ["channel-catfish", "largemouth-bass", "smallmouth-bass", "white-crappie", "bluegill"]      // Where to Fish: channel catfish, largemouth bass, smallmouth bass, white crappie; bluegill named on the ODNR park page
    },
    lakesnowden: {
      id: "lakesnowden",
      name: "Lake Snowden",
      short: "Lake Snowden",
      area: "Southeast Ohio",
      lat: 39.24423, lng: -82.19272,
      region: "southeast", owner: "Hocking College",
      aliases: ["Lake Snowden"],
      pool: {
        // no public gauge: the site says so and fetches nothing (tools/new-lake.py)
        src: null,
        srcName: null,
        temp: null,
        fullPool: 739,
        gaugeUrl: null
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/RLX/39,105/forecast/hourly",
        point: "https://api.weather.gov/points/39.24423,-82.19272",
        grid: "https://api.weather.gov/gridpoints/RLX/39,105",
        station: "KUNI",
        stationName: "Ohio University airport (KUNI)",
        page: "https://forecast.weather.gov/MapClick.php?lat=39.24423&lon=-82.19272"
      },
      alerts: { zones: "OHC009,OHZ075", counties: "the Lake Snowden area" },
      push: null,
      map: { data: "NightBiteMapDataLakesnowden", chart: "assets/lakesnowden-chart.png?v=843d6e9f7cf8" },
      spots: ["Lake Snowden boat ramp"],
      species: ["channel-catfish", "largemouth-bass", "saugeye", "white-crappie"]
    },
    forkedrun: {
      id: "forkedrun",
      name: "Forked Run Lake",
      short: "Forked Run",
      area: "Southeast Ohio",
      lat: 39.092, lng: -81.76921,
      region: "southeast", owner: "ODNR Ohio State Parks",
      aliases: ["Forked Run Lake", "Forked Run State Park"],
      pool: {
        // no public gauge: the site says so and fetches nothing (tools/new-lake.py)
        src: null,
        srcName: null,
        temp: null,
        fullPool: null,
        gaugeUrl: null
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/RLX/54,100/forecast/hourly",
        point: "https://api.weather.gov/points/39.092,-81.76921",
        grid: "https://api.weather.gov/gridpoints/RLX/54,100",
        station: "KPKB",
        stationName: "Parkersburg airport (KPKB)",
        page: "https://forecast.weather.gov/MapClick.php?lat=39.092&lon=-81.76921"
      },
      alerts: { zones: "OHC105,OHZ085", counties: "the Forked Run area" },
      push: null,
      map: { data: "NightBiteMapDataForkedrun", chart: "assets/forkedrun-chart.png?v=9260bfd54bfc" },
      spots: ["Boat ramp at the dam", "Curtis Hollow Road ramp"],
      species: ["black-crappie", "channel-catfish", "largemouth-bass", "white-crappie"]
    },
    springfieldlake: {
      id: "springfieldlake",
      name: "Springfield Lake near Akron",
      short: "Springfield Lake",
      area: "Northeast Ohio",
      lat: 41.02305, lng: -81.43909,
      region: "northeast", owner: null,
      aliases: ["Springfield Lake", "Springfield Lake near Akron"],
      pool: {
        // no public gauge: the site says so and fetches nothing (tools/new-lake.py)
        src: null,
        srcName: null,
        temp: null,
        fullPool: 1075.37,
        gaugeUrl: null
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/CLE/94,44/forecast/hourly",
        point: "https://api.weather.gov/points/41.02305,-81.43909",
        grid: "https://api.weather.gov/gridpoints/CLE/94,44",
        station: "KAKR",
        stationName: "Akron Fulton airport (KAKR)",
        page: "https://forecast.weather.gov/MapClick.php?lat=41.02305&lon=-81.43909"
      },
      alerts: { zones: "OHC153,OHZ021", counties: "the Springfield Lake area" },
      push: null,
      map: { data: "NightBiteMapDataSpringfieldlake", chart: "assets/springfieldlake-chart.png?v=ce17aee3e38e" },
      spots: ["Dodds Lakefront Park ramp", "Northwest ramp, Danfield Road"],
      species: ["black-crappie", "bluegill", "channel-catfish", "largemouth-bass", "smallmouth-bass", "white-crappie", "walleye"]
    },
    rushcreek: {
      id: "rushcreek",
      name: "Rush Creek Lake",
      short: "Rush Creek",
      area: "Southeast Ohio",
      lat: 39.79011, lng: -82.4109,
      region: "southeast", owner: "Rush Creek Conservancy District",
      aliases: ["Rush Creek Lake", "Rush Creek Reservoir"],
      pool: {
        // no public gauge: the site says so and fetches nothing (tools/new-lake.py)
        src: null,
        srcName: null,
        temp: null,
        fullPool: 930,
        gaugeUrl: null
      },
      nws: {
        hourly: "https://api.weather.gov/gridpoints/ILN/106,75/forecast/hourly",
        point: "https://api.weather.gov/points/39.79011,-82.4109",
        grid: "https://api.weather.gov/gridpoints/ILN/106,75",
        station: "KLHQ",
        stationName: "Lancaster airport (KLHQ)",
        page: "https://forecast.weather.gov/MapClick.php?lat=39.79011&lon=-82.4109"
      },
      alerts: { zones: "OHC045,OHZ065", counties: "the Rush Creek area" },
      push: null,
      map: { data: "NightBiteMapDataRushcreek", chart: "assets/rushcreek-chart.png?v=688f6e5bd1a0" },
      spots: ["Rush Creek Lake boat ramp"],
      species: ["black-crappie", "bluegill", "channel-catfish", "largemouth-bass", "white-crappie"]
    }
  };
  var ORDER = ["hoover", "alum", "buckeye", "oshaughnessy", "griggs", "indian", "delaware", "deercreek", "madison", "knox", "clearfork", "seneca", "dillon", "logan", "saltfork", "burroak", "dow", "mosquito", "berlin", "westbranch", "pymatuning", "milton", "leesville", "grandlakestmarys", "caesarcreek", "eastfork", "cjbrown", "rockyfork", "ladue", "paintcreek", "portagelakes", "mogadore", "loramie", "nimisila", "cowan", "acton", "tappan", "piedmont", "clendening", "atwood", "charlesmill", "pleasanthill", "beachcity", "wingfoot", "eastbranch", "guilford", "highlandtown", "punderson", "wellington", "kiser", "hargus", "stonelick", "grant", "lakewhite", "lakerupert", "jackson", "wolfrun", "tycoon", "lakehope", "findlayreservoirs", "bresler", "fergusonmetzger", "walborn", "deercreekalliance", "belmontlake", "chippewalake", "willscreek", "findleylake", "lakesnowden", "forkedrun", "springfieldlake", "rushcreek"];
  // picker regions, in this order (js/lake-picker.js). A region with no lakes yet is hidden. Every lake above sets
  // region to one of these ids; lat and lng above (the lake's NWS forecast point, on the water) give Near me distances.
  var REGIONS = [
    { id: "central", name: "Central Ohio" },
    { id: "southeast", name: "East and Southeast Ohio" },
    { id: "northeast", name: "Northeast Ohio" },
    { id: "northwest", name: "Northwest Ohio" },
    { id: "southwest", name: "Southwest Ohio" },
    { id: "erie", name: "Lake Erie" }
  ];
  // display names for the species ids above (the log's species lists use these)
  var SPECIES = {
    "channel-catfish": "Channel catfish", "blue-catfish": "Blue catfish", "flathead-catfish": "Flathead catfish",
    "largemouth-bass": "Largemouth bass", "smallmouth-bass": "Smallmouth bass", "black-crappie": "Black crappie",
    "white-crappie": "White crappie", "bluegill": "Bluegill / sunfish", "white-bass": "White bass",
    "hybrid-striped-bass": "Hybrid striped bass", "saugeye": "Saugeye", "walleye": "Walleye", "common-carp": "Common carp",
    "longnose-gar": "Longnose gar", "muskellunge": "Muskellunge", "yellow-perch": "Yellow perch", "bullhead": "Bullhead", "northern-pike": "Northern pike", "rock-bass": "Rock bass"
  };
  var KEY = "nb-lake";

  function valid(id) { return Object.prototype.hasOwnProperty.call(LAKES, id) ? id : null; }

  // site root, so pages in species/ and alum/ can find assets (lakes.js is always loaded as <root>/js/lakes.js)
  var BASE = "";
  try { BASE = document.currentScript.src.replace(/js\/lakes\.js(\?.*)?$/, ""); } catch (e) {}
  // pages that show "what's biting" (species, ice) mark this script tag data-biting, so the active lake's set starts
  // loading here in <head> and is usually in place before the page's own scripts ask for it
  var wantsBiting = false;
  try { wantsBiting = document.currentScript.hasAttribute("data-biting"); } catch (e) {}
  // a lake's home page: <id>/ for every lake (the site root is the water picker)
  function homeFor(lake) { return BASE + lake + "/"; }

  var homeMeta = document.querySelector('meta[name="nb-home"]');
  var homeLake = homeMeta ? valid(homeMeta.getAttribute("content")) : null;   // set on the lake home pages only
  var atRoot = !!document.querySelector('meta[name="nb-root"]');               // the water picker at the site root
  var fromUrl = null, stored = null, pick = false, browse = false;
  try { var qs = new URLSearchParams(location.search); fromUrl = valid(qs.get("lake")); pick = qs.has("pick"); browse = qs.has("browse"); } catch (e) {}
  try { stored = valid(localStorage.getItem(KEY)); } catch (e) {}
  // "Just browsing" on the picker opens hoover/?browse: look around without saving it as your water. The flag lives in
  // this tab (sessionStorage) so in-page links on that home page don't save it either; opening any other water ends it.
  var browsing = false;
  try {
    if (homeLake && browse) sessionStorage.setItem("nb-browse", homeLake);
    browsing = !!homeLake && sessionStorage.getItem("nb-browse") === homeLake;
    if (homeLake && !browsing) sessionStorage.removeItem("nb-browse");
  } catch (e) { browsing = !!homeLake && browse; }
  var id = homeLake || fromUrl || stored || "hoover";
  var chosen = !!((homeLake && !browsing) || fromUrl || stored);   // false until this device has picked a water
  if (id !== stored && (fromUrl || (homeLake && !browsing))) { try { localStorage.setItem(KEY, id); } catch (e) {} }

  // the water picker with a water already chosen: open that lake's own address instead (?pick shows the picker)
  if (atRoot && (fromUrl || stored) && !pick && BASE) {
    try { location.replace(homeFor(id) + location.hash); } catch (e) {}
  }

  // keep the address bar honest: a lake's home page has no ?lake=; elsewhere ?lake= for every lake but Hoover
  try {
    var u = new URL(location.href), had = u.searchParams.get("lake"), hadBrowse = u.searchParams.has("browse");
    if (id === "hoover" || homeLake || atRoot) u.searchParams.delete("lake"); else u.searchParams.set("lake", id);
    if (homeLake) u.searchParams.delete("browse");
    if (had !== u.searchParams.get("lake") || (hadBrowse && homeLake)) history.replaceState(history.state, "", u.href);
  } catch (e) {}

  var root = document.documentElement;
  root.setAttribute("data-lake", id);
  // hide every other lake's blocks (data-for, data-lakes) before first paint; generated from the id, so a new lake needs no CSS
  try {
    var hide = document.createElement("style");
    hide.textContent = 'html[data-lake="' + id + '"] [data-for]:not([data-for~="' + id + '"]),html[data-lake="' + id + '"] [data-lakes]:not([data-lakes~="' + id + '"]){display:none!important}';
    (document.head || root).appendChild(hide);
  } catch (e) {}
  root.style.setProperty("--lake-short", '"' + LAKES[id].short + '"');

  // same page, other lake (the picker navigates here; a cross-document view transition fades between them).
  // On a home page that is the other lake's home page.
  function hrefFor(next) {
    if (homeLake) return homeFor(next);
    var u = new URL(location.href);
    if (next === "hoover") u.searchParams.delete("lake"); else u.searchParams.set("lake", next);
    return u.href;
  }
  // storage keys: Hoover keeps its original names, other lakes get a suffix so readings never mix
  function key(base) { return id === "hoover" ? base : base + "-" + id; }

  // Corps of Engineers lake level (CWMS Data API, public, CORS open) for lakes with pool.src "cwms".
  // Resolves to [{ t, v, iso }] oldest first, values rounded to 0.01 ft. Provisional, like USGS IV data.
  function cwmsFor(lake, hours) {
    var P = LAKES[lake].pool;
    var begin = new Date(Date.now() - hours * 36e5).toISOString().replace(/\.\d+Z$/, "Z");
    var url = "https://cwms-data.usace.army.mil/cwms-data/timeseries?office=" + P.office + "&name=" + encodeURIComponent(P.ts) +
      "&begin=" + begin + "&page-size=1000";
    return getJson(url, 8000, { Accept: "application/json;version=2" }).then(function (j) {
        var out = [];
        (j.values || []).forEach(function (row) {
          var v = row && row[1];
          if (typeof v === "number" && isFinite(v) && v > 0) out.push({ t: row[0], v: Math.round(v * 100) / 100, iso: new Date(row[0]).toISOString() });
        });
        return out;
      });
  }
  function cwms(hours) { return cwmsFor(id, hours); }

  // Corps release flow for a named CWMS series. Same request pattern as cwmsFor, with English units.
  // Keeps a zero release. Resolves { value, dateTime, units } or null.
  function cwmsRelease(office, name, hours) {
    var begin = new Date(Date.now() - (hours || 6) * 36e5).toISOString().replace(/\.\d+Z$/, "Z");
    var url = "https://cwms-data.usace.army.mil/cwms-data/timeseries?office=" + encodeURIComponent(office) +
      "&name=" + encodeURIComponent(name) + "&unit=EN&begin=" + begin + "&page-size=1000";
    return getJson(url, 8000, { Accept: "application/json;version=2" }).then(function (j) {
      var last = null;
      (j.values || []).forEach(function (row) {
        var v = row && row[1];
        if (typeof v === "number" && isFinite(v) && v >= 0) last = row;
      });
      if (!last) return null;
      return { value: last[1], dateTime: new Date(last[0]).toISOString(), units: String(j.units || "") };
    });
  }

  // USACE outflow water temperature (pool.outflow: CWMS office + time series, hourly or 15 minute). Asked for in
  // English units; a series that comes back in C is converted. The newest reading of the last few hours, or null.
  // Labelled "outflow" wherever it shows; js/usgs.js never hands it to the bite rating as lake surface temperature.
  function outflowTemp(lake, hours) {
    var O = LAKES[lake] && LAKES[lake].pool && LAKES[lake].pool.outflow;
    if (!O) return Promise.resolve(null);
    var begin = new Date(Date.now() - (hours || 6) * 36e5).toISOString().replace(/\.\d+Z$/, "Z");
    var url = "https://cwms-data.usace.army.mil/cwms-data/timeseries?office=" + O.office + "&name=" + encodeURIComponent(O.ts) +
      "&unit=EN&begin=" + begin + "&page-size=1000";
    return getJson(url, 8000, { Accept: "application/json;version=2" }).then(function (j) {
        var c = /^(C|degC|celsius)$/i.test(String(j.units || "")), last = null;
        (j.values || []).forEach(function (row) {
          var v = row && row[1];
          if (typeof v === "number" && isFinite(v)) last = row;
        });
        if (!last) return null;
        var f = c ? last[1] * 9 / 5 + 32 : last[1];
        if (f < 28 || f > 100) return null;   // not a water temperature: show nothing rather than a bad number
        return { f: Math.round(f * 10) / 10, c: Math.round((f - 32) * 5 / 9 * 10) / 10, dateTime: new Date(last[0]).toISOString() };
      });
  }

  // USGS lake gauges (Hoover, Buckeye Lake, O'Shaughnessy, Griggs, Indian Lake). The legacy WaterServices IV API (waterservices.usgs.gov/nwis/iv) slows down
  // from Nov. 16, 2026 and is switched off Feb. 22, 2027 (DATA-SOURCES.md). So every reading asks the new USGS Water
  // Data API first (api.waterdata.usgs.gov/ogcapi, public, CORS open, no key) and only tries the legacy API if the
  // new one errors, rate limits or takes longer than 8 seconds. Both give the same provisional readings; the legacy
  // fallback can be deleted after Feb. 22, 2027. window.NightBiteUsgsVia says which one answered last (for testing).
  var USGS_API = "https://api.waterdata.usgs.gov/ogcapi/v1/collections/";
  var USGS_IV = "https://waterservices.usgs.gov/nwis/iv/?format=json&sites=";
  function getJson(url, ms, headers) {
    var ctl = ms && window.AbortController ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, ms) : 0;
    var opts = {};
    if (ctl) opts.signal = ctl.signal;
    if (headers) opts.headers = headers;
    return fetch(url, Object.keys(opts).length ? opts : undefined)
      .then(function (r) { if (!r.ok) throw new Error("http " + r.status); return r.json(); })
      .then(function (j) { clearTimeout(timer); return j; }, function (e) { clearTimeout(timer); throw e; });
  }
  function num(v) { var n = parseFloat(v); return isFinite(n) && n > -9999 ? n : null; }
  function via(which, x) { window.NightBiteUsgsVia = which; return x; }
  // legacy IV JSON: { code: [{ value, dateTime }] } oldest first
  function ivSeries(json) {
    var out = {}, ts = (json && json.value && json.value.timeSeries) || [];
    ts.forEach(function (s) {
      try {
        var code = String(s.variable.variableCode[0].value), list = [];
        (s.values[0].value || []).forEach(function (v) { var n = num(v.value); if (n !== null) list.push({ value: n, dateTime: v.dateTime }); });
        out[code] = list;
      } catch (e) {}
    });
    return out;
  }
  // latest reading per parameter code: { "62614": { value, dateTime }, "00010": {...} }; a code with no reading is left out
  function usgsLatest(site, codes) {
    var url = USGS_API + "latest-continuous/items?f=json&monitoring_location_id=USGS-" + site + "&parameter_code=" + codes.join(",") +
      "&skipGeometry=true&properties=parameter_code,time,value";
    return getJson(url, 8000).then(function (j) {
      var out = {};
      (j.features || []).forEach(function (f) {
        var p = f && f.properties, n = p && num(p.value);
        if (n === null || !p.time) return;
        var prev = out[p.parameter_code];
        if (!prev || new Date(p.time) > new Date(prev.dateTime)) out[p.parameter_code] = { value: n, dateTime: p.time };
      });
      if (!out[codes[0]]) throw new Error("no reading");
      return via("ogcapi", out);
    }).catch(function () {
      return getJson(USGS_IV + site + "&parameterCd=" + codes.join(","), 12000).then(function (j) {   // the legacy API gets a timeout too
        var s = ivSeries(j), out = {};
        codes.forEach(function (c) { if (s[c] && s[c].length) out[c] = s[c][s[c].length - 1]; });
        return via("waterservices", out);
      });
    });
  }
  // one parameter over the last `days` days: [{ t, v, iso }] oldest first, the same shape as cwmsFor()
  function usgsSeries(site, code, days) {
    var url = USGS_API + "continuous/items?f=json&monitoring_location_id=USGS-" + site + "&parameter_code=" + code +
      "&time=P" + days + "D&skipGeometry=true&properties=time,value&limit=5000";
    function pts(list) { return list.map(function (r) { return { t: new Date(r.dateTime).valueOf(), v: r.value, iso: r.dateTime }; }); }
    return getJson(url, 8000).then(function (j) {
      var list = [];
      (j.features || []).forEach(function (f) { var p = f && f.properties, n = p && num(p.value); if (n !== null && p.time) list.push({ value: n, dateTime: p.time }); });
      if (!list.length) throw new Error("no readings");
      list.sort(function (a, b) { return new Date(a.dateTime) - new Date(b.dateTime); });
      return via("ogcapi", pts(list));
    }).catch(function () {
      return getJson(USGS_IV + site + "&parameterCd=" + code + "&period=P" + days + "D", 12000).then(function (j) {
        return via("waterservices", pts(ivSeries(j)[code] || []));
      });
    });
  }

  // per-lake data files: "what's biting" (js/biting/<id>.js, split from .github/build-inputs/biting-data.js and biting-data-lakes.js
  // by tools/biting-split.py) and the map data (js/hoover-map-data.js, js/lake-map-data-<id>.js). One rule for every
  // lake, so a new lake needs no edits here.
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function bitingVar(lake) { return lake === "hoover" ? "NightBiteBiting" : "NightBiteBiting" + cap(lake); }
  // one lake's "what's biting" set, loaded once on demand (precached with the lake home, so it works offline).
  // Resolves to the data, or null when the lake has no set or the file can't load.
  var bitingLoads = {};
  function biting(lake) {
    var key = bitingVar(lake);
    if (window[key]) return Promise.resolve(window[key]);
    if (!bitingLoads[lake]) bitingLoads[lake] = new Promise(function (ok) {
      var sc = document.createElement("script");
      sc.src = BASE + "js/biting/" + lake + ".js";
      sc.onload = function () { ok(window[key] || null); };
      sc.onerror = function () { delete bitingLoads[lake]; ok(null); };
      document.head.appendChild(sc);
    });
    return bitingLoads[lake];
  }
  function mapFile(lake) { return lake === "hoover" ? "hoover-map-data.js" : "lake-map-data-" + lake + ".js"; }

  // a saved spot name as the page shows it now (old Hoover ramp spellings map to the official names)
  function spotName(lake, name) {
    var al = LAKES[lake || "hoover"] && LAKES[lake || "hoover"].spotAliases;
    return (al && name && Object.prototype.hasOwnProperty.call(al, name)) ? al[name] : name;
  }

  // Latest readings for several USGS sites in one Water Data API call. No legacy waterservices fallback.
  // Resolves to { site: { code: { value, dateTime } } }.
  function usgsLatestMany(sites, codes) {
    var ids = sites.map(function (s) { return "USGS-" + s; }).join(",");
    var url = USGS_API + "latest-continuous/items?f=json&monitoring_location_id=" + ids +
      "&parameter_code=" + codes.join(",") + "&skipGeometry=true&properties=monitoring_location_id,parameter_code,time,value";
    return getJson(url, 8000).then(function (j) {
      var out = {};
      (j.features || []).forEach(function (f) {
        var p = f && f.properties, n = p && num(p.value);
        if (n === null || !p.time || !p.monitoring_location_id) return;
        var site = String(p.monitoring_location_id).replace(/^USGS-/, "");
        if (!out[site]) out[site] = {};
        var prev = out[site][p.parameter_code];
        if (!prev || new Date(p.time) > new Date(prev.dateTime)) out[site][p.parameter_code] = { value: n, dateTime: p.time };
      });
      return out;
    });
  }

  // Confirmed USGS sensors at the dam or just below it. Not lake surface. Not used by the bite rating.
  var DAM = {
    hoover: { flow: { site: "03228500", label: "Dam outflow" } },
    alum: { flow: { site: "03228805", label: "Dam outflow" } },
    oshaughnessy: { flow: { site: "03221000", label: "Dam outflow" }, temp: { site: "03220510", label: "Water temperature at the dam" } },
    delaware: { flow: { site: "03225500", label: "Dam outflow" } },
    seneca: { flow: { site: "03141500", label: "Dam outflow" } },
    mosquito: { flow: { site: "03095500", label: "Dam outflow" }, temp: { site: "03095500", label: "Water temperature below the dam" } },
    berlin: { flow: { site: "03090500", label: "Dam outflow" }, temp: { site: "03090500", label: "Water temperature below the dam" } },
    westbranch: { flow: { site: "03092460", label: "Dam outflow" }, temp: { site: "03092460", label: "Water temperature below the dam" } },
    pymatuning: { flow: { site: "03101500", label: "Outflow at the dam" } },
    milton: { flow: { site: "03091500", label: "Dam outflow" }, temp: { site: "03091500", label: "Water temperature below the dam" } },
    leesville: { flow: { site: "03120500", label: "Dam outflow" } },
    grandlakestmarys: { flow: { site: "03322485", label: "West outlet outflow" } },
    caesarcreek: { temp: { site: "03242350", label: "Water temperature below the dam" } },
    cjbrown: { temp: { site: "03268100", label: "Water temperature below the dam" } },
    portagelakes: { flow: { site: "410121081330300", label: "Long Lake feeder gate" } },
    tappan: { flow: { site: "03128500", label: "Dam outflow" } },
    piedmont: { flow: { site: "03126000", label: "Dam outflow" } },
    clendening: { flow: { site: "03126910", label: "Dam outflow" } },
    atwood: { flow: { site: "03121500", label: "Dam outflow" } },
    deercreek: { flow: { cwms: { office: "LRH", ts: "DeerCr-Outflow.Flow.Inst.15Minutes.0.OBS" }, label: "Dam outflow", url: "https://water.usace.army.mil/overview/lrh/locations/deercr", credit: "USACE" } },
    dillon: { flow: { cwms: { office: "LRH", ts: "Dillon-Outflow.Flow.Inst.15Minutes.0.OBS" }, label: "Dam outflow", url: "https://water.usace.army.mil/overview/lrh/locations/dillon", credit: "USACE" } },
    burroak: { flow: { cwms: { office: "LRH", ts: "TomJenkins-Outflow.Flow.Inst.15Minutes.0.OBS" }, label: "Dam outflow", url: "https://water.usace.army.mil/overview/lrh/locations/tomjenkins", credit: "USACE" } },
    paintcreek: { flow: { cwms: { office: "LRH", ts: "PaintCr-Outflow.Flow.Inst.15Minutes.0.OBS" }, label: "Dam outflow", url: "https://water.usace.army.mil/office/lrh/project/paintcr", credit: "USACE" } },
    charlesmill: { flow: { cwms: { office: "LRH", ts: "CharlesMill-Outflow.Flow.Inst.15Minutes.0.OBS" }, label: "Dam outflow", url: "https://water.usace.army.mil/office/lrh/basin/mus", credit: "USACE" } },
    pleasanthill: { flow: { cwms: { office: "LRH", ts: "PleasantHill-Outflow.Flow.Inst.15Minutes.0.OBS" }, label: "Dam outflow", url: "https://water.usace.army.mil/office/lrh/basin/mus", credit: "USACE" } },
    beachcity: { flow: { cwms: { office: "LRH", ts: "BeachCity-Outflow.Flow.Inst.15Minutes.0.OBS" }, label: "Dam outflow", url: "https://water.usace.army.mil/office/lrh/basin/mus", credit: "USACE" } }
  };

  window.NightBiteLakes = { all: LAKES, order: ORDER, regions: REGIONS, speciesNames: SPECIES, storageKey: KEY, hrefFor: hrefFor, homeFor: homeFor, base: BASE, cwmsFor: cwmsFor,
    usgsLatest: usgsLatest, usgsLatestMany: usgsLatestMany, dam: DAM, cwmsRelease: cwmsRelease, usgsSeries: usgsSeries, bitingVar: bitingVar, biting: biting, mapFile: mapFile, spotName: spotName };
  window.NightBiteLake = { id: id, cfg: LAKES[id], key: key, cwms: cwms, outflow: function (h) { return outflowTemp(id, h); }, home: homeLake, chosen: chosen, root: atRoot, browsing: browsing };
  if (wantsBiting) biting(id);

  // Page to page: a short cross-fade (css/styles.css @view-transition, only with no reduced-motion preference).
  // Registered here in <head> so it is in place before the first frame. Less motion in the Display panel skips it
  // too (CSS media queries can't see that setting). The old "nb-lake-switch" flag is only cleared now.
  // revealing: true from the first frame until this page's own fade in has finished. A link tapped inside that
  // window skips its fade out, so two fades never overlap (Chrome aborts the second with "Page already revealed").
  var revealing = true;
  function revealed() { revealing = false; }
  function vt(e, clear) {
    try { if (clear) sessionStorage.removeItem("nb-lake-switch"); } catch (er) {}
    var t = e.viewTransition;
    if (!t) { if (clear) revealed(); return; }
    // a skipped or interrupted fade (quick taps) rejects these; nothing to do, so keep the console quiet
    var quiet = function () {};
    try { [t.ready, t.finished, t.updateCallbackDone].forEach(function (pr) { if (pr && pr.catch) pr.catch(quiet); }); } catch (er) {}
    var calm = document.documentElement.getAttribute("data-motion") === "reduce";
    var busy = !clear && (revealing || document.activeViewTransition);
    if (calm || busy) { try { t.skipTransition(); } catch (er) {} }
    if (clear) { try { t.finished.then(revealed, revealed); } catch (er) { revealed(); } }
  }
  window.addEventListener("pagereveal", function (e) { vt(e, true); });
  // back or forward from the browser cache shows this page's lake again, so make it the saved lake too; otherwise the
  // next Water or Species link would open whichever lake was picked last on another page
  window.addEventListener("pageshow", function (e) {
    if (e.persisted) { try { if (localStorage.getItem(KEY) !== id) localStorage.setItem(KEY, id); } catch (er) {} }
  });
  window.addEventListener("pageswap", function (e) { vt(e, false); });

  // fill [data-lk="name|short|area"] once the page is parsed (Hoover markup already says Hoover)
  function fill() {
    if (id !== "hoover") {
      var nodes = document.querySelectorAll("[data-lk]");
      for (var i = 0; i < nodes.length; i++) {
        var v = LAKES[id][nodes[i].getAttribute("data-lk")];
        if (typeof v === "string" && nodes[i].textContent !== v) nodes[i].textContent = v;
      }
    }
    // a[data-lk-home] points at a real lake home in the HTML (Hoover's, so it works with no JS and on a first visit);
    // here it follows the active lake, keeping its #fragment (shared pages like ice.html)
    var lh = document.querySelectorAll("a[data-lk-home]");
    for (var k = 0; k < lh.length; k++) lh[k].href = homeFor(id) + (lh[k].hash || "");
    // Once a water is chosen, Home links (logo, nav, footer) go straight to that lake's home page; before that they
    // open the water picker at the root. Links that pick a lake (a[data-lake], the picker rows) are left alone:
    // rewriting those once sent the Hoover link to the lake already open (v42, v43). The picker page keeps its own.
    if (chosen && !atRoot) {
      var root0 = BASE.replace(/[?#].*$/, ""), links = document.querySelectorAll("a[href]:not([data-lake])");
      for (var j = 0; j < links.length; j++) {
        var a = links[j], h = a.href.replace(/[?#].*$/, "");
        if (/[?&]pick\b/.test(a.search)) continue;   // "Pick your water" links (./?pick) keep the picker
        if (h === root0 || h === root0 + "index.html" || h === root0 + "index") a.href = homeFor(id) + (a.hash || "");
      }
    }
    root.classList.add("lk-ready");
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", fill);
  else fill();
})();
