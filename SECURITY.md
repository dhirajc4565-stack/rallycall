# RallyCall Security Policy & Audit Report

## 1. Threat Summary & Data Inventory

RallyCall is a static client-side Progressive Web App (`index.html`, ES modules, static MP3 voice packs) hosted on GitHub Pages with **no backend server, no authentication, no cookies, no analytics, and no ads**.

**Data processed and stored on the user's device:**
- **GPS & Speed (`navigator.geolocation`):** Processed in memory during active Plan GPS follow and Stage runs; never uploaded to RallyCall. Waypoint coordinates are sent to Photon (`photon.komoot.io`) and OSRM (`router.project-osrm.org`) only when the user searches or calculates/reroutes a route.
- **Voice Audio (`SpeechRecognition`):** Captured only after an explicit microphone button tap and routed directly to the browser vendor's speech recognition engine. Co-driver pace note playback uses static `.mp3` files served from `'self'`.
- **`localStorage` Data:** User preferences (`rallycall_settings_v1`), disclaimer/tutorial flags (`rallycall_disclaimer_v1`, `rallycall_tutorial_v1`), saved stage runs (`rallycall_saved_routes_v1`), and optional telemetry logs of up to the last 3 non-Demo drives (`rallycall_drive_logs_v1`, containing GPS coordinates, accuracy, speed, snapped index, and spoken call timestamps).

---

## 2. Audit Findings & Applied Fixes

1. **Secrets & Repository Cleanliness:**
   - Scanned the full git history and working tree (`AIza`, `sk-`, `ghp_`, `github_pat_`, `service_role`, `PRIVATE KEY`, `.env`, `GOOGLE_KEY`). No secrets or API keys were found in code or commit history.
   - Confirmed `.venv/`, `__pycache__/`, `*.pt`, `*.pth`, `*.safetensors`, `.cache/`, and `node_modules/` are ignored via `.gitignore` and untracked in git.
2. **DOM XSS & Untrusted Storage/Input Validation:**
   - Replaced all runtime `innerHTML` / `outerHTML` HTML template assignments across `app.js` (voice picker, style picker, saved-run cards, speed trace SVG, pace-note tiles/ribbon, Windscreen HUD SVG, tutorial SVGs, Leaflet markers, and voice alternatives) with `textContent`, `document.createElement`, `document.createElementNS`, `replaceChildren`, and direct DOM `Element` instances in `L.divIcon`.
   - Tightened URL query parsing (`parseValidatedQueryFlags`) with query length bounds and strict equality (`lock === '1'`).
   - Replaced blind `...parsed` spread in `loadSettings()` with an explicit field allowlist, finite number clamping, and enum checks; added schema sanitization for `loadSavedRoutes()` and `loadDriveLogs()`.
3. **Eliminated Runtime Third-Party CDNs (`/vendor` Self-Hosting):**
   - Vendored `maplibre-gl@5.24.1`, `leaflet@1.9.4`, and `@fontsource/plus-jakarta-sans@5.2.8` (`.woff2` + CSS) along with their upstream licenses inside `/vendor/`. Removed runtime requests to `cdn.jsdelivr.net`, `unpkg.com`, `fonts.googleapis.com`, and `fonts.gstatic.com`.
4. **Strict Content Security Policy (`<meta http-equiv="Content-Security-Policy">`):**
   - Enforced `default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data: blob: https://tiles.openfreemap.org https://tile.openstreetmap.org https://s3.amazonaws.com/elevation-tiles-prod/; connect-src 'self' https://tiles.openfreemap.org https://router.project-osrm.org https://photon.komoot.io https://s3.amazonaws.com/elevation-tiles-prod/; media-src 'self' blob:; worker-src 'self' blob:; child-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'none';` in `index.html` (and an even tighter `script-src 'none'` policy on `privacy.html`).
   - Removed all inline `<script>`, `onerror="..."` attributes, and inline `style="..."` attributes by moving boot fallback logic into `boot-guard.js` and legal styles into `legal.css`.
5. **Service Worker (`sw.js`) Hardening:**
   - Bumped cache version to `rallycall-v16`, added explicit cache-name regex validation (`/^rallycall-(v\d+|tiles-v\d+)$/`), enforced app-scope path checking, and blocked caching of all third-party APIs (Photon/OSRM) while limiting third-party caching strictly to non-opaque map tiles in `rallycall-tiles-v1` capped at `250` entries.
6. **Permissions Lifecycle (GPS & Microphone):**
   - Removed automatic on-load `startBackgroundLockMonitor()` geolocation watching so GPS is only activated upon explicit user tap (GPS orb, *Start from here*, or *Start Stage*).
   - Ensured `watchPosition` and `SpeechRecognition` are explicitly stopped on tab change, Stage start/finish, `visibilitychange` (hidden), and `pagehide`.
7. **External API Hygiene (`api-guard.js`):**
   - Enforced a minimum of 3 characters before Photon search calls, a per-service 1 request/second rate limit (`1000 ms`) across Photon and OSRM, a 10-minute in-memory TTL cache, `strict-origin-when-cross-origin` referrer policy with no spoofed headers, and user-friendly messages on HTTP `429`/`503`/`403`.
8. **Local Drive Log Protection:**
   - Added a pre-download confirmation modal warning the user that exported JSON files contain exact GPS coordinates and timestamps, sanitized exported filenames, and added a **Delete drive logs** button in Settings.

---

## 3. Remaining Risks

- **`localStorage` Plaintext Storage:** Saved times and the last 3 drive telemetry logs remain unencrypted in browser `localStorage` and are accessible to anyone with unlocked physical access to the device.
- **Static Hosting Header Limits:** Because GitHub Pages does not support custom HTTP response headers, CSP is delivered via `<meta http-equiv="Content-Security-Policy">`, which cannot enforce `frame-ancestors` against clickjacking in iframes.
- **Public Community APIs:** Because geocoding (`photon.komoot.io`) and routing (`router.project-osrm.org`) use public shared instances directly from the user's browser, user IP addresses and queried coordinates are visible to those services' standard server logs, and heavy shared-IP traffic from other users may occasionally trigger upstream throttling.

---

## 4. Reporting a Security Vulnerability

If you discover a security vulnerability in RallyCall:
1. Do **not** post live exploits, tokens, or personal GPS coordinates in public issues.
2. Report privately using GitHub's **Security Advisories** (*Security -> Advisories -> Report a vulnerability*) on `https://github.com/dhirajc4565-stack/rallycall`, or contact the repository owner directly with steps to reproduce.
