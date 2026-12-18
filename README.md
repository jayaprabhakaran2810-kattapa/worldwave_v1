# Worldwave

A responsive, ad-free internet radio browser. Plain HTML/CSS/JavaScript, no build step, API keys, accounts, or server required. Includes an interactive canvas globe with public-domain Natural Earth land data, live Radio Browser directory search, browser geolocation, mood matching, language and country filters, most-clicked stations and device-local favourites. Mood matching checks station tags and ranks exact tag matches first. HLS.js is loaded from jsDelivr for HLS streams where native support is absent.

## Run locally

`python3 -m http.server 8000` in this folder, then open http://localhost:8000. Do not open index.html directly as a file; local fetch needs HTTP. Geolocation generally requires localhost or HTTPS.

## Deploy to GitHub and Vercel

1. Create a GitHub repository, e.g. `worldwave-radio`.
2. Upload the contents of this folder to its root (not the enclosing folder or ZIP).
3. Commit to the main branch.
4. In Vercel, choose Add New > Project and import the GitHub repository.
5. Select Framework Preset Other. Leave Build Command blank. The checked-in `vercel.json` pins the output directory to the repository root (`.`), where `index.html` lives. Set Vercel's Root Directory to the repository root as well. No environment variables required.
6. Deploy. Subsequent commits automatically deploy when Git integration is configured.

## Notes

- API: https://docs.radio-browser.info/ . Directory mirrors are tried in sequence. Rankings use directory clicks in the last 24 hours, not measured global listening audience. Mood results use broadcaster-submitted tags, which can still be inaccurate; selecting a mood attempts to play its top tag match.
- Globe includes stations returned with coordinates; overlapping markers are grouped visually and the most popular is selectable. Search also includes stations with no coordinates. Nearby lists up to 15 geolocated stations sorted by straight-line distance, independent of the country filter. Location is used in the browser only, not sent to the API by this app.
- Hover over a globe marker to see the station name, broadcast frequency when listed, location, and stream codec/bitrate. Use the tooltip's Play button to play that exact station; the active station is highlighted in red. Radio Browser has no separate AM/FM-frequency field.
- Globe borders appear progressively as you zoom: country borders first, then state/province borders, and county/district boundaries for the selected country at close zoom. Country and state lines are [Natural Earth](https://www.naturalearthdata.com/) data (public domain); detailed boundaries load on demand from [geoBoundaries](https://www.geoboundaries.org/), whose coverage and source license vary by country.
- A small Sun and procedurally shaded Moon use approximate current ephemerides outside the globe; their positions follow the existing camera and zoom without changing the Earth rendering.
- Playback connects directly to broadcaster URLs. HTTP streams are attempted using HTTPS on secure deployments; incompatible, restricted or offline streams may fail. No proxy or restriction bypass is included. Some stations use CORS-restricted HLS streams. Browser autoplay policies may require pressing Play.
- Directory coverage is not exhaustive. AM/FM stations without internet streams cannot play. Public directory inclusion is not a guarantee of redistribution rights. Review station terms and applicable rights before launching publicly; logos are loaded from station-provided HTTPS URLs. No advertising inserted by this app; stations may broadcast their own ads.
- Favourites, language, and country preferences are stored in localStorage on the current browser. Country filters are searchable horizontal chips, with India and USA pinned first; the country filter defaults to India unless changed. Language remains a dropdown. No cloud sync.
- Mood artwork is original inline vector art, not generated raster images. Map land data: Natural Earth (public domain), simplified to points.
