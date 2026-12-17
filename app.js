import {
  analyzeRoute,
  buildPaceNotes,
  decodePolyline,
  formatCornerCall,
} from './corners.js';
import {
  PaceCaller,
  DemoDriver,
  isSpeechSupported,
  getAvailableVoices,
} from './caller.js';

const STORAGE_SETTINGS_KEY = 'rallycall_settings_v1';
const STORAGE_DISCLAIMER_KEY = 'rallycall_disclaimer_v1';

const OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const OSM_ATTRIBUTION = '&copy; OpenStreetMap contributors';

const DEFAULT_SETTINGS = {
  voiceURI: '',
  speechRate: 1.05,
  callStyle: 'rally',
  units: 'metric',
  leadSeconds: 6,
  demoMode: false,
  demoSpeedKmh: 60,
};

const state = {
  settings: loadSettings(),
  planMap: null,
  driveMap: null,
  planPolyline: null,
  drivePolyline: null,
  carMarker: null,
  cornerMarkers: [],
  origin: { lat: 37.7749, lng: -122.4194 },
  hasGpsOrigin: false,
  destination: null,
  analysis: null,
  paceNotes: [],
  caller: null,
  demoDriver: null,
  wakeLock: null,
  isDriving: false,
  searchTimer: null,
  searchAbort: null,
};

const el = {
  errorBanner: document.getElementById('error-banner'),
  errorText: document.getElementById('error-text'),
  errorClose: document.getElementById('error-close'),
  planScreen: document.getElementById('plan-screen'),
  driveScreen: document.getElementById('drive-screen'),
  destInput: document.getElementById('destination-input'),
  searchResults: document.getElementById('search-results'),
  demoBadge: document.getElementById('demo-badge'),
  mapPlaceholder: document.getElementById('map-placeholder'),
  routeSummary: document.getElementById('route-summary'),
  summaryDist: document.getElementById('summary-distance'),
  summaryCorners: document.getElementById('summary-corners'),
  summaryNotes: document.getElementById('summary-notes'),
  toggleDebugBtn: document.getElementById('toggle-debug-btn'),
  debugPanel: document.getElementById('debug-corners-panel'),
  debugList: document.getElementById('debug-corners-list'),
  startBtn: document.getElementById('start-btn'),
  settingsBtn: document.getElementById('settings-btn'),
  stopBtn: document.getElementById('stop-btn'),
  driveModePill: document.getElementById('drive-mode-pill'),
  reroutePill: document.getElementById('reroute-pill'),
  callHero: document.querySelector('.call-hero'),
  cautionBadge: document.getElementById('caution-badge'),
  nextCallText: document.getElementById('next-call-text'),
  nextCallDist: document.getElementById('next-call-distance'),
  spokenCaption: document.getElementById('spoken-caption'),
  currentSpeed: document.getElementById('current-speed'),
  speedUnit: document.getElementById('speed-unit'),
  stageRemaining: document.getElementById('stage-remaining'),
  demoControls: document.getElementById('demo-controls'),
  driveDemoSpeed: document.getElementById('drive-demo-speed'),
  driveDemoSpeedVal: document.getElementById('drive-demo-speed-val'),
  settingsModal: document.getElementById('settings-modal'),
  settingsClose: document.getElementById('settings-close'),
  settingsDone: document.getElementById('settings-done'),
  voiceSelect: document.getElementById('voice-select'),
  speechRate: document.getElementById('speech-rate'),
  speechRateVal: document.getElementById('speech-rate-val'),
  callStyle: document.getElementById('call-style'),
  unitsSelect: document.getElementById('units-select'),
  leadTime: document.getElementById('lead-time'),
  leadTimeVal: document.getElementById('lead-time-val'),
  demoModeToggle: document.getElementById('demo-mode-toggle'),
  demoSpeed: document.getElementById('demo-speed'),
  demoSpeedVal: document.getElementById('demo-speed-val'),
  disclaimerModal: document.getElementById('disclaimer-modal'),
  disclaimerAccept: document.getElementById('disclaimer-accept'),
};

function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_SETTINGS_KEY);
    return raw ? { ...DEFAULT_SETTINGS, ...JSON.parse(raw) } : { ...DEFAULT_SETTINGS };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings() {
  try {
    localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(state.settings));
  } catch {
    // Ignore storage quota issues.
  }
}

function showError(message) {
  el.errorText.textContent = message;
  el.errorBanner.classList.remove('hidden');
}

function hideError() {
  el.errorBanner.classList.add('hidden');
}

function formatDistance(meters, units) {
  if (units === 'imperial') {
    const yards = meters * 1.09361;
    if (yards >= 1760) {
      return `${(meters / 1609.344).toFixed(1)} mi`;
    }
    return `${Math.round(yards)} yd`;
  }
  if (meters >= 1000) {
    return `${(meters / 1000).toFixed(1)} km`;
  }
  return `${Math.round(meters)} m`;
}

function formatSpeed(speedMps, units) {
  if (units === 'imperial') {
    return { value: Math.round(speedMps * 2.23694), unit: 'mph' };
  }
  return { value: Math.round(speedMps * 3.6), unit: 'km/h' };
}

function syncSettingsUI() {
  el.speechRate.value = state.settings.speechRate;
  el.speechRateVal.textContent = Number(state.settings.speechRate).toFixed(2);
  el.callStyle.value = state.settings.callStyle;
  el.unitsSelect.value = state.settings.units;
  el.leadTime.value = state.settings.leadSeconds;
  el.leadTimeVal.textContent = String(state.settings.leadSeconds);
  el.demoModeToggle.checked = state.settings.demoMode;
  el.demoSpeed.value = state.settings.demoSpeedKmh;
  el.demoSpeedVal.textContent = String(state.settings.demoSpeedKmh);
  el.driveDemoSpeed.value = state.settings.demoSpeedKmh;
  el.driveDemoSpeedVal.textContent = String(state.settings.demoSpeedKmh);
  el.demoBadge.classList.toggle('hidden', !state.settings.demoMode);
}

function populateVoices() {
  if (!isSpeechSupported()) return;
  const voices = getAvailableVoices();
  el.voiceSelect.innerHTML = '';

  const defaultOpt = document.createElement('option');
  defaultOpt.value = '';
  defaultOpt.textContent = voices.length ? 'System Default' : 'Default Voice';
  el.voiceSelect.appendChild(defaultOpt);

  for (const v of voices) {
    const opt = document.createElement('option');
    opt.value = v.voiceURI;
    opt.textContent = `${v.name} (${v.lang})`;
    if (v.voiceURI === state.settings.voiceURI) {
      opt.selected = true;
    }
    el.voiceSelect.appendChild(opt);
  }
}

function initDisclaimer() {
  let accepted = false;
  try {
    accepted = localStorage.getItem(STORAGE_DISCLAIMER_KEY) === 'true';
  } catch {
    accepted = false;
  }
  if (!accepted) {
    el.disclaimerModal.classList.remove('hidden');
  }
  el.disclaimerAccept.addEventListener('click', () => {
    try {
      localStorage.setItem(STORAGE_DISCLAIMER_KEY, 'true');
    } catch {
      // Ignore storage errors.
    }
    el.disclaimerModal.classList.add('hidden');
  });
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {
      // Non-fatal in dev environments.
    });
  }
}

function initMapsAndSearch() {
  if (typeof window.L === 'undefined') {
    const msg = 'Failed to load Leaflet map library. Check your network connection.';
    showError(msg);
    el.mapPlaceholder.textContent = msg;
    return;
  }

  el.mapPlaceholder.classList.add('hidden');

  state.planMap = L.map('plan-map', {
    center: [state.origin.lat, state.origin.lng],
    zoom: 13,
    zoomControl: true,
    attributionControl: true,
  });
  L.tileLayer(OSM_TILE_URL, {
    maxZoom: 19,
    attribution: OSM_ATTRIBUTION,
  }).addTo(state.planMap);

  state.driveMap = L.map('drive-map', {
    center: [state.origin.lat, state.origin.lng],
    zoom: 16,
    zoomControl: false,
    attributionControl: true,
  });
  L.tileLayer(OSM_TILE_URL, {
    maxZoom: 19,
    attribution: OSM_ATTRIBUTION,
  }).addTo(state.driveMap);

  if (navigator.geolocation) {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        state.origin = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        state.hasGpsOrigin = true;
        state.planMap.setView([state.origin.lat, state.origin.lng], 13);
        state.driveMap.setView([state.origin.lat, state.origin.lng], 16);
      },
      (err) => {
        if (err.code === 1 && !state.settings.demoMode) {
          showError('GPS access is blocked. Allow location access for live driving, or turn on Demo Mode in Settings.');
        }
      },
      { enableHighAccuracy: true, timeout: 6000 }
    );
  }
}

function formatPhotonSubtitle(props) {
  const street = [props.housenumber, props.street].filter(Boolean).join(' ');
  const locality = props.city || props.town || props.village || props.county;
  return [street, locality, props.state, props.country].filter(Boolean).join(', ');
}

function hideSearchResults() {
  el.searchResults.classList.add('hidden');
  el.searchResults.innerHTML = '';
}

function renderSearchResults(features) {
  el.searchResults.innerHTML = '';
  if (!features || features.length === 0) {
    hideSearchResults();
    return;
  }

  for (const feat of features) {
    const coords = feat.geometry?.coordinates;
    if (!coords || coords.length < 2) continue;
    const props = feat.properties || {};
    const name = props.name || props.street || props.city || 'Destination';
    const sub = formatPhotonSubtitle(props);

    const li = document.createElement('li');
    li.className = 'search-result-item';
    li.setAttribute('role', 'option');

    const titleEl = document.createElement('span');
    titleEl.className = 'search-result-name';
    titleEl.textContent = name;
    li.appendChild(titleEl);

    if (sub) {
      const subEl = document.createElement('span');
      subEl.className = 'search-result-sub';
      subEl.textContent = sub;
      li.appendChild(subEl);
    }

    li.addEventListener('click', () => {
      el.destInput.value = sub ? `${name}, ${sub}` : name;
      hideSearchResults();

      state.destination = {
        lat: coords[1],
        lng: coords[0],
        name,
      };

      if (!state.hasGpsOrigin && state.planMap) {
        const center = state.planMap.getCenter();
        state.origin = { lat: center.lat, lng: center.lng };
      }

      planRoute(state.origin, state.destination);
    });

    el.searchResults.appendChild(li);
  }

  el.searchResults.classList.toggle('hidden', el.searchResults.children.length === 0);
}

async function searchDestination(query) {
  if (state.searchAbort) {
    state.searchAbort.abort();
  }
  state.searchAbort = new AbortController();

  const center = state.planMap ? state.planMap.getCenter() : state.origin;
  const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(
    query
  )}&limit=6&lat=${center.lat}&lon=${center.lng}`;

  try {
    const resp = await fetch(url, { signal: state.searchAbort.signal });
    if (!resp.ok) throw new Error('Destination search failed.');
    const data = await resp.json();
    renderSearchResults(data.features || []);
  } catch (err) {
    if (err.name === 'AbortError') return;
    showError('Could not reach Photon destination search. Check network connection.');
  }
}

async function fetchRoutePoints(origin, destination) {
  const url = `https://router.project-osrm.org/route/v1/driving/${origin.lng},${origin.lat};${destination.lng},${destination.lat}?overview=full&geometries=polyline`;
  const resp = await fetch(url);
  if (!resp.ok) {
    throw new Error(`Routing failed (HTTP ${resp.status}).`);
  }
  const data = await resp.json();
  const geometry = data.routes?.[0]?.geometry;
  if (data.code !== 'Ok' || !geometry) {
    throw new Error(data.message || 'No drivable route found between these points.');
  }
  const rawPoints = decodePolyline(geometry);
  if (rawPoints.length < 2) {
    throw new Error('Route returned too few points.');
  }
  return { rawPoints, steps: [] };
}

async function planRoute(origin, destination) {
  hideError();
  el.startBtn.disabled = true;

  try {
    const { rawPoints, steps } = await fetchRoutePoints(origin, destination);
    const analysis = analyzeRoute(rawPoints, { steps });
    state.analysis = analysis;
    rebuildPaceNotes();
    renderRouteOnMaps(analysis);
    renderSummaryAndDebug();
    el.startBtn.disabled = false;
  } catch (err) {
    showError(err.message || 'Could not calculate route.');
  }
}

function rebuildPaceNotes() {
  if (!state.analysis) return;
  state.paceNotes = buildPaceNotes(state.analysis.corners, state.analysis.totalDistanceM, {
    style: state.settings.callStyle,
    units: state.settings.units,
  });
  if (state.caller) {
    state.caller.setSettings({
      leadSeconds: state.settings.leadSeconds,
      speechRate: state.settings.speechRate,
      voiceURI: state.settings.voiceURI,
      callStyle: state.settings.callStyle,
    });
  }
}

function clearRouteOverlays() {
  if (state.planPolyline) {
    state.planPolyline.remove();
    state.planPolyline = null;
  }
  if (state.drivePolyline) {
    state.drivePolyline.remove();
    state.drivePolyline = null;
  }
  for (const m of state.cornerMarkers) m.remove();
  state.cornerMarkers = [];
}

function renderRouteOnMaps(analysis) {
  clearRouteOverlays();
  if (!state.planMap || !state.driveMap) return;

  const latLngs = analysis.points.map((p) => [p.lat, p.lng]);

  state.planPolyline = L.polyline(latLngs, {
    color: '#ff6b00',
    opacity: 0.95,
    weight: 5,
  }).addTo(state.planMap);

  state.drivePolyline = L.polyline(latLngs, {
    color: '#ff6b00',
    opacity: 0.95,
    weight: 6,
  }).addTo(state.driveMap);

  state.planMap.fitBounds(state.planPolyline.getBounds(), { padding: [32, 32] });

  for (const corner of analysis.corners) {
    const fmt = formatCornerCall(corner, state.settings.callStyle);
    const marker = L.circleMarker([corner.apexPoint.lat, corner.apexPoint.lng], {
      radius: corner.severity === 'hairpin' ? 7 : 5,
      fillColor: corner.severity === 'hairpin' ? '#e53935' : '#ff9e44',
      fillOpacity: 0.95,
      color: '#0b0d10',
      weight: 1.5,
    })
      .bindTooltip(`${fmt.spokenText} (R=${corner.minRadius}m)`)
      .addTo(state.planMap);
    state.cornerMarkers.push(marker);
  }
}

function renderSummaryAndDebug() {
  if (!state.analysis) return;
  const { corners, totalDistanceM } = state.analysis;

  el.routeSummary.classList.remove('hidden');
  el.summaryDist.textContent = formatDistance(totalDistanceM, state.settings.units);
  el.summaryCorners.textContent = String(corners.length);
  el.summaryNotes.textContent = String(state.paceNotes.length);

  el.debugList.innerHTML = '';
  if (corners.length === 0) {
    const li = document.createElement('li');
    li.textContent = 'No corners detected (straight route). Distance calls only.';
    el.debugList.appendChild(li);
    return;
  }

  for (const corner of corners) {
    const fmt = formatCornerCall(corner, state.settings.callStyle);
    const li = document.createElement('li');
    const leftSpan = document.createElement('span');
    leftSpan.textContent = `${formatDistance(corner.entryDist, state.settings.units)} · ${fmt.spokenText}`;
    const rightSpan = document.createElement('span');
    rightSpan.style.color = '#98a2b3';
    rightSpan.textContent = `R=${corner.minRadius}m · ${corner.totalAngle}° · ${corner.length}m`;
    li.append(leftSpan, rightSpan);
    el.debugList.appendChild(li);
  }
}

async function requestWakeLock() {
  if (!('wakeLock' in navigator)) return;
  try {
    state.wakeLock = await navigator.wakeLock.request('screen');
  } catch {
    // Non-fatal if battery saver blocks wake lock.
  }
}

async function releaseWakeLock() {
  if (state.wakeLock) {
    try {
      await state.wakeLock.release();
    } catch {
      // Ignore.
    }
    state.wakeLock = null;
  }
}

function startDrive() {
  if (!state.analysis) return;
  hideError();

  if (!isSpeechSupported()) {
    showError('Speech synthesis is not supported in this browser. Pace notes will show on screen only.');
  }

  state.isDriving = true;
  el.planScreen.classList.remove('active');
  el.driveScreen.classList.add('active');
  el.reroutePill.classList.add('hidden');
  el.driveModePill.textContent = state.settings.demoMode ? 'DEMO MODE' : 'LIVE GPS';
  el.driveModePill.classList.toggle('pill-demo', state.settings.demoMode);
  el.demoControls.classList.toggle('hidden', !state.settings.demoMode);

  if (state.driveMap) {
    const startPt = state.analysis.points[0];
    requestAnimationFrame(() => {
      state.driveMap.invalidateSize();
      state.driveMap.setView([startPt.lat, startPt.lng], 16);
    });
    if (!state.carMarker) {
      state.carMarker = L.circleMarker([startPt.lat, startPt.lng], {
        radius: 9,
        fillColor: '#22c55e',
        fillOpacity: 1,
        color: '#ffffff',
        weight: 2.5,
      }).addTo(state.driveMap);
    } else {
      state.carMarker.addTo(state.driveMap);
      state.carMarker.setLatLng([startPt.lat, startPt.lng]);
    }
  }

  requestWakeLock();

  state.caller = new PaceCaller({
    points: state.analysis.points,
    paceNotes: state.paceNotes,
    leadSeconds: state.settings.leadSeconds,
    speechRate: state.settings.speechRate,
    voiceURI: state.settings.voiceURI,
    callStyle: state.settings.callStyle,
    isDemo: state.settings.demoMode,
    onUpdate: handleCallerUpdate,
    onSpeak: (text) => {
      el.spokenCaption.textContent = text;
    },
    onRerouteNeeded: handleReroute,
    onGpsError: (msg) => showError(msg),
    onFinish: () => {
      el.nextCallText.textContent = 'FINISH';
      el.nextCallText.className = 'next-call-text';
      el.cautionBadge.classList.add('hidden');
      el.callHero.classList.remove('caution-active');
    },
  });

  state.caller.start();

  if (state.settings.demoMode) {
    state.demoDriver = new DemoDriver(
      state.analysis.points,
      state.caller,
      state.settings.demoSpeedKmh
    );
    state.demoDriver.start();
  }
}

function stopDrive() {
  state.isDriving = false;
  if (state.demoDriver) {
    state.demoDriver.stop();
    state.demoDriver = null;
  }
  if (state.caller) {
    state.caller.stop();
    state.caller = null;
  }
  releaseWakeLock();

  el.driveScreen.classList.remove('active');
  el.planScreen.classList.add('active');
  if (state.planMap) {
    requestAnimationFrame(() => state.planMap.invalidateSize());
  }
}

function handleCallerUpdate(info) {
  el.nextCallText.textContent = info.displayShortText;
  el.nextCallText.className = 'next-call-text';
  if (info.nextDirection === 'right') {
    el.nextCallText.classList.add('dir-right');
  } else if (info.nextDirection === 'left') {
    el.nextCallText.classList.add('dir-left');
  }

  el.cautionBadge.classList.toggle('hidden', !info.isCaution);
  el.callHero.classList.toggle('caution-active', Boolean(info.isCaution));

  el.nextCallDist.textContent = formatDistance(info.distanceToNextM, state.settings.units);

  const spd = formatSpeed(info.speedMps, state.settings.units);
  el.currentSpeed.textContent = String(spd.value);
  el.speedUnit.textContent = spd.unit;

  const remM = Math.max(0, (state.analysis?.totalDistanceM || 0) - info.distAlongM);
  el.stageRemaining.textContent = formatDistance(remM, state.settings.units);

  if (state.carMarker && info.carPos) {
    state.carMarker.setLatLng([info.carPos.lat, info.carPos.lng]);
    state.driveMap?.panTo([info.carPos.lat, info.carPos.lng], { animate: false });
  }
}

async function handleReroute(currentPos) {
  if (!state.destination || !state.isDriving) return;
  el.reroutePill.classList.remove('hidden');
  try {
    const { rawPoints, steps } = await fetchRoutePoints(currentPos, state.destination);
    const analysis = analyzeRoute(rawPoints, { steps });
    state.analysis = analysis;
    rebuildPaceNotes();
    renderRouteOnMaps(analysis);
    renderSummaryAndDebug();
    if (state.caller) {
      state.caller.updateRoute(analysis.points, state.paceNotes, true);
    }
  } catch (err) {
    showError(err.message || 'Reroute failed.');
    if (state.caller) {
      state.caller.isRerouting = false;
      state.caller.offRouteSinceMs = null;
    }
  } finally {
    el.reroutePill.classList.add('hidden');
  }
}

function bindEvents() {
  el.errorClose.addEventListener('click', hideError);

  el.destInput.addEventListener('input', () => {
    clearTimeout(state.searchTimer);
    const query = el.destInput.value.trim();
    if (query.length < 2) {
      hideSearchResults();
      return;
    }
    state.searchTimer = setTimeout(() => searchDestination(query), 400);
  });

  el.destInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hideSearchResults();
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.search-box-wrap')) {
      hideSearchResults();
    }
  });

  el.toggleDebugBtn.addEventListener('click', () => {
    const isHidden = el.debugPanel.classList.toggle('hidden');
    el.toggleDebugBtn.textContent = isHidden ? 'Show detected corners' : 'Hide detected corners';
  });

  el.settingsBtn.addEventListener('click', () => {
    populateVoices();
    syncSettingsUI();
    el.settingsModal.classList.remove('hidden');
  });

  const closeSettings = () => el.settingsModal.classList.add('hidden');
  el.settingsClose.addEventListener('click', closeSettings);
  el.settingsDone.addEventListener('click', closeSettings);

  el.voiceSelect.addEventListener('change', () => {
    state.settings.voiceURI = el.voiceSelect.value;
    saveSettings();
    rebuildPaceNotes();
  });

  el.speechRate.addEventListener('input', () => {
    state.settings.speechRate = Number(el.speechRate.value);
    el.speechRateVal.textContent = state.settings.speechRate.toFixed(2);
    saveSettings();
    rebuildPaceNotes();
  });

  el.callStyle.addEventListener('change', () => {
    state.settings.callStyle = el.callStyle.value;
    saveSettings();
    rebuildPaceNotes();
    renderSummaryAndDebug();
  });

  el.unitsSelect.addEventListener('change', () => {
    state.settings.units = el.unitsSelect.value;
    saveSettings();
    rebuildPaceNotes();
    renderSummaryAndDebug();
  });

  el.leadTime.addEventListener('input', () => {
    state.settings.leadSeconds = Number(el.leadTime.value);
    el.leadTimeVal.textContent = String(state.settings.leadSeconds);
    saveSettings();
    rebuildPaceNotes();
  });

  el.demoModeToggle.addEventListener('change', () => {
    state.settings.demoMode = el.demoModeToggle.checked;
    el.demoBadge.classList.toggle('hidden', !state.settings.demoMode);
    saveSettings();
  });

  const updateDemoSpeed = (val) => {
    state.settings.demoSpeedKmh = Number(val);
    el.demoSpeed.value = val;
    el.demoSpeedVal.textContent = String(val);
    el.driveDemoSpeed.value = val;
    el.driveDemoSpeedVal.textContent = String(val);
    saveSettings();
    if (state.demoDriver) {
      state.demoDriver.setSpeedKmh(state.settings.demoSpeedKmh);
    }
  };

  el.demoSpeed.addEventListener('input', () => updateDemoSpeed(el.demoSpeed.value));
  el.driveDemoSpeed.addEventListener('input', () => updateDemoSpeed(el.driveDemoSpeed.value));

  el.startBtn.addEventListener('click', startDrive);
  el.stopBtn.addEventListener('click', stopDrive);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.isDriving) {
      requestWakeLock();
    }
  });

  if (isSpeechSupported()) {
    window.speechSynthesis.addEventListener('voiceschanged', populateVoices);
  }
}

function bootstrap() {
  syncSettingsUI();
  bindEvents();
  initDisclaimer();
  populateVoices();
  registerServiceWorker();
  initMapsAndSearch();
}

bootstrap();
