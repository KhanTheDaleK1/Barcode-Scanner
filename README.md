# AuraScan Barcode Scanner PWA

A premium, progressive web app (PWA) barcode scanner for books, movies, CDs, vinyls, and other products. It features real-time camera scanning, manual search, structured metadata cataloging, search caching, offline support, haptic sound synthesis, and a sleek glassmorphic dark-mode UI.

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
│   │   ├── ...            # Maskable icons
│   ├── app.js             # PWA initialization, camera handling, audio, history
│   ├── index.html         # Main web page structure & layout
│   ├── manifest.json      # PWA App Manifest
│   ├── sw.js              # Service Worker for offline asset caching
│   └── styles.css         # Glassmorphic dark-mode CSS styles
├── package.json           # Node configuration & scripts
└── server.js              # Express server & API proxy
```

## Running the Application Locally

1. **Install Dependencies**:
   Ensure you have Node.js (v18+) installed. In the project root, run:
   ```bash
   npm install
   ```

2. **Start the Server**:
   Run the application locally:
   ```bash
   npm start
   ```
   The application will be live at **`http://localhost:3000`**.

3. **Open in Browser/Mobile**:
   - For camera access, browsers require a secure connection (`https://`) or a local loopback (`http://localhost` or `http://127.0.0.1`).
   - If testing on a mobile device on the same local network, serve it over HTTPS or expose localhost using a tool like `ngrok`.

## Features Walkthrough
- **Real-Time Camera Scan**: Automatically scans standard EAN/UPC/ISBN formats. Focuses with a moving neon laser target.
- **Manual Input Fallback**: Look up items manually if your camera isn't accessible or is disabled.
- **Smart Cascade APIs**: Automatically detects ISBN lengths to lookup Open Library first (avoiding commercial trial limits), and falls back to UPCitemdb.
- **Persistent Local History**: Scanned items are stored in your browser's `localStorage` for offline viewing.
- **Haptic feedback**: Generates standard audio chirps/vibrations on scans using modern browser audio synthesizers.
- **Installable PWA**: Click "Install" in the header to install the web app on your home screen or desktop.
