---
title: "In-app campsite search and availability (SC/NC first)"
topic: campsite-search
date: 2027-01-01
status: adopted
recheck_by: 2027-07-01
shipped_in: []
goals: [campsite-search-v1]
supersedes: []
memory: [20270101T163513Z-955f4f3d]
---

# In-app campsite search and availability (SC/NC first)

## Question

Which free, no-login, ToS-compliant sources can power campsite search near stops/along the
route, and can the app show availability for a stop's dates (SC and NC state parks first)?

## Load-bearing conclusions

- RIDB (ridb.recreation.gov, free operator key, `apikey` header) is the only official free campground API with RV-relevant site detail (Max Vehicle Length, hookups); federal only (NPS, USFS, BLM, USACE); no CORS → server proxy; caching allowed; credit "Data Source: Recreation.gov".
- OpenStreetMap via Overpass (`tourism=camp_site|caravan_site`) is the keyless source for state parks and private parks; ODbL, "© OpenStreetMap contributors"; public instance discourages app backends → cache heavily; RV tags sparse.
- SC State Parks = Brandt Itinio (no API, ToS not found); NC State Parks = ReserveAmerica/Aspira (ToS forbids automation). No permitted availability source for either → deep links only. camply supports neither.
- The directories the user named (freecampsites.net, The Dyrt, Hipcamp, Campendium) forbid automated access → deep links only; Harvest Hosts, Boondockers Welcome, iOverlander, Overnight RV Parking → exclude.
- recreation.gov's undocumented month availability endpoint works keyless but its ToS was not verified first-hand → v1 deep link; optional on-click check later.
- A curated SC/NC state-park table (slug / NC parkId, booking window: SC 13 months, NC 6 months, NC max 14 nights) is needed for correct deep links.

## Per-question findings

Confidence: **high** = documented by an official source · **medium** = several
independent sources agree · **low** = inferred or single community source.

### Q1: Named sites
Deep-link only: freecampsites.net, The Dyrt, Hipcamp, Campendium (ToS quoted), RV Life, RV Parky (ToS unverified). Exclude: Harvest Hosts, rvovernights.com (unverified). BLM → via RIDB. — confidence: high (ToS quoted) / low (unverified ones)

### Q2: Federal data
RIDB `/facilities?latitude&longitude&radius`, `/facilities/{id}/campsites`, attributes incl. Max Vehicle Length; rate limit ~50/min (secondhand). Availability: `recreation.gov/api/camps/availability/campground/{id}/month?start_date=YYYY-MM-01T00:00:00.000Z`, undocumented. — confidence: high / medium

### Q3: SC and NC state parks
SC Itinio, deep link `reserve.southcarolinaparks.com/{slug}/camping` (no date params). NC Aspira, deep link `northcarolinastateparks.reserveamerica.com/unifSearchInterface.do?interface=checkcamp&contractCode=NC&parkId={id}` or `ncparks.gov/{parkcode}/reservations`; date params unverified. — confidence: high

### Q4: Other states
Tyler/UseDirect (CA, FL, VA, MN, OH, AZ, MO…), Aspira (NC, CO, NM, UT, OR, MT; WA/WI GoingToCamp), Brandt Itinio (SC, LA). Plan per-vendor deep links. — confidence: medium

### Q5–Q8
NPS API redundant for SC/NC. Recommended v1: RIDB proxy + Overpass + curated SC/NC table + deep links. — confidence: medium

## Decisions

- **Adopted (2027-01-01, user):** v1 = "Find campsites" near a stop: RIDB via an API proxy (free operator key) + OSM Overpass called from the browser with localStorage cache + a curated SC/NC state-park table; availability by deep link only (SC, NC, recreation.gov); one tap sets the stop's Stay. recreation.gov on-click check deferred until its ToS is confirmed.
- **Rejected:** along-route and map-area search in v1 (scope); Overpass through the API (shared egress IPs, DB wake); scraping any directory or state reservation site (ToS).

## Open questions

- recreation.gov ToS clause on automated access (gates on-click availability).
- SC Itinio ToS; written permission from SCPRT / Aspira.
- NC and recreation.gov deep-link date parameters.
- OSM tag completeness for SC/NC campgrounds.
- Overpass call site: browser vs API proxy.

## Sources

Full list with links in `_memory/work/research/campsite-search/report.md`. Key: [Use Our Data](https://recreation.gov/use-our-data), [RIDB Access Agreement](https://ridb.recreation.gov/access-agreement-ridb), [Aspira Terms](https://aspiraconnect.com/terms-of-use), [Overpass commons](https://dev.overpass-api.de/overpass-doc/en/preface/commons.html), [camply CLI](https://juftin.com/camply/cli/), [Brandt SC case study](https://www.brandtinfo.com/resources/south-carolina-state-parks/) — all accessed 2027-01-01.
