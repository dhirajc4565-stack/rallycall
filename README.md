# RallyCall — Virtual Rally Co-Driver

**RallyCall** is a mobile-first Progressive Web App (PWA) that turns any driving route into rally-style pace notes spoken aloud in real time as you approach each corner (for example, *"Right 3, 100, into Left 5 tightens"*). It is built for passengers and fun road trips—not for racing on public roads.

## Features

- **No API Key Required**: Uses Leaflet with OpenStreetMap tiles, Photon for destination autocomplete, and OSRM for routing and off-route rerouting.
- **Automatic Corner Detection**: Resamples the route polyline every 10 m, computes 30 m windowed signed turn angles and 3-point circle radii, smooths curvature, and classifies severity (`Hairpin`, `1`–`6`, or `Simple` Easy/Medium/Hard) plus `tightens`, `opens`, `long`, `square`, and `Junction` calls.
- **Smart Pace Note Phrasing**: Links tight sequences with `into` (< 60 m) or `and` (60–120 m), announces straight distances (> 150 m), and calls `Start`, `Finish`, and `Caution` for hairpins.
- **Live GPS & Rerouting**: Snaps `watchPosition` GPS coordinates onto the route, times calls by speed and lead time (`max(80 m, speed * leadSeconds)`), drops calls already behind the car, and reroutes automatically if off route (> 40 m for 5 s).
- **High-Contrast Drive HUD**: Displays the next call in large color-coded text, distance to entry, live speed, remaining stage distance, a live mini map, and keeps the screen awake with the Screen Wake Lock API.
- **Demo Mode**: Simulate driving any planned route at an adjustable speed without GPS so you can test pace notes at your desk.
- **Installable PWA**: Works standalone via `manifest.json` and `sw.js` for Add to Home Screen on mobile devices.

## Running Locally

Because RallyCall uses ES modules and a service worker, serve the folder over HTTP rather than opening `index.html` via `file://`:

- **Windows (one click)**: Double-click `start.bat` to start the server on port `8080` and open `http://localhost:8080`.
- **Node (`npx`)**:
  ```bash
  npx serve . -p 8080
  ```
- **Python**:
  ```bash
  python -m http.server 8080
  ```
- **PowerShell (no extra tools required)**:
  ```powershell
  powershell -NoProfile -ExecutionPolicy Bypass -File .\server.ps1 -Port 8080
  ```

Then open [http://localhost:8080](http://localhost:8080) in your browser.

## Using Demo Mode

1. Accept the safety disclaimer on first launch and tap **Settings**.
2. Toggle **Demo Mode** on and choose your starting **Demo Speed** (default `60 km/h`).
3. Tap **Done**, then search for a winding road or mountain pass in the destination box.
4. (Optional) Expand **Show detected corners** to inspect every detected turn, radius, and modifier.
5. Tap **Start Co-Driver** to simulate driving the route, hear spoken pace notes, and adjust speed live with the on-screen slider.

## Credits

Map data, search, and routing powered by **© OpenStreetMap contributors, OSRM, Photon**.
