# AuraScan Barcode Scanner PWA

A premium, progressive web app (PWA) barcode scanner for books, movies, CDs, vinyls, and other products. It features real-time camera scanning, manual search, structured metadata cataloging, search caching, offline support, haptic sound synthesis, and a sleek glassmorphic dark-mode UI.

## Key Improvements (Iteration 3)
- **Robust Offline PWA Caching**: Upgraded Service Worker (`sw.js`) to `aurascan-v2` with dedicated `RUNTIME_CACHE` for dynamic API responses, ensuring scanned items remain viewable even without internet. Includes intelligent network-first strategies for APIs and cache-first for static assets.
- **Advanced History Search**: Added a real-time filterable search bar to the "Scanning History" panel, allowing users to quickly find previously scanned items by title or barcode.
- **History Export**: "Export CSV" and "Export JSON" buttons in the history card download the (optionally search-filtered) scan history via Blob. CSV output properly escapes quotes/commas/newlines; exporting an empty filtered list is a graceful no-op. Pure helpers `filterHistory` / `historyToCSV` / `historyToJSON` in `public/app.js` (also exposed as `globalThis.__aurascanHistoryHelpers`) are unit-tested directly from the real client code.
- **Server Hardening**: Every response sets `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and `X-Frame-Options: DENY`; `/sw.js` is served with `Cache-Control: no-cache` so service-worker updates are picked up promptly. The persisted disk cache (`data/cache.json`) is capped at 500 entries (`MAX_CACHE_ENTRIES`, pruned on both load and save via the exported `pruneCache` helper — oldest `timestamp`/`cachedAt`/`fetchedAt` entries first, insertion order otherwise) so it cannot grow without bound.
- **Enhanced Reliability**: `test.js` covers barcode sanitization, the real history filter/export helpers (including CSV escaping and the empty-export case), cache pruning, and HTTP security headers on `/api/health` and `/sw.js` (ephemeral port, offline) — verified with `npm test`.

## Security Hardening (Iteration 1 of 4-phase evolution)
- **API keys removed from source**: `TMDB_API_KEY` and `OMDB_API_KEY` are now read from environment variables (see `.env.example`). Keys previously committed to git history must be considered compromised — **rotate them** at TMDB/OMDb before deploying.
- **TLS verification restored**: removed the global `NODE_TLS_REJECT_UNAUTHORIZED=0` bypass; all upstream calls (including the OMDb retry path) use HTTPS.
- **XSS hardening**: dynamic fields rendered via `innerHTML` in `public/app.js` are HTML-escaped, offer/outbound links are restricted to `http(s)://`, and prices/ratings tolerate non-numeric API values.
- **API correctness**: unknown `/api/*` routes return JSON 404 (not the SPA shell), `GET /api/health` added, response hardening headers set, JSON body limit 1 MB.
- **Dependencies**: Express updated to 5.3.0; `npm audit` reports 0 vulnerabilities. GitHub Actions CI runs `npm run check` + audit on push/PR.

## Tech Stack
- **Backend**: Node.js & Express (API Proxy, Rate-Limiting Mitigation, Disk Caching)
- **Frontend**: Vanilla HTML5, CSS3, & ES Modules
- **Barcode Detection**: `html5-qrcode` library (supports EAN-13, EAN-8, UPC-A, UPC-E, Code-128, etc.)
- **Metadata Sources**: Open Library API (books) & UPCitemdb (movies, music, products)
- **Audio/Haptics**: Synthesized Web Audio API + HTML5 Vibration API
- **PWA Features**: Service Worker (offline caching), `manifest.json`, and dynamic browser installation

## Project Structure
```text
13_Barcode-Scanner/
├── data/
│   └── cache.json         # Disk cache of scanned barcodes to save API limits
├── public/
│   ├── icons/
│   │   ├── icon.svg       # Scalable SVG master logo
│   │   ├── icon-192.png   # PWA Launcher icon 192x192
│   │   ├── icon-512.png   # PWA Launcher icon 512x512
│   │   ├── icon-maskable-192.png  # Maskable PWA icon 192x192
│   │   ├── icon-maskable-512.png  # Maskable PWA icon 512x512
│   ├── app.js             # PWA initialization, camera handling, audio, history (with filter)
│   ├── index.html         # Main web page structure & layout (updated UI)
│   ├── manifest.json      # PWA App Manifest
│   ├── sw.js              # Service Worker (enhanced v2 caching)
│   └── styles.css         # Glassmorphic dark-mode CSS styles
├── package.json           # Node configuration & scripts
├── server.js              # Express server & API proxy
└── test.js                # Unit tests
```

## Environment Variables
| Variable | Required | Description |
|---|---|---|
| `TMDB_API_KEY` | For movie lookups | [TMDb API key](https://www.themoviedb.org/settings/api) — get one from TMDB settings |
| `OMDB_API_KEY` | For movie ratings enrichment | [OMDb API key](https://www.omdbapi.com/apikey.aspx) |
| `PORT` | No (default `3000`) | Port the Express server listens on |

Copy `.env.example` values into your shell/deployment environment. **Never commit real keys.** Without keys, book/music lookups still work; movie enrichment is skipped gracefully.

## Running the Application Locally
Requires Node.js >= 18.
1. **Install Dependencies**:
   ```bash
   npm install
   ```
2. **Configure Keys** (optional): export `TMDB_API_KEY` / `OMDB_API_KEY` in your shell.
3. **Start the Server**:
   ```bash
   npm start
   ```
   The application will be live at `http://localhost:3000`. Health check: `GET /api/health`.
4. **Run Tests / Checks**:
   ```bash
   npm test        # node --test suite (barcode sanitization, history filter, HTTP endpoints on an ephemeral port)
   npm run check   # node --check on server.js, public/app.js, public/sw.js + npm test
   ```

## Features Walkthrough
- **Real-Time Camera Scan**: Automatically scans standard EAN/UPC/ISBN formats. Focuses with a moving neon laser target.
- **Manual Input Fallback**: Look up items manually if your camera isn't accessible.
- **Smart Cascade APIs**: Automatically detects ISBN lengths to lookup Open Library first, falling back to UPCitemdb.
- **Persistent & Searchable Local History**: Scanned items are stored in your browser's `localStorage` for offline viewing, now fully filterable via the history search bar.
- **Haptic feedback**: Generates standard audio chirps/vibrations on scans.
- **Installable PWA**: Click "Install" in the header to install the web app on your home screen or desktop.
