# Worldwave

A responsive, ad-free internet radio browser with podcast discovery and RSS playback. The radio app is plain HTML/CSS/JavaScript with no build step or API keys. It includes an interactive canvas globe with public-domain Natural Earth land data, live Radio Browser station browsing, vibe matching, language and country filters, most-clicked stations and device-local favourites. Vibe matching checks station tags and ranks exact tag matches first. Podcast search and secure RSS/Atom feed retrieval use Vercel serverless functions. HLS.js is loaded from jsDelivr for HLS streams where native support is absent.

## Run locally

For the radio app, run `python3 -m http.server 8000` in this folder and open http://localhost:8000. Do not open index.html directly as a file; local fetch needs HTTP. Podcast API routes are Vercel serverless functions and are not served by Python's static server; use Vercel's local development server or a deployed Vercel project to test podcast search and feeds.

## Deploy to GitHub and Vercel

1. Create a GitHub repository, e.g. `worldwave-radio`.
2. Upload the contents of this folder to its root (not the enclosing folder or ZIP).
3. Commit to the main branch.
4. In Vercel, choose Add New > Project and import the GitHub repository.
5. Select Framework Preset Other. Leave Build Command blank. The checked-in `vercel.json` pins the output directory to the repository root (`.`), where `index.html` lives. Set Vercel's Root Directory to the repository root as well. No environment variables required.
6. Deploy. Subsequent commits automatically deploy when Git integration is configured.

## Podcast search and feeds

- On Vercel, the keyless Apple Podcasts Search and gPodder providers are enabled by default. Search results combine available providers and show which are unavailable.
- The Podcasts page has topic recommendations with up to three verified public-RSS episode picks per topic, plus title/topic search. Each pick shows its episode title and duration; All episodes opens the complete feed episode list. Podcast cards are text-first with Play, All episodes, and favourites actions.
- Optional providers can be enabled in the Vercel project environment settings: set `PODCAST_INDEX_API_KEY` and `PODCAST_INDEX_API_SECRET` for Podcast Index, or `LISTEN_NOTES_API_KEY` for Listen Notes. Keep credentials server-side; never add them to browser code. Redeploy after changing environment variables.
- Search discovers podcast listings, not a complete searchable index of every episode, transcript, host, or guest. Provider coverage and metadata vary. Spotify, Taddy, Podchaser, and Podsearch integrations are not included.
- A listing needs a public RSS/Atom feed with a playable enclosure to play episodes. Users can also add a public feed URL directly. Feed retrieval is limited to 3 MB, 100 playable episodes, and public HTTP(S) hosts; local/private hosts and feeds with unsupported XML declarations are rejected. Playback uses the publisher's enclosure URL directly, not Apple preview audio. Publisher outages, browser autoplay rules, CORS, or unsupported stream formats may still prevent playback.
- Podcast favorites, listening history, and saved positions are stored only in the current browser. No user account or cloud sync is provided.

## Radio station map snapshot

- The globe loads a small, checked-in station overview first, then fetches geographic tiles as users zoom. The `/api/radio-directory` Vercel function is a same-origin, read-only proxy for station searches and directory metadata; the browser can fall back to Radio Browser mirrors if the proxy is unavailable.
- Globe zoom supports a close-up calibrated to approximately 20 km of visible area vertically; the maximum adjusts to the responsive canvas aspect ratio.
- To refresh the checked-in station data, run `node scripts/build-station-map.mjs` from the repository root and commit `station-map/`. The script stores station metadata and stream URLs only; it does not download audio. Keep older version directories so existing deployments can finish requests against their previous overview.

## Notes

- API: https://docs.radio-browser.info/ . Directory mirrors are tried in sequence. Rankings use directory clicks in the last 24 hours, not measured global listening audience. Vibe presets are Happy, Love, Focus, Sleep, Workout, Party, and News, matched against broadcaster-submitted tags that can be inaccurate. Sleep prioritizes sleep, relaxation, ambient, meditation, delta-wave, and nature tags; it does not guarantee a sleep effect. Selecting a vibe attempts to play its top tag match.
- Globe includes only directory-confirmed working stations with coordinates; overlapping markers are grouped visually and the most popular is selectable. A station that fails during playback is removed from the current session's map and results. Country chips scroll horizontally with All selected by default; the shared search filters country chips and searches radio stations, while the most-played station chips follow the selected country and language. The globe applies the same country and language filters and marks the active matching station in red.
- Hover over a globe marker to see the station name, broadcast frequency when listed, location, and stream codec/bitrate. Use the tooltip's Play button to play that exact station; the active station is highlighted in red. Radio Browser has no separate AM/FM-frequency field.
- Globe borders appear progressively as you zoom: country borders and coastlines first, then state/province borders. Country, state, and 50m coastline lines use [Natural Earth](https://www.naturalearthdata.com/) public-domain data; coastlines load at detail zoom.
- A small Sun and procedurally shaded Moon use approximate ephemerides from the device clock, refreshing each minute and when the page becomes visible. Their global positions use UTC instants, so the device's time-zone display format does not change them; no location permission is needed.
- Playback connects directly to broadcaster URLs. HTTP streams are attempted using HTTPS on secure deployments; incompatible, restricted or offline streams may fail and are hidden after a playback failure. No proxy or restriction bypass is included. Some stations use CORS-restricted HLS streams. Browser autoplay policies may require pressing Play.
- Directory coverage is not exhaustive. AM/FM stations without internet streams cannot play. Public directory inclusion is not a guarantee of redistribution rights. Review station terms and applicable rights before launching publicly; logos are loaded from station-provided HTTPS URLs. No advertising inserted by this app; stations may broadcast their own ads.
- Favourites, language, and country preferences are stored in localStorage on the current browser. India and USA remain quick country filters; the All chip is selected by default. Language remains a dropdown. No cloud sync.
- Vibe artwork is original inline vector art, not generated raster images. Map land and coastline data: Natural Earth (public domain), simplified for browser rendering.
