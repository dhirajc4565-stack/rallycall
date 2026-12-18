export const LIBERTY_VECTOR_URL = 'https://tiles.openfreemap.org/planet';
export const LIBERTY_SPRITE = 'https://tiles.openfreemap.org/sprites/ofm_f384/ofm';
export const LIBERTY_GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';
export const AWS_TERRAIN_TILES = ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'];
export const AWS_TERRAIN_ATTRIBUTION =
  'Terrain data: Mapzen, AWS Open Data, U.S. Geological Survey (SRTM/GMTED2010/3DEP), NOAA (ETOPO1), EU-DEM, ArcticDEM';

export const MAP_STYLES = [
  {
    id: 'gta',
    name: 'GTA Radar',
    description: 'Dark graphite, crisp roads & 3D blocks',
    palette: {
      land: '#1d2026',
      residential: '#23272f',
      park: '#1f3a2c',
      industrial: '#2a2622',
      water: '#17324d',
      waterShore: '#1f4a73',
      roadCasing: '#0b0d12',
      motorway: '#e8e8e8',
      primary: '#cfcfcf',
      secondary: '#aab0ba',
      minor: '#8a919d',
      service: '#5b616c',
      path: '#4a505a',
      building: '#2d333d',
      label: '#dfe4ec',
      labelHalo: '#0b0d12',
      route: '#ff5a00',
      routeCasing: '#ffffff',
      routeGlow: '#ff5a00',
    },
    options: {
      buildings3d: true,
      roadGlow: false,
      minimalRoads: false,
      hillshade: false,
      labelDetail: 'standard',
      routeWidth: 6,
    },
  },
  {
    id: 'atlas',
    name: 'Daylight Atlas',
    description: 'Warm paper atlas for bright daytime runs',
    palette: {
      land: '#e9e2d0',
      residential: '#e3dcc8',
      park: '#b9d3a1',
      industrial: '#ddd4bf',
      water: '#9cc3df',
      waterShore: '#7fb0d4',
      roadCasing: '#c9c0aa',
      motorway: '#ffffff',
      primary: '#fffdf7',
      secondary: '#fbf8ef',
      minor: '#f5f1e6',
      service: '#ece7da',
      path: '#bfb6a2',
      building: '#d8cfb9',
      label: '#4a4638',
      labelHalo: '#f4efe1',
      route: '#ff5a00',
      routeCasing: '#3a2a1a',
      routeGlow: '#ff5a00',
    },
    options: {
      buildings3d: true,
      roadGlow: false,
      minimalRoads: false,
      hillshade: false,
      labelDetail: 'standard',
      routeWidth: 6,
    },
  },
  {
    id: 'neon',
    name: 'Night Neon',
    description: 'Midnight grid with glowing neon arteries',
    palette: {
      land: '#05070d',
      residential: '#090d18',
      park: '#08191b',
      industrial: '#110b1c',
      water: '#04121f',
      waterShore: '#0a2944',
      roadCasing: '#05070d',
      motorway: '#00e5ff',
      primary: '#ff2bd6',
      secondary: '#7a5cff',
      minor: '#2a3350',
      service: '#1e253d',
      path: '#222b45',
      building: '#0d1220',
      label: '#a8b4ff',
      labelHalo: '#05070d',
      route: '#ffea00',
      routeCasing: '#1a1400',
      routeGlow: '#ffea00',
    },
    options: {
      buildings3d: true,
      roadGlow: true,
      minimalRoads: false,
      hillshade: false,
      labelDetail: 'standard',
      routeWidth: 6,
    },
  },
  {
    id: 'hud',
    name: 'HUD Black',
    description: 'Pure black OLED contrast & bold route',
    palette: {
      land: '#000000',
      residential: '#000000',
      park: '#000000',
      industrial: '#000000',
      water: '#000000',
      waterShore: '#1a1f28',
      roadCasing: '#000000',
      motorway: '#5a616e',
      primary: '#5a616e',
      secondary: '#3c424d',
      minor: '#22262e',
      service: '#1b1e25',
      path: '#171a20',
      building: '#000000',
      label: '#cfd6e0',
      labelHalo: '#000000',
      route: '#ff5a00',
      routeCasing: '#000000',
      routeGlow: null,
    },
    options: {
      buildings3d: false,
      roadGlow: false,
      minimalRoads: true,
      hillshade: false,
      labelDetail: 'minimal',
      routeWidth: 8,
    },
  },
  {
    id: 'terrain',
    name: 'Terrain',
    description: 'Muted alpine greens & elevation shading',
    palette: {
      land: '#dce0cf',
      residential: '#d3d5c3',
      park: '#a8c295',
      industrial: '#cfc8b6',
      water: '#8ab4cf',
      waterShore: '#6c9ab8',
      roadCasing: '#b6ae96',
      motorway: '#ffffff',
      primary: '#fcfaf2',
      secondary: '#f4f0e4',
      minor: '#ebe6d8',
      service: '#ded9c9',
      path: '#9e9784',
      building: '#c8c0aa',
      label: '#3e3b2f',
      labelHalo: '#f0ecdf',
      route: '#ff5a00',
      routeCasing: '#3a2a1a',
      routeGlow: '#ff5a00',
    },
    options: {
      buildings3d: true,
      roadGlow: false,
      minimalRoads: false,
      hillshade: true,
      labelDetail: 'standard',
      routeWidth: 6,
    },
  },
  {
    id: 'classic',
    name: 'Classic',
    description: 'Standard OpenStreetMap raster fallback',
    isClassic: true,
    palette: {
      land: '#121822',
      park: '#1e3528',
      water: '#152e4a',
      motorway: '#9ca3af',
      minor: '#4b5563',
      route: '#ff5a00',
    },
    options: {
      buildings3d: false,
      roadGlow: false,
      minimalRoads: false,
      hillshade: false,
      labelDetail: 'standard',
    },
  },
];

export const STYLE_BY_ID = Object.fromEntries(MAP_STYLES.map((s) => [s.id, s]));

const LABEL_EXPR = [
  'case',
  ['has', 'name:nonlatin'],
  ['concat', ['coalesce', ['get', 'name:latin'], ['get', 'name']], ' ', ['get', 'name:nonlatin']],
  ['coalesce', ['get', 'name:en'], ['get', 'name']],
];

function buildRoadWidth(baseMin, baseMax) {
  return ['interpolate', ['exponential', 1.5], ['zoom'], 10, baseMin, 14, (baseMin + baseMax) * 0.45, 18, baseMax];
}

/**
 * Build a complete MapLibre GL style JSON from a palette and feature options
 * using the verified OpenFreeMap Liberty OpenMapTiles schema.
 */
export function makeStyle(palette, options = {}) {
  const {
    buildings3d = true,
    roadGlow = false,
    minimalRoads = false,
    hillshade = false,
    labelDetail = 'standard',
  } = options;

  const sources = {
    openmaptiles: {
      type: 'vector',
      url: LIBERTY_VECTOR_URL,
    },
  };

  if (hillshade) {
    sources.aws_terrain = {
      type: 'raster-dem',
      tiles: AWS_TERRAIN_TILES,
      tileSize: 256,
      maxzoom: 15,
      encoding: 'terrarium',
      attribution: AWS_TERRAIN_ATTRIBUTION,
    };
  }

  const layers = [
    {
      id: 'background',
      type: 'background',
      paint: {
        'background-color': palette.land,
      },
    },
  ];

  if (!minimalRoads) {
    layers.push(
      {
        id: 'landcover-wood',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'landcover',
        filter: ['match', ['get', 'class'], ['wood', 'grass', 'wetland'], true, false],
        paint: {
          'fill-color': palette.park,
          'fill-opacity': 0.55,
          'fill-antialias': false,
        },
      },
      {
        id: 'landuse-residential',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'landuse',
        filter: ['==', ['get', 'class'], 'residential'],
        paint: {
          'fill-color': palette.residential || palette.land,
          'fill-opacity': 0.85,
        },
      },
      {
        id: 'landuse-industrial',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'landuse',
        filter: ['match', ['get', 'class'], ['industrial', 'railway', 'commercial'], true, false],
        paint: {
          'fill-color': palette.industrial || palette.land,
          'fill-opacity': 0.78,
        },
      },
      {
        id: 'landuse-park',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'landuse',
        filter: ['match', ['get', 'class'], ['cemetery', 'pitch', 'track', 'stadium', 'school', 'hospital'], true, false],
        paint: {
          'fill-color': palette.park,
          'fill-opacity': 0.65,
        },
      },
      {
        id: 'park-fill',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'park',
        filter: ['match', ['geometry-type'], ['Polygon', 'MultiPolygon'], true, false],
        paint: {
          'fill-color': palette.park,
          'fill-opacity': 0.7,
        },
      }
    );

    if (hillshade) {
      layers.push({
        id: 'terrain-hillshade',
        type: 'hillshade',
        source: 'aws_terrain',
        paint: {
          'hillshade-exaggeration': 0.5,
          'hillshade-shadow-color': '#32382b',
          'hillshade-highlight-color': '#ffffff',
          'hillshade-accent-color': '#5c664f',
        },
      });
    }

    layers.push(
      {
        id: 'water-fill',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'water',
        filter: ['!=', ['get', 'brunnel'], 'tunnel'],
        paint: {
          'fill-color': palette.water,
        },
      },
      {
        id: 'water-shore',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'water',
        filter: ['!=', ['get', 'brunnel'], 'tunnel'],
        paint: {
          'line-color': palette.waterShore || palette.water,
          'line-width': 1.2,
        },
      },
      {
        id: 'waterway-line',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'waterway',
        filter: ['!=', ['get', 'brunnel'], 'tunnel'],
        paint: {
          'line-color': palette.water,
          'line-width': buildRoadWidth(0.8, 3.5),
        },
      }
    );
  }

  layers.push({
    id: 'boundary-admin',
    type: 'line',
    source: 'openmaptiles',
    'source-layer': 'boundary',
    minzoom: 5,
    filter: ['!=', ['get', 'maritime'], 1],
    paint: {
      'line-color': palette.service || palette.minor,
      'line-dasharray': [2, 2],
      'line-width': 1,
      'line-opacity': 0.45,
    },
  });

  if (minimalRoads) {
    layers.push(
      {
        id: 'road-minor-hud',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        minzoom: 13,
        filter: [
          'match',
          ['get', 'class'],
          ['minor', 'street', 'street_limited', 'service', 'track', 'pedestrian'],
          true,
          false,
        ],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': palette.minor,
          'line-width': 1.2,
        },
      },
      {
        id: 'road-major-hud',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        filter: [
          'match',
          ['get', 'class'],
          ['motorway', 'trunk', 'primary', 'secondary', 'tertiary'],
          true,
          false,
        ],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': palette.motorway,
          'line-width': ['match', ['get', 'class'], ['motorway', 'trunk'], 2.4, 'primary', 2.0, 1.5],
        },
      }
    );
  } else {
    if (roadGlow) {
      layers.push(
        {
          id: 'road-secondary-glow',
          type: 'line',
          source: 'openmaptiles',
          'source-layer': 'transportation',
          minzoom: 11,
          filter: ['match', ['get', 'class'], ['secondary', 'tertiary'], true, false],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': palette.secondary,
            'line-width': buildRoadWidth(3.0, 18),
            'line-blur': 6,
            'line-opacity': 0.35,
          },
        },
        {
          id: 'road-primary-glow',
          type: 'line',
          source: 'openmaptiles',
          'source-layer': 'transportation',
          filter: ['==', ['get', 'class'], 'primary'],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': palette.primary,
            'line-width': buildRoadWidth(3.5, 22),
            'line-blur': 7,
            'line-opacity': 0.42,
          },
        },
        {
          id: 'road-motorway-glow',
          type: 'line',
          source: 'openmaptiles',
          'source-layer': 'transportation',
          filter: ['match', ['get', 'class'], ['motorway', 'trunk'], true, false],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': palette.motorway,
            'line-width': buildRoadWidth(4.5, 26),
            'line-blur': 8,
            'line-opacity': 0.48,
          },
        }
      );
    }

    layers.push(
      {
        id: 'road-path',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        minzoom: 14,
        filter: ['match', ['get', 'class'], ['path', 'track', 'pedestrian'], true, false],
        layout: { 'line-join': 'round' },
        paint: {
          'line-color': palette.path || palette.service,
          'line-dasharray': [2, 2],
          'line-width': buildRoadWidth(0.8, 3),
        },
      },
      {
        id: 'road-service',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        minzoom: 14,
        filter: ['==', ['get', 'class'], 'service'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': palette.service || palette.minor,
          'line-width': buildRoadWidth(1, 5),
        },
      },
      {
        id: 'road-minor-casing',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        minzoom: 13,
        filter: ['match', ['get', 'class'], ['minor', 'street', 'street_limited'], true, false],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': palette.roadCasing,
          'line-width': buildRoadWidth(2, 11),
        },
      },
      {
        id: 'road-secondary-casing',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        minzoom: 10,
        filter: ['match', ['get', 'class'], ['secondary', 'tertiary'], true, false],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': palette.roadCasing,
          'line-width': buildRoadWidth(2.4, 14),
        },
      },
      {
        id: 'road-primary-casing',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        minzoom: 8,
        filter: ['==', ['get', 'class'], 'primary'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': palette.roadCasing,
          'line-width': buildRoadWidth(2.8, 16),
        },
      },
      {
        id: 'road-motorway-casing',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        minzoom: 6,
        filter: ['match', ['get', 'class'], ['motorway', 'trunk'], true, false],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': palette.roadCasing,
          'line-width': buildRoadWidth(3.2, 19),
        },
      },
      {
        id: 'road-minor',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        minzoom: 13,
        filter: ['match', ['get', 'class'], ['minor', 'street', 'street_limited'], true, false],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': palette.minor,
          'line-width': buildRoadWidth(1.2, 8.5),
        },
      },
      {
        id: 'road-secondary',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        minzoom: 10,
        filter: ['match', ['get', 'class'], ['secondary', 'tertiary'], true, false],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': palette.secondary,
          'line-width': buildRoadWidth(1.5, 11),
        },
      },
      {
        id: 'road-primary',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        minzoom: 8,
        filter: ['==', ['get', 'class'], 'primary'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': palette.primary,
          'line-width': buildRoadWidth(1.8, 13),
        },
      },
      {
        id: 'road-motorway',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        minzoom: 6,
        filter: ['match', ['get', 'class'], ['motorway', 'trunk'], true, false],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': palette.motorway,
          'line-width': buildRoadWidth(2.2, 15.5),
        },
      }
    );

    if (buildings3d) {
      layers.push(
        {
          id: 'building-2d',
          type: 'fill',
          source: 'openmaptiles',
          'source-layer': 'building',
          minzoom: 13,
          maxzoom: 15,
          paint: {
            'fill-color': palette.building,
            'fill-opacity': 0.72,
          },
        },
        {
          id: 'building-3d',
          type: 'fill-extrusion',
          source: 'openmaptiles',
          'source-layer': 'building',
          minzoom: 15,
          filter: ['!', ['has', 'hide_3d']],
          paint: {
            'fill-extrusion-color': palette.building,
            'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 10],
            'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
            'fill-extrusion-opacity': 0.85,
          },
        }
      );
    } else {
      layers.push({
        id: 'building-2d',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'building',
        minzoom: 14,
        paint: {
          'fill-color': palette.building,
          'fill-opacity': 0.78,
        },
      });
    }
  }

  if (labelDetail === 'minimal') {
    layers.push({
      id: 'place-major-label',
      type: 'symbol',
      source: 'openmaptiles',
      'source-layer': 'place',
      minzoom: 5,
      filter: ['match', ['get', 'class'], ['city', 'town'], true, false],
      layout: {
        'text-field': LABEL_EXPR,
        'text-font': ['Noto Sans Bold'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 6, 12, 14, 18],
      },
      paint: {
        'text-color': palette.label,
        'text-halo-color': palette.labelHalo,
        'text-halo-width': 1.5,
      },
    });
  } else {
    layers.push(
      {
        id: 'water-label',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'water_name',
        minzoom: 10,
        filter: ['match', ['geometry-type'], ['Point', 'MultiPoint'], true, false],
        layout: {
          'text-field': LABEL_EXPR,
          'text-font': ['Noto Sans Italic'],
          'text-size': 12,
        },
        paint: {
          'text-color': palette.label,
          'text-halo-color': palette.labelHalo,
          'text-halo-width': 1.2,
          'text-opacity': 0.75,
        },
      },
      {
        id: 'road-label',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'transportation_name',
        minzoom: 13.5,
        layout: {
          'symbol-placement': 'line',
          'text-field': LABEL_EXPR,
          'text-font': ['Noto Sans Regular'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 13.5, 10, 17, 12.5],
          'text-rotation-alignment': 'map',
          'text-pitch-alignment': 'viewport',
        },
        paint: {
          'text-color': palette.label,
          'text-halo-color': palette.labelHalo,
          'text-halo-width': 1.4,
        },
      },
      {
        id: 'place-label',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'place',
        minzoom: 4,
        filter: ['match', ['get', 'class'], ['country', 'state', 'city', 'town', 'village'], true, false],
        layout: {
          'text-field': LABEL_EXPR,
          'text-font': ['Noto Sans Bold'],
          'text-size': ['match', ['get', 'class'], 'country', 15, 'city', 14, 'town', 12.5, 11],
        },
        paint: {
          'text-color': palette.label,
          'text-halo-color': palette.labelHalo,
          'text-halo-width': 1.5,
        },
      }
    );
  }

  return {
    version: 8,
    name: 'RallyCall Dynamic Style',
    sources,
    sprite: LIBERTY_SPRITE,
    glyphs: LIBERTY_GLYPHS,
    layers,
  };
}

/**
 * Build a MapLibre style JSON by style ID, applying runtime overrides
 * (such as disabling 3D buildings or road glow for performance/user preference).
 */
export function buildStyleById(styleId, overrides = {}) {
  const entry = STYLE_BY_ID[styleId] || STYLE_BY_ID.gta;
  if (entry.isClassic) return null;
  const opts = { ...entry.options };
  if (overrides.buildings3d !== undefined && !opts.minimalRoads) {
    opts.buildings3d = Boolean(overrides.buildings3d);
  }
  if (overrides.roadGlow !== undefined && !opts.minimalRoads) {
    opts.roadGlow = Boolean(overrides.roadGlow);
  }
  return makeStyle(entry.palette, opts);
}

/**
 * Calculate local sunrise & sunset hours from lat/lng using NOAA solar geometry,
 * falling back to 06:30..18:30 when no coordinates are available.
 */
export function computeSunriseSunsetHours(coords, date = new Date()) {
  if (!coords || !Number.isFinite(coords.lat) || !Number.isFinite(coords.lng)) {
    return { sunriseHour: 6.5, sunsetHour: 18.5 };
  }

  const start = new Date(date.getFullYear(), 0, 0);
  const dayOfYear = Math.floor((date - start) / 86400000);
  const rad = Math.PI / 180;
  const latRad = coords.lat * rad;

  const gamma = ((2 * Math.PI) / 365) * (dayOfYear - 1);
  const eqTime =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(gamma) -
      0.032077 * Math.sin(gamma) -
      0.014615 * Math.cos(2 * gamma) -
      0.040849 * Math.sin(2 * gamma));
  const decl =
    0.006918 -
    0.399912 * Math.cos(gamma) +
    0.070257 * Math.sin(gamma) -
    0.006758 * Math.cos(2 * gamma) +
    0.000907 * Math.sin(2 * gamma) -
    0.002697 * Math.cos(3 * gamma) +
    0.00148 * Math.sin(3 * gamma);

  const cosH0 = Math.cos(90.833 * rad) / (Math.cos(latRad) * Math.cos(decl)) - Math.tan(latRad) * Math.tan(decl);
  if (cosH0 > 1) return { sunriseHour: 12, sunsetHour: 12 };
  if (cosH0 < -1) return { sunriseHour: 0, sunsetHour: 24 };

  const hourAngleDeg = Math.acos(cosH0) / rad;
  const tzOffsetHours = -date.getTimezoneOffset() / 60;
  const sunriseUtcMin = 720 - 4 * (coords.lng + hourAngleDeg) - eqTime;
  const sunsetUtcMin = 720 - 4 * (coords.lng - hourAngleDeg) - eqTime;

  const wrap24 = (h) => ((h % 24) + 24) % 24;
  return {
    sunriseHour: wrap24(sunriseUtcMin / 60 + tzOffsetHours),
    sunsetHour: wrap24(sunsetUtcMin / 60 + tzOffsetHours),
  };
}

/**
 * Pick Daylight Atlas by day or GTA Radar by night.
 */
export function resolveAutoMapStyleId(now = new Date(), coords = null) {
  const { sunriseHour, sunsetHour } = computeSunriseSunsetHours(coords, now);
  const curHour = now.getHours() + now.getMinutes() / 60;
  if (sunriseHour <= sunsetHour) {
    return curHour >= sunriseHour && curHour < sunsetHour ? 'atlas' : 'gta';
  }
  return curHour >= sunriseHour || curHour < sunsetHour ? 'atlas' : 'gta';
}

/**
 * Resolve effective style ID factoring Auto day/night and Mirror-mode HUD Black.
 */
export function resolveEffectiveStyleId({
  selectedStyle = 'gta',
  autoDayNight = false,
  mirrorMode = false,
  mirrorHudBlack = true,
  forDriveHud = false,
  now = new Date(),
  coords = null,
} = {}) {
  const base = autoDayNight ? resolveAutoMapStyleId(now, coords) : selectedStyle;
  const validBase = STYLE_BY_ID[base] ? base : 'gta';
  if (forDriveHud && mirrorMode && mirrorHudBlack && validBase !== 'classic') {
    return 'hud';
  }
  return validBase;
}

export const DIFFICULTY_COLORS = {
  straight: '#4aa3ff',
  easy: '#34c759',
  medium: '#ffd60a',
  hard: '#ff9500',
  extreme: '#ff3b30',
  neutral: '#6b7280',
};

const DIFFICULTY_RANK = {
  [DIFFICULTY_COLORS.straight]: 0,
  [DIFFICULTY_COLORS.easy]: 1,
  [DIFFICULTY_COLORS.medium]: 2,
  [DIFFICULTY_COLORS.hard]: 3,
  [DIFFICULTY_COLORS.extreme]: 4,
};

/**
 * Map a detected corner to its Stage B difficulty hex color.
 */
export function getCornerDifficultyColor(corner) {
  if (!corner) return DIFFICULTY_COLORS.straight;
  if (corner.isJunction || corner.severity === 'junction') return DIFFICULTY_COLORS.medium;
  if (corner.severity === 'hairpin' || corner.severity === 1) return DIFFICULTY_COLORS.extreme;
  if (corner.severity === 2) return DIFFICULTY_COLORS.hard;
  if (corner.severity === 3 || corner.severity === 4) return DIFFICULTY_COLORS.medium;
  if (corner.severity === 5 || corner.severity === 6) return DIFFICULTY_COLORS.easy;
  return DIFFICULTY_COLORS.straight;
}

/**
 * Slice resampled route points into color-tagged LineString GeoJSON features.
 * Each corner extends from entryDist to exitDist + 20 m. If maxWindowM is set,
 * segments outside [windowStartM, windowStartM + maxWindowM] are neutral grey.
 */
export function buildSegmentedRouteFeatures(points, corners = [], options = {}) {
  if (!points || points.length < 2) return [];
  const {
    mode = 'difficulty',
    fallbackColor = '#ff5a00',
    windowStartM = null,
    windowLenM = 500,
    neutralColor = DIFFICULTY_COLORS.neutral,
  } = options;

  const hasWindow = Number.isFinite(windowStartM);
  const windowEndM = hasWindow ? windowStartM + windowLenM : Infinity;

  const resolveEdgeColor = (midDist) => {
    if (hasWindow && (midDist < windowStartM || midDist > windowEndM)) {
      return neutralColor;
    }
    if (mode !== 'difficulty') return fallbackColor;
    let bestColor = DIFFICULTY_COLORS.straight;
    let bestRank = 0;
    for (const c of corners) {
      if (midDist >= c.entryDist && midDist <= c.exitDist + 20) {
        const col = getCornerDifficultyColor(c);
        const r = DIFFICULTY_RANK[col] ?? 0;
        if (r > bestRank) {
          bestRank = r;
          bestColor = col;
        }
      }
    }
    return bestColor;
  };

  const features = [];
  let curColor = null;
  let curCoords = [];

  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const midDist = ((p0.dist ?? 0) + (p1.dist ?? 0)) * 0.5;
    const edgeColor = resolveEdgeColor(midDist);

    if (edgeColor !== curColor) {
      if (curCoords.length >= 2) {
        features.push({
          type: 'Feature',
          properties: { color: curColor },
          geometry: { type: 'LineString', coordinates: curCoords },
        });
      }
      curColor = edgeColor;
      curCoords = [[p0.lng, p0.lat], [p1.lng, p1.lat]];
    } else {
      curCoords.push([p1.lng, p1.lat]);
    }
  }
  if (curCoords.length >= 2) {
    features.push({
      type: 'Feature',
      properties: { color: curColor },
      geometry: { type: 'LineString', coordinates: curCoords },
    });
  }

  return features;
}

/**
 * Project the next windowM (default 600 m) of the route into heading-up SVG paths
 * centered near the lower third of a 240x200 viewBox, colored by difficulty.
 */
export function buildHeadingUpRouteSvgPaths(points, corners = [], anchorPos, headingDeg = 0, distAlongM = 0, windowM = 600, colorMode = 'difficulty') {
  if (!points || points.length < 2) return [];
  const endDist = distAlongM + windowM;
  const sliced = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (p.dist >= distAlongM && p.dist <= endDist) {
      sliced.push(p);
    } else if (p.dist > endDist && sliced.length > 0) {
      sliced.push(p);
      break;
    }
  }
  if (sliced.length < 2) return [];

  const origin = anchorPos || sliced[0];
  const mPerDegLat = 111320;
  const cosLat = Math.cos((origin.lat * Math.PI) / 180);
  const rad = (headingDeg * Math.PI) / 180;
  const cosH = Math.cos(rad);
  const sinH = Math.sin(rad);

  const localPts = sliced.map((p) => {
    const dx = (p.lng - origin.lng) * mPerDegLat * cosLat;
    const dy = (p.lat - origin.lat) * mPerDegLat;
    return {
      x: dx * cosH - dy * sinH,
      y: dx * sinH + dy * cosH,
      dist: p.dist,
    };
  });

  let maxSpan = 120;
  for (const pt of localPts) {
    maxSpan = Math.max(maxSpan, Math.abs(pt.x) * 1.8, Math.abs(pt.y));
  }
  const scale = 158 / maxSpan;
  const originX = 120;
  const originY = 180;

  const projected = localPts.map((pt) => ({
    sx: originX + pt.x * scale,
    sy: originY - pt.y * scale,
    dist: pt.dist,
  }));

  const segColor = (midDist) => {
    if (colorMode !== 'difficulty') return '#ff5a00';
    let best = DIFFICULTY_COLORS.straight;
    let bestR = 0;
    for (const c of corners) {
      if (midDist >= c.entryDist && midDist <= c.exitDist + 20) {
        const col = getCornerDifficultyColor(c);
        const r = DIFFICULTY_RANK[col] ?? 0;
        if (r > bestR) {
          bestR = r;
          best = col;
        }
      }
    }
    return best;
  };

  const paths = [];
  let curColor = null;
  let curD = '';
  for (let i = 0; i < projected.length - 1; i++) {
    const a = projected[i];
    const b = projected[i + 1];
    const col = segColor((a.dist + b.dist) * 0.5);
    if (col !== curColor) {
      if (curD) paths.push({ color: curColor, d: curD });
      curColor = col;
      curD = `M${a.sx.toFixed(1)},${a.sy.toFixed(1)} L${b.sx.toFixed(1)},${b.sy.toFixed(1)}`;
    } else {
      curD += ` L${b.sx.toFixed(1)},${b.sy.toFixed(1)}`;
    }
  }
  if (curD) paths.push({ color: curColor, d: curD });
  return paths;
}
