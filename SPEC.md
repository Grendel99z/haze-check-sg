# Haze Check SG: v1 spec

Working name: **Haze Check SG** (placeholder; name still to decide).

## Purpose
Everyone in Singapore affected by haze can see, in two seconds, whether the air is
safe for them to be outdoors **right now**, and which everyday activities are OK.
Not a forecast. Not an alerting service.

## Decisions (from the interview)
| Area | Decision |
|---|---|
| Time frame | "Right now" only. Hourly data; no forecast. |
| Regions | All five (north, west, central, east, south) shown at once on an approximate SVG map, tap to select. A plain list (worst first) sits underneath for screen readers and anyone who can't use the map. |
| Verdict | NEA's 1-hour PM2.5 bands (below). Never contradict NEA. |
| Audiences | Two tracks named as NEA names them: **Healthy persons** and **Vulnerable persons**, choice remembered on the device. The page tells unsure users to pick Vulnerable persons (stricter). |
| Activities | Five fixed everyday activities, each OK / Take care / Avoid, derived mechanically from NEA's wording. |
| Trend | Per region: improving / steady / worsening vs about 3 hours ago. Our own heuristic, not NEA's. |
| Stale data | Timestamp always visible. If the newest **reading's own hour** is more than 2 hours old (not the re-publish time), or the device clock looks wrong (behind the data, or gone backwards since the last fetch): verdict greyed out, no activity advice, "Data may be out of date". No data at all: "Unavailable" + link to haze.gov.sg. Never a verdict on data we can't vouch for. |
| Tech | Static site, no backend, **no API key** (the open endpoint works keyless). Calls data.gov.sg directly. English only. Phone-first. No alerts, no accounts, no stored personal data. |

## Data source
`GET https://api-open.data.gov.sg/v2/real-time/api/pm25?date=YYYY-MM-DD` (Singapore date)

Verified behaviours (tested 2 Dec 2026):
- Works with no key; CORS open (`access-control-allow-origin: *`).
- `?date=` returns every reading for that day in one call.
- The same hourly `timestamp` is republished every ~15 minutes (`updatedTimestamp` moves). Take the latest `updatedTimestamp` per hour.
- Region key order differs between responses. Always look up by name.
- Just after midnight the "3 hours ago" reading is on the previous date, so fetch yesterday too when needed.
- Reading used: `readings.pm25_one_hourly.<region>`.

## NEA bands and advice (source: https://www.haze.gov.sg/, read 2 Dec 2026)
| Band | 1-hr PM2.5 (µg/m³) | Healthy persons | Vulnerable persons |
|---|---|---|---|
| 1 Normal | 0–55 | Continue with normal activities | Continue with normal activities |
| 2 Elevated | 56–150 | Reduce strenuous outdoor activities for the next hour | Avoid strenuous outdoor activities for the next hour |
| 3 High | 151–250 | Avoid strenuous outdoor activities for the next hour | Avoid all outdoor activities for the next hour; may wear a mask |
| 4 Very High | 251+ | Minimise all outdoor activities for the next hour; may wear a mask | Avoid all outdoor activities for the next hour; may wear a mask |

Activity status rule (strenuous = jogging/cycling, kids' play/PE, outdoor work; light = walking/commuting, outdoor dining):

| | Healthy persons, Band 1/2/3/4 | Vulnerable persons, Band 1/2/3/4 |
|---|---|---|
| Strenuous | OK / Take care / Avoid / Avoid | OK / Avoid / Avoid / Avoid |
| Light | OK / OK / OK / **Minimise** | OK / OK / Avoid / Avoid |

("Minimise" mirrors NEA's "Minimise all outdoor activities" for Very High, which is stronger than "Take care".)

## Licence and limits (checked 2 Dec 2026)
- **Licence:** Singapore Open Data Licence v1.0 (https://data.gov.sg/open-data-licence). Commercial and public use allowed. Requires a conspicuous notice naming the source with a link to the licence (now in the page footer, with the access date added by the app). Must not suggest official status or NEA endorsement (footer says it is an independent app).
- **Rate limit** (https://guide.data.gov.sg/developer-guide/api-overview/api-rate-limits): v2 real-time APIs, per 10-second window: **6 calls without a key**, 12 with a Dev key, 30 with a Prod key; exceeding returns HTTP 429. The app makes 1-2 calls per refresh, refreshes at most once per 30 s and every 5 min, and falls back to the last good reading on failure. Whether the limit is per IP or per origin is not documented; untested under load.

## Resolved
- Attribution wording and "not official" statement: added to the footer.
- Rate limits documented; refresh throttled to once per 30 s.

## Still open
1. **"Vulnerable persons" definition.** The footnote could not be read (NEA's health-advisories page timed out; the poster PDF could not be extracted). A search summary suggests the elderly, pregnant women, children and people with chronic heart/lung disease, but that is **not confirmed on a primary page**, so the page does not list any groups; it only links to haze.gov.sg. Confirm by reading the footnote or the poster by eye, then add the list.

**Known limit:** the browser can't read the API server's `Date` header (CORS), so the app can't get a trusted clock. It catches a device clock that is behind the data or that has gone backwards, but a clock that is wrong in a consistent way and still plausible can't be detected.
2. **Region hints** (which neighbourhoods are in "East" etc.). NEA's region definitions were not found, so none are shown.
3. **Dropped activity:** "opening windows / drying laundry". NEA gives no guidance on it, so it is not in v1.
4. **Medical disclaimer wording** is a draft and should be reviewed by someone qualified.
5. **Name** and **hosting** (Cloudflare Pages or GitHub Pages) are undecided. The data.gov.sg site-wide terms (section 9) restrict commercial reuse of the *website's* content; that is separate from the dataset licence, but worth a glance if the app is commercial.
6. **Load test** of the keyless limit with realistic traffic. If it bites, get a free API key (needs a server-side proxy to keep it private) or add a cache.
7. **Offline / service worker** not built; `manifest.webmanifest` only.
8. **Map zone shapes** are drawn by hand and approximate.
