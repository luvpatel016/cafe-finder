# Little Cup — NYC Cafe Finder

A cafe discovery web app for New York City, built with HTML, CSS, and vanilla JavaScript.

## Stack

- **HTML** — page structure and accessible controls
- **CSS** — responsive layout and styling
- **JavaScript** — search, filtering, map markers, and cafe data
- **Leaflet** — interactive map
- **OpenStreetMap + Overpass API** — primary cafe listings and map tiles
- **NYC Open Data** — fallback coffee/tea listings when Overpass is unavailable
- Apple Maps and Google Maps directions from cafe cards and map popups

Food filters for vegetarian, egg-free, lactose-free options, and food traditions
only include listings with explicit source tags. Missing menu information stays
unknown and is never treated as confirmation. Cuisine groupings describe
explicit cuisine tags, not cafe owners or staff.

Dietary filters show individual menu items only when a source link and a clear
dietary label are available. The menu pilot is scoped to the East Village and
Lower East Side; only confirmed cafes and menu items are added to
`data/verified-menu-items.json`.

## Live site

[https://cafe-finder-nyc.vercel.app/](https://cafe-finder-nyc.vercel.app)

## Run locally

```bash
python3 -m http.server 8000
```

For local testing, visit `http://localhost:8000`. The app tries OpenStreetMap first and falls back to the NYC Health Department restaurant inspection dataset (the Coffee/Tea category). No API key is required.

The public Overpass service and OpenStreetMap tile servers are community resources and may have rate limits or temporary outages. NYC's Coffee/Tea category can include businesses that serve coffee or tea but are not cafes. Leaflet is loaded from unpkg. Map data © OpenStreetMap contributors.
