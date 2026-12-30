# Data sources (preview features)

Updated 2026-10-24 (ET): Tonight at Hoover gets the hourly strip, Tonight's bite, last light and moonset, 3 hour pressure change, storm heads up, feels like and dew point, and wind on the water.

Updated 2026-10-22 (ET): boardwalk added; What's biting now added.

Checked 2026-10-22 (ET) for the original sections. The waters added Nov. 9 and 10, 2026 were sourced on those dates (sections near the end), and the night rules for six of them on Nov. 11, 2026 ("Night rules, Nov. 11, 2026" at the end). Only details confirmed by a source below are shown on the site. Anything missing was left out on purpose.

## Tonight at Hoover card (js/conditions.js)
- Forecast: National Weather Service API, `https://api.weather.gov/points/40.11,-82.88` resolves to office ILN (Wilmington, OH), gridpoint 89,88. Hourly forecast: `https://api.weather.gov/gridpoints/ILN/89,88/forecast/hourly`. Wind, air temp, rain chance (max of the next 12 hourly periods).
- Pressure trend: `https://api.weather.gov/stations/KCMH/observations`. KCMH (John Glenn Columbus International Airport, 39.99 N 82.88 W) is the first station NWS lists for gridpoint ILN 89,88 (`/gridpoints/ILN/89,88/stations`, next are KOSU and KDLZ). The card shows the change over the last 3 hours: the newest reading against the one closest to 3 hours earlier (used only when it is 2 to 4 hours older), from the same pressure field. Within 0.02 inHg is steady; 0.06 inHg or more in 3 hours counts as fast. Readings over an hour old get an "as of" time.
- Stale station fallback, every lake (Dec 15, 2026): when the lake's station has no pressure reading from the last 6 hours, the card tries the next nearest stations from the NWS list for the lake's point (`/points/{lat},{lon}` then its `observationStations` list), up to 4, and uses the first one with a pressure reading from the last 6 hours. The status line and the bite explainer name the station actually used. The station list is kept on the phone for 7 days. If every candidate is stale or the list can't be loaded, the card keeps its earlier behaviour (the lake's own station, or "reading too old"). Checked Dec 15, 2026: Findlay Reservoirs (KFDY, last reading Dec 13) used KAOH, Lima airport; Caesar Creek Lake (KGDK, no observations) used KMGY, Dayton airport; Lake White (KEOP, no observations) used KRZT, Chillicothe airport.
- Hourly strip: the hourly forecast periods from sunset (or from now, once the sun is down) through the period that starts at 2 AM ET. Hour, temperature, wind direction and speed, rain chance. Hidden if the hourly forecast can't be loaded.
- Storm heads up: thunder anywhere from now through 2 AM ET, from an hourly period whose `shortForecast` mentions thunder, or from the raw gridpoint `https://api.weather.gov/gridpoints/ILN/89,88` (`weather` lists thunderstorms, or `probabilityOfThunder` is 25% or more). When the alert banner (js/alerts.js) is showing a thunderstorm or tornado Watch or Warning, the line points to it instead of repeating it.
- Feels like and dew point: from the same hourly period as the Air value, so they always agree. Wind chill (NWS formula) at 50 F or below with wind over 3 mph, heat index (NWS Rothfusz regression with its adjustments) at 80 F and up, otherwise the air temperature. Dew point is the period's `dewpoint`.
- Wind on the water: the bank the current hourly wind blows toward, the opposite of where it comes from (a southwest wind pushes into the northeast bank). Hoover runs north to south, so north and south winds name the south and north ends. Skipped under 3 mph.
- Tonight's bite (rule of thumb, not a forecast; also in the comment above biteRating in js/conditions.js):
  - Pressure, last 3 hours at KCMH: falling slowly (0.02 to 0.06 inHg) +2, steady +1, rising slowly 0, falling fast 0, rising fast -1.
  - Wind, average sustained NWS hourly speed over tonight's window: under 3 mph 0, 3 to 12 mph +1, 13 to 18 mph 0, over 18 mph -2.
  - Moon: new or full (the principal phase falls tonight, or under 10% or over 90% lit) +1.
  - Water temp from USGS 03228400 when the gauge sends one (lake surface gauges only; a Corps outflow temperature, as at Alum Creek and Deer Creek Lake, is shown labelled outflow and never counts here): 55 to 80 F +1, 45 to 54 or 81 to 86 F 0, colder or warmer -1. Water temp alone never makes a rating; pressure or wind must be known.
  - 4 or more is Good, 2 or 3 is Fair, 1 or less is Tough. Thunder in tonight's window always makes it Tough.
  - Every number above lives in one `RULES` object in js/conditions.js (also `window.NightBiteBiteRules`). Each lake home's "How the bite is rated" box (`#bite-how`, under the bite line; the glance Bite cell links to it) prints the same numbers, and tools/check-glance.cjs fails if any differ or an input is missing. With JS on, the box adds what each input gave tonight and which readings were missing. The station name is the lake's own NWS station; water temp only where the lake's USGS gauge reports it. No new inputs, no estimates.
- Sunset, last light (end of civil twilight, Sun 6 degrees down), moonrise and moonset: computed in the browser (js/astro.js, port of SunCalc by Vladimir Agafonkin, BSD 2-Clause, with the Moon's position from the Meeus main terms and the standard parallax corrected rise and set altitude). Checked against the US Naval Observatory (aa.usno.navy.mil rstt/oneday) at 40.11 N 82.88 W for 2026-10-24, 10-25, 10-28, 11-02 and 11-10: sunset and last light within 2 minutes, moonrise and moonset within 2 minutes.
- Fallback when NWS can't be reached after the retries, with nothing saved on the phone: "No forecast right now. Check weather.gov." with a link to the lake's NWS point forecast (nws.page).

## Alert banner (js/alerts.js, every page)
- `https://api.weather.gov/alerts/active?zone=OHC041,OHC049,OHZ046,OHZ055` (Delaware and Franklin County zones, plus their forecast zones from `/points`). Shown only for an active Warning or Watch.

## 7 day pool trend (js/pool-trend.js)
- USGS 03228400, Hoover Reservoir at Central College OH, parameter 62614 (lake elevation, ft NGVD29), `https://api.waterdata.usgs.gov/ogcapi/v1/collections/continuous/items?f=json&monitoring_location_id=USGS-03228400&parameter_code=62614&time=P7D&skipGeometry=true&properties=time,value&limit=5000`, fallback `https://waterservices.usgs.gov/nwis/iv/?format=json&sites=03228400&parameterCd=62614&period=P7D`. Same gauge as js/usgs.js. Provisional.

## USGS Water Data APIs (js/lakes.js: usgsLatest, usgsSeries), switched Oct. 27, 2026
- Every USGS read (Tonight card, Tonight at a glance strip, lake picker, pool trend) goes through js/lakes.js. First try: the new USGS Water Data OGC API, `https://api.waterdata.usgs.gov/ogcapi/v1/collections/latest-continuous/items` (latest values) and `.../continuous/items` (7 day series), 8 second timeout, no API key (rate limited per IP by api.data.gov).
- When a USGS or NWS read fails, or JavaScript is off, Tonight at a glance keeps the stamped snapshot (the same reading and Checked time as the pool card, baked in by tools/glance_bake.py) and says how old it is. Lakes with no public gauge say "No gauge" and link to the pool card note. Nothing is estimated.
- Fallback: the legacy WaterServices IV API (`waterservices.usgs.gov/nwis/iv`). USGS adds a 2 second delay to it from Nov. 16, 2026 and turns it off Feb. 22, 2027 (https://waterdata.usgs.gov/blog/wdfn-waterservices-degradation/). Remove the fallback and its CSP host then.
- If both fail: the saved offline reading, then "unavailable, check USGS".
- Parity check, Oct. 27, 2026: Hoover 62614 890.60 ft and 00010 18.0 C, Buckeye 62614 891.45 ft, same in both APIs; 7 day series had the same point counts (Hoover 167, Buckeye 667).
- `window.NightBiteUsgsVia` shows which API answered last ("ogcapi" or "waterservices").

## Hoover depth contours (tools/build-odnr-contours.py)
- Static ODNR-only map, rebuilt Nov. 5, 2026 under ODNR GIS Administrator Joe Wells's written Hoover permission. Real 10, 20, 30, 40, 50 and 60 ft contours from retained `data/odnr/hoover/bathymetry.geojson`; shoreline from retained `lake-background.geojson`. No intermediate depths or contours are invented. Survey 2001, map revision 2010, normal summer pool 894 ft.
- Roads, small contour labels, Galena, Westerville, the dam, north arrow, access/facility symbols and stream channels are redrawn from the official ODNR fishing-map PDF: https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/hooverreservoir2.pdf . The PDF and its extracted stream vectors are retained under `data/odnr/hoover/` for offline rebuilding.
- Named ramp markers are Oxbow Road, Sunbury Road, Twin Bridges, Red Bank and Walnut Street. Names and coordinates come from `js/hoover-map-data.js` and the official City of Columbus map sources in the table below. The scale bar is calculated from the ODNR PDF's printed UTM NAD83 Zone 17 grid.
- The public page loads only the self-hosted SVG/WebP; it makes no ODNR map or PDF requests. The SVG is self-contained and opens on demand; the WebP is in the offline cache.

## Map pins (js/hoover-map-data.js)
Map art: the same traced outline as assets/hoover-chart.png (trace of a Google Maps screenshot, web mercator, north up). The trace was georeferenced to the OpenStreetMap Hoover Reservoir polygon (relation 241088, IoU 0.89), and each pin is the real lat/lng projected through that fit. Ramps within 2.5 map pixels of the traced shore are snapped onto it; Oxbow sits in a cove the trace filled in, so it keeps its true position.

Park hours line: Columbus Recreation and Parks, Hoover Reservoir Parkland page (7 a.m. to 11 p.m.), https://columbusrecparks.com/parks/hoover-reservoir-parkland/

| Place | Shown | Sources |
|---|---|---|
| Oxbow Road ramp | 8401 Oxbow Rd, Westerville 43082; parking | Columbus Rec and Parks Hoover Reservoir map PDF (launch ramp "OX"), https://columbusrecparks.com/wp-content/uploads/2025/09/Hoover-Reservoir-Map.pdf ; Hoover Oxbow Nature Preserve management plan 2023 (address, boat ramp, parking lots), https://columbusrecparks.com/wp-content/uploads/2023/04/Hoover-Oxbow-Nature-Preserve-Management-Plan-2023_compressed.pdf ; OpenStreetMap slipway way 1560889576, parking ways 1560889572 and 1560889574 ; aa-fishing.com ramp list (paved parking) |
| Sunbury Road ramp | 4995 Sunbury Rd, Westerville 43082; parking | City map PDF (launch ramp "BR" at the Sunbury Rd causeway) ; Google Maps listing "Sunbury Road Boat Ramp" (address, 40.175435, -82.874401) ; aa-fishing.com (south end of the Sunbury Road bridge, paved parking) |
| Twin Bridges ramp | 4748 Red Bank Rd, Galena 43021; parking; portable restroom | City map PDF ("TB") ; OpenStreetMap slipway way 1191434280 "Twin Bridge Boat Ramp", parking way 1191434279, portable toilet node 12860900199 ; Hoover Adventures launch guide (address), https://hooveradventures.com/reservations ; aa-fishing.com |
| Red Bank ramp (Maxtown Rd) | parking | City map PDF ("RB", with marina and reservable shelter) ; OpenStreetMap slipway node 7555378659, parking ways 1247364176 to 1247364180 ; aa-fishing.com (off Maxtown Road, paved parking) |
| Walnut Street ramp | parking | City map PDF ("WR") ; OpenStreetMap slipway way 396983323, parking node 3368880530 ; aa-fishing.com (off E Walnut St, paved parking) |
| Old Dutchman Bait & Tackle | 904 S Sunbury Rd, Westerville 43081; (614) 891-2653; live and frozen bait, tackle, licenses | Google Business Profile via https://www.ohiofishing.guide/bait-shops/old-dutchman-bait-tackle/ (address, phone, 40.1015667, -82.8880828) ; The Old Dutchman Facebook page (bait list, licenses, 0.25 mile south of the dam) |
| Red Bank Food & Beverage and Bait | 7001 Sunbury Rd, Westerville 43082; (614) 776-5120; customer parking | Google Business Profile via https://www.ohiofishing.guide/bait-shops/red-bank-food-beverage-and-bait/ (address, phone, 40.1453361, -82.8822167) ; Waze place listing (address, phone, customer parking) |
| Hoover Mudflats Boardwalk (new pin type: boardwalk, shore access) | Off Front St, Galena 43021 (city public access Area M); parking lot at the entrance; restroom; 7 a.m. to 11 p.m.; rebuilt 1,500 ft timber boardwalk opened March 18, 2026, wide platform with benches at the end; casting a line is a listed use; pier net tip | Columbus Rec and Parks project page, https://columbusrecparks.com/connect/about/capital-improvement-projects/hoover-mudflats-boardwalk/ (name, reopened March 18, 2026, 1,500 ft, off the Mudflats parking lot, "casting a line") ; Delaware Gazette 2026-08-01, https://www.delgazette.com/2026/08/01/village-building-bridges/ (same city statement) ; Birding Hotspots, Hoover Nature Preserve Boardwalk Area M, https://birdinghotspots.org/hotspot/L449142 (Front Street, Galena; boardwalk starts from the parking lot; restrooms on site) ; TrekOhio, https://trekohio.com/franklin/ (West St. and Front St., Galena; 40.213776, -82.88026, used for the pin and Directions) ; Google listing via https://hoover-mudflats.edan.io/ (Front St, Galena; 40.214, -82.8801; 7 a.m. to 11 p.m., same as the city park hours) ; Columbus Audubon, https://columbusaudubon.org/the-life-death-and-rebirth-of-the-hoover-boardwalk/ (platform with benches at the end) ; AllTrails 2026 visitor reviews (free lot, bathrooms available, popular with people fishing) ; OpenStreetMap parking ways 1227037970 to 1227037978 by Front St (the new boardwalk itself isn't mapped in OSM yet) |

Pier net tip: the boardwalk card and the Gear page (catfish bank card and the bank packing list) suggest a pier net (bridge net) when fishing from the boardwalk or a bridge. That is gear advice, not a sourced fact.

The boardwalk pin is placed at the TrekOhio coordinate and snapped 1.6 to 1.9 map pixels onto the traced north shore.

Left out:
- "Lit at night" for every ramp: no source says either way.
- One list: the Water page Ramp / access table, both Log ramp selects and the Hoover `spots` in js/lakes.js are built from these pins by tools/build-hoover-ramps.py, and tools/check-ramp-names.py fails on an old spelling (Redbank, Walnut Road, Maxtown, Oxbow (upper ramp)). The city map marks the marina at Red Bank (RB), so the old "Marina / lower marina" row folded into Red Bank. Old saved trips with those names show the official name.
- Restrooms at Oxbow, Sunbury Road, Red Bank and Walnut: not confirmed for those exact sites (an OpenStreetMap pit toilet near Sunbury Rd is about 0.5 mile from the ramp, so it wasn't used).
- Shop hours: listings disagree (Old Dutchman shows 6 or 7 a.m. opening depending on the source).
- Cheshire Market (5094 Cheshire Rd, Galena, live bait): real, but it is by Alum Creek, off this map.
- Canoe and kayak only launches on the city map (sites "B" and "E") and the Hoover Dam marina: not boat ramps, so not pinned yet.

## What's biting now (Species page)

| Feature | What it shows | Sources |
|---|---|---|
| What's biting now card (`.github/build-inputs/biting-data.js`, `js/biting.js`; served per lake as `js/biting/<id>.js`, split by `tools/biting-split.py` with no change to any value) | The current month (device clock, America/New_York) and the 2 or 3 best bets at Hoover, each with typical depth or spot and time of day or night, linked to the species page. Catfish first from May to October nights. Static data, works with no network. "Changes each month." | The Night Bite species pages (Season, Time of day, Where on Hoover sections) ; ODNR Hoover Reservoir Fishing Area forecast, https://ohiodnr.gov/go-and-do/plan-a-visit/find-a-property/hoover-reservoir-fishing-area (three catfish species, white bass spring run up Big Walnut Creek and schools on shad) ; ODNR news May 29, 2025, "Central Ohio is a Fishing Destination for Saugeye, Crappie, Bass, and Catfish", https://ohiodnr.gov/wps/portal/gov/odnr/discover-and-learn/safety-conservation/about-ODNR/news/central-ohio-is-a-fishing-destination-for-saugeye-crappie-bass-catfish (crappie on point edges near deep water after May, 1/16 oz jigs; catfish on the north end with cut bait spring through summer) ; ODNR central Ohio release as reprinted by Madison SWCD, Apr 26, 2022, https://www.madisonsoilandwater.com/news-events/newsroom2.html/article/2022/04/26/central-ohio-offers-fantastic-saugeye-and-crappie-fishing (best catfishing north of Sunbury Road, cut shad) and Lancaster Eagle-Gazette, Jun 13, 2024 (crappie to shore cover to spawn) ; ODNR Hoover fishing map (894 ft contours), https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/hooverreservoir2.pdf ; Columbus Rec and Parks, Hoover Reservoir Parkland, https://columbusrecparks.com/parks/hoover-reservoir-parkland/ ; seasonal depth ranges for channel catfish and crappie from A and A Fishing's Hoover report (Rick Seaman, updated July 13, 2026), https://www.aa-fishing.com/oh/hoover-reservoir-fishing-report.html, used as typical ranges only |

These are typical seasonal patterns, not a fishing report. Winter months add a line to check ice and cold water safety.

## Lakes: Alum Creek Lake and Buckeye Lake (preview)

Hoover stays the default. The active lake comes from `?lake=hoover|alum|buckeye`, then localStorage `nb-lake`, then Hoover. Per lake settings live in `js/lakes.js`. Readings, saved snapshots and caches for other lakes use their own storage keys (`-alum`, `-buckeye` suffix), so they never mix with Hoover.

| Setting | Alum Creek Lake | Buckeye Lake |
|---|---|---|
| Lake level | US Army Corps of Engineers, Huntington District (LRH), CWMS Data API time series `AlumCr-Lake.Elev.Inst.15Minutes.0.OBS`, https://cwms-data.usace.army.mil/cwms-data/timeseries (public, CORS open, provisional). Page: https://water.usace.army.mil/overview/lrh/locations/alumcr . There is no USGS gauge on the lake. | USGS 395540082291600, Buckeye Lake, param 62614 (lake elevation, provisional), https://waterdata.usgs.gov/monitoring-location/USGS-395540082291600/ |
| Water temp | USACE outflow water temperature, LRH CWMS time series `AlumCr-Outflow.Temp-Water.Inst.1Hour.0.OBS` (hourly, asked for with `unit=EN`, so F; a C series would be converted). Project page: https://water.usace.army.mil/office/lrh/project/alumcr (checked Nov. 9, 2026: 59.7 F at 3:00 p.m. ET). Labelled "outflow" on the pool card, the glance strip and the lake facts; never shown as lake surface temperature and never used by the bite rating. No lake surface temperature is posted. | None. The USGS gauge measures level only. |
| Map pool (contour datum) | 888 ft normal summer pool, 5 ft contours, surveyed 2001, 3,330 acres: ODNR fishing map https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/alumcreeklake2.pdf | 891.75 ft normal summer pool, 2 ft contours, surveyed 1998, 2,873 acres, 300 ft no wake zone: ODNR fishing map https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/buckeyelake2.pdf |
| Tonight forecast | NWS grid ILN 85,94 (https://api.weather.gov/points/40.24,-82.97) | NWS grid ILN 103,81 (https://api.weather.gov/points/39.93,-82.49) |
| Barometer / observations | KDLZ, Delaware airport (sea level pressure is null there, so the existing fallback to station pressure is used) | KVTA, Newark airport (same fallback) |
| Alerts | Delaware County: OHC041, OHZ046 | Licking, Fairfield, Perry: OHC089, OHC045, OHC127, OHZ056, OHZ065, OHZ066 |
| Wind wording | Same north to south wording as Hoover (the lake also runs north to south) | Own list: the lake runs west southwest to east northeast |
| Boating rules shown | Unlimited horsepower on the south main lake, no wake north of US 36/SR 37 (ODNR Alum Creek State Park page; the USACE recreation page says north of Cheshire Road; follow the buoys) | No wake within 300 ft of any land mass and in marked areas (ODNR fishing map) |
| Species shown | saugeye, walleye, muskellunge, largemouth and smallmouth bass, white and black crappie, white bass, bluegill, channel catfish (ODNR Alum Creek Lake Fishing Area, https://ohiodnr.gov/go-and-do/plan-a-visit/find-a-property/alum-creek-lake-fishing-area); yellow perch (ODNR Waterbody Report survey data); blue catfish (ODNR Fish Stocking, 2023 to 2025) | saugeye, largemouth bass, white and black crappie, bluegill, yellow perch, channel catfish, bullhead (ODNR Buckeye Lake State Park, https://ohiodnr.gov/go-and-do/plan-a-visit/find-a-property/buckeye-lake-state-park); hybrid striped bass and white bass (ODNR Waterbody Report survey data; hybrids also ODNR Fish Stocking and ODNR Fishing Tips) |

Regulations (2026–27): ODNR Fishing Regulations 2026–27 (https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/laws-regs-licenses/OhioFishingRegs_English.pdf) and the Ohio Administrative Code. Alum Creek Lake and Buckeye Lake appear only in the crappie rules: 30 crappie a day, OAC 1501:31-13-08(L), and a 9″ minimum, OAC 1501:31-13-09(H) (https://codes.ohio.gov/ohio-administrative-code/rule-1501:31-13-08 and rule-1501:31-13-09). Everything else is statewide: muskellunge 1 a day (13-08(B)), no muskie length rule in 13-09; yellow perch 30 a day (13-08(H)); bass 5 a day, 12″; walleye, sauger and saugeye 6 combined, no minimum at either lake; bullhead not on the limits table.

Map pins (`js/lake-map-data-alum.js`, `js/lake-map-data-buckeye.js`, built by a local script from the sources below; shorelines traced from OpenStreetMap, not for navigation):

| Lake | Pin | Address | Sources |
|---|---|---|---|
| Alum Creek | New Galena ramp (ramp) | 4550 Africa Rd, Galena, OH 43021 | USACE Alum Creek Lake recreation page (five ramps, four public; life jacket loaners at New Galena, Cheshire and Marina) ; Destination Delaware County, New Galena Boat Ramp (address, parking, south end access) ; OpenStreetMap slipway node 1729423321 (coordinates) |
| Alum Creek | Marina ramp (Hollenback Rd) (ramp) | Hollenback Rd, west side of the lake | USACE Alum Creek Lake recreation page (The Marina on Hollenback Road ramp, life jacket loaners) ; ODNR Alum Creek State Park page (full service marina on Hollenback Road, west side, (740) 548-6056) ; OpenStreetMap slipway way 1156487629 (coordinates) |
| Alum Creek | Cheshire ramp (ramp) | Off Africa Rd, just north of the Cheshire Rd bridge (east side) | USACE Alum Creek Lake recreation page (Cheshire ramp, no wake north of Cheshire Road, life jacket loaners) ; Public Lands, Paddling Alum Creek Lake (just above the Cheshire Road bridge off Africa Road, paved parking, restrooms, docks) ; OpenStreetMap slipway way 396982092 (coordinates) |
| Alum Creek | Howard ramp (ramp) | Howard Rd, east side | USACE Alum Creek Lake recreation page (Howard Boat Ramp, Howard Road) ; Public Lands, Paddling Alum Creek Lake (Howard Road launch, paved parking, restrooms, docks) ; OpenStreetMap slipway way 1339955300 and parking way 1339955303 (coordinates) |
| Alum Creek | Cheshire Market bait shop (shop) | 5094 Cheshire Rd, Galena, OH 43021 | Cheshire Market website, Bait Shop page (live bait, tackle, phone, pickup and delivery) ; Columbus on the Cheap, Alum Creek State Park guide (5094 Cheshire Rd, Galena) ; US Census Geocoder (coordinates from the street address) |
| Alum Creek | Alum Creek Drive Thru (shop) | 6999 OH-37, Sunbury, OH 43074 | Google Business Profile via ohiofishing.guide (name, bait shop, address, phone) ; US Census Geocoder (coordinates from the street address) |
| Buckeye Lake | North Shore ramp (ramp) | Village of Buckeye Lake, north shore | ODNR Buckeye Lake State Park page (three launch ramps: North Shore, Liebs Island, Fairfield Beach) ; ODNR Buckeye Lake fishing map (boat ramp symbols) ; OpenStreetMap slipway node 2051781951 (coordinates) |
| Buckeye Lake | Liebs Island ramp (ramp) | Liebs Island Rd NE, Millersport, OH 43046 (near the park office) | ODNR Buckeye Lake State Park page (Liebs Island ramp near the park office) ; OpenStreetMap slipway way 1394453434 (coordinates) ; US Census Geocoder (park office address) |
| Buckeye Lake | Fairfield Beach ramp (ramp) | 5300 Lake Shore Dr NE, Thornville, OH 43076 | ODNR Buckeye Lake State Park page (Fairfield Beach ramp, south side) ; Visit Buckeye Lake listing, Fairfield Beach Boat Ramp (address) ; US Census Geocoder (coordinates from the street address, approximate) |
| Buckeye Lake | Mud Island fishing access (access) | Mud Island, off Lakeside Rd, Millersport | ODNR Buckeye Lake State Park page (fishing pier on Mud Island) ; ODNR Buckeye Lake fishing map (fishing access and parking symbols at Mud Island) ; OpenStreetMap peninsula way 38132617 (Mud Island coordinates) |
| Buckeye Lake | North Shore Bait & Tackle (shop) | 5187 Walnut Rd, Buckeye Lake, OH 43008 | Escape to Buckeye Lake directory, North Shore Bait & Tackle (address, phone) ; MapQuest listing (address) ; US Census Geocoder (coordinates from the street address) |
| Buckeye Lake | Millersport Drive Thru, Deli & Bait Shop (shop) | 12325 Lancaster St, Millersport, OH 43046 | Visit Fairfield County listing (live bait, tackle, address, phone, hours) ; US Census Geocoder (coordinates from the street address) |

What's biting now and species "Where" notes for these lakes (`.github/build-inputs/biting-data-lakes.js`, species pages): ODNR lake pages above; Outdoor News, Jan 27, 2026, https://www.outdoornews.com/2026/01/27/alum-creeks-big-water-worth-the-angling-effort-in-delaware-county-ohio/ (coves north of the Cheshire Road bridge); Mount Vernon News, Mar 29, 2025, https://mountvernonnews.com/central-ohio-spring-fishing-forecast-buckeye-lake-alum-creek-knox-lake-and-pleasant-hill-lake (Buckeye warms first, crappie and saugeye in under 2 ft; Alum smallmouth move up early); Best Fishing in America lake guides (https://www.bestfishinginamerica.com/ohio-alum-creek-lake-fishing.html, https://www.bestfishinginamerica.com/ohio-buckeye-lake-fishing.html), used for typical structure only. Typical patterns, not a fishing report.

Gaps (said on the site, never filled in):
- No public lake surface temperature for either lake. Alum Creek shows the Corps outflow temperature instead, always labelled outflow.
- Alum Creek's lake level is the Corps of Engineers reading, not USGS; values are provisional.
- Ramp lighting, restrooms and shop hours are not shown unless a source says so.
- No community trips logged at either lake yet; the sample trip is Hoover's.
- Structure notes for these lakes are reference notes, not first-hand nights.

## Lakes: O'Shaughnessy Reservoir, Griggs Reservoir, Indian Lake and Delaware Lake (preview), checked Oct. 29, 2026

Same system as Alum Creek and Buckeye Lake: `?lake=oshaughnessy|griggs|indian|delaware`, home pages at `/oshaughnessy/`, `/griggs/`, `/indian/`, `/delaware/` (built by `tools/build-lake-pages.py`), per lake settings in `js/lakes.js`, storage keys with the lake's own suffix. USGS site IDs and parameters were checked against the USGS Water Data API on Oct. 29, 2026.

| Setting | O'Shaughnessy Reservoir | Griggs Reservoir | Indian Lake | Delaware Lake |
|---|---|---|---|---|
| Owner (boating rules) | City of Columbus | City of Columbus | ODNR (state park lake) | US Army Corps of Engineers; ODNR runs the state park |
| Lake level | USGS 03220500, Scioto River at O'Shaughnessy Dam near Dublin, param 62614 (provisional). https://waterdata.usgs.gov/monitoring-location/USGS-03220500/ | USGS 03221500, Scioto River at Griggs Dam, param 62614 (provisional). https://waterdata.usgs.gov/monitoring-location/USGS-03221500/ | USGS 03260500, Indian Lake at Russells Point, param 62614 (provisional). https://waterdata.usgs.gov/monitoring-location/USGS-03260500/ | USACE Huntington District (LRH), CWMS time series `Delaware-Lake.Elev.Inst.15Minutes.0.OBS`, https://cwms-data.usace.army.mil/cwms-data/timeseries . Page: https://water.usace.army.mil/overview/lrh/locations/delaware |
| Water temp | None. The City of Columbus FAQ says "Reservoir temperatures are not monitored", and the USGS site has no temp. | USGS 03221500 param 00010 | USGS 03260500 param 00010 | None. No public lake temp gauge. |
| Full pool used | 848.5 ft, City of Columbus dam crest (ODNR map depths use 847.9 ft) | 756.18 ft, City of Columbus dam crest (ODNR map depths use 757 ft) | 996.3 ft, ODNR fishing map | 915 ft, ODNR fishing map |
| Map pool (contour datum) | 847.9 ft, 10 ft contours, surveyed 2003, 896 acres: https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/oshaughnessyreservoir2.pdf | 757 ft, 3 ft contours, surveyed 2006, 387 acres: .../wildlife/maps/griggsreservoir2.pdf | 996.3 ft, 2 ft contours, surveyed 1999, 5,157 acres, 300 ft no wake zone: .../wildlife/maps/indianlake2.pdf | 915 ft, 3 ft contours, surveyed 1999, 1,215 acres: .../wildlife/maps/delawarelake2.pdf |
| Tonight forecast | NWS grid ILN 79,92 | NWS grid ILN 81,84 | NWS grid ILN 52,103 | NWS grid ILN 81,100 |
| Barometer / observations | KDLZ, Delaware airport | KOSU, Ohio State airport | KEDJ, Bellefontaine airport | KDLZ, Delaware airport |
| Alerts | OHC041, OHZ046 | OHC049, OHZ055 | OHC091, OHZ044 | OHC041, OHZ046 |
| Wind wording | Hoover's north to south list | Hoover's north to south list | Own list (a round lake: "into the south shore" and so on) | Hoover's north to south list |
| Boating rules shown | Columbus Recreation and Parks: unlimited horsepower, 40 mph limit; no jet skis, tubing or swimming in any City reservoir. 10 mph from sunset to sunrise on all City waterways: Columbus City Code 921.01-1(G), ordinance 0698-2024 (https://mcclibraryfunctions.azurewebsites.us/api/ordinanceDownload/16219/1286124/pdf) | Same as O'Shaughnessy | ODNR Indian Lake pages: no horsepower limit; 300 ft no wake zone from the ODNR map | ODNR Delaware Lake Fishing Area and Delaware State Park pages: unlimited horsepower |
| Species shown | hybrid striped bass, saugeye, blue catfish, black and white crappie, bluegill, channel catfish, largemouth and smallmouth bass, white bass (ODNR Waterbody Report survey data; hybrids, saugeye and blue catfish also ODNR Fish Stocking) | hybrid striped bass, saugeye, black and white crappie, bluegill, channel catfish, largemouth and smallmouth bass, white bass (ODNR Waterbody Report survey data; hybrids also ODNR Fishing Tips and the 2026 central Ohio forecast) | saugeye, black and white crappie, largemouth bass, bluegill, channel and flathead catfish, white bass, walleye, yellow perch (ODNR Indian Lake Fishing Area); smallmouth bass (ODNR Waterbody Report survey data) | black and white crappie, largemouth and smallmouth bass, channel catfish, bluegill, white bass (ODNR Delaware Lake Fishing Area) |

Regulations (2026–27, ODNR Fishing Regulations PDF above): the 30 crappie, 9″ minimum site rule lists Delaware, Indian and O'Shaughnessy, not Griggs, so Griggs crappie follow the statewide pattern (no daily limit, no minimum). Hybrid, striped and white bass are statewide: 30 combined, no more than 4 over 15″. Walleye, sauger and saugeye: 6 combined, no minimum at any of the four.

Hybrid stocking at O'Shaughnessy and Griggs: ODNR Fishing Tips, Hybrid Striped Bass (https://ohiodnr.gov/discover-and-learn/education-training/wild-ohio-harvest-community/fishing-tips): "the Division stocks hybrids in Buckeye, Charles Mill, Dillon, East Fork, Griggs, Kiser and O'Shaughnessy". The site does not list hybrids at Buckeye Lake (pre-existing; see open questions in the build notes).

Map pins (`js/lake-map-data-oshaughnessy.js`, `-griggs.js`, `-indian.js`, `-delaware.js`; shorelines traced from OpenStreetMap, not for navigation; "approximate position" means no surveyed point was found):

| Lake | Pin | Address | Sources |
|---|---|---|---|
| O'Shaughnessy | Home Road ramp and marina (ramp) | SR 257 (Riverside Dr) at Home Rd, east side | City of Columbus Recreation and Parks, O'Shaughnessy Reservoir page and reservoir map (launch ramp at map point M, public boat docks, hours 7 a.m. to 11 p.m.) ; ODNR O'Shaughnessy Reservoir Fishing Area page (access along SR 257 at Home Road) ; OpenStreetMap roads (Home Rd and SR 257, approximate position) |
| O'Shaughnessy | Twin Lakes launch (access) | West side, off Dublin Rd (SR 745) near Frabell Dr | City of Columbus Recreation and Parks, O'Shaughnessy Reservoir map, 2025 (canoe and kayak launch, map point S), https://columbusrecparks.com/wp-content/uploads/2025/09/OShaughnessy-Reservoir-Map.pdf ; ODNR O'Shaughnessy Reservoir fishing map, revised 2010 (boat ramp, parking and restrooms at Twin Lakes), https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/oshaughnessyreservoir2.pdf ; OpenStreetMap roads (approximate position) |
| O'Shaughnessy | Canoe and kayak launch (east side) (access) | SR 257, east side, south of Clark Shaw Rd | City of Columbus Recreation and Parks, O'Shaughnessy Reservoir map, 2025 (canoe and kayak launch, map point O) ; OpenStreetMap roads (approximate position) |
| O'Shaughnessy | Bellepoint ramp (ramp) | Bellepoint, north end of the reservoir | ODNR O'Shaughnessy Reservoir Fishing Area page (access in Bellepoint; mud and silt bottom in the north) ; City of Columbus Recreation and Parks, O'Shaughnessy Reservoir page reservoir map (launch ramp, map point Q) ; OpenStreetMap slipway way 1531505383 (coordinates) |
| Griggs | Griggs boat launch (south of Fishinger Rd) (ramp) | Griggs Park, Riverside Dr (US 33), east side, just south of Fishinger Rd | City of Columbus Recreation and Parks, Griggs Park page (boat launch, park hours 7 a.m. to 11 p.m., Trabue-Murphy ramp closed since July 2025) ; ODNR Griggs Reservoir Fishing Area page (park along the east side, boat launch) ; OpenStreetMap slipway node 332451317 (coordinates) |
| Griggs | Griggs marina and public boat docks (access) | Griggs Park, 2933 Riverside Dr, Columbus, OH 43221 | City of Columbus Recreation and Parks, Griggs Park page (address, public boat docks) ; City of Columbus Recreation and Parks, Marinas and Docks page (dock permits, (614) 645-3337) ; ODNR Griggs Reservoir Fishing Area page (depths over 20 ft near the dam) ; OpenStreetMap marina way 30170471 (coordinates) |
| Indian Lake | Moundwood Marina ramp (ramp) | South side of Indian Lake | ODNR Indian Lake State Park page (six lane ramp, courtesy docks, trailer parking, seasonal restroom, accessible kayak launch) ; ODNR Indian Lake Fishing Area page (white bass spawning run near the Moundwood access) ; OpenStreetMap slipway node 9170237619 (coordinates) |
| Indian Lake | Lakeview Harbor ramp (ramp) | Southwest side of Indian Lake | ODNR Indian Lake State Park page (two lane ramp, 24 transient and courtesy docks, trailer parking, seasonal restroom) ; OpenStreetMap slipway node 9170237618 (coordinates) |
| Indian Lake | Blackhawk Marina ramp (ramp) | West side of Indian Lake | ODNR Indian Lake State Park page (two lane ramp, seawall tie ups, trailer parking, seasonal restroom) ; OpenStreetMap node 6308630798 (coordinates) |
| Indian Lake | Chippewa Marina ramp (ramp) | North side of Indian Lake | ODNR Indian Lake State Park page (two lane ramp, trailer parking, seasonal restroom) ; OpenStreetMap node 6308624834 (coordinates) |
| Indian Lake | Cranetown Island ramp (ramp) | On the islands near the Pew Island walking trail | ODNR Indian Lake State Park page (one lane ramp, 4 courtesy docks, 6 trailer spaces) ; ODNR Indian Lake fishing map (ramp symbol, approximate position) |
| Indian Lake | Old Field Beach fishing jetties (access) | 11252 State Route 235 N, Lakeview, OH 43331 | ODNR Indian Lake State Park page (large fishing jetties at the main beach, Old Field Beach address, park hours 6 a.m. to 11 p.m.) ; US Census Geocoder (11252 State Route 235 N, directions point) ; OpenStreetMap beach way 392165350 (coordinates) |
| Delaware Lake | Main marina ramp (ramp) | Delaware State Park, 5202 US Highway 23 N, Delaware, OH 43015 | ODNR Delaware State Park page (marina, phones, life jacket loaners, boat camping, park hours sunrise to sunset, park address) ; USACE Delaware Lake page (launch ramps at Delaware Marina) ; OpenStreetMap slipway way 1562271171 (coordinates) |
| Delaware Lake | Sherwood Road ramp (east side) (ramp) | Sherwood Rd, east side of the lake | ODNR Delaware State Park page (three boat ramps around the lake) ; ODNR Delaware Lake fishing map (ramp symbol) ; OpenStreetMap way 1562271169, Sherwood Road Boat Ramp (coordinates) |
| Delaware Lake | Southwest launch area (ramp) | Southwest side, inside Delaware State Park | ODNR Delaware State Park page (accessible kayak and canoe launch at the Southwest launch area, life jacket loaners at the Southwest docks) ; ODNR Delaware Lake fishing map (ramp symbol), moved to the nearest OpenStreetMap shoreline point (approximate position) |

No bait shop pins for these four yet: no official source was used for shops.

Stocking & surveys (stocking.html): Indian Lake and Delaware Lake use the same ODNR District lake PDFs as Hoover and Alum Creek (Indian saugeye stocking; Indian saugeye, crappie and largemouth bass growth; Delaware crappie and largemouth bass growth; channel catfish surveys linked; Indian 2014 and Delaware 2016 angler surveys). ODNR posts no stocking table for Delaware Lake, and no lake PDFs for O'Shaughnessy or Griggs; those blocks say so and link the ODNR fishing area page and the hybrid stocking line above.

Dock season (data/docks.json): City of Columbus Marinas and Docks (O'Shaughnessy and Griggs marina docks May 1 to Oct. 31, 614-645-3337), Facility Alerts (Trabue-Murphy ramp at Griggs closed), Griggs Park and O'Shaughnessy Reservoir park pages; ODNR Indian Lake State Park (office 937-843-2717) and Delaware State Park (office 740-363-4561) pages; ODNR Winter Drawdowns (Delaware 5 ft, Oct. 1 to Nov. 1, 2025, refill Mar. 1 to Apr. 1, 2026, start postponed by the Corps to after Dec. 1, 2025 for drought; no Indian Lake row). All are in the `watch` list for `tools/check-docks.py`.

Gaps (said on the site, never filled in):
- No public water temperature at O'Shaughnessy or Delaware Lake.
- Delaware Lake's level is the Corps of Engineers reading, not USGS; values are provisional.
- ODNR posts no written fishing forecast for O'Shaughnessy or Griggs. Their species lists come from ODNR Waterbody Report survey data and ODNR stocking records, with no size or catch notes.
- No 2026 dock pull or drawdown dates posted for these four on Oct. 29, 2026.
- No community trips logged at these lakes yet.

## Lakes: Deer Creek Lake, Madison Lake, Knox Lake and Clear Fork Reservoir (preview), checked Oct. 30, 2026

Same system as the other lakes: `?lake=deercreek|madison|knox|clearfork`, home pages at `/deercreek/`, `/madison/`, `/knox/`, `/clearfork/` (built by `tools/build-lake-pages.py`), per lake settings in `js/lakes.js`. Only Deer Creek Lake has a public lake gauge; the other three have no USGS or Corps lake level or water temperature gauge, so `pool.src` is `null` and the pool card says so (nothing is fetched).

| Setting | Deer Creek Lake | Madison Lake | Knox Lake | Clear Fork Reservoir |
|---|---|---|---|---|
| Owner (boating rules) | US Army Corps of Engineers dam (finished 1968); ODNR runs the state park and fishing area | ODNR Ohio State Parks | ODNR Division of Wildlife | City of Mansfield water supply lake (finished 1949) |
| Lake level | USACE Huntington District (LRH), CWMS time series `DeerCr-Lake.Elev.Inst.15Minutes.0.OBS`. Page: https://water.usace.army.mil/overview/lrh/locations/deercr | None (no public gauge) | None (the USGS Kokosing River gauge is on the river, not the lake) | None (no public gauge) |
| Water temp | USACE outflow water temperature, LRH CWMS time series `DeerCr-Outflow.Temp-Water.Inst.1Hour.0.OBS` (hourly, `unit=EN`). Project page: https://water.usace.army.mil/office/lrh/project/deercr (checked Nov. 9, 2026: 52.54 F at 3:00 p.m. ET). Labelled "outflow"; never lake surface temperature, never in the bite rating. | None | None | None |
| Full pool used | 810.5 ft, ODNR fishing map | 965 ft, ODNR fishing map | 1,100 ft, ODNR fishing map | 1,202 ft, ODNR fishing map (the City lists the spillway at 1202) |
| Map pool (contour datum) | 810.5 ft, 5 ft contours, surveyed 1999, 1,301 acres, 17.9 mi shoreline: https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/deercreeklake2.pdf | 965 ft, 2 ft contours, surveyed 2006, 98 acres: .../wildlife/maps/madisonlake2.pdf | 1,100 ft, 3 ft contours, surveyed 2003, 476 acres: .../wildlife/maps/knoxlake2.pdf | 1,202 ft, 3 ft contours, surveyed 1999, 1,033 acres: .../wildlife/maps/clearforkreservoir2.pdf |
| Tonight forecast | NWS grid ILN 78,65 | NWS grid ILN 72,76 | NWS grid CLE 60,17 | NWS grid CLE 55,26 |
| Barometer / observations | KI23, Washington Court House airport | KUYF, London airport | KMFD, Mansfield airport | KMFD, Mansfield airport |
| Alerts | OHC129, OHC047, OHZ064, OHZ063 | OHC097, OHZ054 | OHC083, OHZ047 | OHC139, OHC117, OHZ029, OHZ037 |
| Boating rules shown | ODNR Deer Creek Lake Fishing Area: unlimited horsepower | ODNR Madison Lake State Park: electric motors only; no wake speed for electric-only lakes, Ohio Adm. Code 1501:47-3-17 (https://codes.ohio.gov/ohio-administrative-code/rule-1501:47-3-17) | ODNR Knox Lake Fishing Area: 10 hp, larger motors at no wake or idle | City of Mansfield: no horsepower limit; Mansfield Codified Ordinances 971.04 (idle speed, no wake anywhere on the reservoir; 50 ft clearance when passing), 971.02 (no boat fishing within 500 lineal ft upstream of the dam; no swimming or wading), 971.03 (picnic areas close at dark; no parking from darkness to dawn outside designated camping areas), https://codelibrary.amlegal.com/codes/mansfield/latest/mansfield_oh/0-0-0-19714. The City park page says 100 ft from the dam; the code says 500. ODNR lists an 8 mph limit and no wake over 10 hp; the site shows the stricter City code |
| Species shown | saugeye, black and white crappie, largemouth and smallmouth bass, channel catfish, bluegill, white bass (ODNR Waterbody Report survey data; ODNR Deer Creek State Park page; saugeye also ODNR Fish Stocking) | largemouth bass, black and white crappie, channel catfish (ODNR Waterbody Report); bluegill, bullhead (ODNR Madison Lake State Park page); channel catfish also ODNR Fish Stocking | largemouth bass, black and white crappie, channel catfish (ODNR Waterbody Report); flathead catfish, bluegill, yellow perch (ODNR Knox Lake Fishing Area); yellow perch and channel catfish also ODNR Fish Stocking | largemouth bass, black and white crappie, channel catfish (ODNR Waterbody Report); muskellunge (ODNR Fish Stocking) |

Regulations (2026–27, ODNR Fishing Regulations PDF above): the 30 crappie, 9″ minimum site rule lists Deer Creek Lake, not Madison, Knox or Clear Fork (statewide pattern there: no daily limit, no minimum). Knox: largemouth, smallmouth and spotted bass 5 a day combined, 18″ minimum. Paddlefish may not be taken within 2,000 ft of the Deer Creek dam. Walleye, sauger and saugeye: 6 combined, no minimum at any of the four.

ODNR Fish Stocking dashboard (https://analytics.das.ohio.gov/t/DOPPUB/views/ODNR_Fish_Stocking/FishStocking, data updated 10/27/2026): Deer Creek saugeye fingerlings every year 2016 to 2025 (78,798 to 262,206 a year); Madison channel catfish 2016, 2018, 2020, 2022, 2024 (2,467 to 5,390); Knox yellow perch fingerlings 2019 and 2022 to 2025 (119,151 to 238,067) and channel catfish yearlings 2017 (3,060); Clear Fork muskellunge advanced fingerlings every year 2016 to 2025 (660 to 1,482).

Map pins (`js/lake-map-data-deercreek.js`, `-madison.js`, `-knox.js`, `-clearfork.js`; shorelines traced from OpenStreetMap, not for navigation; "approximate" means no surveyed point was found):

| Lake | Pin | Address | Sources |
|---|---|---|---|
| Deer Creek Lake | Marina ramp (west side) (ramp) | Deer Creek State Park marina, west side of the lake | ODNR Deer Creek State Park page (two boat launch ramps, marina with fuel, boat rental and seasonal docks, (740) 869-2100, park hours 6 a.m. to 11 p.m.) ; ODNR Deer Creek State Park map (boat ramp and marina symbols) ; OpenStreetMap slipway ways 1573453017 to 1573453020 (coordinates) ; OpenStreetMap marina node 1796595741 |
| Deer Creek Lake | Ramp by the Corps day-use areas (near the dam) (ramp) | US Army Corps of Engineers day-use areas, east end near the dam | ODNR Deer Creek State Park page (two boat launch ramps) ; ODNR Deer Creek State Park map (boat ramp symbol by the USACE Day-Use Areas) ; OpenStreetMap slipway node 8467801164 (coordinates) |
| Deer Creek Lake | Below the dam (access) | Deer Creek Dam, east end of the lake | ODNR Deer Creek State Park page (early spring saugeye fishing below the dam) ; ODNR 2026-2027 fishing regulations (paddlefish rule) ; OpenStreetMap dam way 41292056 (coordinates) |
| Madison Lake | Launch ramp (ramp) | Madison Lake State Park, south end by the dam | ODNR Madison Lake State Park page (electric motors only, one launch ramp, hours, office phone) ; ODNR Madison Lake State Park map (boat ramp symbol) ; OpenStreetMap slipway way 1413111795 (coordinates) |
| Madison Lake | Fishing spot by the ramp (access) | Madison Lake State Park, by the launch ramp | ODNR Madison Lake State Park page (fishing species) ; OpenStreetMap fishing node 12988189543 and pier way 1413111797 (coordinates) |
| Knox Lake | Marina and main ramp (lower lake) (ramp) | Off Buena Vista Road, lower lake | ODNR fishing map, revised 2010 (knoxlake2.pdf), Buena Vista Road label at the marina and main ramp cluster ; site owner check, Nov. 20, 2026 ; ODNR Knox Lake Fishing Area page still says Armentrout Road ; pin placed from the map grid |
| Knox Lake | Upper lake ramp (ramp) | Off County Road 5, upper lake | ODNR Knox Lake Fishing Area page (other ramps off County Road 5, upper lake timber and bottom) ; ODNR Knox Lake fishing map (boat ramp, restroom and parking symbols) ; OpenStreetMap road end (coordinates) |
| Knox Lake | East side carry-in access (access) | East side of the lake | ODNR Knox Lake fishing map (carry-in access symbol; pin placed from the map grid) |
| Clear Fork Reservoir | Free ramp and marina (south side) (ramp) | 7471 OH-97, south side just east of Bowers Road | ODNR Clear Fork Reservoir Fishing Area page (free improved ramp and marina east of Bowers Rd, 8 mph limit) ; Mansfield Codified Ordinances 971.04 (idle speed, no wake on the whole reservoir) ; City of Mansfield Clear Fork Reservoir page (no wake policy, no hp limit, marina address and phone) ; OpenStreetMap way 472248881, Clear Fork Reservoir Boat Launch Ramp (coordinates) |
| Clear Fork Reservoir | Accessible picnic area and fishing pier (access) | South side picnic areas off OH-97 | City of Mansfield Clear Fork Reservoir page (Picnic Area #2 accessible pier, shore fishing south and west shores) ; ODNR Clear Fork Reservoir fishing map (accessible symbol; pin placed from the map grid) |
| Clear Fork Reservoir | South shore picnic area (access) | South side picnic areas off OH-97 | ODNR Clear Fork Reservoir Fishing Area page (three picnic areas on the south side) ; ODNR Clear Fork Reservoir fishing map (picnic symbol; pin placed from the map grid) |

No bait shop pins for these four: no official source was used for shops.

Gaps (said on the site, never filled in):
- No public lake level or water temperature at Madison Lake, Knox Lake or Clear Fork Reservoir; no lake surface temperature at Deer Creek Lake (the site shows the Corps outflow temperature, labelled outflow).
- Deer Creek Lake's level is the Corps of Engineers reading; values are provisional. It is drawn down in the fall, so fall readings sit below full pool.
- No ODNR stocking or survey PDFs for these four on the Stocking page beyond the dashboard numbers above.
- No ice reports, no 2026 dock pull dates, and no community trips logged at these lakes yet.

## Lakes: Seneca Lake, Dillon Lake, Lake Logan, Salt Fork Lake, Burr Oak Lake and Dow Lake (preview), checked Oct. 31, 2026

Same system as the other lakes: `?lake=seneca|dillon|logan|saltfork|burroak|dow`, home pages at `/seneca/`, `/dillon/`, `/logan/`, `/saltfork/`, `/burroak/`, `/dow/` (built by `tools/build-lake-pages.py`), per lake settings in `js/lakes.js`. Seneca has a USGS lake gauge, Dillon and Burr Oak have Corps of Engineers lake gauges; Lake Logan, Salt Fork and Dow have no public lake level or water temperature gauge, so `pool.src` is `null` and the pool card says so.

| Setting | Seneca Lake | Dillon Lake | Lake Logan | Salt Fork Lake | Burr Oak Lake | Dow Lake |
|---|---|---|---|---|---|---|
| Owner (boating rules) | Muskingum Watershed Conservancy District (Corps dam, 1938); ODNR leases the fishing rights | US Army Corps of Engineers flood control lake (1961); ODNR runs the state park | ODNR Ohio State Parks (built 1955) | ODNR Ohio State Parks (dam 1967) | ODNR Ohio State Parks; Corps of Engineers Tom Jenkins Dam | ODNR Ohio State Parks, Strouds Run State Park (dam 1960) |
| Lake level | USGS 03141000, parameter 62614 (lake elevation): https://waterdata.usgs.gov/monitoring-location/USGS-03141000/ | USACE LRH, `Dillon-Lake.Elev.Inst.15Minutes.0.OBS`: https://water.usace.army.mil/overview/lrh/locations/dillon | None (no public gauge) | None (no public gauge) | USACE LRH, `TomJenkins-Lake.Elev.Inst.15Minutes.0.OBS`: https://water.usace.army.mil/overview/lrh/locations/tomjenkins | None (no public gauge) |
| Water temp | None | None | None | None | None | None |
| Full pool used | 832 ft, ODNR fishing map | 737 ft, ODNR fishing map | 759 ft, ODNR fishing map | 800 ft, ODNR fishing map | 721 ft, ODNR fishing map | 660 ft, ODNR fishing map |
| Map pool (contour datum) | 832 ft, 3 ft contours, surveyed 1999, 3,585 acres: https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/senecalake2.pdf | 737 ft, 3 ft contours, 1999, 1,279 acres: .../dillonlake2.pdf | 759 ft, 3 ft contours, 2006, 333 acres: .../lakelogan2.pdf | 800 ft, 5 ft contours, 1998, 3,060 acres: .../saltforklake2.pdf | 721 ft, 5 ft contours, 1999, 668 acres: .../burroaklake2.pdf | 660 ft, 3 ft contours, 2006, 161 acres: .../dowlake2.pdf |
| Tonight forecast | NWS grid PBZ 32,37 | NWS grid PBZ 6,40 | NWS grid ILN 105,64 | NWS grid PBZ 26,46 | NWS grid RLX 43,119 | NWS grid RLX 44,111 |
| Barometer / observations | KZZV, Zanesville airport | KZZV | KLHQ, Lancaster airport | KZZV | KUNI, Ohio University airport, Albany | KUNI |
| Alerts | OHC121, OHC059, OHZ068, OHZ058 | OHC119, OHZ057 | OHC073, OHZ074 | OHC059, OHZ058 | OHC115, OHC009, OHZ067, OHZ075 | OHC009, OHZ075 |
| Boating rules shown | ODNR Seneca Lake Fishing Area: 399 hp limit; MWCD rules (https://www.mwcd.org/wp-content/uploads/2023/11/rules_and_regulations_for_web2.pdf) for boating, swimming and camping | ODNR Dillon Lake Fishing Area: unlimited horsepower, many coves no wake | ODNR Lake Logan State Park: 10 hp, 10 mph | ODNR Salt Fork Lake Fishing Area: unlimited horsepower, marked speed and ski zones | ODNR Burr Oak State Park: 10 hp, idle above that, no jet drives | ODNR Strouds Run State Park: 10 hp |
| Species shown | saugeye, blue catfish, black and white crappie, largemouth and smallmouth bass, bluegill, white bass, yellow perch | saugeye, hybrid striped bass, blue and channel catfish, largemouth and smallmouth bass, black and white crappie, bluegill | saugeye, channel catfish, largemouth bass, bluegill, black and white crappie, muskellunge (park page; no muskie stocking listed 2016 to 2025) | muskellunge, saugeye, walleye, largemouth and smallmouth bass, black and white crappie, bluegill, white bass, yellow perch | largemouth bass, white and black crappie, bluegill, channel, blue and flathead catfish | saugeye, largemouth bass, white crappie, channel catfish |

Species come from each lake's ODNR fishing area and state park pages, ODNR Waterbody Report survey data ("ODNR fish surveys record" on the species pages) and ODNR Fish Stocking records.

Regulations (2026–27, ODNR Fishing Regulations PDF above): the 30 crappie, 9″ minimum site rule lists Dillon, Salt Fork and Seneca, not Lake Logan, Burr Oak or Dow. Bass: Seneca 5 a day, 15″ minimum; Salt Fork 4 a day split, 2 under 15″ and 2 15″ or longer; Burr Oak and Dow 5 a day, none between 12″ and 15″; Dillon and Lake Logan statewide (5, 12″). Seneca Lake south of State Route 147 is open to trotlines and to jug and float line fishing. Walleye, sauger and saugeye: 6 combined, no minimum at any of the six.

ODNR Fish Stocking dashboard (https://analytics.das.ohio.gov/t/DOPPUB/views/ODNR_Fish_Stocking/FishStocking, data updated 10/27/2026, read Oct. 31, 2026), 2016 to 2025: Seneca saugeye every year (2025: 1,836,000 fry and 348,908 fingerlings) and blue catfish advanced fingerlings 2016 to 2020, 2022 and 2024; Dillon saugeye and hybrid striped bass fingerlings every year and blue catfish 2022 to 2025; Lake Logan saugeye every year and channel catfish yearlings in even years; Salt Fork muskellunge advanced fingerlings (1,927 to 3,660 a year) and saugeye every year; Burr Oak blue catfish 2022 to 2025 and channel catfish in even years; Dow saugeye every year, rainbow trout catchables 2016 to 2022 and channel catfish 2017 and 2019. ODNR's Seneca page also links a striped bass stocking report that the dashboard does not list in these ten years.

Dock season and drawdowns (`data/docks.json`, watched by `tools/check-docks.py`): ODNR's lake drawdown list (2026–27 dates, read Dec. 3, 2026) gives Dillon 737 to 734 ft Nov. 1 to Dec. 1, Lake Logan 759 to 756 ft Nov. 1 to Dec. 1, Salt Fork 800 to 797 ft Nov. 4 to Dec. 1, and Strouds Run (Dow) a 6 ft drawdown whose pool numbers (660 to 658 ft) differ by only 2 ft, with dates listed as Nov. 1, 2022 to Dec. 31, 2026, to prevent damage to the walkway. Burr Oak is not on the list (the Corps runs Tom Jenkins Dam). MWCD posts no winter pool date for Seneca.

Map pins (`js/lake-map-data-seneca.js`, `-dillon.js`, `-logan.js`, `-saltfork.js`, `-burroak.js`, `-dow.js`; shorelines traced from OpenStreetMap, not for navigation; pins read from the ODNR and park maps are marked approximate):

| Lake | Pin | Address | Sources |
|---|---|---|---|
| Seneca Lake | Seneca Lake Marina public ramp (ramp) | Seneca Lake Marina, 16592 Lashley Rd, Senecaville | MWCD Seneca Lake Marina page (https://www.mwcd.org/seneca-lake-marina/); ODNR Seneca Lake Fishing Area (concessionaire ramp off State Route 313, 399 hp) |
| Seneca Lake | Seneca Lake Park ramps (Old Parkside and Park Central) (ramp) | Seneca Lake Park, 22172 Park Road, Senecaville | MWCD Seneca Lake page, https://www.mwcd.org/places/seneca-lake/ (ramps, kayak launch, accessible pier, park entry) |
| Dillon Lake | Marina ramp (ramp) | Dillon State Park marina, south end | ODNR Dillon Lake Fishing Area (two ramps at the south end, 70 docks); ODNR Dillon State Park page (over 90 seasonal docks, four overnight docks, office phone); ODNR Dillon park map |
| Dillon Lake | Big Run Boat Ramp (ramp) | Big Run, east shore near the south end | ODNR Dillon park map |
| Lake Logan | Main ramp and marina (ramp) | Off Lake Logan Road, southeast side | ODNR Lake Logan State Park page (main ramp, Lake Logan Marina 740-380-2956, 10 hp and 10 mph); ODNR park map |
| Lake Logan | Beach and boat ramp (ramp) | North shore by the beach | ODNR Lake Logan State Park page (527 ft beach); ODNR park map |
| Salt Fork Lake | Sugartree Marina ramp (ramp) | Sugartree Marina | ODNR Salt Fork Lake Fishing Area (10 ramps, two marinas, 469 rental docks, Sugartree 740-439-4009); ODNR Salt Fork State Park page (8 ramps by name) |
| Salt Fork Lake | Morning Glory ramp (ramp) | Off Old Twenty-One Road, north side | ODNR Salt Fork State Park page |
| Burr Oak Lake | Dock 1, Dock 3, Dock 4 and lodge ramps (ramp) | Burr Oak State Park | ODNR Burr Oak State Park page (ramps, marina 740-767-3585, 10 hp, no jet drives); ODNR park map |
| Dow Lake | Boat ramp and boathouse (ramp) | Off Strouds Run Road (County Road 20), northeast edge | ODNR Strouds Run State Park page (courtesy dock, tie-up stakes, kayak rack, boathouse 740-594-2628) |
| Dow Lake | Shore fishing by the dam (access) | Off US 50 near the dam | ODNR Dow Lake Fishing Area |

Bait nearby (`data/bait-shops.json`): each shop's Google Maps listing was open with recent reviews on Oct. 31, 2026, and Directions opens that exact listing (`q` where the name plus address opens another business). Seneca Lake Marina's bait and tackle are on MWCD's own marina page.

Gaps (said on the site, never filled in):
- No public lake level at Lake Logan, Salt Fork Lake or Dow Lake; no public water temperature at any of the six.
- Dillon and Burr Oak levels are Corps of Engineers readings and Seneca's is USGS; all provisional.
- No ODNR survey or angler survey tables are copied for these six; ODNR links some PDFs (Seneca, Salt Fork, Burr Oak) and the Stocking page says so.
- ODNR's acreage differs between pages (Dillon 1,376 or 1,560; Lake Logan 333 or 400; Dow 171 or 161); both are shown where it matters.
- No ice reports, no 2026 dock pull dates, and no community trips logged at these lakes yet.

## Lakes: Mosquito Creek Lake, Berlin Lake, West Branch Reservoir, Pymatuning Lake, Lake Milton and Leesville Lake (preview), checked Nov. 3, 2026 (Berlin Mill Creek ramp updated Nov. 24, 2026)

Same system as the other lakes: `?lake=mosquito|berlin|westbranch|pymatuning|milton|leesville`, home pages at `/mosquito/`, `/berlin/`, `/westbranch/`, `/pymatuning/`, `/milton/`, `/leesville/` (built by `tools/build-lake-pages.py`), per lake settings in `js/lakes.js`, region `northeast`. Five have a USGS lake gauge. Pymatuning's USGS gauge (03100500) has posted nothing since June 4, 2026, so `pool.src` is `null`, the pool card says the gauge is stale and the last reading is never shown as current. No lake has a public water temperature gauge.

| Setting | Mosquito Creek Lake | Berlin Lake | West Branch Reservoir | Pymatuning Lake (Ohio side) | Lake Milton | Leesville Lake |
|---|---|---|---|---|---|---|
| Lake level | USGS 03095000, parameter 62615: https://waterdata.usgs.gov/monitoring-location/USGS-03095000/ | USGS 03090000, parameter 62615 | USGS 03092450, parameter 62615 | USGS 03100500, stale since June 4, 2026 (not shown as current) | USGS 03091000, parameter 62615 | USGS 03120000, parameter 62614 |
| Water temp | None | None | None | None | None | None |
| Full pool used | 901 ft, ODNR fishing map | 1,024 ft, Corps summer pool (the ODNR map's 832 ft is on an older datum) | 985.5 ft, ODNR fishing map | 1,008 ft, ODNR fishing map | 948 ft, ODNR fishing map | 963 ft, Corps summer pool (the ODNR map's 997 ft is on an older datum) |
| Map pool (contour datum) | 901 ft, 3 ft contours, surveyed 2004, 7,199 acres: https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/mosquitocreeklake2.pdf | 832 ft, 10 ft contours, 1999, 3,341 acres: .../berlinlake2.pdf | 985.5 ft, 5 ft contours, 2010, 2,729 acres: .../mjkirwanreservoir.pdf | 1,008 ft, 3 ft contours, 2008, 16,349 acres: .../pymatuninglake2.pdf | 948 ft, 3 ft contours, 1998, 1,693 acres: .../lakemilton2.pdf | 997 ft, 5 ft contours, 2000, 1,011 acres: .../leesvillelake2.pdf |
| Tonight forecast | NWS grid CLE 116,61 | NWS grid CLE 109,46 | NWS grid CLE 105,51 | NWS grid CLE 123,73 | NWS grid CLE 110,50 | NWS grid PBZ 37,64 |
| Barometer / observations | KYNG, Youngstown-Warren airport | KYNG | KAKR, Akron Fulton airport | KHZY, Ashtabula airport | KYNG | KPHD, Harry Clever Field |
| Alerts | OHC155, OHZ023 | OHC133, OHC099, OHC151, OHZ022, OHZ033, OHZ032 | OHC133, OHZ022 | OHC007, OHZ014 | OHC099, OHZ033 | OHC019, OHZ040 |
| Boating rules shown | ODNR Mosquito Creek Lake Fishing Area and state park: no hp limit, no wake within 300 ft of shore, no skiing, tubing or PWC north of the SR 88 causeway | ODNR Berlin Lake Fishing Area: no hp limit by day, 10 mph at night | ODNR Kirwan Reservoir Fishing Area and West Branch State Park: unlimited hp, no wake within 300 ft of shore and west of the Rock Spring Road causeway | ODNR Pymatuning Lake Fishing Area: 20 hp | ODNR Lake Milton State Park: no restrictions | MWCD Leesville Lake page: 10 hp |

Species come from each lake's ODNR fishing area and state park pages (MWCD for Leesville), ODNR Waterbody Report survey data and ODNR Fish Stocking records.

Regulations (2026–27, ODNR Fishing Regulations PDF above): walleye, sauger and saugeye 6 combined with a 15″ minimum at Berlin, Lake Milton (including the Mahoning River between the two), Mosquito Creek and West Branch; no minimum at Leesville. The 30 crappie, 9″ minimum site rule lists Lake Milton and Mosquito Creek, not Berlin, West Branch or Leesville. Pymatuning follows the Ohio and Pennsylvania rules: crappie 20 a day, 9″; bass 5 a day, 12″; muskellunge 2 a day, 30″; walleye 6 a day, 15″; all other fish no limit; up to 3 lines with 3 hooks each; a Pennsylvania license on the Pennsylvania shore or any island; ice fishing under Pennsylvania's special rules. Muskellunge elsewhere: 1 a day statewide, no minimum.

ODNR Fish Stocking dashboard (https://analytics.das.ohio.gov/t/DOPPUB/views/ODNR_Fish_Stocking/FishStocking, read Nov. 3, 2026), 2016 to 2025: Mosquito walleye every year (2025: 883,376 fingerlings, plus fry) and 125 bluegill catchables in 2025; Berlin walleye every year (2025: 404,931 fingerlings); West Branch walleye every year but 2023 (2025: 264,996), muskellunge every year (2025: 1,699) and blue catfish 2023 to 2025 (2025: 27,612); Pymatuning walleye every year but 2023 (2025: 293,132), no muskellunge stocked on the Ohio side; Lake Milton walleye every year (2025: 254,873) and muskellunge every year (2025: 1,096); Leesville saugeye every year (2025: 101,544), muskellunge every year (2025: 985) and channel catfish in odd years 2017 to 2025 (2025: 10,125).

Dock season, ramp notices and drawdowns (`data/docks.json`, watched by `tools/check-docks.py`): Berlin's Bonner Road ramp is closed Sept. 14, 2026 to May 28, 2027 (ODNR). The U.S. Army Corps of Engineers (official Berlin Lake Facebook page) said the Mill Creek Campground boat ramp would remain open until Nov. 23, 2026; as of Nov. 24 it is closed for the season. ODNR's Berlin Lake Fishing Area page still lists Mill Creek open 9/7 to 11/25/2026 and 2/27 to 5/21/2027. Do not put the Mill Creek close date back to Nov. 25 from the ODNR page alone; the Corps runs that ramp. Mosquito's marina and beach lots have construction from Oct. 3 (ODNR park page); Lake Milton's fall drawdown typically begins Oct. 15, takes the lake down about 8 ft, and refill starts March 15 (ODNR).

Map pins (`js/lake-map-data-mosquito.js`, `-berlin.js`, `-westbranch.js`, `-pymatuning.js`, `-milton.js`, `-leesville.js`; shorelines traced from OpenStreetMap, not for navigation):

| Lake | Pin | Address | Sources |
|---|---|---|---|
| Mosquito Creek Lake | Main launch ramp (SR 305 entrance) (ramp) | Mosquito Lake State Park, State Route 305 entrance, Cortland | ODNR Mosquito Lake State Park page (Main Launch Ramp: 3 lanes, 5 courtesy docks, 200+ trailer spots, lit, flush restrooms); ODNR Mosquito Creek Lake Fishing Area page (no hp limit, 300 ft no wake); OpenStreetMap slipways 1066560150 to 1066560152 (coordinates) |
| Mosquito Creek Lake | Marina concession ramp (ramp) | Mosquito Lake State Park, State Route 305 entrance | ODNR Mosquito Lake State Park page (Marina Concession Launch Ramp, 330-637-2075, fuel, bait; construction notice from Oct. 3); OpenStreetMap node 9793629784 (coordinates) |
| Mosquito Creek Lake | Campground ramp (registered campers only) (ramp) | Campground, 3620 Hogland Blackstub Rd, Cortland | ODNR Mosquito Lake State Park page (Campground Launch Ramp, campers only, launch light); OpenStreetMap Campground Boat Launch (coordinates) |
| Mosquito Creek Lake | Causeway ramp (SR 88 and SR 46) (ramp) | Southeast corner of State Route 88 and State Route 46 | ODNR Mosquito Lake State Park page (Causeway Launch Ramp: 2 lanes, 120+ spots, lit; no skiing, tubing or PWC north of SR 88); OpenStreetMap node 6788171433, Mecca Boat Ramp (coordinates) |
| Mosquito Creek Lake | Causeway Bait and Tackle (ramp and bait) (shop) | 2233 Greenville Rd NE, Cortland | ODNR Mosquito Lake State Park page (Causeway Bait and Tackle Launch Ramp, 2233 Greenville Rd NE, 330-637-7076); Google listing (open, recent reviews; coordinates) |
| Mosquito Creek Lake | Wildlife launch area (kayaks and small boats) (access) | Off Mahan Denman Rd NE, northwest side | ODNR Mosquito Lake State Park page (Wildlife Launch Area, ODNR Wildlife 440-685-4776); OpenStreetMap way 1182089442 (coordinates) |
| Berlin Lake | Bonner Road ramp (closed to May 28, 2027) (ramp) | Bonner Road, Deerfield | ODNR Berlin Lake Fishing Area page (Bonner Road ramp closed 9/14/2026 to 5/28/2027); OpenStreetMap way 942253439, Berlin Lake Boat Ramp (coordinates) |
| Berlin Lake | Mill Creek ramp (Corps) (ramp) | Mill Creek Recreation Area, US Army Corps of Engineers | U.S. Army Corps of Engineers, official Berlin Lake page, Nov. 19, 2026 ("Mill Creek Campground Boat Ramp will remain open until November 23rd"): https://www.facebook.com/BerlinLakeUSACE/posts/lake-informationthursday-november-19th-2026remindersmill-creek-campground-boat-r/1838834070937233/ ; earlier announcement, Sept. 4, 2026: https://www.facebook.com/BerlinLakeUSACE/posts/due-to-the-constructionclosure-of-the-bonner-rd-boat-ramp-the-mill-creek-campgro/1757258385761469/ ; ODNR Berlin Lake Fishing Area page (still lists Mill Creek open 9/7 to 11/25/2026 and 2/27 to 5/21/2027): https://ohiodnr.gov/go-and-do/plan-a-visit/find-a-property/berlin-lake-fishing-area ; US Army Corps of Engineers, Berlin water control manual (Mill Creek recreation area ramp); OpenStreetMap node 357402758 (coordinates) |
| Berlin Lake | German Church Road ramp (ramp) | 15988 German Church Rd, Atwater | US Army Corps of Engineers, Berlin water control manual (German Church Road ramp, dry below 1009.31 ft); US Census Geocoder (address point) |
| Berlin Lake | Les's Bait & Marina (shop) | 10583 Cobb Rd, Deerfield | Google listing (open, recent reviews; coordinates); US Army Corps of Engineers, Berlin water control manual (marina with boat ramp) |
| West Branch Reservoir | East boat ramp (ramp) | West Branch State Park, east end near the dam | ODNR West Branch State Park page (East Boat Ramp: two paved lanes, lighting, flush restroom, courtesy docks); ODNR West Branch dock map (courtesy docks, 4 hour limit); OpenStreetMap East Boat Ramp (coordinates) |
| West Branch Reservoir | West boat ramp (ramp) | West Branch State Park, south shore | ODNR West Branch State Park page (West Boat Ramp: two paved lanes, lighting, loaner board, vault latrine); OpenStreetMap West Ramp Shelter House (coordinates) |
| West Branch Reservoir | Knapp Road ramp (primitive gravel) (ramp) | Knapp Road, west end of the lake | ODNR West Branch State Park page (Knapp Road Ramp, primitive gravel, west end); ODNR Kirwan Reservoir (West Branch) Fishing Area page (no wake west of the Rock Spring Road causeway); OpenStreetMap (coordinates) |
| West Branch Reservoir | West Branch Marina and fishing pier (access) | 5678 Marina Dr, Ravenna | ODNR West Branch State Park page (West Branch Marina (330) 296-9209, accessible fishing pier); Google listing (address, coordinates) |
| Pymatuning Lake | Padanaram boat ramp (north end) (ramp) | Padanaram area, north end of the Ohio side | ODNR Pymatuning State Park page (Padanaram Boat Ramp, two lanes, seasonal restrooms); ODNR Pymatuning Lake Fishing Area page (20 hp); OpenStreetMap (coordinates) |
| Pymatuning Lake | Birches Landing boat ramp (ramp) | 7001 Pymatuning Lake Rd, Andover | ODNR Pymatuning State Park page (Birches Landing Boat Ramp, 7001 Pymatuning Lake Rd; road closure notice 8/5/26); OpenStreetMap Birches Boating Area slipway (coordinates) |
| Pymatuning Lake | Campground boat ramp (campers) (ramp) | Pymatuning State Park Campground | ODNR Pymatuning State Park page (Campground Boat Ramp, single lane, courtesy dock); OpenStreetMap (coordinates) |
| Pymatuning Lake | Gateway Bait & Tackle (shop) | 6517 OH-85, Andover | Google listing (open, recent reviews; coordinates) |
| Lake Milton | Robinson Point ramp and fishing pier (ramp) | Robinson Point, Lake Milton State Park | ODNR Lake Milton State Park page (Robinson Point: two paved lanes, lighting, flush restrooms, accessible fishing pier); OpenStreetMap Robinson's Point Boat Launch (coordinates) |
| Lake Milton | Pointview ramp (ramp) | Pointview Ave, Lake Milton | ODNR Lake Milton State Park page (Pointview: two paved lanes, lighting, vault latrine); OpenStreetMap (coordinates) |
| Lake Milton | Lake Milton Marina (access) | 16790 Milton Ave, Lake Milton (Harry Meshel picnic area) | ODNR Lake Milton State Park page (Lake Milton Marina (330) 654-4991; fall drawdown from Oct. 15, about 8 ft); Google listing (address, coordinates) |
| Lake Milton | North Coast Bait & Tackle (shop) | 16963 Mahoning Ave, Lake Milton | Google listing (open, recent reviews; coordinates) |
| Leesville Lake | South Fork Marina ramp (ramp) | 4131 Deer Rd SW, Bowerston | MWCD Leesville Lake page (10 hp, two public ramps, 4131 Deer Road SW, Bowerston); MWCD South Fork Marina listing (boating and fishing supplies); OpenStreetMap way 1423647133 (coordinates) |
| Leesville Lake | North Fork Marina (ramp) | 2126 Azalea Rd SW, Carrollton | MWCD Leesville Lake page (two public ramps, marinas); MWCD North Fork Marina listing (fishing supplies); Google listing (address, coordinates) |

Bait nearby (`data/bait-shops.json`): each shop's Google Maps listing was open with recent reviews on Nov. 3, 2026. West Branch now lists Dan's West Branch Bait & Tackle, JS mart-Convenience, bait-Tackle Store, and Les's Bait & Marina. Leesville Lake South Fork Marina is listed at about 5 minutes; Last Stop Tackle Shop stays at about 50 minutes. Checked Dec. 29, 2026.

Gaps (said on the site, never filled in):
- No public water temperature at any of the six. Pymatuning's level gauge is stale since June 4, 2026.
- Pymatuning covers the Ohio side only.
- Ramps not pinned: Trumbull Boat Club and the Corps SR 305 ramp (Mosquito); Dutch Harbor, Deer Creek and Willow Creek (Berlin); Camp and Rock Spring Road (West Branch); Cabin Beach and New Bowers (Pymatuning); Miller's Landing (Lake Milton). Leesville's North Fork Marina pin is from its Google listing.
- No max depth listed by ODNR for West Branch, Lake Milton or Leesville. ODNR gives Lake Milton's build year as 1916 on the fishing page and 1913 on the park page.
- No 2023 walleye stocking listed at Pymatuning or West Branch. No northern pike species page.
- Berlin's ODNR survey PDFs are linked, not copied. No ODNR ice reports, and no community trips logged at these lakes yet.

## Lakes: Grand Lake St. Marys, Caesar Creek Lake and East Fork Lake (preview), checked Nov. 9, 2026

Same system as the other lakes: `?lake=grandlakestmarys|caesarcreek|eastfork`, home pages at `/grandlakestmarys/`, `/caesarcreek/`, `/eastfork/` (built by `tools/build-lake-pages.py`), per lake settings in `js/lakes.js`. Grand Lake St. Marys is region `northwest` ("West central Ohio"); Caesar Creek and East Fork are region `southwest` ("Southwest Ohio"). All three have a USGS lake gauge. None has a public lake surface temperature gauge. East Fork shows the Corps outflow temperature, labelled outflow; Caesar Creek names the Corps temperature profile with its date. Neither feeds the bite rating.

| Setting | Grand Lake St. Marys | Caesar Creek Lake | East Fork Lake (William H. Harsha Lake) |
|---|---|---|---|
| Lake level | USGS 403204084342601, parameter 62614: https://waterdata.usgs.gov/monitoring-location/USGS-403204084342601/ | USGS 03242340, parameter 62614: https://waterdata.usgs.gov/monitoring-location/USGS-03242340/ | USGS 03247040, parameter 62614: https://waterdata.usgs.gov/monitoring-location/USGS-03247040/ |
| Water temp | None. The site says "No public temperature gauge on this water" | No live temperature. USACE Louisville District temperature profile, latest Oct. 19, 2026: https://www.lrl-wc.usace.army.mil/reports/wq/CCK.html (named with its date, never shown as live). The unlabeled daily CWMS series CaesarCreek.Temp-Water.Inst.~1Day.0.lrldlb-raw is not used | USACE outflow temperature, every 15 minutes, CWMS LRL WHHarshaTW.Temp-Water.Inst.15Minutes.0.USGS-raw: https://cwms-data.usace.army.mil/cwms-data/timeseries?office=LRL&name=WHHarshaTW.Temp-Water.Inst.15Minutes.0.USGS-raw (65.66 F at 3:00 p.m. ET Nov. 9, 2026). Labelled outflow, not lake surface. The Corps profile (latest Nov. 20, 2026, https://www.lrl-wc.usace.army.mil/reports/wq/EFR.html) is named on the pool card |
| Full pool used | 871 ft, ODNR fishing map | 849 ft, ODNR fishing map (Corps winter pool 846 ft) | 733 ft summer pool, ODNR fishing map (winter pool 729 ft) |
| Map pool (contour datum) | 871 ft: https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/grandlakestmarys2.pdf | 849 ft: .../caesarcreeklake2.pdf | 733 ft: .../eastforklake2.pdf |
| Tonight forecast | NWS grid ILN 31,102 | NWS grid ILN 52,59 | NWS grid ILN 49,35 |
| Barometer / observations | KAXV, Neil Armstrong airport | KGDK, Xenia airport | KI69, Batavia airport |
| Alerts | OHC107, OHZ034 | OHC165, OHZ071 | OHC025, OHZ078 |
| Boating rules shown | ODNR Grand Lake St. Marys State Park and Fishing Area: unlimited hp, no wake within 300 ft of shore, the state wildlife refuge on the southwest corner closed to boats | ODNR Caesar Creek State Park and Reservoir Fishing Area: unlimited hp | ODNR East Fork State Park and Lake Fishing Area: no hp limit, two of eight ramps hand powered only |

Regulations (2026–27, ODNR Fishing Regulations PDF): crappie 30 a day, 9″ minimum at all three. Grand Lake St. Marys trotlines only in the area bounded by Prairie Creek, Big Chickasaw Creek and the buoy line. No paddlefish may be taken in Caesar Creek Lake or East Fork Lake or within 2,000 ft of either lake and dam. Muskellunge: 1 a day statewide, no minimum.

ODNR Fish Stocking dashboard (https://analytics.das.ohio.gov/t/DOPPUB/views/ODNR_Fish_Stocking/FishStocking, read Nov. 9, 2026), 2016 to 2025: Grand Lake St. Marys yellow perch most years (2025: 397,834 fingerlings), triploid saugeye in 2025 (214,403 fingerlings plus fry) and channel catfish in 2017 (15,898); Caesar Creek saugeye every year (2025: 2,984,565 fry), muskellunge every year (2025: 1,828 advanced fingerlings), blue catfish 2018 to 2022 and 2024 (2024: 14,739) and rainbow trout in 2025; East Fork hybrid striped bass every year (2025: 1,150,000 fry), saugeye every year since 2018 (2025: 212,290), blue catfish every year since 2022 (2025: 21,091) and muskellunge only in 2016 (not listed as stocked on the site).

Map pins (`js/lake-map-data-grandlakestmarys.js`, `-caesarcreek.js`, `-eastfork.js`; shorelines traced from OpenStreetMap, not for navigation): ramp names, roads and coordinates from the ODNR Watercraft boating facilities layer (gis.ohiodnr.gov FacilityGuide), checked against each ODNR state park and fishing area page. Grand Lake St. Marys: seven state ramps plus the City of Celina (Mercelina Park) and Village of Montezuma ramps. Caesar Creek: Wellman Meadows, Furnas Shores, North Pool, Campground and Haines (Young Rd). East Fork: North Shore (with fishing pier), Campground, Slade Road, Tate, Reisinger and Tunnel Mill. The chart mark is the state park marina ramp (Grand Lake St. Marys) or the dam (Caesar Creek Dam and William H. Harsha Dam, Corps CWMS locations).

Bait nearby (`data/bait-shops.json`): each shop's Google Maps listing was open with recent reviews on Nov. 9, 2026. Drive times are OSRM estimates rounded to 5 minutes. Caesar Creek's are measured from the state park marina, because the lake's center point gave times that did not match the roads.

Gaps (said on the site, never filled in):
- No lake surface water temperature at any of the three. East Fork's is an outflow reading; Caesar Creek's profile is dated, not live.
- Hand launches not pinned: Caesar Creek's North Pool hand launch and East Fork's two hand powered ramps.
- ODNR's Grand Lake St. Marys park page says eight ramps; the fishing area page and boating layer list seven state ramps.
- No ODNR ice reports, and no community trips logged at these lakes yet.

## Lakes: Tier B batch 2 (preview), checked Nov. 9, 2026

Ten more lakes, same system: `?lake=cjbrown|rockyfork|ladue|paintcreek|portagelakes|mogadore|loramie|nimisila|cowan|acton`, home pages at `/<id>/` (built by `tools/build-lake-pages.py`), per lake settings in `js/lakes.js`. Regions: `southwest` ("Southwest Ohio") for C.J. Brown, Rocky Fork, Paint Creek, Cowan and Acton; `northeast` ("Northeast Ohio") for LaDue, the Portage Lakes, Mogadore and Nimisila; `northwest` ("West central Ohio") for Lake Loramie. Verification records: build notes progress.md, "Tier B batch 2".

| Lake | Lake level | Water temp | Map pool (contour datum) | Rules shown (ODNR pages, 2026–27 booklet, OAC) | Forecast, observations, alerts |
|---|---|---|---|---|---|
| C.J. Brown Reservoir | USGS 03268090, parameter 62614 (NGVD29): https://waterdata.usgs.gov/monitoring-location/USGS-03268090/ | No live temperature. USACE Louisville District temperature profile, latest Oct. 7, 2026: https://www.lrl-wc.usace.army.mil/reports/wq/CBR.html (named with its date, never shown as live, never in the bite rating). The unlabeled daily CWMS series is not used; USGS 03268100 (Buck Creek below the dam) is a stream gauge and is not used | 1,012 ft, 5 ft contours, surveyed 1998: https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/cjbrownreservoir2.pdf | Unlimited hp; walleye, saugeye and sauger 6 a day, 15″ minimum | NWS grid ILN 60,79; observations Springfield airport (KSGH); alerts OHC023, OHZ053 |
| Rocky Fork Lake | None (USGS 391111083263200 was a 1975 water quality site) | None | 880 ft, 3 ft contours, 1997: https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/rockyforklake2.pdf | Unlimited hp; crappie 30 a day, 9″ | NWS grid ILN 71,45; observations Wilmington airport (KILN); alerts OHC071, OHZ080 |
| LaDue Reservoir | None (USGS 04201900 posts no data) | None | 1,127 ft, 3 ft contours, 1999: https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/laduereservoir2.pdf | Electric only; no bank fishing within 500 ft of the Black Brook and Bridge Creek dams (OAC 1501:31-13-07); walleye 15″ | NWS grid CLE 100,61; observations Cleveland Burke Lakefront airport (KBKL); alerts OHC055, OHZ013 |
| Paint Creek Lake | USACE Huntington District CWMS `PaintCr-Lake.Elev.Inst.15Minutes.0.OBS` (USGS 03232460 posts no data). Page: https://water.usace.army.mil/office/lrh/project/paintcr | USACE outflow temperature, hourly, CWMS LRH `PaintCr-Outflow.Temp-Water.Inst.1Hour.0.OBS` (56.28 F at 7:00 p.m. ET Nov. 9, 2026). Labelled outflow, never lake surface, never in the bite rating | 798 ft, 5 ft contours, 1999: https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/paintcreeklake2.pdf (Corps rule curve 798 ft summer, 787.5 ft winter) | Unlimited hp; crappie 30 a day, 9″; bass 4 a day, 2 under 15″ and 2 at 15″ or longer; no paddlefish in or within 2,000 ft of the lake and dam | NWS grid ILN 74,49; observations Washington Court House airport (KI23); alerts OHC071, OHZ080 |
| Portage Lakes | None (USGS 405747081321700 was a 1977 water quality site; the Long Lake feeder gauge is on the canal, not used) | None | No pool elevation printed; surveyed 2004: https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/portagelakes2.pdf | 400 hp, no wake except parts of Turkeyfoot Lake and East Reservoir on the posted schedule; crappie 30 a day, 9″ on East, North, Turkeyfoot and West; Long Lake bass 3 a day, none from 14″ to 20″, 1 at 20″ or longer (OAC 1501:31-13-09) | NWS grid CLE 91,42; observations Akron Fulton airport (KAKR); alerts OHC153, OHZ021 |
| Mogadore Reservoir | None (USGS 04203990 posts no data) | None | 1,090 ft, 3 ft contours, 2009: https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/mogadorereservoir2.pdf | Electric only; no bank fishing within 500 ft of the dam, on bridges, or in the Ranfield Rd, Congress Lake Rd and SR 43 rights of way (OAC 1501:31-13-07) | NWS grid CLE 97,46; observations Akron Fulton airport (KAKR); alerts OHC133, OHZ022 |
| Lake Loramie | USGS 03261800, parameter 62615 (NAVD88): https://waterdata.usgs.gov/monitoring-location/USGS-03261800/ . The ODNR map names no datum, so the difference from 955 ft is approximate. USGS 03261990 is the Loramie Creek retarding basin and is not used | None | 955 ft, 2 ft contours, 2006: https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/lakeloramie2.pdf | No hp limit, no wake except the west end speed zone, no skiing or tubing; crappie 30 a day, 9″ | NWS grid ILN 38,96; observations Wapakoneta airport (KAXV); alerts OHC149, OHZ043 |
| Nimisila Reservoir | None (USGS 03116400 posts no data). ODNR Nimisila Reservoir Fishing Area page (read Dec. 14, 2026): temporarily drawn down from November 2026 through Spring 2027 to facilitate investigations and inspections of the earthen embankments; boat ramps being rendered unusable. ODNR dam study page: maximum drawdown of approximately 10 to 11 feet below normal pool in winter 2027, refill anticipated to start spring 2027, expected return to typical pool summer 2027 | None | 871 ft, 5 ft contours, 2004: https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/nimisilalake2.pdf | Electric only; statewide limits | NWS grid CLE 92,40; observations Akron Canton airport (KCAK); alerts OHC153, OHZ021 |
| Cowan Lake | None (USGS 03243800 has one 1980 sample). ODNR: drawn down 13.5 ft from Nov. 1, 2026 for dam work, construction early 2027 to spring 2028, refill target summer 2028 | None | 960 ft, 5 ft contours, 1999: https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/cowanlake2.pdf | 10 hp; bass 5 a day, 15″ | NWS grid ILN 56,53; observations Wilmington airport (KILN); alerts OHC027, OHZ072 |
| Acton Lake | None (USGS 03272450 posts no data) | None | 863 ft, 3 ft contours, 1999: https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/actonlake2.pdf | Any motor, over 10 hp at no wake; bass 4 a day, 2 under 15″ and 2 at 15″ or longer | NWS grid ILN 26,59; observations Oxford airport (KOXD); alerts OHC135, OHZ060 |

ODNR Fish Stocking dashboard (https://analytics.das.ohio.gov/t/DOPPUB/views/ODNR_Fish_Stocking/FishStocking, read Nov. 9, 2026), 2016 to 2025: C.J. Brown walleye every year (2025: 294,704 fingerlings) and muskellunge since 2018 (2025: 1,152 advanced fingerlings); Rocky Fork saugeye every year (2025: 261,205) and rainbow trout 2016 to 2019; LaDue walleye most years (2025: 172,562) and channel catfish every other year; Paint Creek saugeye every year (2025: 118,054); Turkeyfoot Lake (Portage Lakes) channel catfish every other year (2025: 5,700); Mogadore channel catfish every other year (2025: 10,009); Lake Loramie saugeye every year (2025: 87,656) and channel catfish most years to 2023; Nimisila channel catfish every other year (2024: 5,039 yearlings) and walleye 2016 to 2018; Cowan saugeye every year (2025: 104,229) and channel catfish 2020; Acton saugeye every year (2025: 89,006). The dashboard also lists East, West and North Reservoir and Long Lake rows with no county; those are not used.

Map pins (`js/lake-map-data-<id>.js`; shorelines traced from OpenStreetMap, not for navigation): ramp names, roads and coordinates from the ODNR Watercraft boating facilities layer (gis.ohiodnr.gov), checked against each ODNR state park and fishing area page. The Portage Lakes and Mogadore maps join several OpenStreetMap water areas.

Bait nearby (`data/bait-shops.json`): each shop's Google Maps listing was open with recent reviews on Nov. 9, 2026. Drive times are OSRM estimates from a main ramp, rounded to 5 minutes.

Gaps (said on the site, never filled in):
- No lake surface water temperature at any of the ten. Paint Creek's is an outflow reading; C.J. Brown's profile is dated, not live.
- No public lake level at Rocky Fork, LaDue, the Portage Lakes, Mogadore, Nimisila, Cowan or Acton.
- Portage Lakes: the ODNR map prints no pool elevation, so there is no contour correction; only Turkeyfoot Lake stocking is shown.
- Nimisila: Summit Metro Parks' own page was not checked; ODNR's page says park land management moved to Summit Metroparks in 2015.
- Acton: ODNR's Hueston Woods page posts no park hours, so no hours chip. LaDue, Mogadore and Nimisila: no hours posted.
- No ODNR ice reports, and no community trips logged at these lakes yet.

## Lakes: MWCD batch (preview), checked Nov. 9, 2026

Seven Muskingum Watershed Conservancy District lakes, same system: `?lake=tappan|piedmont|clendening|atwood|charlesmill|pleasanthill|beachcity`, home pages at `/<id>/`, per lake settings in `js/lakes.js`. Regions: `southeast` ("East central Ohio") for Tappan, Piedmont and Clendening; `northeast` ("East central Ohio") for Atwood and Beach City; `central` ("Central Ohio") for Charles Mill and Pleasant Hill. Verification records: build notes progress.md, "Verification records, MWCD batch".

Common sources: MWCD Rules and Regulations (https://www.mwcd.org/wp-content/uploads/2023/11/rules_and_regulations_for_web.pdf): rule 1.13 (MWCD areas closed 11 p.m. to 6 a.m. except to people fishing, hunting or boating), rule 3.3 (horsepower). MWCD Winter Drawdown Schedule of Oct. 29, 2026 (https://www.mwcd.org/blog/mwcd-announces-winter-drawdown-schedule-and-reservoir-improvement-projects/); partial refills by Mar. 15, 2027; Beach City is not on it. MWCD's lake levels page points to USACE Huntington District (https://water.usace.army.mil/office/lrh/basin/mus). The Corps rule curve winter minimums at Piedmont (905 ft) and Pleasant Hill (1,014 ft) differ from MWCD's winter levels; the pages use MWCD's. USGS 62614 (NGVD29) equals the CWMS reading at all four USGS lakes and the ODNR map pools equal MWCD's normal pools, so there is no datum mismatch. The 2026–27 rules are shown as in force; changes the Ohio Wildlife Council approved Oct. 28, 2026 (effective Mar. 1, 2027) are not written into these pages.

| Lake | Lake level | Water temp | Map pool (contour datum) | Rules shown (MWCD rules, 2026–27 booklet, OAC) | Forecast, observations, alerts |
|---|---|---|---|---|---|
| Tappan Lake | USGS 03128000, parameter 62614 (NGVD29): https://waterdata.usgs.gov/monitoring-location/USGS-03128000/ | None (no USGS 00010, no USACE Temp-Water series) | 899.3 ft, 3 ft contours, 1998: https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/tappanlake2.pdf | 399 hp; crappie 30 a day, 9″; trotlines only above the gas line causeway and SR 646; drawdown Nov. 15, 899.3 to 894.3 ft | NWS grid PBZ 37,57; observations Harry Clever Field (KPHD); alerts OHC067, OHZ049 |
| Piedmont Lake | USGS 03125500, parameter 62614 (NGVD29): https://waterdata.usgs.gov/monitoring-location/USGS-03125500/ | None | 913 ft, 3 ft contours, 1998: https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/piedmontlake2.pdf | 10 hp; crappie 30 a day, 9″; trotlines only in sections 11 and 12 of Kirkwood Township; drawdown Nov. 1, 913 to 908 ft | NWS grid PBZ 38,49; observations KPHD; alerts OHC013, OHZ059 |
| Clendening Lake | USGS 03126500, parameter 62614 (NGVD29): https://waterdata.usgs.gov/monitoring-location/USGS-03126500/ | None | 898 ft, 5 ft contours, 2004: https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/clendeninglake2.pdf | 10 hp; trotlines only east of SR 799; drawdown Nov. 15, 898 to 893 ft | NWS grid PBZ 36,54; observations KPHD; alerts OHC067, OHZ049 |
| Atwood Lake | USGS 03121000, parameter 62614 (NGVD29): https://waterdata.usgs.gov/monitoring-location/USGS-03121000/ | None | 928 ft, 3 ft contours, 1999: https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/atwoodlake2.pdf | 25 hp; trotlines only north and east of SR 542 at Dellroy; drawdown Nov. 8, 928 to 920 ft | NWS grid PBZ 34,66; observations KPHD; alerts OHC019, OHZ040 |
| Charles Mill Lake | USACE Huntington District CWMS `CharlesMill-Lake.Elev.Inst.15Minutes.0.OBS` (USGS 03129500 posts no data) | None | 997 ft, 3 ft contours, 2021: https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/charlesmilllake2.pdf | 10 hp, electric only on Sites Lake; trotlines only north of SR 430; drawdown Nov. 1, 997 to 992 ft | NWS grid CLE 63,30; observations Mansfield airport (KMFD); alerts OHC005, OHZ030 |
| Pleasant Hill Lake | USACE CWMS `PleasantHill-Lake.Elev.Inst.15Minutes.0.OBS` (USGS 03133000 posts no data) | None | 1,020 ft, 3 ft contours, 2019: https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/pleasanthillreservoir2.pdf | Unlimited hp (MWCD; not in rule 3.3); crappie 30 a day, 9″; drawdown Nov. 15, 1,020 to 1,012 ft | NWS grid CLE 65,24; observations KMFD; alerts OHC139, OHZ029 |
| Beach City Lake | USACE CWMS `BeachCity-Lake.Elev.Inst.15Minutes.0.OBS` (USGS 03123500 posts no data) | None | No ODNR fishing page or contour map. MWCD conservation (normal) pool 948 ft (https://www.mwcd.org/places/beach-city-lake/). ODNR Beach City Wildlife Area map: https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/wildlife-area-maps/beachcity.pdf (its ramp symbol is out of date) | 10 hp; no public ramp (MWCD, USACE https://www.lrd.usace.army.mil/Submit-ArticleCS/Recreation/Article/3632236/beach-city-lake/); statewide limits; not on the drawdown schedule | NWS grid PBZ 23,69; observations KPHD; alerts OHC157, OHZ039 |

ODNR Fish Stocking dashboard (read Nov. 9, 2026), 2016 to 2025: Tappan saugeye every year (2025: 341,199); Piedmont muskellunge (2025: 1,510) and saugeye (2025: 356,689) every year; Clendening saugeye every year (2025: 171,308) and blue catfish in 2016 to 2019, 2021, 2023 and 2025 (2025: 17,047); Atwood saugeye every year (2025: 234,488), blue catfish 2023 to 2025 (2025: 15,800) and channel catfish 2020; Charles Mill (dashboard name CHARLES MILL RESERVOIR) saugeye every year (2025: 135,674) and hybrid striped bass 2016 to 2020 and 2022 to 2025 (2025: 22,665); Pleasant Hill saugeye every year (2025: 117,484) and catchable channel catfish 2016 to 2018 and 2021 to 2023; Beach City no rows. Species lists: ODNR Waterbody Report and ODNR pages; Beach City from the ODNR wildlife area map.

Map pins: ramp names, roads and coordinates from the ODNR Watercraft boating facilities layer (gis.ohiodnr.gov), checked against MWCD lake pages. Beach City has one pin, the dam day use area (USACE). Shorelines traced from OpenStreetMap, not for navigation.

Bait nearby (`data/bait-shops.json`): each shop's Google Maps listing was open with recent reviews on Nov. 9, 2026. Beach City now lists TownHouse Drive Thru & General Store, about 30 minutes away. Checked Dec. 29, 2026.

Gaps (said on the site, never filled in):
- No lake surface water temperature at any of the seven.
- Beach City: no ODNR fishing page, no contour map, no ramp, no stocking rows. TownHouse Drive Thru & General Store is listed for bait, about 30 minutes away.
- ODNR's Tappan, Clendening, Atwood and Charles Mill pages post no species list; the Waterbody Report and stocking are used instead.
- No ODNR ice reports, and no community trips logged at these lakes yet.

## Lakes: Tier C batch 1, Northeast Ohio (preview), checked Nov. 10, 2026

Six more lakes, same system: `?lake=wingfoot|eastbranch|guilford|highlandtown|punderson|wellington`, home pages at `/<id>/`, per lake settings in `js/lakes.js`, region `northeast` ("Northeast Ohio"). Verification records: build notes progress.md, "Verification records, Tier C batch 1".

Common sources: ODNR fishing area, wildlife area and state park pages; ODNR lake maps; ODNR GIS (DOW_LakeFishing layer 20 for acres and shoreline, DOW_LakeHPRestrictions, DOW_Facilities, Watercraft boating facilities); OAC 1501:47-5-03 (boating on DOW waters) and OAC 1501:31-13-07, -08 and -09 (2026–27 fishing rules, in force). The March 1, 2027 bass changes are linked to the ODNR news release (https://ohiodnr.gov/discover-and-learn/safety-conservation/about-ODNR/news/ohios-spring-2027-turkey-hunting-seasons-updated-bass-fishing-regulations-approved-by-wildlife-council). USGS site service: no active lake gauge at any of the six (only sampling sites). USACE CWMS: none of the six is a Corps lake (the LRP "EastBranch" location is East Branch Clarion River Lake in Pennsylvania).

| Lake | Lake level | Water temp | Map pool (contours) | Rules shown | Forecast, observations, alerts |
|---|---|---|---|---|---|
| Wingfoot Lake | None | None | 1,162 ft, 3 ft contours, 2009: https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/wingfootlake2.pdf | Any motor, idle speed, no wake (OAC 1501:47-5-03(E)); bass 3 a day, 14″ to 20″ slot until Mar. 1, 2027 | NWS grid CLE 97,44; observations KAKR; alerts OHC133, OHZ022 |
| East Branch Reservoir | None | None | No ODNR fishing page or contour map. City of Akron water supply; Headwaters Park run by Geauga Park District (https://www.geaugaparkdistrict.org/) | Electric only (OAC 1501:47-5-03(B)), 1.5 hp or less at the Headwaters Park launch (Geauga Park District); statewide limits; Geauga Park District hours 6 a.m. to 11 p.m. | NWS grid CLE 104,68; observations Ashtabula airport (KHZY); alerts OHC055, OHZ013 |
| Guilford Lake | None | None | 1,090 ft, 3 ft contours, 2008: https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/guilfordlake2.pdf; ODNR acreage 361 (park page 396) | 10 hp; bass 3 a day, 14″ to 20″ slot until Mar. 1, 2027; dam rehabilitation drawdown about 20 ft (ODNR update Nov. 3, 2026) | NWS grid PBZ 45,79; observations Beaver Falls, Pa. airport (KBVI); alerts OHC029, OHZ041 |
| Highlandtown Lake | None | None | 1,070 ft, 3 ft contours, 2008: https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/highlandtownlake2.pdf | 10 hp (OAC 1501:47-5-03(C); ODNR's HP map layer says electric only); bass 4 a day, 2 under 15″ and 2 15″ or longer until Mar. 1, 2027 | NWS grid PBZ 50,72; observations KBVI; alerts OHC029, OHZ041 |
| Punderson Lake | None | None | 1,144 ft, 5 ft contours, 2009: https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/pundersonlake2.pdf; 80 acres | Electric only (ODNR); statewide limits | NWS grid CLE 100,65; observations KBKL; alerts OHC055, OHZ013 |
| Wellington Upground Reservoir | None | None | 885 ft, 3 ft contours, 2012: https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/wellingtonupgroundreservoir.pdf | Electric only (OAC 1501:47-5-03(A)); sunrise to sunset access; statewide bass (the 15″ rule is for Wellington South Reservoir, a separate 26.5 acre water in ODNR GIS) | NWS grid CLE 66,48; observations Lorain / Elyria airport (KLPR); alerts OHC093, OHZ010 |

ODNR Fish Stocking dashboard (read Nov. 10, 2026), 2016 to 2025: Wingfoot channel catfish 2016, 2022, 2024; Guilford hybrid striped bass 2016, 2018, 2019, 2020, 2022, 2023, channel catfish 2016, 2018, 2020; Highlandtown channel catfish 2016, 2020; Punderson bluegill 2025, channel catfish 2017, 2019, 2021, 2023, 2025, rainbow trout 2016, 2017, 2018, 2019, 2020, 2021, 2022, brown trout 2016; Wellington Upground yellow perch 2016, 2017, 2019, 2020, 2021, 2022, 2023, 2024, 2025, channel catfish 2016, 2018, 2020, 2022, 2024. East Branch has no stocking rows; Wellington Reservoir South is a separate water and not shown.

Map pins: ramp names and coordinates from the ODNR Watercraft boating facilities and DOW_Facilities layers (gis.ohiodnr.gov), checked against ODNR park and wildlife area maps; East Branch's Headwaters Park launch from Geauga Park District. Wingfoot's northwest launch (Farr Ln, ODNR wildlife area map) is named in the text, not pinned. Shorelines traced from OpenStreetMap, not for navigation.

Bait nearby (`data/bait-shops.json`): each shop's Google Maps listing was open with recent reviews on Nov. 10, 2026. Punderson has no shop confirmed; ODNR says the park camp store sells bait.

Gaps (said on the site, never filled in):
- No public lake level or water temperature at any of the six.
- East Branch: no ODNR fishing page, contour map, stocking rows or survey list beyond largemouth bass.
- Guilford depths are far below the map until the dam refill (ODNR expects spring 2027).
- No ODNR ice reports, and no community trips logged at these lakes yet.

## Lakes: Tier C, the last 62 waters (preview), checked Nov. 16, 2026

Same system as the other lakes: `?lake=kiser|hargus|stonelick|grant|lakewhite`, home pages at `/<id>/`, per lake settings in `js/lakes.js`. Build notes and per-water gaps: /workspace/nb-research/tier-c-13-2026-11-16/notes.md.

Common sources: ODNR fishing area, wildlife area and state park pages; ODNR lake maps; ODNR GIS (DOW_LakeFishing for acres and shoreline, DOW_LakeHPRestrictions, Watercraft boating facilities); OAC 1501:47-5-03 (boating on DOW waters) and OAC 1501:31-13-07 and -09 (2026–27 fishing rules, in force). The March 1, 2027 bass changes are linked to the ODNR news release (https://ohiodnr.gov/discover-and-learn/safety-conservation/about-ODNR/news/ohios-spring-2027-turkey-hunting-seasons-updated-bass-fishing-regulations-approved-by-wildlife-council). USGS site service: none of these waters has a lake gauge posting live level or temperature, and none is an Army Corps lake.

| Lake | Lake level | Water temp | Map pool (contours) | Rules shown | Forecast, observations, alerts |
|---|---|---|---|---|---|
| Kiser Lake | None | None | 1,067 ft, 3 ft contours, 2003: https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/kiserlake2.pdf; 394 acres | No motors (ODNR); bass 3 a day, 14″ to 20″ slot until Mar. 1, 2027; statewide crappie | NWS grid ILN 51,89; observations Urbana Grimes Field (KI74); alerts OHC021, OHZ052 |
| Hargus Creek Lake | None | None | 821.5 ft, 5 ft contours, 1997: https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/harguscreeklake2.pdf; 143 acres | Electric and hand powered boats only (ODNR); bass 4 a day, 2 under 15″ and 2 15″ or longer until Mar. 1, 2027; statewide crappie | NWS grid ILN 90,67; observations Rickenbacker (KLCK); alerts OHC129, OHZ064 |
| Stonelick Lake | None | None | 874.2 ft, 3 ft contours, 1998: https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/stonelicklake2.pdf; 161 acres | Electric and hand powered boats only (ODNR); statewide limits | NWS grid ILN 51,45; observations Batavia airport (KI69); alerts OHC025, OHZ078 |
| Grant Lake | None | None | No ODNR contour map (ODNR Grant Lake Wildlife Area page: https://ohiodnr.gov/go-and-do/plan-a-visit/find-a-property/grant-lake-wildlife-area) | 10 hp (OAC 1501:47-5-03(C)); statewide limits | NWS grid ILN 56,35; observations Batavia airport (KI69); alerts OHC015, OHZ079 |
| Lake White | None | None | 573.75 ft, 3 ft contours, 2003: https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/lakewhite2.pdf; 333 acres | No horsepower limit (ODNR fishing page); statewide limits; park hours sunrise to sunset | NWS grid ILN 88,43; observations Pike County Airport (KEOP); alerts OHC131, OHZ082 |

ODNR Fish Stocking dashboard (read Nov. 16, 2026), 2016 to 2025: Kiser channel catfish 2016, 2017, 2019, 2021, 2023, 2025, yellow perch 2019 to 2025 every year, hybrid striped bass 2016 to 2024 every year; Hargus Creek channel catfish 2016, 2018, 2020, 2022, 2024; Stonelick channel catfish 2016, 2018, 2020, 2022, 2024, rainbow trout 2016 to 2022; Grant channel catfish 2016, 2018, 2020, 2024; Lake White saugeye 2017 to 2025 every year, channel catfish 2017, 2018, 2019, 2021, 2023, 2025, bluegill 2017.

Map pins: ramp names and coordinates from the ODNR Watercraft boating facilities layer (gis.ohiodnr.gov), checked against ODNR park and wildlife area maps. Shorelines traced from OpenStreetMap, not for navigation.

Bait nearby (`data/bait-shops.json`): each shop's Google Maps listing was open with recent reviews on Nov. 16, 2026; drive times are OSRM road times.

Gaps (said on the site, never filled in):
- No public lake level or water temperature at any of these waters.
- Kiser: ODNR pages differ on launches (one ramp and four small launches on the fishing page, two launches elsewhere) and piers (five vs two); the marina is listed by ODNR but Google shows the Kiser Lake Marina listing as permanently closed, so it is not a bait shop here.
- Hargus Creek: the lake bait shop listing is not used (a recent review says it sells no bait); nearest confirmed bait is in Lancaster.
- Grant: no ODNR contour map, no acreage on the wildlife area page, and no ODNR survey numbers.
- Acreage differs between ODNR pages and maps on some waters; the page uses the map's figure and names it.
- No ODNR ice reports, and no community trips logged at these lakes yet.

## Lakes: Tier C, the last 62 waters (preview), checked Nov. 16, 2026

Same system as the other lakes: `?lake=kiser|hargus|stonelick|grant|lakewhite|lakerupert|jackson|wolfrun|tycoon|lakehope|findlayreservoirs|bresler|fergusonmetzger`, home pages at `/<id>/`, per lake settings in `js/lakes.js`. Build notes and per-water gaps: /workspace/nb-research/tier-c-13-2026-11-16/notes.md.

Common sources: ODNR fishing area, wildlife area and state park pages; ODNR lake maps; ODNR GIS (DOW_LakeFishing for acres and shoreline, DOW_LakeHPRestrictions, Watercraft boating facilities); OAC 1501:47-5-03 (boating on DOW waters) and OAC 1501:31-13-07 and -09 (2026–27 fishing rules, in force). The March 1, 2027 bass changes are linked to the ODNR news release (https://ohiodnr.gov/discover-and-learn/safety-conservation/about-ODNR/news/ohios-spring-2027-turkey-hunting-seasons-updated-bass-fishing-regulations-approved-by-wildlife-council). USGS site service: none of these waters has a lake gauge posting live level or temperature, and none is an Army Corps lake.

| Lake | Lake level | Water temp | Map pool (contours) | Rules shown | Forecast, observations, alerts |
|---|---|---|---|---|---|
| Kiser Lake | None | None | 1,067 ft, 3 ft contours, 2003: https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/kiserlake2.pdf; 394 acres | No motors (ODNR); bass 3 a day, 14″ to 20″ slot until Mar. 1, 2027; statewide crappie | NWS grid ILN 51,89; observations Urbana Grimes Field (KI74); alerts OHC021, OHZ052 |
| Hargus Creek Lake | None | None | 821.5 ft, 5 ft contours, 1997: https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/harguscreeklake2.pdf; 143 acres | Electric and hand powered boats only (ODNR); bass 4 a day, 2 under 15″ and 2 15″ or longer until Mar. 1, 2027; statewide crappie | NWS grid ILN 90,67; observations Rickenbacker (KLCK); alerts OHC129, OHZ064 |
| Stonelick Lake | None | None | 874.2 ft, 3 ft contours, 1998: https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/stonelicklake2.pdf; 161 acres | Electric and hand powered boats only (ODNR); statewide limits | NWS grid ILN 51,45; observations Batavia airport (KI69); alerts OHC025, OHZ078 |
| Grant Lake | None | None | No ODNR contour map (ODNR Grant Lake Wildlife Area page: https://ohiodnr.gov/go-and-do/plan-a-visit/find-a-property/grant-lake-wildlife-area) | 10 hp (OAC 1501:47-5-03(C)); statewide limits | NWS grid ILN 56,35; observations Batavia airport (KI69); alerts OHC015, OHZ079 |
| Lake White | None | None | 573.75 ft, 3 ft contours, 2003: https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/lakewhite2.pdf; 333 acres | No horsepower limit (ODNR fishing page); statewide limits; park hours sunrise to sunset | NWS grid ILN 88,43; observations Pike County Airport (KEOP); alerts OHC131, OHZ082 |
| Lake Rupert | None | None | 708 ft, 3 ft contours, 2006: https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/lakerupert2.pdf; 327 acres | No horsepower limit, no wake (ODNR fishing page); over 10 hp at idle (OAC 1501:47-5-03(D)); bass 5 a day, none from 12″ to 15″ until Mar. 1, 2027; statewide crappie | NWS grid RLX 28,102; observations Jackson airport (KJRO); alerts OHC163, OHZ084 |
| Jackson Lake | None | None | 700 ft, 3 ft contours, 2006: https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/jacksonlake2.pdf; 252 acres on the map | 10 hp, bigger motors at no wake (ODNR fishing page; the park page says any hp at idle); statewide limits | NWS grid RLX 26,89; observations Jackson airport (KJRO); alerts OHC079, OHZ083 |
| Wolf Run Lake | None | None | 798 ft, 3 ft contours, 2006: https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/wolfrunlake2.pdf; 207 acres on the map | 10 hp (ODNR); bass 3 a day, 14″ to 20″ slot until Mar. 1, 2027; statewide crappie | NWS grid PBZ 28,32; observations Zanesville airport (KZZV); alerts OHC121, OHZ068 |
| Tycoon Lake | None | None | 616.4 ft, 3 ft contours, 2003: https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/tycoonlake2.pdf; 183 acres on the map | Any motor at idle speed, no wake (ODNR; OAC 1501:47-5-03(E)); bass 3 a day, 14″ to 20″ slot until Mar. 1, 2027; statewide crappie | NWS grid RLX 35,91; observations Jackson airport (KJRO); alerts OHC053, OHZ086 |
| Lake Hope | None | None | Older scan, no pool elevation or survey year printed: https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/lakehope1.pdf; 120 acres | Electric motors and hand powered boats only (ODNR); statewide limits | NWS grid RLX 33,109; observations Ohio University airport, Albany (KUNI); alerts OHC163, OHZ084 |
| Findlay Reservoirs | None | None | 815 ft pool, 2003, no contour interval printed: https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/findlayreservoirs2.pdf; Reservoir 1 186 acres, Reservoir 2 644 acres on the map | Reservoir 1 electric only, Reservoir 2 9.9 hp (ODNR); statewide limits | NWS grid CLE 21,37; observations Findlay Airport (KFDY); alerts OHC063, OHZ017 |
| Bresler Reservoir | None | None | 850.5 ft pool: https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/breslerreservoir2.pdf; 582 acres at maximum water level, 44 ft at most (ODNR) | Electric motors only (ODNR); statewide limits | NWS grid IWX 101,25; observations Lima airport (KAOH); alerts OHC003, OHZ025 |
| Ferguson and Metzger Reservoirs | None | None | 921 ft pool, 3 ft contours, Ferguson 2006, Metzger 2008: https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/fergusonmetzgerreservoirs2.pdf; 308 and 157 acres on the map | No gas motors (ODNR); crappie 30 a day, 9″ minimum | NWS grid IWX 108,26; observations Lima airport (KAOH); alerts OHC003, OHZ025 |

ODNR Fish Stocking dashboard (read Nov. 16, 2026), 2016 to 2025: Kiser channel catfish 2016, 2017, 2019, 2021, 2023, 2025, yellow perch 2019 to 2025 every year, hybrid striped bass 2016 to 2024 every year; Hargus Creek channel catfish 2016, 2018, 2020, 2022, 2024; Stonelick channel catfish 2016, 2018, 2020, 2022, 2024, rainbow trout 2016 to 2022; Grant channel catfish 2016, 2018, 2020, 2024; Lake White saugeye 2017 to 2025 every year, channel catfish 2017, 2018, 2019, 2021, 2023, 2025, bluegill 2017; Lake Rupert saugeye 2016 to 2025 every year, channel catfish 2016, 2018, 2020; Jackson channel catfish 2017, 2019, 2021, 2023, 2025; Wolf Run saugeye 2016 to 2025 every year, yellow perch 2017, 2019, 2020, 2021, 2022, 2024, 2025, channel catfish 2016, 2018, 2020, 2022, rainbow trout 2016 to 2022, brown trout 2024; Tycoon channel catfish 2017, 2021, 2023, 2025; Lake Hope yellow perch 2016, 2017, 2019 to 2022, channel catfish 2017, 2019, 2021; Findlay Reservoir 1 walleye 2016 to 2025, saugeye 2017 to 2025, yellow perch 2016, 2017, 2019 to 2025; Findlay Reservoir 2 walleye 2016 to 2025, saugeye 2017 to 2025, yellow perch 2016 to 2025; Bresler walleye 2016 to 2025, yellow perch 2016 to 2022, 2024, 2025; Ferguson walleye 2016 to 2025, saugeye 2017 to 2025, yellow perch 2016 to 2025; Metzger saugeye and yellow perch 2016 to 2025, channel catfish 2024.

Map pins: ramp names and coordinates from the ODNR Watercraft boating facilities layer (gis.ohiodnr.gov), checked against ODNR park and wildlife area maps. Shorelines traced from OpenStreetMap, not for navigation.

Bait nearby (`data/bait-shops.json`): each shop's Google Maps listing was open with recent reviews on Nov. 16, 2026; drive times are OSRM road times.

The Findlay reservoirs, Bresler Reservoir and Ferguson and Metzger are city water supply reservoirs (City of Findlay, City of Lima) open to fishing; rules and facilities shown are ODNR's, from its fishing area pages.

Gaps (said on the site, never filled in):
- No public lake level or water temperature at any of these waters.
- Kiser: ODNR pages differ on launches (one ramp and four small launches on the fishing page, two launches elsewhere) and piers (five vs two); the marina is listed by ODNR but Google shows the Kiser Lake Marina listing as permanently closed, so it is not a bait shop here.
- Hargus Creek: the lake bait shop listing is not used (a recent review says it sells no bait); nearest confirmed bait is in Lancaster.
- Grant: no ODNR contour map, no acreage on the wildlife area page, and no ODNR survey numbers.
- Acreage differs between ODNR pages and maps on some waters; the page uses the map's figure and names it.
- Lake Rupert: ODNR's fishing page says no horsepower limit at no wake speed; OAC 1501:47-5-03 says motors over 10 hp at idle or no wake. Both are shown. The fishing page and the wildlife area page give different wildlife area sizes (1,298 and 1,446 acres).
- Jackson: ODNR's fishing area page says a 10 hp limit with bigger motors at no wake; the state park page says any horsepower at idle speed. Both are shown. Muskie and carp are named only on the park page. Acreage differs across ODNR pages (251, 242) and the map (252).
- Wolf Run: crappie and trout are named on the park page; the species list shows only what survey or stocking data confirm, and trout are on the Trout page.
- Tycoon: ODNR's fishing page and OAC 1501:47-5-03 say any motor at idle speed; ODNR's HP map layer says electric only. The page shows the fishing page and OAC rule.
- Lake Hope: ODNR's map is an older scan with no pool elevation or survey year, so no contour correction is possible. Crappie are named on the park page only.
- Findlay reservoirs: the map prints no contour interval; ODNR has one fishing page (Reservoir 2) covering both; the Blanchard River gauge nearby is a river gauge and is not used.
- Ferguson and Metzger: ODNR's page says Ferguson is stocked with walleye and Metzger with saugeye; the stocking dashboard also lists saugeye in Ferguson since 2017. The page shows the dashboard numbers.
- No ODNR ice reports, and no community trips logged at these lakes yet.

## Lake-aware Species (js/species-lake.js)

Which species live at each lake: the `species` list for each lake in `js/lakes.js` (the script also rewrites
`data-lakes` on each card from it, and the HTML carries the same lists for the no JS view). Order on the page: this
month's Biting now picks first (from `.github/build-inputs/biting-data.js` / `.github/build-inputs/biting-data-lakes.js`, loaded per lake as `js/biting/<id>.js`), then every other species on the
lake's list, then a closed "Not at <lake>" dropdown with species that no ODNR record lists at that lake. Ramps and
access: the lake's map data places of type ramp or access, shown with their own source labels.

Species lists, checked Oct. 29, 2026 (a species is listed at a lake only when an official ODNR source shows it there):
- ODNR fishing area and state park pages (linked in the lake tables above).
- ODNR Waterbody Report (fish survey data, 2011 to 2026), filter Location Name: https://analytics.das.ohio.gov/t/DOPPUB/views/WaterbodyReport/WaterbodyReport
- ODNR Fish Stocking: https://analytics.das.ohio.gov/t/DOPPUB/views/ODNR_Fish_Stocking/FishStocking
- ODNR Fishing Tips (hybrid striped bass stocked in Buckeye Lake, Griggs and O'Shaughnessy, among others).
Added Oct. 29, 2026 from these: yellow perch at Hoover and Alum Creek; blue catfish at Alum Creek (stocked 2023 to 2025)
and O'Shaughnessy (stocked 2022, 2023, 2025); hybrid striped bass and white bass at Buckeye Lake; saugeye, crappie,
bluegill, channel catfish, largemouth and smallmouth bass and white bass at O'Shaughnessy and Griggs; smallmouth bass at
Indian Lake. Delaware Lake unchanged (ODNR stocked saugeye there only through 2009, and no survey since 2011 records them).

## Share card (js/tonight-tools.js)

No new data. The card copies the Tonight at a glance strip (USGS or USACE gauge with its "Checked" time; bite rule of thumb
from the NWS forecast with its "Checked" time) and prints "--" for anything missing. Static per-lake OG images
(`assets/og/og-<lake>.png` for every lake but Hoover) are the site art with the lake's name, no live data.

## Dock season (water.html#docks), checked Oct. 28, 2026 (Hoover status updated Nov. 19, 2026; Berlin Mill Creek ramp updated Nov. 24, 2026)

Built from `data/docks.json` by `tools/build-docks.py` (then `tools/stamp-version.py`). `js/docks.js` flips an
"ending" line to its after text once the date passes in Columbus, and flags a check older than 14 days. No fetches.

- Hoover: Columbus Recreation and Parks, Marinas & Docks: public dock season May 1 to Oct. 31 at the Griggs, Hoover
  and O'Shaughnessy marinas, dock office 614-645-3337.
  https://columbusrecparks.com/facilities/rentals/marinas-and-docks/ . Facility Alerts (no Hoover item on Oct. 28):
  https://columbusrecparks.com/facilities/alerts/ . Hoover Reservoir Parkland (Watershed Management 614-645-1721):
  https://columbusrecparks.com/parks/hoover-reservoir-parkland/ . Last year, news only: The Westerville News, Nov. 1,
  2025, "The final sailboats were removed from Hoover Reservoir's city docks Friday" (Oct. 31, 2025):
  https://www.thewestervillenews.com/p/summer-ends-when-boats-leave-hoover . No ramp dock pull date is posted.
- Alum Creek: ODNR Alum Creek State Park (office 740-548-4631, dock lottery), Alum Creek Marina docking page
  (12 transient slips, max 4 days; April and October hours Sat. and Sun. only, 9 am to 6 pm; 740-548-6056).
  https://ohiodnr.gov/go-and-do/plan-a-visit/find-a-property/alum-creek-state-park and https://www.alumcreekmarina.net/docking.html
- Buckeye Lake: ODNR Buckeye Lake State Park (office 740-527-4218; lottery docks at Fairfield Beach).
  https://ohiodnr.gov/go-and-do/plan-a-visit/find-a-property/buckeye-lake-state-park
- Drawdowns: ODNR, Winter Drawdowns at Ohio State Park Lakes (2026–27 table, read Dec. 3, 2026): Alum Creek 3 ft,
  10/01/26 to 11/01/26, refill 03/15/27 to 04/15/27, flood control (Corps of Engineers); Buckeye Lake 3 ft, 11/15/26
  to 12/15/26, refill 03/01/27 to 05/01/27, dock maintenance, seawall repair, shoreline maintenance.
  https://ohiodnr.gov/discover-and-learn/land-water/inland-lakes/osp-winter-drawdowns
- Hoover, Nov. 19, 2026: the site owner reported that the marina docks and the public launch courtesy docks are
  pulled for the season. The city and ODNR have not posted a confirmation. That report lives in `data/docks.json`
  under `attributions` (id `nightbite-owner`) and is not in the `watch` list, so `tools/check-docks.py` does not
  fetch it. The rental calendar is unchanged: public boat dock rentals ran May 1 to Oct. 31, which is not a report
  of which docks are in the water.
- No official 2026 dock pull date is posted for Hoover, Alum Creek or Buckeye Lake. Hoover's pulled-for-the-season
  line is the site owner report of Nov. 19, 2026, not an agency posting.
- Berlin, Nov. 24, 2026: the U.S. Army Corps of Engineers (Pittsburgh District official Berlin Lake Facebook page)
  said the Mill Creek Campground boat ramp would remain open until Nov. 23, 2026. That notice was first posted
  Sept. 4, 2026 and repeated in lake information posts, including Nov. 19, 2026. The ramp is now closed for the
  season. ODNR's Berlin Lake Fishing Area page still lists it open to Nov. 25, 2026, and open again from Feb. 27
  to May 21, 2027. The Corps close date lives in `data/docks.json` under `attributions` (id `usace-berlin-fb`) and
  is not in the `watch` list, so `tools/check-docks.py` does not fetch Facebook and should not put the date back to
  Nov. 25 from the still-watched ODNR page alone.
- Watching: `python3 tools/check-docks.py` reads every page in the `watch` list of `data/docks.json` and compares
  the dock, ramp, closure and drawdown sentences with `tools/docks-watch-state.json`. Last line `RESULT: CHANGED n`
  means read the +/- lines and the page, update `data/docks.json` (and `checked`), rebuild, then rerun with
  `--update` and commit the new baseline. Entries under `attributions` are not fetched. ODNR, Columbus and the
  Corps also post on Facebook; those are not watched.

## Ice season (ice.html), checked Oct. 27, 2026

- ODNR Ice Fishing Safety: https://ohiodnr.gov/discover-and-learn/safety-conservation/recreational-safety/ice-fishing-safety
  ("No ice is safe ice", safety tips, six tip-ups labeled with name and address, Buckeye Lake as a saugeye ice lake).
- ODNR Ice Thickness Guidelines: https://ohiodnr.gov/discover-and-learn/safety-conservation/recreational-safety/ice-thickness-guidelines
  (linked only; no thickness numbers on the site).
- City of Columbus Watershed Management (Hoover "subject to significant water level fluctuation", 614-645-1721):
  https://www.columbus.gov/Services/Columbus-Water-Power/About-Columbus-Water-Power/The-Division-of-Water/Reservoir-Land-Stewardship-Program/About-the-Columbus-Watershed-Management-Section
- Winter species: December to February picks from the site's own biting data. No ice reports, ever.

## Offline and Add to Home Screen

No new data. The service worker (`sw.js`) caches this site's own files only; live NWS, USGS and Corps of Engineers requests are never cached by it. The last good live readings are kept in the browser (localStorage) and shown offline with "Offline. Last updated HH:MM ET". Details and the plan for the live site are in SERVICE-WORKER.md.

## Stocking & surveys (stocking.html), checked Oct. 27, 2026
- ODNR District 1 lake PDFs, `https://ohiodnr.gov/static/documents/wildlife/fishing-forecasts-reports/d1/lakes/<Lake> <Species> Stocking|Survey up20.pdf` and the Angler Survey PDFs. Data through 2019; files last modified Mar. 15, 2024 on ODNR's server. Values copied by hand from the PDF tables and checked against the rendered PDF.
- Hoover: saugeye, blue catfish and walleye stocking; saugeye, crappie and largemouth bass length at age with ODNR's statewide average; 2016 angler survey. Alum Creek: saugeye and muskellunge stocking; the same three growth tables; 2018 angler survey.
- Not copied: catch rate bar charts (images only, linked); channel catfish growth tables (ages don't line up cleanly, linked).
- Forecast bullets: summarized from the Fishing Forecast on each ODNR fishing area page (hoover-reservoir-fishing-area, alum-creek-lake-fishing-area). Undated by ODNR.
- Buckeye Lake: ODNR's fishing area page posts no stocking, survey or forecast data. Lake facts (built about 1830, about 2,873 acres, average about 6 ft, max about 14 ft) are from that page.
- Newer stocking (2020 on): ODNR Fish Stocking Database on DataOhio, https://ohiodnr.gov/buy-and-apply/hunting-fishing-boating/fishing-resources/fish-stocking-records . Linked, not copied.
- Habitat map: links to ODNR's Interactive Ohio Lake Fishing Map (ArcGIS Experience, deep link per lake) and ODNR's lake depth map PDFs (dam.assets.ohio.gov .../wildlife/maps/hooverreservoir2.pdf, alumcreeklake2.pdf, buckeyelake2.pdf). Nothing hosted or traced; reuse terms for the GIS service were not found.
- Built by tools/build-stocking.py (values live in the script). Edit there, run it, then tools/stamp-version.py.

## Lake facts gaps (preview), checked Oct. 31, 2026

- Columbus night speed (O'Shaughnessy, Griggs): Columbus City Code 921.01-1(G), added by ordinance 0698-2024 (final action April 19, 2024): "No person shall operate any motorized vessel on waterways of the city at a speed exceeding ten (10) miles per hour between sunset and sunrise." City Clerk legislation PDF: https://mcclibraryfunctions.azurewebsites.us/api/ordinanceDownload/16219/1286124/pdf. The 40 mph limit from Columbus Recreation and Parks applies by day.
- Clear Fork Reservoir rules: Mansfield Codified Ordinances chapter 971 (https://codelibrary.amlegal.com/codes/mansfield/latest/mansfield_oh/0-0-0-19714): 971.04 idle speed, no wake anywhere on the reservoir; 971.02(b) no boat fishing within 500 lineal ft upstream of the dam, (c) shore fishing zones, (f) no swimming or wading; 971.03(g) picnic areas close at dark, (j) no parking from darkness to dawn except in designated camping areas. ODNR's 8 mph figure is kept as a note only.
- Twin Lakes (O'Shaughnessy): the west side cove off Dublin Rd (SR 745), near the dam. City map, 2025 (https://columbusrecparks.com/wp-content/uploads/2025/09/OShaughnessy-Reservoir-Map.pdf): canoe and kayak launch, point S. ODNR fishing map, revised 2010 (https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/maps/oshaughnessyreservoir2.pdf): boat ramp, parking, restrooms and picnic area. The site says paddle access and "check before you trailer". The old pin sat at City point O (east side, south of Clark Shaw Rd), which is a separate canoe and kayak launch; it is now its own pin.
- Deer Creek Lake acres: 1,277 surface acres at the 810 ft summer pool, US Army Corps of Engineers (https://www.lrd.usace.army.mil/Missions/Recreation/Display/Article/3632264/deer-creek-lake/). The fishing map says 1,301 (810.5 ft datum) and ODNR's fishing page 1,290; both are shown as the other figures.
- Madison Lake acres: 98 acres on ODNR's Madison Lake Fishing Area page (https://ohiodnr.gov/go-and-do/plan-a-visit/find-a-property/madison-lake-fishing-area) and fishing map; deepest just under 6 ft (same page). The state park page says 106. Winter pool: ODNR's drawdown list did not show Madison Lake when checked, so the site keeps "Not listed by ODNR".
- Madison Lake bait: no shop that sells bait was confirmed within a 30 minute drive. Candidates checked on Google Maps (Walmart Supercenter London, Tractor Supply London, Dwyer Bros London, West Jefferson Hardware) do not list bait. The nearest bait and tackle shops are over 30 minutes away. data/bait-shops.json stays empty for Madison Lake.
- Hoover facts card: ODNR Hoover Reservoir Fishing Area (https://ohiodnr.gov/go-and-do/plan-a-visit/find-a-property/hoover-reservoir-fishing-area): built 1955, 2,818 acres, summer drawdowns of 5 ft or more not uncommon; fishing map (hooverreservoir2.pdf): about 2,884 acres, 45 mi shoreline; boat rules, Columbus Recreation and Parks (https://columbusrecparks.com/parks/hoover-reservoir/).
- Alum Creek facts card: US Army Corps of Engineers (https://www.lrd.usace.army.mil/Missions/Recreation/Display/Article/3632213/alum-creek-lake/): dam finished 1974, 3,387 acres, 46 mi shoreline, no wake north of Cheshire Rd; ODNR Alum Creek State Park (https://ohiodnr.gov/go-and-do/plan-a-visit/find-a-property/alum-creek-state-park): 3,387 acres, four ramps plus a camper ramp, 3,000 ft beach open in daylight, no wake north of US 36/SR 37; ODNR Alum Creek Lake Fishing Area: about 60 ft deep near the dam; fishing map (alumcreeklake2.pdf): 3,330 acres, 68.6 mi shoreline.
- Buckeye Lake: 3,100 acres and the Fairfield Beach and Crystal Beach swim areas (daylight, Memorial Day to Labor Day) from ODNR Buckeye Lake State Park (https://ohiodnr.gov/go-and-do/plan-a-visit/find-a-property/buckeye-lake-state-park). The fishing map's 2,873 stays first.
- Not found: a swimming rule or beach for Knox Lake; a public water temperature for Madison Lake, Knox Lake or Clear Fork Reservoir.

## Lake rules, water quality and Buckeye facts (preview, Phase 2)

Checked Oct. 27, 2026. Copied only from the agency that runs each lake; nothing is paraphrased into a new rule.

- Hoover boating rules (water.html#rules): Columbus City Code 921.01 (https://library.municode.com/oh/columbus/codes/code_of_ordinances?nodeId=TIT9STPAPUPRCO_CH921WARE): 10 hp, 8 to 22 ft (sail to 25 ft), 10 mph, idle within 100 ft of shore, motors over 10 hp tilted or prop removed, no water skiing, no boating within 100 ft downriver of the dam; 921.01-1(F) bans personal watercraft. Columbus Rec and Parks Hoover page (https://columbusrecparks.com/parks/hoover-reservoir-parkland/) lists 9.9 hp max, no wakeboarding, tubing or swimming in any City reservoir.
- Alum Creek: ODNR Alum Creek Lake Fishing Area page: unlimited horsepower, portions of the lake are no wake zones.
- Buckeye Lake: ODNR Buckeye Lake Fishing Area page: no horsepower restrictions; built about 1830, about 6 ft average and 14 ft max depth, relatively flat bottom with little woody cover. 2,873 acres and the 300 ft no wake zone are from the ODNR fishing map (buckeyelake2.pdf).
- Fishing seasons and limits are not copied. The "Check official regs" button links ODNR's Ohio Fishing Regulations PDF.
- Water quality (water.html#water-quality): links only, to ODH BeachGuard (https://publicapps.odh.ohio.gov/beachguardpublic/) and Ohio EPA harmful algal blooms (https://epa.ohio.gov/monitor-pollution/pollution-issues/harmful-algae-blooms). No advisory status is fetched or shown.
- Species stocking lines (tools/build-species-stocking-lines.py): one line on saugeye, blue catfish, walleye, muskellunge, black and white crappie, largemouth bass and channel catfish pages, copied from the same ODNR PDFs as /stocking, linking to it for that lake. None on Buckeye, which has no ODNR tables.

## Tonight, in short and Local notes (preview, Phase 3)

- "Tonight, in short" (home Tonight card, js/conditions.js renderLine) restates numbers already on the page in one line: sunset (or "after dark now"), tonight's NWS hourly wind range and top rain chance from sunset to 2 AM, storms if the storm line found any, the KCMH 3 hour pressure trend, the gauge water temp when there is one, and the pool card's "below full pool" figure and 7 day trend word. No score, no prediction; it hides when none of those are loaded. The separate "Tonight's bite" rule of thumb line is unchanged.
- Local notes (water.html#notes) holds the owner's own notes. It ships with placeholder slots marked "Sample note, replace with your own" and no content. See LOCAL-NOTES.md.
- ODNR fishing map layers (DOW_LakeFishing MapServer) are not embedded: the service publishes no copyright, description or reuse terms, so the site stays link only. The legacy USGS waterservices fallback stays in place.

## Night-rules chip (S5, checked Nov 3, 2026)
Hours per lake in data/quick-facts.json "hours", each with its source link.
* City of Columbus parks (Hoover, O'Shaughnessy, Griggs): 7 a.m. to 11 p.m., Columbus Recreation and Parks page for each park. No after-hours fishing exception is stated there, so none is shown.
* ODNR state parks: the "Contact & Hours" block on each state park page ("Park Hours: 6am to 11pm daily" or "Sunrise to Sunset"; "Visitors are permitted to actively engage in legitimate recreational activities outside these hours"). Re-read Nov 3 for Alum Creek, Buckeye Lake and Indian Lake; the others carry the wording already in their Night rules line.
* MWCD (Seneca, Leesville): MWCD Rules and Regulations rule 1.13, https://www.mwcd.org/wp-content/uploads/2023/11/rules_and_regulations_for_web.pdf (no one present 11 p.m. to 6 a.m. except people fishing, hunting, boating or other legitimate recreation, or going to or from it).
* Clearfork: Mansfield Codified Ordinances chapter 971 (no parking dark to dawn outside camping areas); no clock time, so no countdown.
* No official hours: Knox Lake (ODNR Knox Lake Fishing Area page lists none) and Berlin Lake (ODNR Berlin Lake Fishing Area page lists none, only 10 mph at night). No chip.

## Fishing rule changes from March 1, 2027 (preview), checked Nov. 9, 2026

The 2026–27 rules stay on the site as the rules in force. Each change is shown as a dated "from March 1, 2027" note next to the current rule, linked to the ODNR news release.

* Source: ODNR news release, Oct. 29, 2026, "Ohio's Spring 2027 Turkey Hunting Seasons, Updated Bass Fishing Regulations Approved by Wildlife Council" (https://ohiodnr.gov/discover-and-learn/safety-conservation/about-ODNR/news/ohios-spring-2027-turkey-hunting-seasons-updated-bass-fishing-regulations-approved-by-wildlife-council). The Ohio Wildlife Council approved the change on Oct. 28, 2026; effective March 1, 2027.
* Which waters: the filed redlines of OAC 1501:31-13-08 and 1501:31-13-09 (ACTION: Original, Aug. 31, 2026): https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/proposed-rules-csi-docs/2026/summer-fall/1501_31-13-08-Rule-OF.pdf and https://dam.assets.ohio.gov/image/upload/ohiodnr.gov/documents/wildlife/proposed-rules-csi-docs/2026/summer-fall/1501_31-13-09-Rule-OF.pdf. Current text: https://codes.ohio.gov/ohio-administrative-code/rule-1501:31-13-08 and rule-1501:31-13-09.
* Bass rules struck, so these go to the statewide 5 a day, 12″ minimum: Acton, Paint Creek and Salt Fork (13-08(O) 4 a day split); Long Lake in the Portage Lakes (13-08(P) and 13-09(I) slot); Cowan and Seneca (13-09(C) 15″ minimum); Knox (13-09(D) 18″ minimum); Burr Oak and Dow (13-09(G) 12″ to 15″ slot).
* Crappie: Hoover is struck from the 30 a day list (13-08(L)) and the 9″ list (13-09(H)), so it follows the statewide crappie rule (no daily limit, no minimum). Every other 30 and 9 water on the site stays on both lists, including Paint Creek, Salt Fork, Seneca and the Portage Lakes' East, North, Turkeyfoot and West.
* Fixed at the same time: the crappie species pages and the gear crappie line had shown the 30 a day, 9″ rule for Griggs, Madison, Knox, Clear Fork, Lake Logan, Burr Oak and Dow, which are not on 13-08(L) or 13-09(H); the bass species pages had listed Knox, Seneca, Salt Fork, Burr Oak and Dow under the statewide bass rule. Both now match the 2026–27 rules.

## Night rules, Nov. 11, 2026

Quick facts always has a Night rules row now (tools/build-lake-pages.py stops if a water has neither a sourced line nor a plain absence note). Read Nov. 11, 2026:

| Water | Night rules row | Source |
| --- | --- | --- |
| Acton Lake | State park hours 6 a.m. to 11 p.m.; legitimate recreation, like fishing, allowed outside those hours. Acton Lake is surrounded by Hueston Woods State Park (ODNR Acton Lake Fishing Area page), which is not on the rule's exception list. | ODNR, Ohio State Park Rules: Hours of Operation (https://ohiodnr.gov/rules-and-regulations/rules-and-regulations-by-division/state-parks-and-watercraft/ohio-state-park-rules/3-hours-of-operation) |
| Nimisila Reservoir | Portage Lakes State Park hours 6 a.m. to 11 p.m.; legitimate recreation allowed outside those hours. The park page lists Nimisila Reservoir as one of its lakes. | ODNR, Portage Lakes State Park (https://ohiodnr.gov/go-and-do/plan-a-visit/find-a-property/portage-lakes-state-park) |
| East Branch Reservoir | Headwaters Park open 6 a.m. to 11 p.m. daily. Nothing on the page about fishing after hours, so the site does not say it is allowed. | Geauga Park District, Headwaters Park (https://geaugaparkdistrict.org/park/headwaters-park/) |
| Highlandtown Lake | No hours on either ODNR page; absence line. | ODNR Highlandtown Lake Fishing Area and Highlandtown Wildlife Area pages |
| LaDue Reservoir | No access hours; absence line. The City of Akron page gives only boathouse hours (about sunrise to sunset, April to Labor Day), not access hours. | ODNR LaDue Reservoir Fishing Area; City of Akron, Watershed Division (https://www.akronohio.gov/departments/service/water_supply_bureau/watershed_division.php) |
| Mogadore Reservoir | No access hours; absence line. Same City of Akron page, boathouse hours only. | ODNR Mogadore Reservoir Fishing Area; City of Akron, Watershed Division |

## Dam outflow and at-dam or below-dam temperature

Separate line on the pool card, not the pool snapshot and not the bite rating. USGS Water Data API, parameter 00060 (discharge, cfs) and 00010 (water temperature, °C, shown in °F). Checked Dec. 29, 2026.

| Water | Sensor | What it is |
|---|---|---|
| Hoover Reservoir | USGS 03228500 | Dam outflow, about 0.4 mile below the dam |
| Alum Creek Lake | USGS 03228805 | Dam outflow, about 0.5 mile below the dam |
| O'Shaughnessy Reservoir | USGS 03221000 | Dam outflow, below the dam |
| O'Shaughnessy Reservoir | USGS 03220510 | Water temperature at the dam. USGS does not say which side of the dam |
| Delaware Lake | USGS 03225500 | Dam outflow, about 0.3 mile below the lake gauge |
| Seneca Lake | USGS 03141500 | Dam outflow, below Senecaville Dam |
| Mosquito Creek Lake | USGS 03095500 | Dam outflow and water temperature below the dam |
| Berlin Lake | USGS 03090500 | Dam outflow and water temperature below the dam |
| West Branch Reservoir | USGS 03092460 | Dam outflow and water temperature below the dam |
| Pymatuning Lake | USGS 03101500 | Outflow at the dam, on the river below it |
| Lake Milton | USGS 03091500 | Dam outflow and water temperature below the dam |
| Leesville Lake | USGS 03120500 | Dam outflow, about 0.2 mile below the dam |
| Grand Lake St. Marys | USGS 03322485 | West outlet outflow. The lake also drains east |
| Caesar Creek Lake | USGS 03242350 | Water temperature below the dam |
| C.J. Brown Reservoir | USGS 03268100 | Water temperature below the dam |
| Portage Lakes | USGS 410121081330300 | Long Lake feeder gate, where water leaves Long Lake for the canal |
| Tappan Lake | USGS 03128500 | Dam outflow, below the dam |
| Piedmont Lake | USGS 03126000 | Dam outflow, about 0.5 mile below the dam. Boggs Fork joins nearby |
| Clendening Lake | USGS 03126910 | Dam outflow, about 0.4 mile below the dam |
| Atwood Lake | USGS 03121500 | Dam outflow, below the dam |

Gauge pages: https://waterdata.usgs.gov/monitoring-location/USGS-<id>/

## Added species notes (Dec. 29, 2026)

Lake-home notes under Species and more waters, built by `tools/build-lake-pages.py`, for fish people fish for that are in the lake and dated 1990 or later, when ODNR's list for that water does not name them. The Hoover bowfin note stays. Its USGS link opened on Dec. 29, 2026 and shows bowfin, Hoover Reservoir near Galena backwaters, Aug. 21, 2005, so the USGS citation stays.

Museum records were reopened through the GBIF API. USGS records were reopened on the NAS specimen pages. MWCD rows were read from the fish chart on page 124 of the 2017 Annual Report of Operations, and the notes say "MWCD lists".

- Alum Creek Lake: brown bullhead, rock bass, warmouth (Ohio State University Museum, 1996).
- Buckeye Lake: common carp, redear sunfish, smallmouth bass (Ohio State University Museum, 2004).
- Seneca Lake: flathead catfish, bullheads, channel catfish (MWCD lists, 2017).
- Dillon Lake: common carp, grass carp (USGS NAS, 2008).
- Salt Fork Lake: redear sunfish (USGS NAS, 2008).
- Pymatuning Lake: common carp (USGS NAS, 2012). The 2009 record was not repeated.
- Leesville Lake: northern pike, bullheads (MWCD lists, 2017).
- East Fork Lake: white perch (Ohio State University Museum, 2007).
- Rocky Fork Lake: white perch (1997), black bullhead (1999), Ohio State University Museum.
- Portage Lakes: grass carp in North Reservoir (USGS NAS, 2012); redear sunfish (2012) and warmouth (1992) in Turkeyfoot Lake (Ohio State University Museum).
- Mogadore Reservoir: redear sunfish (USGS NAS, 2001).
- Tappan Lake: flathead catfish, bullheads (MWCD lists, 2017).
- Piedmont Lake: common carp (USGS NAS, 2008); flathead catfish, bullheads, channel catfish, yellow perch (MWCD lists, 2017).
- Clendening Lake: flathead catfish, bullheads, smallmouth bass (MWCD lists, 2017).
- Atwood Lake: northern pike, bullheads (MWCD lists, 2017).
- Charles Mill Lake: common carp (USGS NAS, 2009); flathead catfish, bullheads (MWCD lists, 2017).
- Beach City Lake: channel catfish (MWCD lists, 2017).
- Punderson Lake: common carp (USGS NAS, 2012); warmouth (Ohio State University Museum, 2011).
- Hargus Creek Lake: warmouth (Ohio State University Museum, 1996).
- Jackson Lake: redear sunfish (USGS NAS, 2012).

Pleasant Hill Lake: ODNR's Pleasant Hill Reservoir Fishing Area page lists common carp, flathead catfish and muskellunge, added to the regular species list, and freshwater drum, which has no species page, so the lake home says ODNR lists it.

Left off: tributary records, records before 1990, held-back.csv, the older Pymatuning carp record, and Seneca striped bass and Lake Rupert grass carp where the only ODNR mention is a stocking file title.

## Fish consumption advisory notes (Dec. 29, 2026)

Ohio Department of Health, 2026 Ohio Sport Fish Consumption Advisory, updated May 2026. The booklet says its table is the complete list of fish consumption advisories in Ohio for 2025. The notes name that 2025 advisory list. They do not treat 2025 as a survey year.

Source: https://odh.ohio.gov/wps/wcm/connect/gov/cd619fce-6bcb-4e15-9bf4-8d4d50e4155f/BEHRP-FC-Advisory-Booklet-2026-12042026-ADA.pdf?MOD=AJPERES&CONVERT_TO=url&CACHEID=ROOTWORKSPACE.Z18_JQGCH4S04P41206HNUKVF31000-cd619fce-6bcb-4e15-9bf4-8d4d50e4155f-q9m3o4v

The booklet page is https://odh.ohio.gov/know-our-programs/ohio-sport-fish-consumption-advisory/publications/oh-fish-advisory and names the 2026 PDF. Each row below was read in that booklet. The note sits under Species and more waters and links the PDF.

Added, 22 notes:

- O'Shaughnessy Reservoir: common carp.
- Griggs Reservoir: common carp.
- Indian Lake: common carp.
- Delaware Lake: common carp. A 1987 museum record for carp in the lake was not added earlier because it is before 1990, and the lake home did not already list or note common carp.
- Deer Creek Lake: common carp.
- Madison Lake: common carp.
- Knox Lake: common carp.
- Lake Logan: common carp.
- Berlin Lake: common carp.
- Lake Milton: common carp.
- Leesville Lake: common carp.
- C.J. Brown Reservoir: common carp.
- LaDue Reservoir: brown bullhead.
- Paint Creek Lake: common carp.
- Cowan Lake: common carp.
- Acton Lake: channel catfish and common carp.
- Atwood Lake: common carp.
- Guilford Lake: common carp.
- Lake White: common carp.
- Wolf Run Lake: common carp.
- Findlay Reservoirs: channel catfish, named in the booklet for Findlay Reservoir #2.

Skipped, 5 rows, because that fish is already noted on the lake home:

- Dillon Lake: common carp, already a 2008 USGS note.
- Pymatuning Lake: common carp, already a 2012 USGS note.
- Portage Lakes: redear sunfish at Turkeyfoot Lake, already a 2012 museum note.
- Piedmont Lake: channel catfish, already an MWCD 2017 note.
- Piedmont Lake: common carp, already a 2008 USGS note.

No lake went over 3 notes, so none of these were folded under More fish records.

## Seasonal marina bait shops (Dec. 29, 2026)

Added to `data/bait-shops.json`, with a short seasonal note on the bait card. No dated closed-until note.

- Pleasant Hill Marina, 3431 OH-95, Perrysville, OH 44864. Destination Mansfield says it is open seasonally from April to October and sells live bait. Note: Seasonal, April through October. Drive time about 15 minutes, OSRM from the lake point, which matches Mohican Hardware and Outdoors at about 25 minutes. https://destinationmansfield.com/partner/pleasant-hill-marina/
- Lake Logan Marina, 30443 Lake Logan Rd, Logan, OH 43138. The marina site says Closed for season. Its FAQ says operations start on weekends in mid-April, daily from Memorial Day weekend through Sep 30, and April, May and October hours are weather permitting. It sells nightcrawlers and wax worms. Note: Seasonal, mid-April through October. Drive time about 5 minutes, OSRM. https://www.lakeloganmarina.com/ and https://www.lakeloganmarina.com/faq
- Leesville North Fork Marina & Campground, 2126 Azalea Rd SW, Carrollton, OH 44615. The official camping page says the North Fork marina / camp store is stocked with bait and tackle. The contact page says North Fork is closed for the winter, with no dates. Note: Seasonal. Drive time about 35 minutes, OSRM from the South Fork Marina ramp, the origin that gives Leesville Lake South Fork Marina its listed 5 minutes. https://www.leesvillelake.com/camping and https://www.leesvillelake.com/contact

Left unchanged: Caesar Creek State Park Marina. The official marina page gives docks from Apr 1 to Oct 15 and lists live bait, but it does not say the bait shop itself is seasonal. Long Lake Bait & Tackle stays as it was; its listing says temporarily closed, not seasonal.

## Dale Walborn Reservoir (local preview build, Dec. 29, 2026)

Slug `walborn`. Not pushed.

- Shoreline: ODNR Division of Wildlife Lake Fishing map service, Lake Background layer, DALE WALBORN RESERVOIR. Pixel map and refined pool-card chart are drawn from that polygon, including the three outer parts and the islands. Not OpenStreetMap.
- Size: nearly 700 acres (ODNR page; 657 on the fishing map). Shoreline 19 miles on the fishing map.
- Normal summer pool: 1,093.50 ft on the ODNR fishing map, surveyed 2013, revised 2021. No live gauge. USGS site 405823081104000 returned no readings.
- Ramp: 11324 Price Street NE, from Stark Parks and the ODNR boating facilities list (Walborn Marina, 40.97694, -81.18127). The ODNR fishing area page says the launch is off Price St NW. The page uses NE and names Stark Parks and the ODNR boating list.
- Motors: 10 hp (ODNR). Boats up to 25 ft (Stark Parks).
- Night: Open 24 Hours (Stark Parks). No hours chip, because starkparks.com is not on the hours-chip source list.
- Species: ODNR Where to Fish export, ZIP 44601, read Dec. 29, 2026, lists Dale Walborn Reservoir: black crappie (2021), channel catfish (2017), hybrid striped bass (2025), largemouth bass (2021), white crappie (2021), yellow perch (2025). ODNR stocking records also list channel catfish yearlings in 2019 and hybrid striped bass fingerlings, 11,171 in 2025 and 33,976 in 2026. The ODNR fishing area page and the fishing map text do not name species. The Stark Parks species list is park-wide and is not used. The 2026 fish consumption advisory names channel catfish, white crappie and largemouth bass, already on the ODNR list, so no extra non-ODNR species note was added.
- Bait: verified shops already on the site near Walborn: Tall Tales Bait & Tackle, Les's Bait & Marina, Mogadore Bait, Tackle & Marine Repair, Dan's West Branch Bait & Tackle. Drive minutes are the site estimate, rounded to 5.
- Hours: Stark Parks lists Open 24 Hours. No hours chip. The chip needs authority city, odnr or mwcd, and starkparks.com is not on the hours source list. The Night rules row stays.
- Bass: 5 per day, 15 inch minimum, 2026-27 regulations.

## Deer Creek Reservoir near Alliance (local build, Dec. 29, 2026)

Slug `deercreekalliance`. Not pushed. Not Deer Creek Lake (`/deercreek/`).

- Shoreline: ODNR Division of Wildlife Lake Fishing map service, Lake Background layer, DEER CREEK RESERVOIR. Pixel map and refined pool-card chart are drawn from that polygon.
- Size: 314 acres (ODNR page); 334 acres of fishing water on the fishing map. Stark Parks also says 334 acres.
- Shoreline length: 8 miles (ODNR page); 10.7 miles on the fishing map.
- Depth: maximum depth 20 ft (ODNR page). Map contours run to 18 ft.
- Normal summer pool: 1,037 ft on the ODNR fishing map, surveyed 2006. No live gauge.
- Ramp: Deer Creek Reservoir-Stark Co. Parks, Price Street NE, 40.97449, -81.12375, electric only, from the ODNR Watercraft boating facilities layer. Address 14514 Price Street NE (Stark Parks).
- Motors: electric motors only (ODNR). Stark Parks also says electric motors only. The Stark Parks phrase "10 hp limit" is not used as a gas allowance.
- Night: Open 24 Hours (Stark Parks). No hours chip.
- Shore rule: left off. The Alliance ordinance was not reopened.
- Species: ODNR Where to Fish export lists DEER CREEK RESERVOIR: black crappie (2021), channel catfish (2016), largemouth bass (2021), white crappie (2021).
- Stocking: DEER CREEK RESERVOIR, 2019, 1,686 channel catfish yearlings. No 2025 or 2026 record. Deer Creek Lake rows are not used.
- Bass: statewide 5 per day, 12 in minimum. Not on the special bass lists.
- Bait: Tall Tales Bait & Tackle and Les's Bait & Marina, already verified shops on the site.

## Belmont Lake (local build, Dec. 29, 2026)

Slug `belmontlake`. Not pushed.

- Shoreline: ODNR Division of Wildlife Lake Fishing map service, Lake Background layer, BELMONT LAKE. Pixel map and refined pool-card chart are drawn from that polygon.
- Size: 117 acres (ODNR Barkcamp State Park page); 109 acres of water on the fishing map.
- Shoreline length: 5.8 miles on the fishing map.
- Depth: maximum depth not published. Deepest contour label on the fishing map is 39 ft. Not called a published maximum.
- Normal summer pool: 1,085 ft on the ODNR fishing map, surveyed 1999, revised 2008. No live gauge.
- Ramp: Barkcamp State Park, 40.0488, -81.02396, electric only, from the ODNR Watercraft boating facilities layer. Park page: one-lane concrete ramp with a wooden dock, west end. Street address left off.
- Motors: electric motors only (ODNR park page and OAC 1501:47-3-17).
- Night: fishing allowed at any time under the state park rule (OAC 1501:46-7-01). Night speed 10 mph sunset to sunrise (OAC 1501:47-3-09).
- Species: the earlier Where to Fish export was the ZIP 44601 list and does not include Belmont Lake. The unfiltered ODNR Where to Fish export, saved as /workspace/nb-newwaters/wtf/Where to Fish-Export-all-locations.csv on Dec. 29, 2026, lists BELMONT LAKE: black crappie (2024), bluegill (2024), channel catfish (2016), largemouth bass (2022), redear sunfish (2024), saugeye (2024), white bass (2007), white crappie (2024), yellow perch (2024). Site species: largemouth bass, bluegill, channel catfish, white crappie, black crappie, saugeye, yellow perch, white bass. Redear sunfish is left off because the site has no redear page.
- Stocking: 2025, 12,981 saugeye and 27,427 yellow perch; 2026, 13,637 saugeye and 20,491 yellow perch.
- Bass: 3 per day, no more than 2 under 14 in, no more than 1 at 20 in or longer.
- Drawdown: ODNR lists a 3 ft winter drawdown. Shown on the dock season notes, linked to ODNR winter drawdowns. The refill date is left off because the saved table prints it as 02/01/26 - 02/28/27.
- Bait: Old Barn Bait, already a verified shop on the site.

## Chippewa Lake (local build, Dec. 29, 2026)

Slug `chippewalake`. Not pushed.

- Shoreline: ODNR Division of Wildlife Lake Fishing map service, Lake Background layer, CHIPPEWA LAKE. Pixel map and refined pool-card chart are drawn from that polygon.
- Size: 325 acres (ODNR page; 335 on the fishing map; 330 from the park district).
- Shoreline length: 3.1 miles on the fishing map.
- Depth: maximum depth not published. Deepest contour label on the fishing map is 24 ft.
- Normal summer pool: 987 ft on the ODNR fishing map, surveyed 2012. No live gauge.
- Ramp: boat launch at 7830 Westfield Landing, southwest shore, 41.0610, -81.9099. The public ramp is not in the ODNR facilities layer.
- Motors: 399 hp limit (ODNR). Idle speed from sunset to sunrise. No wake at any time in the south bay, western shore and eastern shore zones.
- Night: the boat ramp area and the water are open 24 hours (the park district). No hours chip.
- Species: ODNR Where to Fish lists largemouth bass, bluegill, black crappie and white crappie. Saugeye is from ODNR stocking: 34,000 fingerlings in 2025 and 33,566 in 2026.
- Bass: statewide, 5 a day, 12 in minimum (2026-27 rules).
- Bait: verified shops already on the site near Chippewa Lake: Chatham General Store, The Pipe Rack, Long Lake Bait & Tackle, Chet & Fran's Country Store. Drive minutes are the site estimate, rounded to 5.
- Share card: `assets/og/og-chippewalake.png`, the site art with the lake name.

## Wills Creek Lake (local build, Dec. 29, 2026)

Slug `willscreek`. Not pushed.

- Shoreline: ODNR Division of Wildlife Lake Fishing map service, Lake Background layer, WILLS CREEK. Pixel map and refined pool-card chart are drawn from that polygon.
- Size: 375 acres (ODNR page and fishing map; MWCD lists 900 acres).
- Shoreline length: 20.3 miles on the fishing map.
- Depth: maximum depth 12 ft (ODNR).
- Normal summer pool: 742 ft, the ODNR map summer pool and the MWCD conservation pool. Live level is the Army Corps CWMS series WillsCr-Lake.Elev.Inst.15Minutes.0.OBS. Outflow is not shown: the outflow series did not return recent values.
- Ramp: boat ramp off State Route 83 and CR 410, 40.15349, -81.79667, from the ODNR boating facilities layer.
- Motors: 10 hp limit (ODNR). Idle or no wake speed in the shore zone, within 300 ft of shore or between shore and the buoys, and in buoyed no wake zones, at any time (MWCD).
- Night: 6 mph and no towing from sunset to sunrise (MWCD rule). MWCD areas close from 11 p.m. to 6 a.m. except to people fishing, hunting or boating.
- Species: largemouth bass, channel catfish, black crappie, white crappie, saugeye and white bass. Spotted bass is left off because there is no species page.
- Stocking: saugeye fingerlings, 37,613 in 2025 and 37,500 in 2026.
- Bass: statewide, 5 a day, 12 in minimum (2026-27 rules).
- Bait: Salt Fork Outdoors (Bait Shop), already a verified shop on the site, about 40 minutes by the site drive estimate.
- Share card: `assets/og/og-willscreek.png`, the site art with the lake name.

## Findley Lake (local build, Dec. 29, 2026)

Slug `findleylake`. Not pushed. Not Findlay Reservoirs (`/findlayreservoirs/`).

- Shoreline: ODNR Division of Wildlife Lake Fishing map service, Lake Background layer, FINDLEY LAKE. Pixel map and refined pool-card chart are drawn from that polygon.
- Size: 93 acres (ODNR park page; 83 on the fishing map).
- Shoreline length: 4.2 miles on the fishing map.
- Depth: maximum depth not published. Deepest contour label on the fishing map is 21 ft.
- Normal summer pool: 880 ft on the ODNR fishing map, revised 2012. No live gauge.
- Ramps: main boat ramp on the west side, Park Road 4, 41.12867, -82.21473, and campground boat ramp on the east side, Park Road 10, 41.12512, -82.21479, from the ODNR facilities layer.
- Motors: electric motors only (ODNR).
- Night: fishing is allowed at any time under the state park rule (ODNR).
- Species: ODNR Where to Fish lists channel catfish (2023), largemouth bass (2017), smallmouth bass (2006) and white crappie (2012). Bluegill is named on the ODNR park page.
- Stocking: 1,423 channel catfish in 2025. No 2026 row.
- Bass: 4 a day, 2 less than 15 inches and 2 at 15 inches or longer (2026-27 rules).
- Bait: verified shops already on the site near Findley Lake: Chet & Fran's Country Store and Chatham General Store. Drive minutes are the site estimate, rounded to 5.
- Share card: `assets/og/og-findleylake.png`, the site art with the lake name.

## Lake Snowden (local build, Dec. 29, 2026)

Slug `lakesnowden`. Not pushed.

- Shoreline: ODNR Division of Wildlife Lake Fishing map service, Lake Background layer, LAKE SNOWDEN. Pixel map and refined pool-card chart are drawn from that polygon.
- Size: 143 acres on the fishing map; about 136 acres (Hocking College).
- Shoreline length: 7.2 miles on the fishing map.
- Depth: maximum depth 42 ft (ODNR).
- Normal summer pool: 739 ft on the ODNR fishing map, revised 2010. No live gauge.
- Ramp: Lake Snowden boat ramp on the south shore off Lake Snowden Drive, beside the swim area, 39.24423, -82.19272, from the ODNR facilities layer.
- Motors: no horsepower limit (ODNR). Idle speed, no wake, at all times (Hocking College; state rule).
- Night: Hocking College's Lake Snowden pages list no lake hours, so there's no official night rule to show; follow posted signs. No night access is claimed.
- Species: ODNR Where to Fish lists channel catfish, largemouth bass, saugeye and white crappie.
- Stocking: 3,650 channel catfish in 2025. No 2026 row.
- Bass: 4 a day, split at 15 inches, plus the park request to return bass from 12 to 15 inches.
- Bait: The Cabin at Athens Ace Hardware, already a verified shop on the site. Drive minutes are the site estimate, rounded to 5.
- Share card: `assets/og/og-lakesnowden.png`, the site art with the lake name.

## Forked Run Lake (local build, Dec. 29, 2026)

Slug `forkedrun`. Not pushed.

- Shoreline: Forked Run is not in the ODNR lake background layer, so the outline is OpenStreetMap way 261541770. Pixel map and refined pool-card chart are drawn from that polygon.
- Size: 120 acres on the ODNR boating text; 102 acres in the park history; 107 surface acres on the fishing map.
- Shoreline length: 8.5 miles on the fishing map.
- Depth: maximum depth not published.
- Normal summer pool: not published. No live gauge.
- Ramps: boat ramp at the dam, 39.092, -81.76921, and Curtis Hollow Road ramp, 39.1027, -81.78631, from the ODNR facilities layer. The Ohio River access ramp is not a lake ramp.
- Motors: no horsepower limit, but boats over 10 hp must run at no-wake speed (ODNR).
- Night: park hours are 6 a.m. to 11 p.m.; ODNR allows legitimate recreation, like fishing, outside those hours.
- Species: ODNR Where to Fish lists black crappie, channel catfish, largemouth bass and white crappie. Rainbow trout is from the ODNR stocking export.
- Stocking: 502 rainbow trout in 2024. No 2025 or 2026 row.
- Bass: statewide, 5 a day, 12 in minimum (2026-27 rules).
- Bait: The Cabin at Athens Ace Hardware and Outdoorsmen's Cave, already verified shops on the site. Drive minutes are the site estimate, rounded to 5.
- Share card: `assets/og/og-forkedrun.png`, the site art with the lake name.

## Springfield Lake near Akron (local build, Dec. 29, 2026)

Slug `springfieldlake`. Not pushed. Name keeps "near Akron".

- Shoreline: ODNR Division of Wildlife Lake Fishing map service, Lake Background layer. Pixel map and refined pool-card chart are drawn from that polygon.
- Size: 290 acres on the fishing map.
- Shoreline length: 3.2 miles on the fishing map.
- Depth: deepest contour label on the fishing map is 27 ft.
- Normal summer pool: 1,075.37 ft on the ODNR fishing map. No live gauge.
- Ramps: Dodds Lakefront Park ramp, 41.02305, -81.43909, and the northwest ramp, 41.03461, -81.4469, from the ODNR facilities layer.
- Motors: 250 hp from 10 a.m. to 7 p.m.; 10 hp at all other times (ODNR). Idle or no wake from 7 p.m. to 10 a.m. (state rule).
- Night: fishing from the Lakemore village park premises is not permitted between 10 p.m. and 6 a.m. without permission from the Lakemore Police Department (Village of Lakemore, https://lakemoreohio.org/village-park-rentals.html). Springfield Township park rules except quiet use of the lakefront for night fishing (Springfield Township, https://www.springfieldtownship.us/DocumentCenter/View/109/Parks-Rules-PDF). The ban is the village park, not the whole lake.
- Species: ODNR Where to Fish lists black crappie, bluegill, channel catfish, largemouth bass, smallmouth bass, white crappie and walleye. The walleye row is from 2005.
- Stocking: 1,469 channel catfish in 2020. No 2025 or 2026 row.
- Bass: statewide, 5 a day, 12 in minimum (2026-27 rules).
- Bait: Chappy's Cruise Thru, Mogadore Bait, Tackle & Marine Repair, Long Lake Bait & Tackle and The Pipe Rack, already verified shops on the site. Drive minutes are the site estimate, rounded to 5.
- Share card: `assets/og/og-springfieldlake.png`, the site art with the lake name.

## Rush Creek Lake (local build, Dec. 29, 2026)

Slug `rushcreek`. Not pushed.

- Shoreline: ODNR Division of Wildlife Lake Fishing map service, Lake Background layer. Pixel map and refined pool-card chart are drawn from that polygon.
- Size: 289 acres on the fishing map; 300 acres on the ODNR fishing area page.
- Shoreline length: 10.3 miles on the fishing map.
- Depth: deepest contour label on the fishing map is 30 ft.
- Normal summer pool: 930 ft on the ODNR fishing map. No live gauge.
- Ramp: boat ramp and parking on the southwest side off Thornville Road, 39.79011, -82.4109, from the ODNR facilities layer.
- Motors: 10 hp limit (ODNR).
- Night: ODNR's Rush Creek Lake Fishing Area page lists no hours, so there's no official night rule to show; follow posted signs. No night access is claimed.
- Species: ODNR Where to Fish lists black crappie, bluegill, channel catfish, largemouth bass and white crappie.
- Stocking: no stocking row.
- Bass: largemouth bass under 15 inches may not be kept.
- Bait: Millersport Bait & Tackle, North Shore Bait & Tackle and R & R Bait and Tackle, already verified shops on the site. Drive minutes are the site estimate, rounded to 5.
- Share card: `assets/og/og-rushcreek.png`, the site art with the lake name.
