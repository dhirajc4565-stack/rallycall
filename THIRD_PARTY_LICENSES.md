# Third-Party Licenses & Attributions

RallyCall uses the following open-source libraries, models, fonts, and open map/elevation datasets.

## Bundled Software & Fonts (`/vendor` & `/voices`)

| Component | Version | License | Local License File / Reference |
| --- | --- | --- | --- |
| **MapLibre GL JS** | `5.24.1` | BSD-3-Clause | [`vendor/maplibre-gl/LICENSE.txt`](./vendor/maplibre-gl/LICENSE.txt) |
| **Leaflet** | `1.9.4` | BSD-2-Clause | [`vendor/leaflet/LICENSE`](./vendor/leaflet/LICENSE) |
| **Plus Jakarta Sans** (`@fontsource/plus-jakarta-sans`) | `5.2.8` | SIL Open Font License 1.1 | [`vendor/fonts/LICENSE.txt`](./vendor/fonts/LICENSE.txt) |
| **Kokoro-82M** (pre-generated MP3 voice packs in `voices/`) | `hexgrad/Kokoro-82M` | Apache-2.0 | [`voices/LICENSE-NOTES.md`](./voices/LICENSE-NOTES.md) |

> **Build-time note:** Python dependencies (`kokoro`, `espeakng-loader` / `espeak-ng` GPL-3.0, `imageio-ffmpeg`) were used strictly offline during asset generation (`tools/make_voices.py`) and are not bundled or shipped with the web app. Generated neural audio clips follow the `Kokoro-82M` Apache-2.0 model terms.

## External Data & Community Services

- **OpenStreetMap Contributors (`© OpenStreetMap contributors`)** — Map data licensed under the **Open Data Commons Open Database License (ODbL)**: https://www.openstreetmap.org/copyright
- **OpenFreeMap** — Project licensed under **MIT**; vector tile hosting free on public instance, serving OpenMapTiles/OSM data: https://openfreemap.org/
- **OpenMapTiles** — Vector tile schema/code licensed under **BSD-3-Clause**; design under **CC BY 4.0**: https://github.com/openmaptiles/openmaptiles/blob/master/LICENSE.md
- **OSRM (`router.project-osrm.org`)** — Routing engine under **BSD-2-Clause**; public demo server operated by FOSSGIS e.V.: https://routing.openstreetmap.de/about.html
- **Photon (`photon.komoot.io`)** — Geocoder source licensed under **Apache-2.0**; public search API operated by Komoot using OpenStreetMap data: https://photon.komoot.io/
- **AWS Terrain Tiles / Mapzen Joerd (`s3.amazonaws.com/elevation-tiles-prod/terrarium`)** — Public bare-earth elevation tiles aggregating USGS 3DEP/SRTM/GMTED2010, NOAA ETOPO1, Copernicus EU-DEM, ArcticDEM, and national datasets: https://github.com/tilezen/joerd/blob/master/docs/attribution.md
