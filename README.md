# Travel Wrapped Maker

A client-side web app that turns a year of travel into an animated "Travel Wrapped" video — gliding tilted map camera (or a spinning 3D globe), great-circle route arcs over real coastlines, polaroid photo pop-ups, and intro/outro stats — exportable for TikTok/Reels/YouTube. Everything runs in the browser: photos, music, and imported confirmations never leave the user's device.

**Live demo:** _placeholder — replace with your GitHub Pages URL after deploy_ (also swap the `example.com` canonical/OG URLs in `index.html`).

## Features
- **EXIF auto-route** — drop in a batch of photos; a hand-rolled JPEG APP1/TIFF parser reads GPS + timestamps locally, clusters them by place/time, and builds the route for you (confirm-before-apply preview)
- **Smart photo pick** — scores shots per stop by sharpness (Laplacian variance), brightness, and face detection, with manual override
- **Shareable route links + QR code** — the whole route (stops, dates, transport, theme, settings) is serialized into the URL hash; hand-rolled QR encoder (v1–40) for printable sharing, plus an embed widget (`?embed=1`) and a "beat my miles" challenge card
- **Import** — paste a flight/hotel confirmation or an .ics calendar file; stops are parsed and built automatically, locally
- **Music + beat sync** — add an audio file; energy-onset detection (Web Audio API) finds beats and nudges photo pop-ups onto them (verified: 15/15 beats within 2ms on a 120 BPM click track); audio + synthesized whoosh/pop SFX are mixed into exports
- **3D globe mode** — real Natural Earth coastlines, day/night terminator shading, true great-circle arcs; flat map uses the same coastline data (simplified + delta/varint-encoded to ~8KB)
- **Templates + customization** — 5 presets (Wrapped, honeymoon, study abroad, road trip…), up-to-3-photo collage pops, custom fonts/colors, color-blind-safe themes, text overlays
- **Accounts + saved trips** — local profiles/library out of the box; optional Cloudflare backend (`accounts-worker/`: Workers + D1, PBKDF2, JWT, rate limits, moderated public gallery) for cross-device sync
- **Stats dashboard** — anonymous usage counters + funnel conversions (visited → started → exported) via a Cloudflare Worker + KV (`metrics-worker/`), visualized in-app
- **PWA** — installable, offline via service worker (`sw.js`) + `manifest.json` when self-hosted
- **Security** — CSP, XSS escaping, strict share-link schema validation, upload type/size limits, EXIF stripping on photo re-encode, privacy modal, delete-my-local-data, `_headers` for Cloudflare Pages/Netlify
- Search-as-you-type city picker across 192 places (airport codes like JFK/CDG/NRT work), paste-a-whole-route import, drag-to-reorder, undo history panel, **localStorage autosave**, face-detection auto-crop (FaceDetector API)
- Export 9:16 / 1:1 / 16:9 at 540 / 720 / 1080 / 4K, 0.5×–4× speeds, sequential export queue, GIF + poster, auto-generated social caption
- **Engineering** — 20-test in-page self-test suite (For developers panel), GitHub Actions CI (`.github/workflows/ci.yml`), JSDoc types, accessibility pass (keyboard flow, aria labels, reduced-motion/calm mode)

## Tech
Vanilla JavaScript, HTML5 Canvas, Web Audio API, MediaRecorder, FileReader, localStorage, Service Workers. Optional backends: Cloudflare Workers + KV (metrics) and Workers + D1 (accounts/gallery). No build step; no user data leaves the device by default.

## Project structure
```
index.html          Markup and layout
css/styles.css      Styling (baby-blue / navy / pastel-pink design system)
js/app.js           City dataset, route editor, animation engine, import/music/export
sw.js               Service worker (offline app shell)
manifest.json       PWA manifest
_headers            Security headers (Cloudflare Pages / Netlify)
assets/             App icons + og-image.png (1200×630 social card)
metrics-worker/     Optional Cloudflare Worker for anonymous usage stats
accounts-worker/    Optional Cloudflare Worker + D1 for accounts, sync, gallery
.github/workflows/  CI (syntax checks + feature markers)
```

## Run locally
Serve the folder (needed for the service worker):
```bash
npx serve .
```

## Deploy
GitHub Pages: Settings → Pages → Deploy from branch (root). The service worker and manifest work as-is there; `_headers` is ignored by GitHub Pages (the page's CSP/referrer meta tags still apply) and honored by Cloudflare Pages/Netlify.
Before going public: replace the `example.com` canonical/OG URLs in `index.html` with your real domain, and redeploy `metrics-worker/` so the new funnel events are counted.
