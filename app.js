import {
  analyzeRoute,
  buildPaceNotes,
  decodePolyline,
  formatCornerCall,
} from './corners.js';
import {
  PaceCaller,
  DemoDriver,
  DrivingLockController,
  isSpeechSupported,
  getAvailableVoices,
  playFallbackBeep,
  unlockSpeech,
} from './caller.js';
import {
  VOICE_PACKS,
  VOICE_STYLES,
  DEFAULT_VOICE_STYLE,
  getDefaultVoiceId,
  formatPhotonDestinationName,
  selectSpeechVoiceForName,
  VoiceEngine,
} from './voice.js';
import {
  MAP_STYLES,
  STYLE_BY_ID,
  AWS_TERRAIN_ATTRIBUTION,
  buildStyleById,
  resolveEffectiveStyleId,
  buildSegmentedRouteFeatures,
  buildHeadingUpRouteSvgPaths,
} from './styles/make-style.js';
import { createServiceFetcher } from './api-guard.js';

const APP_VERSION = 'v1.8.0 (build 20261218.2)';
const STORAGE_SETTINGS_KEY = 'rallycall_settings_v1';
const STORAGE_DISCLAIMER_KEY = 'rallycall_disclaimer_v1';
const STORAGE_TUTORIAL_KEY = 'rallycall_tutorial_v1';
const STORAGE_SAVED_ROUTES_KEY = 'rallycall_saved_routes_v1';
const STORAGE_DRIVE_LOGS_KEY = 'rallycall_drive_logs_v1';

const ALLOWED_VOICE_LANGS = new Set(['en-IN', 'hi-IN', 'mr-IN', 'en-US', 'en-GB']);
const photonFetcher = createServiceFetcher({
  serviceName: 'Photon search',
  minIntervalMs: 1000,
  cacheTtlMs: 10 * 60 * 1000,
  maxCacheEntries: 60,
});
const osrmFetcher = createServiceFetcher({
  serviceName: 'OSRM routing',
  minIntervalMs: 1000,
  cacheTtlMs: 10 * 60 * 1000,
  maxCacheEntries: 40,
});

function parseValidatedQueryFlags() {
  try {
    const rawSearch = String(window.location.search || '');
    if (rawSearch.length > 512) return { forceLockParam: false };
    const params = new URLSearchParams(rawSearch);
    return { forceLockParam: params.get('lock') === '1' };
  } catch {
    return { forceLockParam: false };
  }
}

const SVG_NS = 'http://www.w3.org/2000/svg';
function createSvgEl(tag, attrs = {}, children = []) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) {
      node.setAttribute(k, String(v));
    }
  }
  for (const child of children) {
    if (typeof child === 'string') {
      node.appendChild(document.createTextNode(child));
    } else if (child) {
      node.appendChild(child);
    }
  }
  return node;
}

const OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const OSM_ATTRIBUTION = '&copy; OpenStreetMap contributors';
const MIN_MOVING_SPEED_MPS = 5 / 3.6;

const DEMO_STAGE_WAYPOINTS = [
  { lat: 43.9776, lng: 7.3915, name: 'Col de Turini Start' },
  { lat: 43.9502, lng: 7.3918, name: 'Col de Turini (Demo Stage)' },
];

const DEFAULT_SETTINGS = {
  voiceId: getDefaultVoiceId(),
  voiceStyle: DEFAULT_VOICE_STYLE,
  voiceVolume: 1.0,
  voiceURI: '',
  voiceLang: 'en-IN',
  speechRate: 1.05,
  voiceEnabled: true,
  showCallText: true,
  callStyle: 'rally',
  units: 'metric',
  leadSeconds: 6,
  oledMode: false,
  mirrorMode: false,
  hudLayout: 'map',
  autoWindscreenMirror: true,
  hudBrightness: 100,
  mapStyle: 'gta',
  routeColorMode: 'difficulty',
  autoDayNight: false,
  mirrorHudBlack: true,
  buildings3d: true,
  cameraTilt: 55,
  demoMode: false,
  demoSpeedKmh: 60,
  cornerSpeeds: { 1: 35, 2: 50, 3: 70, 4: 90 },
};

const state = {
  settings: loadSettings(),
  savedRoutes: loadSavedRoutes(),
  activeTab: 'plan',
  expandedTimeId: null,
  passengerMode: false,
  forceLockParam: parseValidatedQueryFlags().forceLockParam,
  drivingLock: new DrivingLockController(),
  lockWatchId: null,
  lockLastPos: null,
  lockLastTs: null,
  planMap: null,
  driveMap: null,
  mapEngine: null,
  planEffectiveStyleId: 'gta',
  driveEffectiveStyleId: 'gta',
  perfDowngraded: false,
  fpsRafId: null,
  fpsLastTs: 0,
  fpsFrames: 0,
  fpsLowStreakSec: 0,
  planOutlinePolyline: null,
  planPolyline: null,
  driveOutlinePolyline: null,
  drivePolyline: null,
  cornerMarkers: [],
  waypointMarkers: [],
  waypoints: [],
  origin: { lat: 37.7749, lng: -122.4194 },
  hasGpsOrigin: false,
  gpsState: 'off',
  gpsGranted: false,
  gpsAccuracyM: null,
  gpsHeadingDeg: null,
  planWatchId: null,
  blueDotMarker: null,
  blueDotEl: null,
  leafletAccuracyCircle: null,
  routeLabel: '',
  analysis: null,
  paceNotes: [],
  caller: null,
  demoDriver: null,
  demoMultiplier: 1,
  wakeLock: null,
  isDriving: false,
  hasFinished: false,
  driveStartMs: 0,
  finishTimeMs: 0,
  elapsedTimerId: null,
  countdownTimers: [],
  gpsWaitWatchId: null,
  gpsWaitTimeoutId: null,
  waitingSw: null,
  currentDriveLog: null,
  currentHeadingDeg: 0,
  prevCarPos: null,
  lastDriveZoom: 16.5,
  lastZoomAtMs: 0,
  lastRouteColorDistM: -100,
  lastCallKey: null,
  runStats: {
    topSpeedMps: 0,
    minSpeedMps: Infinity,
    avgSpeedMps: 0,
    movingTimeMs: 0,
    lastSampleMs: null,
    lastDistM: 0,
    lastTraceDistM: -100,
    trace: [],
  },
  searchTimer: null,
  searchAbort: null,
  reverseAbort: null,
  destToastTimer: null,
  destAnnounceTimer: null,
  destAnnounceGen: 0,
  speechRec: null,
  voiceAutoTimerId: null,
  voiceAutoRafId: null,
  voiceMatches: [],
  voiceEngine: null,
  fallbackNoticeShown: false,
};

const el = {
  errorBanner: document.getElementById('error-banner'),
  errorText: document.getElementById('error-text'),
  errorClose: document.getElementById('error-close'),
  swUpdateBanner: document.getElementById('sw-update-banner'),
  destToast: document.getElementById('dest-toast'),
  bottomNav: document.getElementById('bottom-nav'),
  navButtons: Array.from(document.querySelectorAll('.nav-btn')),
  planScreen: document.getElementById('plan-screen'),
  timesScreen: document.getElementById('times-screen'),
  settingsScreen: document.getElementById('settings-screen'),
  driveScreen: document.getElementById('drive-screen'),
  destInput: document.getElementById('destination-input'),
  micSearchBtn: document.getElementById('mic-search-btn'),
  drivingLockChip: document.getElementById('driving-lock-chip'),
  weakGpsChip: document.getElementById('weak-gps-chip'),
  voiceTipChip: document.getElementById('voice-tip-chip'),
  searchResults: document.getElementById('search-results'),
  mapPlaceholder: document.getElementById('map-placeholder'),
  mapSpinner: document.getElementById('map-spinner'),
  mapPlaceholderText: document.getElementById('map-placeholder-text'),
  planZoomIn: document.getElementById('plan-zoom-in'),
  planZoomOut: document.getElementById('plan-zoom-out'),
  gpsOrbBtn: document.getElementById('gps-orb-btn'),
  wpCountPill: document.getElementById('waypoint-count-pill'),
  startHereBtn: document.getElementById('start-here-btn'),
  undoWpBtn: document.getElementById('undo-wp-btn'),
  calcRouteBtn: document.getElementById('calc-route-btn'),
  summaryDist: document.getElementById('summary-distance'),
  summaryCorners: document.getElementById('summary-corners'),
  debugWrap: document.getElementById('debug-wrap'),
  toggleDebugBtn: document.getElementById('toggle-debug-btn'),
  debugPanel: document.getElementById('debug-corners-panel'),
  debugList: document.getElementById('debug-corners-list'),
  tryDemoBtn: document.getElementById('try-demo-btn'),
  startBtn: document.getElementById('start-btn'),
  checkGpsChip: document.getElementById('check-gps-chip'),
  checkVoiceChip: document.getElementById('check-voice-chip'),
  checkWakelockChip: document.getElementById('check-wakelock-chip'),
  timesCountText: document.getElementById('times-count-text'),
  timesEmpty: document.getElementById('times-empty'),
  timesList: document.getElementById('times-list'),
  hudMirrorBtn: document.getElementById('hud-mirror-btn'),
  hudGpsChip: document.getElementById('hud-gps-chip'),
  demoSpeedBtns: document.getElementById('demo-speed-btns'),
  multButtons: Array.from(document.querySelectorAll('.mult-btn')),
  stopBtn: document.getElementById('stop-btn'),
  nextCallCard: document.getElementById('next-call-card'),
  nextCornerTile: document.getElementById('next-corner-tile'),
  nextCallDist: document.getElementById('next-call-distance'),
  nextTargetSpeed: document.getElementById('next-target-speed'),
  nextCallDir: document.getElementById('next-call-dir'),
  nextCallMods: document.getElementById('next-call-mods'),
  nextCallProgress: document.getElementById('next-call-progress'),
  nextCallDot: document.getElementById('next-call-dot'),
  afterCallCard: document.getElementById('after-call-card'),
  afterCornerChip: document.getElementById('after-corner-chip'),
  afterCallText: document.getElementById('after-call-text'),
  afterCallDist: document.getElementById('after-call-distance'),
  callRibbon: document.getElementById('call-ribbon'),
  routeRailFill: document.getElementById('route-rail-fill'),
  routeRailDot: document.getElementById('route-rail-dot'),
  driveMapRotator: document.getElementById('drive-map-rotator'),
  driveAttrib: document.getElementById('drive-attrib'),
  mapStyleStrip: document.getElementById('map-style-strip'),
  mapPerfNote: document.getElementById('map-perf-note'),
  difficultyLegend: document.getElementById('difficulty-legend'),
  routeColorButtons: Array.from(document.querySelectorAll('#route-color-seg .seg-btn')),
  autoDayNightToggle: document.getElementById('auto-daynight-toggle'),
  mirrorHudToggle: document.getElementById('mirror-hud-toggle'),
  buildings3dToggle: document.getElementById('buildings-3d-toggle'),
  cameraTiltSlider: document.getElementById('camera-tilt-slider'),
  cameraTiltVal: document.getElementById('camera-tilt-val'),
  currentSpeed: document.getElementById('current-speed'),
  speedUnit: document.getElementById('speed-unit'),
  elapsedTime: document.getElementById('elapsed-time'),
  distanceDriven: document.getElementById('distance-driven'),
  distanceUnit: document.getElementById('distance-unit'),
  countdownOverlay: document.getElementById('countdown-overlay'),
  countdownNum: document.getElementById('countdown-num'),
  countdownSub: document.getElementById('countdown-sub'),
  countdownCancel: document.getElementById('countdown-cancel'),
  finishModal: document.getElementById('finish-modal'),
  finishTimeDisplay: document.getElementById('finish-time-display'),
  finishTopSpeed: document.getElementById('finish-top-speed'),
  finishMinSpeed: document.getElementById('finish-min-speed'),
  finishAvgSpeed: document.getElementById('finish-avg-speed'),
  finishDistance: document.getElementById('finish-distance'),
  finishRouteName: document.getElementById('finish-route-name'),
  finishCancelBtn: document.getElementById('finish-cancel-btn'),
  finishSaveBtn: document.getElementById('finish-save-btn'),
  oledModeToggle: document.getElementById('oled-mode-toggle'),
  hudLayoutButtons: Array.from(document.querySelectorAll('#hud-layout-seg .seg-btn')),
  autoWindscreenMirrorToggle: document.getElementById('auto-windscreen-mirror-toggle'),
  hudBrightnessSlider: document.getElementById('hud-brightness-slider'),
  hudBrightnessVal: document.getElementById('hud-brightness-val'),
  windscreenHud: document.getElementById('windscreen-hud'),
  wsMainTile: document.getElementById('ws-main-tile'),
  wsMainDist: document.getElementById('ws-main-dist'),
  wsNextGroup: document.getElementById('ws-next-group'),
  wsNextTile: document.getElementById('ws-next-tile'),
  wsNextDist: document.getElementById('ws-next-dist'),
  wsRouteSvg: document.getElementById('ws-route-svg'),
  wsTimer: document.getElementById('ws-timer'),
  wsSpeed: document.getElementById('ws-speed'),
  wsStopBtn: document.getElementById('ws-stop-btn'),
  mirrorModeToggle: document.getElementById('mirror-mode-toggle'),
  unitsButtons: Array.from(document.querySelectorAll('#units-seg .seg-btn')),
  voiceCalloutsToggle: document.getElementById('voice-callouts-toggle'),
  showCallTextToggle: document.getElementById('show-call-text-toggle'),
  timingButtons: Array.from(document.querySelectorAll('#timing-seg .seg-btn')),
  voiceStyleButtons: Array.from(document.querySelectorAll('#voice-style-seg .seg-btn')),
  voicePickerGrid: document.getElementById('voice-picker-grid'),
  voiceVolumeSlider: document.getElementById('voice-volume-slider'),
  voiceVolumeVal: document.getElementById('voice-volume-val'),
  voiceLangSelect: document.getElementById('voice-lang-select'),
  passengerModeToggle: document.getElementById('passenger-mode-toggle'),
  testVoiceBtn: document.getElementById('test-voice-btn'),
  exportLogBtn: document.getElementById('export-log-btn'),
  deleteLogsBtn: document.getElementById('delete-logs-btn'),
  exportLogModal: document.getElementById('export-log-modal'),
  exportLogCancelBtn: document.getElementById('export-log-cancel-btn'),
  exportLogConfirmBtn: document.getElementById('export-log-confirm-btn'),
  appVersionLabel: document.getElementById('app-version-label'),
  cornerSliders: [1, 2, 3, 4].map((sev) => ({
    sev,
    input: document.getElementById(`corner-speed-${sev}`),
    valEl: document.getElementById(`corner-speed-val-${sev}`),
  })),
  voiceOverlay: document.getElementById('voice-overlay'),
  voiceListeningStage: document.getElementById('voice-listening-stage'),
  voiceStatusLabel: document.getElementById('voice-status-label'),
  voiceTranscript: document.getElementById('voice-transcript'),
  voiceCancelBtn: document.getElementById('voice-cancel-btn'),
  voiceConfirmStage: document.getElementById('voice-confirm-stage'),
  voiceMatchTitle: document.getElementById('voice-match-title'),
  voiceMatchSub: document.getElementById('voice-match-sub'),
  voiceAutoFill: document.getElementById('voice-auto-fill'),
  voiceOtherBtn: document.getElementById('voice-other-btn'),
  voiceConfirmCancelBtn: document.getElementById('voice-confirm-cancel-btn'),
  voiceAltsStage: document.getElementById('voice-alts-stage'),
  voiceAltsList: document.getElementById('voice-alts-list'),
  voiceAltsCloseBtn: document.getElementById('voice-alts-close-btn'),
  lockModal: document.getElementById('lock-modal'),
  lockOkBtn: document.getElementById('lock-ok-btn'),
  lockVoiceBtn: document.getElementById('lock-voice-btn'),
  passengerModal: document.getElementById('passenger-modal'),
  passengerCancelBtn: document.getElementById('passenger-cancel-btn'),
  passengerConfirmBtn: document.getElementById('passenger-confirm-btn'),
  disclaimerModal: document.getElementById('disclaimer-modal'),
  disclaimerAccept: document.getElementById('disclaimer-accept'),
  showTutorialBtn: document.getElementById('show-tutorial-btn'),
  creditsBtn: document.getElementById('credits-btn'),
  safetyNoticeBtn: document.getElementById('safety-notice-btn'),
  creditsModal: document.getElementById('credits-modal'),
  creditsCloseBtn: document.getElementById('credits-close-btn'),
  tutorialModal: document.getElementById('tutorial-modal'),
  tutStepLabel: document.getElementById('tut-step-label'),
  tutProgressFill: document.getElementById('tut-progress-fill'),
  tutSvgWrap: document.getElementById('tut-svg-wrap'),
  tutTitle: document.getElementById('tut-title'),
  tutBody: document.getElementById('tut-body'),
  tutSkipBtn: document.getElementById('tut-skip-btn'),
  tutBackBtn: document.getElementById('tut-back-btn'),
  tutNextBtn: document.getElementById('tut-next-btn'),
};

function clampNum(value, min, max, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}

function loadSettings() {
  const defaultVoiceId = getDefaultVoiceId();
  const baseCornerSpeeds = { ...DEFAULT_SETTINGS.cornerSpeeds };
  try {
    const raw = localStorage.getItem(STORAGE_SETTINGS_KEY);
    if (!raw) {
      return { ...DEFAULT_SETTINGS, voiceId: defaultVoiceId, cornerSpeeds: baseCornerSpeeds };
    }
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ...DEFAULT_SETTINGS, voiceId: defaultVoiceId, cornerSpeeds: baseCornerSpeeds };
    }

    const voiceId = VOICE_PACKS.some((v) => v.id === parsed.voiceId) ? parsed.voiceId : defaultVoiceId;
    const voiceStyle = VOICE_STYLES.includes(parsed.voiceStyle) ? parsed.voiceStyle : DEFAULT_VOICE_STYLE;
    const voiceVolume = clampNum(parsed.voiceVolume, 0, 1, DEFAULT_SETTINGS.voiceVolume);
    const speechRate = clampNum(parsed.speechRate, 0.5, 2.0, DEFAULT_SETTINGS.speechRate);
    const voiceLang = ALLOWED_VOICE_LANGS.has(parsed.voiceLang) ? parsed.voiceLang : DEFAULT_SETTINGS.voiceLang;
    const callStyle = parsed.callStyle === 'simple' ? 'simple' : 'rally';
    const units = parsed.units === 'imperial' ? 'imperial' : 'metric';
    const leadSeconds = clampNum(parsed.leadSeconds, 2, 12, DEFAULT_SETTINGS.leadSeconds);
    const mapStyle = STYLE_BY_ID[parsed.mapStyle] ? parsed.mapStyle : DEFAULT_SETTINGS.mapStyle;
    const routeColorMode = parsed.routeColorMode === 'orange' ? 'orange' : 'difficulty';
    const hudLayout = parsed.hudLayout === 'windscreen' ? 'windscreen' : 'map';
    const hudBrightness = clampNum(parsed.hudBrightness, 30, 100, 100);
    const cameraTilt = clampNum(parsed.cameraTilt, 30, 65, DEFAULT_SETTINGS.cameraTilt);
    const demoSpeedKmh = clampNum(parsed.demoSpeedKmh, 15, 160, DEFAULT_SETTINGS.demoSpeedKmh);
    const rawSpeeds = parsed.cornerSpeeds && typeof parsed.cornerSpeeds === 'object' ? parsed.cornerSpeeds : {};

    return {
      voiceId,
      voiceStyle,
      voiceVolume,
      voiceURI: typeof parsed.voiceURI === 'string' ? parsed.voiceURI.slice(0, 120) : '',
      voiceLang,
      speechRate,
      voiceEnabled: parsed.voiceEnabled !== false,
      showCallText: parsed.showCallText !== false,
      callStyle,
      units,
      leadSeconds,
      oledMode: Boolean(parsed.oledMode),
      mirrorMode: Boolean(parsed.mirrorMode),
      hudLayout,
      autoWindscreenMirror: parsed.autoWindscreenMirror !== false,
      hudBrightness,
      mapStyle,
      routeColorMode,
      autoDayNight: Boolean(parsed.autoDayNight),
      mirrorHudBlack: parsed.mirrorHudBlack !== false,
      buildings3d: parsed.buildings3d !== false,
      cameraTilt,
      demoMode: Boolean(parsed.demoMode),
      demoSpeedKmh,
      cornerSpeeds: {
        1: clampNum(rawSpeeds[1], 15, 70, baseCornerSpeeds[1]),
        2: clampNum(rawSpeeds[2], 25, 90, baseCornerSpeeds[2]),
        3: clampNum(rawSpeeds[3], 35, 115, baseCornerSpeeds[3]),
        4: clampNum(rawSpeeds[4], 45, 140, baseCornerSpeeds[4]),
      },
    };
  } catch {
    return { ...DEFAULT_SETTINGS, voiceId: defaultVoiceId, cornerSpeeds: baseCornerSpeeds };
  }
}

function saveSettings() {
  try {
    localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(state.settings));
  } catch {
    // Ignore storage quota issues.
  }
}

function sanitizeSavedRouteEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.id !== 'string' || typeof raw.name !== 'string') return null;
  if (!Array.isArray(raw.waypoints) || raw.waypoints.length < 2) return null;
  const waypoints = raw.waypoints
    .filter((w) => w && Number.isFinite(Number(w.lat)) && Number.isFinite(Number(w.lng)))
    .map((w) => ({
      lat: Number(w.lat),
      lng: Number(w.lng),
      name: typeof w.name === 'string' ? w.name.slice(0, 80) : '',
    }));
  if (waypoints.length < 2) return null;
  const timeMs = clampNum(raw.timeMs, 0, 86400000, 0);
  const trace = Array.isArray(raw.trace)
    ? raw.trace
        .filter((t) => Array.isArray(t) && t.length >= 2 && Number.isFinite(t[0]) && Number.isFinite(t[1]))
        .slice(0, 80)
        .map((t) => [Number(t[0]), Number(t[1]), Number.isFinite(Number(t[2])) ? Number(t[2]) : 0])
    : [];
  return {
    id: raw.id.slice(0, 64),
    name: raw.name.slice(0, 60) || 'Untitled Stage',
    routeKey: typeof raw.routeKey === 'string' ? raw.routeKey.slice(0, 140) : '',
    isDemo: Boolean(raw.isDemo),
    timeMs,
    timeFormatted: typeof raw.timeFormatted === 'string' ? raw.timeFormatted.slice(0, 16) : formatTimeCentis(timeMs),
    distanceM: clampNum(raw.distanceM, 0, 10000000, 0),
    cornersCount: clampNum(raw.cornersCount, 0, 10000, 0),
    topSpeedMps: clampNum(raw.topSpeedMps, 0, 200, 0),
    minSpeedMps: clampNum(raw.minSpeedMps, 0, 200, 0),
    avgSpeedMps: clampNum(raw.avgSpeedMps, 0, 200, 0),
    trace,
    waypoints,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt.slice(0, 40) : '',
  };
}

function loadSavedRoutes() {
  try {
    const raw = localStorage.getItem(STORAGE_SAVED_ROUTES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.map(sanitizeSavedRouteEntry).filter(Boolean).slice(0, 100);
  } catch {
    return [];
  }
}

function persistSavedRoutes() {
  try {
    localStorage.setItem(STORAGE_SAVED_ROUTES_KEY, JSON.stringify(state.savedRoutes));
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

function isStageActive() {
  return Boolean(
    state.isDriving ||
      (el.countdownOverlay && !el.countdownOverlay.classList.contains('hidden'))
  );
}

function cancelDestinationAnnounce() {
  if (state.reverseAbort) {
    state.reverseAbort.abort();
    state.reverseAbort = null;
  }
  if (state.destAnnounceTimer) {
    clearTimeout(state.destAnnounceTimer);
    state.destAnnounceTimer = null;
  }
  state.destAnnounceGen++;
}

function showNoticeToast(message, durationMs = 3600) {
  if (!el.destToast) return;
  el.destToast.textContent = message;
  el.destToast.classList.remove('hidden');
  if (state.destToastTimer) {
    clearTimeout(state.destToastTimer);
  }
  state.destToastTimer = setTimeout(() => {
    el.destToast?.classList.add('hidden');
    state.destToastTimer = null;
  }, durationMs);
}

function showDestinationToast(name) {
  showNoticeToast(`Destination: ${name}`, 3600);
}

function speakDestinationName(name) {
  if (isStageActive() || state.settings.voiceEnabled === false) return;
  if (!isSpeechSupported() || typeof SpeechSynthesisUtterance === 'undefined') return;
  try {
    window.speechSynthesis.cancel();
    const utt = new SpeechSynthesisUtterance(name);
    utt.rate = 0.95;
    utt.volume = state.settings.voiceVolume ?? 1.0;
    const match = selectSpeechVoiceForName(getAvailableVoices(), state.settings.voiceId);
    if (match) utt.voice = match;
    window.speechSynthesis.speak(utt);
  } catch {
    // Keep toast if speechSynthesis fails.
  }
}

async function announceDestination(rawName) {
  const name = String(rawName || '').trim() || 'Destination';
  if (isStageActive()) return;

  if (state.destAnnounceTimer) {
    clearTimeout(state.destAnnounceTimer);
    state.destAnnounceTimer = null;
  }
  const gen = ++state.destAnnounceGen;

  showDestinationToast(name);
  if (state.settings.voiceEnabled === false) return;

  state.voiceEngine?.unlock();
  try {
    await state.voiceEngine?.speakCall({
      id: 'destination-set',
      type: 'destination_set',
      spokenText: 'Destination set',
    });
  } catch {
    // Continue cleanly if destination clip fails.
  }

  if (state.destAnnounceGen !== gen || isStageActive()) return;
  state.destAnnounceTimer = setTimeout(() => {
    state.destAnnounceTimer = null;
    if (state.destAnnounceGen !== gen || isStageActive()) return;
    speakDestinationName(name);
  }, 250);
}

function formatDistanceParts(meters, units) {
  if (units === 'imperial') {
    const yards = meters * 1.09361;
    if (yards >= 1760) {
      return { value: (meters / 1609.344).toFixed(1), unit: 'mi' };
    }
    return { value: String(Math.round(yards)), unit: 'yd' };
  }
  if (meters >= 1000) {
    return { value: (meters / 1000).toFixed(1), unit: 'km' };
  }
  return { value: String(Math.round(meters)), unit: 'm' };
}

function formatDistance(meters, units) {
  const parts = formatDistanceParts(meters, units);
  return `${parts.value} ${parts.unit}`;
}

function formatCallMeters(meters, units) {
  if (units === 'imperial') {
    return `${Math.round(meters * 1.09361)} yd`;
  }
  return `${Math.round(meters)} m`;
}

function formatSpeed(speedMps, units) {
  if (units === 'imperial') {
    return { value: Math.round(speedMps * 2.23694), unit: 'mph' };
  }
  return { value: Math.round(speedMps * 3.6), unit: 'km/h' };
}

function formatKmhInUnits(kmh, units) {
  if (units === 'imperial') {
    return `${Math.round(kmh * 0.621371)} mph`;
  }
  return `${Math.round(kmh)} km/h`;
}

function formatSpeedText(speedMps, units) {
  const spd = formatSpeed(speedMps || 0, units);
  return `${spd.value} ${spd.unit}`;
}

function formatElapsed(ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = String(Math.floor(totalSec / 60)).padStart(2, '0');
  const secs = String(totalSec % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

function formatTimeCentis(ms) {
  const clamped = Math.max(0, Math.round(ms / 10));
  const cs = String(clamped % 100).padStart(2, '0');
  const totalSec = Math.floor(clamped / 100);
  const secs = String(totalSec % 60).padStart(2, '0');
  const mins = String(Math.floor(totalSec / 60)).padStart(2, '0');
  return `${mins}:${secs}.${cs}`;
}

function formatDeltaTenths(deltaMs) {
  const tenthsTotal = Math.max(0, Math.round(deltaMs / 100));
  const tenths = tenthsTotal % 10;
  const totalSec = Math.floor(tenthsTotal / 10);
  const secs = String(totalSec % 60).padStart(2, '0');
  const mins = Math.floor(totalSec / 60);
  return `+${mins}:${secs}.${tenths}`;
}

function computeRouteKey(waypoints, fallbackName = '') {
  if (Array.isArray(waypoints) && waypoints.length >= 2) {
    return waypoints.map((w) => `${Number(w.lat).toFixed(4)},${Number(w.lng).toFixed(4)}`).join('|');
  }
  return (fallbackName || '').trim().toLowerCase();
}

function bearingDeg(a, b) {
  const toRad = Math.PI / 180;
  const lat1 = a.lat * toRad;
  const lat2 = b.lat * toRad;
  const dLng = (b.lng - a.lng) * toRad;
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function smoothAngleDeg(current, target, alpha = 0.35) {
  const diff = ((target - current + 540) % 360) - 180;
  return (current + diff * alpha + 360) % 360;
}

function switchTab(tab) {
  state.activeTab = tab;
  el.planScreen.classList.toggle('active', tab === 'plan');
  el.timesScreen.classList.toggle('active', tab === 'times');
  el.settingsScreen.classList.toggle('active', tab === 'settings');
  for (const btn of el.navButtons) {
    btn.classList.toggle('active', btn.dataset.tab === tab);
  }
  if (tab === 'plan' && state.planMap) {
    requestAnimationFrame(() => resizeMap(state.planMap));
    if (state.gpsGranted && !state.isDriving && !document.hidden) {
      startPlanGpsWatch();
    }
  } else {
    stopPlanGpsWatch();
    if (tab === 'times') {
      renderTimesList();
    }
  }
}

function applyOledMode() {
  document.body.classList.toggle('oled-mode', Boolean(state.settings.oledMode));
}

function isWindscreenHudActive() {
  return (
    state.settings.hudLayout === 'windscreen' ||
    (Boolean(state.settings.mirrorMode) && state.settings.autoWindscreenMirror !== false)
  );
}

function applyHudLayoutAndBrightness() {
  const wsActive = isWindscreenHudActive();
  el.windscreenHud?.classList.toggle('hidden', !wsActive);
  document.querySelector('.drive-map-viewport')?.classList.toggle('hidden', wsActive);
  document.querySelector('.hud-overlay')?.classList.toggle('hidden', wsActive);
  const brightPct = Math.max(30, Math.min(100, Number(state.settings.hudBrightness ?? 100)));
  if (el.driveScreen) {
    el.driveScreen.style.filter = brightPct < 100 ? `brightness(${(brightPct / 100).toFixed(2)})` : '';
  }
}

function applyMirrorMode() {
  const mirrored = Boolean(state.settings.mirrorMode);
  el.driveScreen.classList.toggle('mirrored', mirrored);
  el.countdownOverlay.classList.toggle('mirrored', mirrored);
  el.hudMirrorBtn.classList.toggle('active', mirrored);
  el.hudMirrorBtn.setAttribute('aria-pressed', String(mirrored));
  el.mirrorModeToggle.checked = mirrored;
  applyHudLayoutAndBrightness();
  if (state.planMap && state.driveMap) {
    refreshActiveMapStyles();
  }
}

function updateSliderFill(inputEl) {
  const min = Number(inputEl.min) || 0;
  const max = Number(inputEl.max) || 100;
  const val = Number(inputEl.value) || 0;
  const pct = ((val - min) / Math.max(1, max - min)) * 100;
  inputEl.style.setProperty('--pct', `${pct}%`);
}

function syncSettingsUI() {
  el.oledModeToggle.checked = Boolean(state.settings.oledMode);
  el.mirrorModeToggle.checked = Boolean(state.settings.mirrorMode);
  const activeLayout = state.settings.hudLayout === 'windscreen' ? 'windscreen' : 'map';
  for (const btn of el.hudLayoutButtons || []) {
    btn.classList.toggle('active', btn.dataset.hudLayout === activeLayout);
  }
  if (el.autoWindscreenMirrorToggle) {
    el.autoWindscreenMirrorToggle.checked = state.settings.autoWindscreenMirror !== false;
  }
  const brightPct = Math.max(30, Math.min(100, Number(state.settings.hudBrightness ?? 100)));
  if (el.hudBrightnessSlider) {
    el.hudBrightnessSlider.value = String(brightPct);
    updateSliderFill(el.hudBrightnessSlider);
  }
  if (el.hudBrightnessVal) {
    el.hudBrightnessVal.textContent = `${brightPct}%`;
  }
  el.voiceCalloutsToggle.checked = state.settings.voiceEnabled !== false;
  if (el.showCallTextToggle) {
    el.showCallTextToggle.checked = state.settings.showCallText !== false;
  }
  const activeRouteColor = state.settings.routeColorMode === 'orange' ? 'orange' : 'difficulty';
  for (const btn of el.routeColorButtons || []) {
    btn.classList.toggle('active', btn.dataset.routeColor === activeRouteColor);
  }
  el.difficultyLegend?.classList.toggle('hidden', activeRouteColor !== 'difficulty');
  if (el.autoDayNightToggle) {
    el.autoDayNightToggle.checked = Boolean(state.settings.autoDayNight);
  }
  if (el.mirrorHudToggle) {
    el.mirrorHudToggle.checked = state.settings.mirrorHudBlack !== false;
  }
  if (el.buildings3dToggle) {
    el.buildings3dToggle.checked = state.settings.buildings3d !== false;
  }
  const tilt = Math.max(30, Math.min(65, Number(state.settings.cameraTilt ?? 55)));
  if (el.cameraTiltSlider) {
    el.cameraTiltSlider.value = String(tilt);
    updateSliderFill(el.cameraTiltSlider);
  }
  if (el.cameraTiltVal) {
    el.cameraTiltVal.textContent = `${tilt}°`;
  }
  const activeMapStyle = state.settings.mapStyle || 'gta';
  if (el.mapStyleStrip) {
    for (const card of el.mapStyleStrip.querySelectorAll('.map-style-card')) {
      const selected = card.dataset.styleId === activeMapStyle;
      card.classList.toggle('active', selected);
      card.setAttribute('aria-checked', String(selected));
    }
  }
  if (el.passengerModeToggle) {
    el.passengerModeToggle.checked = Boolean(state.passengerMode);
  }
  if (el.voiceLangSelect) {
    el.voiceLangSelect.value = state.settings.voiceLang || 'en-IN';
  }

  for (const btn of el.unitsButtons) {
    btn.classList.toggle('active', btn.dataset.units === state.settings.units);
  }
  for (const btn of el.timingButtons) {
    btn.classList.toggle('active', Number(btn.dataset.lead) === Number(state.settings.leadSeconds));
  }
  const activeStyle = state.settings.voiceStyle || DEFAULT_VOICE_STYLE;
  for (const btn of el.voiceStyleButtons) {
    btn.classList.toggle('active', btn.dataset.style === activeStyle);
  }

  const activeVoiceId = state.settings.voiceId || getDefaultVoiceId();
  if (el.voicePickerGrid) {
    for (const card of el.voicePickerGrid.querySelectorAll('.voice-card')) {
      const selected = card.dataset.voiceId === activeVoiceId;
      card.classList.toggle('active', selected);
      const selBtn = card.querySelector('.voice-card-select');
      selBtn?.setAttribute('aria-checked', String(selected));
    }
  }

  const volPct = Math.round((state.settings.voiceVolume ?? 1.0) * 100);
  if (el.voiceVolumeSlider) {
    el.voiceVolumeSlider.value = String(volPct);
    updateSliderFill(el.voiceVolumeSlider);
  }
  if (el.voiceVolumeVal) {
    el.voiceVolumeVal.textContent = `${volPct}%`;
  }

  state.voiceEngine?.setSettings({
    voiceId: activeVoiceId,
    style: activeStyle,
    volume: state.settings.voiceVolume ?? 1.0,
    enabled: state.settings.voiceEnabled !== false,
    speechRate: state.settings.speechRate,
  });

  for (const item of el.cornerSliders) {
    const kmh = state.settings.cornerSpeeds[item.sev] ?? DEFAULT_SETTINGS.cornerSpeeds[item.sev];
    item.input.value = String(kmh);
    item.valEl.textContent = formatKmhInUnits(kmh, state.settings.units);
    updateSliderFill(item.input);
  }

  if (el.appVersionLabel) {
    el.appVersionLabel.textContent = APP_VERSION;
  }

  applyOledMode();
  applyMirrorMode();
  refreshPreDriveChips();
  applyDrivingLockUI();
}

function isDrivingLocked() {
  return state.drivingLock.isLocked({
    demoMode: state.settings.demoMode,
    passengerMode: state.passengerMode,
    forceLock: state.forceLockParam,
  });
}

function applyDrivingLockUI() {
  const locked = isDrivingLocked();
  el.drivingLockChip?.classList.toggle('hidden', !locked);

  if (el.destInput) {
    el.destInput.readOnly = locked;
  }

  const count = state.waypoints.length;
  el.undoWpBtn.disabled = locked || count === 0;
  el.calcRouteBtn.disabled = locked || count < 2;

  if (el.startHereBtn) {
    el.startHereBtn.disabled = false;
  }

  const settingsControls = el.settingsScreen?.querySelectorAll('input, select, button');
  if (settingsControls) {
    for (const ctrl of settingsControls) {
      ctrl.disabled = locked;
    }
  }
}

function stopBackgroundLockMonitor() {
  if (state.lockWatchId !== null && navigator.geolocation) {
    navigator.geolocation.clearWatch(state.lockWatchId);
    state.lockWatchId = null;
  }
}

function renderVoicePicker() {
  if (!el.voicePickerGrid) return;
  el.voicePickerGrid.replaceChildren();
  const activeVoiceId = state.settings.voiceId || getDefaultVoiceId();

  for (const pack of VOICE_PACKS) {
    const card = document.createElement('div');
    card.className = `voice-card${pack.id === activeVoiceId ? ' active' : ''}`;
    card.dataset.voiceId = pack.id;

    const selectBtn = document.createElement('button');
    selectBtn.type = 'button';
    selectBtn.className = 'voice-card-select';
    selectBtn.setAttribute('role', 'radio');
    selectBtn.setAttribute('aria-checked', String(pack.id === activeVoiceId));

    const topRow = document.createElement('div');
    topRow.className = 'voice-card-top';
    const nameSpan = document.createElement('span');
    nameSpan.className = 'voice-card-name';
    nameSpan.textContent = pack.name;
    const accentTag = document.createElement('span');
    accentTag.className = 'voice-accent-tag';
    accentTag.textContent = pack.accent;
    topRow.append(nameSpan, accentTag);

    const metaSpan = document.createElement('span');
    metaSpan.className = 'voice-card-meta';
    metaSpan.textContent = `${pack.accent} ${pack.gender}`;
    selectBtn.append(topRow, metaSpan);
    selectBtn.addEventListener('click', () => {
      state.settings.voiceId = pack.id;
      saveSettings();
      syncSettingsUI();
      rebuildPaceNotes();
    });

    const previewBtn = document.createElement('button');
    previewBtn.type = 'button';
    previewBtn.className = 'voice-preview-btn';
    previewBtn.textContent = 'Preview';
    previewBtn.addEventListener('click', async () => {
      if (!state.voiceEngine) return;
      unlockSpeech();
      previewBtn.disabled = true;
      previewBtn.textContent = 'Playing...';
      try {
        await state.voiceEngine.speakImmediatePreview(
          pack.id,
          state.settings.voiceStyle || DEFAULT_VOICE_STYLE
        );
      } finally {
        previewBtn.disabled = false;
        previewBtn.textContent = 'Preview';
      }
    });

    card.appendChild(selectBtn);
    card.appendChild(previewBtn);
    el.voicePickerGrid.appendChild(card);
  }
}

function speakWebSpeechFallback(text) {
  if (!isSpeechSupported() || getAvailableVoices().length === 0) {
    playFallbackBeep(2);
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    window.speechSynthesis.cancel();
    const utt = new SpeechSynthesisUtterance(text);
    utt.rate = state.settings.speechRate;
    if (state.settings.voiceURI) {
      const match = getAvailableVoices().find((v) => v.voiceURI === state.settings.voiceURI);
      if (match) utt.voice = match;
    }
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(finish, 7000);
    utt.onend = finish;
    utt.onerror = finish;
    window.speechSynthesis.speak(utt);
  });
}

const TUTORIAL_STEPS = [
  {
    title: 'Plan your stage',
    body: 'Plan your stage: search, use the mic, or tap the map to add points, then Calculate.',
    buildSvg: () =>
      createSvgEl('svg', { viewBox: '0 0 180 100', width: 160, height: 90, fill: 'none' }, [
        createSvgEl('rect', { x: 18, y: 10, width: 144, height: 80, rx: 12, fill: '#131a29', stroke: '#2d3648', 'stroke-width': 1.5 }),
        createSvgEl('path', { d: 'M40 68 Q75 40 96 52 T138 28', stroke: '#ff5a00', 'stroke-width': 4, 'stroke-linecap': 'round' }),
        createSvgEl('circle', { cx: 40, cy: 68, r: 7, fill: '#e85d04', stroke: '#fff', 'stroke-width': 2 }),
        createSvgEl('circle', { cx: 138, cy: 28, r: 7, fill: '#e85d04', stroke: '#fff', 'stroke-width': 2 }),
        createSvgEl('circle', { cx: 34, cy: 25, r: 8, fill: '#1f2937' }),
        createSvgEl('path', { d: 'M34 21v5m0 3v1', stroke: '#e85d04', 'stroke-width': 2, 'stroke-linecap': 'round' }),
      ]),
  },
  {
    title: 'Keep screen awake',
    body: 'Start the stage and keep the screen on and RallyCall open.',
    buildSvg: () =>
      createSvgEl('svg', { viewBox: '0 0 180 100', width: 160, height: 90, fill: 'none' }, [
        createSvgEl('rect', { x: 64, y: 10, width: 52, height: 80, rx: 10, fill: '#131a29', stroke: '#e85d04', 'stroke-width': 2 }),
        createSvgEl('circle', { cx: 90, cy: 50, r: 14, fill: '#e85d04' }),
        createSvgEl('polygon', { points: '86,43 99,50 86,57', fill: '#fff' }),
        createSvgEl('path', { d: 'M44 34 L50 38 M40 50 L48 50 M136 34 L130 38 M140 50 L132 50', stroke: '#ffd60a', 'stroke-width': 2.5, 'stroke-linecap': 'round' }),
      ]),
  },
  {
    title: 'Pace note scale',
    body: 'Listen for calls: Right 3, 80, Left 5. 1 is tight, 6 is flat.',
    buildSvg: () =>
      createSvgEl('svg', { viewBox: '0 0 180 100', width: 160, height: 90, fill: 'none' }, [
        createSvgEl('rect', { x: 20, y: 20, width: 22, height: 22, rx: 6, fill: '#ff3b30' }),
        createSvgEl('text', { x: 31, y: 35, 'text-anchor': 'middle', fill: '#fff', 'font-size': 12, 'font-weight': 800 }, ['1']),
        createSvgEl('rect', { x: 52, y: 20, width: 22, height: 22, rx: 6, fill: '#ffd60a' }),
        createSvgEl('text', { x: 63, y: 35, 'text-anchor': 'middle', fill: '#000', 'font-size': 12, 'font-weight': 800 }, ['3']),
        createSvgEl('rect', { x: 84, y: 20, width: 22, height: 22, rx: 6, fill: '#34c759' }),
        createSvgEl('text', { x: 95, y: 35, 'text-anchor': 'middle', fill: '#fff', 'font-size': 12, 'font-weight': 800 }, ['6']),
        createSvgEl('path', { d: 'M126 36 C134 26 134 40 142 24 C148 16 154 44 160 30', stroke: '#4aa3ff', 'stroke-width': 3, 'stroke-linecap': 'round' }),
        createSvgEl('text', { x: 90, y: 72, 'text-anchor': 'middle', fill: '#dfe4ec', 'font-size': 12, 'font-weight': 700 }, ['Right 3 · 80 · Left 5']),
      ]),
  },
  {
    title: 'Drive safely',
    body: 'Safety: for passengers and fun; the driver must not use the phone while driving. Typing locks when you move.',
    buildSvg: () =>
      createSvgEl('svg', { viewBox: '0 0 180 100', width: 160, height: 90, fill: 'none' }, [
        createSvgEl('path', { d: 'M90 14 L126 28 V52 C126 70 108 82 90 88 C72 82 54 70 54 52 V28 Z', fill: '#131a29', stroke: '#e85d04', 'stroke-width': 2.5 }),
        createSvgEl('rect', { x: 78, y: 46, width: 24, height: 20, rx: 4, fill: '#e85d04' }),
        createSvgEl('path', { d: 'M83 46 V40 A7 7 0 0 1 97 40 V46', stroke: '#ffffff', 'stroke-width': 2.5, 'stroke-linecap': 'round' }),
      ]),
  },
];

let tutorialStepIndex = 0;

function renderTutorialStep() {
  const step = TUTORIAL_STEPS[tutorialStepIndex] || TUTORIAL_STEPS[0];
  if (el.tutStepLabel) el.tutStepLabel.textContent = `${tutorialStepIndex + 1} / ${TUTORIAL_STEPS.length}`;
  if (el.tutProgressFill) el.tutProgressFill.style.width = `${((tutorialStepIndex + 1) / TUTORIAL_STEPS.length) * 100}%`;
  if (el.tutSvgWrap) el.tutSvgWrap.replaceChildren(step.buildSvg());
  if (el.tutTitle) el.tutTitle.textContent = step.title;
  if (el.tutBody) el.tutBody.textContent = step.body;
  if (el.tutBackBtn) {
    el.tutBackBtn.disabled = tutorialStepIndex === 0;
    el.tutBackBtn.style.visibility = tutorialStepIndex === 0 ? 'hidden' : 'visible';
  }
  if (el.tutNextBtn) {
    el.tutNextBtn.textContent = tutorialStepIndex === TUTORIAL_STEPS.length - 1 ? 'Done' : 'Next';
  }
}

function openTutorial(startIndex = 0) {
  tutorialStepIndex = Math.max(0, Math.min(TUTORIAL_STEPS.length - 1, startIndex));
  renderTutorialStep();
  el.tutorialModal?.classList.remove('hidden');
}

function closeTutorial(markDone = true) {
  if (markDone) {
    try {
      localStorage.setItem(STORAGE_TUTORIAL_KEY, 'true');
    } catch {
      // Ignore storage errors.
    }
  }
  el.tutorialModal?.classList.add('hidden');
}

function initDisclaimer() {
  let accepted = false;
  let tutSeen = false;
  try {
    accepted = localStorage.getItem(STORAGE_DISCLAIMER_KEY) === 'true';
    tutSeen = localStorage.getItem(STORAGE_TUTORIAL_KEY) === 'true';
  } catch {
    accepted = false;
  }
  if (!accepted) {
    el.disclaimerModal.classList.remove('hidden');
  } else if (!tutSeen) {
    openTutorial(0);
  }
  el.disclaimerAccept.addEventListener('click', () => {
    try {
      localStorage.setItem(STORAGE_DISCLAIMER_KEY, 'true');
    } catch {
      // Ignore storage errors.
    }
    el.disclaimerModal.classList.add('hidden');
    try {
      if (localStorage.getItem(STORAGE_TUTORIAL_KEY) !== 'true') {
        openTutorial(0);
      }
    } catch {}
  });
}

function updatePreDriveGpsChip(status, accM = null) {
  if (!el.checkGpsChip) return;
  el.checkGpsChip.classList.remove('ok', 'warn', 'bad');
  if (status === 'good') {
    el.checkGpsChip.textContent = accM !== null ? `GPS: Good (${Math.round(accM)}m)` : 'GPS: Good';
    el.checkGpsChip.classList.add('ok');
  } else if (status === 'weak') {
    el.checkGpsChip.textContent = accM !== null ? `GPS: Weak (${Math.round(accM)}m)` : 'GPS: Weak';
    el.checkGpsChip.classList.add('warn');
  } else {
    el.checkGpsChip.textContent = 'GPS: None';
    el.checkGpsChip.classList.add('bad');
  }
}

function updateHudGpsChip(status) {
  if (!el.hudGpsChip) return;
  el.hudGpsChip.classList.remove('good', 'weak', 'lost', 'none');
  if (status === 'demo') {
    el.hudGpsChip.textContent = 'DEMO';
    return;
  }
  if (status === 'good') {
    el.hudGpsChip.textContent = 'GPS: Good';
    el.hudGpsChip.classList.add('good');
  } else if (status === 'weak') {
    el.hudGpsChip.textContent = 'GPS: Weak';
    el.hudGpsChip.classList.add('weak');
  } else if (status === 'lost') {
    el.hudGpsChip.textContent = 'GPS lost';
    el.hudGpsChip.classList.add('lost');
  } else {
    el.hudGpsChip.textContent = 'GPS: None';
    el.hudGpsChip.classList.add('none');
  }
}

function refreshPreDriveChips() {
  const hasWebAudio = typeof AudioContext !== 'undefined' || typeof webkitAudioContext !== 'undefined';
  const hasSpeech = hasWebAudio || (isSpeechSupported() && getAvailableVoices().length > 0);
  if (el.checkVoiceChip) {
    el.checkVoiceChip.classList.remove('ok', 'warn', 'bad');
    el.checkVoiceChip.textContent = hasSpeech ? 'Voice: OK' : 'Voice: Missing';
    el.checkVoiceChip.classList.add(hasSpeech ? 'ok' : 'warn');
  }
  if (el.checkWakelockChip) {
    const hasWl = 'wakeLock' in navigator;
    el.checkWakelockChip.classList.remove('ok', 'warn');
    el.checkWakelockChip.textContent = hasWl ? 'Screen lock: OK' : 'Screen lock: Unsupported';
    el.checkWakelockChip.classList.add(hasWl ? 'ok' : 'warn');
  }
}

function testVoice(phrase = 'right three, eighty, left five tightens to two') {
  unlockSpeech();
  if (state.voiceEngine) {
    state.voiceEngine.stop();
    state.voiceEngine.unlock();
    state.voiceEngine.speakCall(phrase, { ignoreEnabled: true });
    return;
  }
  speakWebSpeechFallback(phrase);
}

function loadDriveLogs() {
  try {
    const raw = localStorage.getItem(STORAGE_DRIVE_LOGS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry) => entry && typeof entry === 'object' && Array.isArray(entry.fixes) && Array.isArray(entry.calls))
      .slice(0, 3);
  } catch {
    return [];
  }
}

function persistCurrentDriveLog() {
  const log = state.currentDriveLog;
  state.currentDriveLog = null;
  if (!log || (log.fixes.length === 0 && log.calls.length === 0)) return;
  log.endedAt = new Date().toISOString();
  const logs = loadDriveLogs();
  logs.unshift(log);
  try {
    localStorage.setItem(STORAGE_DRIVE_LOGS_KEY, JSON.stringify(logs.slice(0, 3)));
  } catch {
    // Ignore storage quota errors.
  }
}

function exportLatestDriveLog() {
  const logs = loadDriveLogs();
  if (logs.length === 0) {
    showError('No real GPS drive logs saved yet. Complete or run a live stage first.');
    return;
  }
  if (el.exportLogModal) {
    el.exportLogModal.classList.remove('hidden');
    return;
  }
  performDriveLogDownload();
}

function performDriveLogDownload() {
  el.exportLogModal?.classList.add('hidden');
  const logs = loadDriveLogs();
  if (logs.length === 0) return;
  const latest = logs[0];
  const safeId = String(latest.id || Date.now()).replace(/[^a-zA-Z0-9_-]/g, '');
  const blob = new Blob([JSON.stringify(latest, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `rallycall-drive-log-${safeId || 'latest'}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showNoticeToast('Local JSON downloaded (contains GPS location data).');
}

function deleteAllDriveLogs() {
  try {
    localStorage.removeItem(STORAGE_DRIVE_LOGS_KEY);
  } catch {
    // Ignore storage issues.
  }
  state.currentDriveLog = null;
  showNoticeToast('Drive logs deleted from this device.');
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const hadController = Boolean(navigator.serviceWorker.controller);
  let refreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController && !refreshing) {
      refreshing = true;
      window.location.reload();
    }
  });

  navigator.serviceWorker
    .register('./sw.js', { scope: './' })
    .then((reg) => {
      if (reg.waiting) {
        state.waitingSw = reg.waiting;
        el.swUpdateBanner?.classList.remove('hidden');
      }
      reg.addEventListener('updatefound', () => {
        const sw = reg.installing;
        if (!sw) return;
        sw.addEventListener('statechange', () => {
          if (sw.state === 'installed' && navigator.serviceWorker.controller) {
            state.waitingSw = sw;
            el.swUpdateBanner?.classList.remove('hidden');
          }
        });
      });
    })
    .catch(() => {
      // Non-fatal in dev environments.
    });
}

function clearVoiceAutoTimers() {
  if (state.voiceAutoTimerId !== null) {
    clearTimeout(state.voiceAutoTimerId);
    state.voiceAutoTimerId = null;
  }
  if (state.voiceAutoRafId !== null) {
    cancelAnimationFrame(state.voiceAutoRafId);
    state.voiceAutoRafId = null;
  }
}

function stopActiveRecognition() {
  if (state.speechRec) {
    try {
      state.speechRec.onresult = null;
      state.speechRec.onerror = null;
      state.speechRec.onend = null;
      state.speechRec.stop();
    } catch {
      try {
        state.speechRec.abort();
      } catch {
        // Ignore.
      }
    }
    state.speechRec = null;
  }
  el.micSearchBtn?.classList.remove('listening');
}

function closeVoiceOverlay() {
  clearVoiceAutoTimers();
  stopActiveRecognition();
  el.voiceOverlay?.classList.add('hidden');
  el.voiceListeningStage?.classList.remove('hidden');
  el.voiceConfirmStage?.classList.add('hidden');
  el.voiceAltsStage?.classList.add('hidden');
}

function selectVoiceFeature(feat) {
  if (!feat) return;
  const coords = feat.geometry?.coordinates;
  if (!coords || coords.length < 2) return;
  const name = formatPhotonDestinationName(feat);
  const sub = formatPhotonSubtitle(feat.properties || {});

  cancelDestinationAnnounce();
  el.destInput.value = sub ? `${name}, ${sub}` : name;
  state.routeLabel = name;
  closeVoiceOverlay();

  if (state.waypoints.length === 0) {
    const startPt = state.hasGpsOrigin
      ? { ...state.origin }
      : state.planMap
        ? { lat: state.planMap.getCenter().lat, lng: state.planMap.getCenter().lng }
        : { ...state.origin };
    state.waypoints = [startPt, { lat: coords[1], lng: coords[0], name }];
  } else {
    state.waypoints.push({ lat: coords[1], lng: coords[0], name });
  }

  renderWaypointMarkers();
  planWaypointsRoute(state.waypoints);
  announceDestination(name);
}

function showVoiceAlternativeMatches() {
  clearVoiceAutoTimers();
  el.voiceListeningStage?.classList.add('hidden');
  el.voiceConfirmStage?.classList.add('hidden');
  el.voiceAltsStage?.classList.remove('hidden');

  el.voiceAltsList.replaceChildren();
  const alts = state.voiceMatches.slice(1, 4);
  const items = alts.length > 0 ? alts : state.voiceMatches.slice(0, 3);

  for (const feat of items) {
    const props = feat.properties || {};
    const name = props.name || props.street || props.city || 'Destination';
    const sub = formatPhotonSubtitle(props);

    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'voice-alt-btn smoked-glass';
    const nameSpan = document.createElement('span');
    nameSpan.className = 'voice-alt-name';
    nameSpan.textContent = name;
    const subSpan = document.createElement('span');
    subSpan.className = 'voice-alt-sub';
    subSpan.textContent = sub || 'Tap to set destination';
    btn.append(nameSpan, subSpan);
    btn.addEventListener('click', () => selectVoiceFeature(feat));
    li.appendChild(btn);
    el.voiceAltsList.appendChild(li);
  }
}

function showVoiceMatchConfirm(features) {
  state.voiceMatches = features;
  const top = features[0];
  const props = top.properties || {};
  const name = props.name || props.street || props.city || 'Destination';
  const sub = formatPhotonSubtitle(props);

  el.voiceListeningStage?.classList.add('hidden');
  el.voiceAltsStage?.classList.add('hidden');
  el.voiceConfirmStage?.classList.remove('hidden');
  el.voiceMatchTitle.textContent = `Set destination: ${name}`;
  el.voiceMatchSub.textContent = sub;
  el.voiceAutoFill.style.width = '0%';

  clearVoiceAutoTimers();
  const startedAt = performance.now();
  const durationMs = 4000;
  const stepBar = (now) => {
    const pct = Math.min(100, ((now - startedAt) / durationMs) * 100);
    el.voiceAutoFill.style.width = `${pct.toFixed(1)}%`;
    if (pct < 100 && state.voiceAutoTimerId !== null) {
      state.voiceAutoRafId = requestAnimationFrame(stepBar);
    }
  };
  state.voiceAutoTimerId = setTimeout(() => {
    state.voiceAutoTimerId = null;
    selectVoiceFeature(top);
  }, durationMs);
  state.voiceAutoRafId = requestAnimationFrame(stepBar);
}

async function handleVoiceFinalTranscript(transcript) {
  const cleanTranscript = String(transcript || '').trim();
  el.voiceStatusLabel.textContent = 'Searching...';
  el.voiceTranscript.textContent = cleanTranscript;
  if (cleanTranscript.length < 3) {
    closeVoiceOverlay();
    showError('Speak at least 3 characters for destination search.');
    return;
  }
  const center = state.planMap ? state.planMap.getCenter() : state.origin;
  const latQ = Number(center.lat).toFixed(3);
  const lngQ = Number(center.lng).toFixed(3);
  const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(
    cleanTranscript
  )}&limit=4&lat=${latQ}&lon=${lngQ}`;
  const cacheKey = `voice:${cleanTranscript.toLowerCase()}:${latQ}:${lngQ}`;

  try {
    const { data } = await photonFetcher.fetchJson(url, { cacheKey });
    const features = (data.features || []).filter((f) => f.geometry?.coordinates?.length >= 2);
    if (features.length === 0) {
      closeVoiceOverlay();
      showError(`No matching destination found for "${cleanTranscript}".`);
      return;
    }
    showVoiceMatchConfirm(features);
  } catch (err) {
    closeVoiceOverlay();
    showError(err?.name === 'ApiRateLimitError' ? err.message : 'Voice search needs internet');
  }
}

function openVoiceSearch() {
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRec) {
    el.micSearchBtn?.classList.add('hidden');
    el.voiceTipChip?.classList.remove('hidden');
    showError('Use Chrome for voice search');
    return;
  }

  hideError();
  clearVoiceAutoTimers();
  stopActiveRecognition();

  el.voiceListeningStage?.classList.remove('hidden');
  el.voiceConfirmStage?.classList.add('hidden');
  el.voiceAltsStage?.classList.add('hidden');
  el.voiceStatusLabel.textContent = 'Listening...';
  el.voiceTranscript.textContent = 'Speak destination';
  el.voiceOverlay?.classList.remove('hidden');

  const rec = new SpeechRec();
  rec.lang = state.settings.voiceLang || 'en-IN';
  rec.interimResults = true;
  rec.maxAlternatives = 3;
  rec.continuous = false;
  state.speechRec = rec;
  el.micSearchBtn?.classList.add('listening');

  let gotFinal = false;

  rec.onresult = (event) => {
    let interim = '';
    let finalText = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const res = event.results[i];
      const text = res[0]?.transcript || '';
      if (res.isFinal) {
        finalText += text;
      } else {
        interim += text;
      }
    }
    const display = (finalText || interim).trim();
    if (display) {
      el.voiceTranscript.textContent = display;
    }
    if (finalText.trim() && !gotFinal) {
      gotFinal = true;
      stopActiveRecognition();
      handleVoiceFinalTranscript(finalText.trim());
    }
  };

  rec.onerror = (event) => {
    const code = event?.error || '';
    stopActiveRecognition();
    closeVoiceOverlay();
    if (code === 'not-allowed' || code === 'service-not-allowed') {
      showError('Microphone permission denied. Tap the lock icon in your browser address bar and allow Microphone.');
    } else if (code === 'no-speech') {
      showError("Didn't catch that, tap the mic to try again");
    } else if (code === 'network') {
      showError('Voice search needs internet');
    } else if (code && code !== 'aborted') {
      showError('Voice search failed, tap the mic to try again');
    }
  };

  rec.onend = () => {
    el.micSearchBtn?.classList.remove('listening');
    state.speechRec = null;
    if (!gotFinal && !el.voiceOverlay?.classList.contains('hidden') && !el.voiceListeningStage?.classList.contains('hidden')) {
      closeVoiceOverlay();
    }
  };

  try {
    rec.start();
  } catch {
    closeVoiceOverlay();
    showError('Could not start voice search.');
  }
}

function initVoiceSearch() {
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRec) {
    el.micSearchBtn.classList.add('hidden');
    el.voiceTipChip?.classList.remove('hidden');
  } else {
    el.micSearchBtn.classList.remove('hidden');
    el.voiceTipChip?.classList.add('hidden');
  }

  el.micSearchBtn.addEventListener('click', openVoiceSearch);
  el.voiceCancelBtn?.addEventListener('click', closeVoiceOverlay);
  el.voiceConfirmCancelBtn?.addEventListener('click', () => {
    if (state.voiceMatches.length > 1) {
      showVoiceAlternativeMatches();
    } else {
      closeVoiceOverlay();
    }
  });
  el.voiceOtherBtn?.addEventListener('click', showVoiceAlternativeMatches);
  el.voiceAltsCloseBtn?.addEventListener('click', closeVoiceOverlay);
}

function updateGpsButtonUI() {
  if (!el.gpsOrbBtn) return;
  el.gpsOrbBtn.dataset.gpsState = state.gpsState;
}

function updateWeakGpsChip(accM) {
  if (!el.weakGpsChip) return;
  el.weakGpsChip.classList.toggle('hidden', !(typeof accM === 'number' && accM > 100));
}

function buildGeoJsonCircle(lng, lat, radiusM, steps = 48) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || !Number.isFinite(radiusM) || radiusM <= 0) {
    return { type: 'FeatureCollection', features: [] };
  }
  const earthR = 6371000;
  const latRad = (lat * Math.PI) / 180;
  const dLat = radiusM / earthR;
  const dLng = dLat / Math.max(0.05, Math.cos(latRad));
  const ring = [];
  for (let i = 0; i <= steps; i++) {
    const a = (i * 2 * Math.PI) / steps;
    ring.push([
      lng + (dLng * Math.cos(a) * 180) / Math.PI,
      lat + (dLat * Math.sin(a) * 180) / Math.PI,
    ]);
  }
  return {
    type: 'FeatureCollection',
    features: [{ type: 'Feature', geometry: { type: 'Polygon', coordinates: [ring] } }],
  };
}

function ensureBlueDotElement() {
  if (state.blueDotEl) return state.blueDotEl;
  const wrap = document.createElement('div');
  wrap.className = 'blue-dot-wrap';
  const halo = document.createElement('div');
  halo.className = 'blue-dot-halo';
  const coneSvg = createSvgEl(
    'svg',
    { class: 'blue-dot-cone hidden', viewBox: '0 0 48 48', 'aria-hidden': 'true' },
    [
      createSvgEl('defs', {}, [
        createSvgEl('linearGradient', { id: 'coneGrad', x1: 0, y1: 1, x2: 0, y2: 0 }, [
          createSvgEl('stop', { offset: '0%', 'stop-color': '#1a73e8', 'stop-opacity': '0.55' }),
          createSvgEl('stop', { offset: '100%', 'stop-color': '#1a73e8', 'stop-opacity': '0' }),
        ]),
      ]),
      createSvgEl('path', { d: 'M24 24 L13 3 Q24 0 35 3 Z', fill: 'url(#coneGrad)' }),
    ]
  );
  const core = document.createElement('div');
  core.className = 'blue-dot-core';
  wrap.append(halo, coneSvg, core);
  state.blueDotEl = wrap;
  return wrap;
}

function syncBlueDotOverlay() {
  if (!state.planMap || !state.hasGpsOrigin) return;
  const { lat, lng } = state.origin;
  const accM = Number.isFinite(state.gpsAccuracyM) ? state.gpsAccuracyM : 15;

  const dotEl = ensureBlueDotElement();
  const coneEl = dotEl.querySelector('.blue-dot-cone');
  if (coneEl) {
    if (Number.isFinite(state.gpsHeadingDeg) && !Number.isNaN(state.gpsHeadingDeg)) {
      coneEl.classList.remove('hidden');
      coneEl.style.transform = `translate(-50%, -50%) rotate(${state.gpsHeadingDeg}deg)`;
    } else {
      coneEl.classList.add('hidden');
    }
  }

  if (state.mapEngine === 'maplibre') {
    const circleGeo = buildGeoJsonCircle(lng, lat, accM);
    const src = state.planMap.getSource?.('rally-user-accuracy');
    if (src) {
      src.setData(circleGeo);
    }
    if (!state.blueDotMarker) {
      state.blueDotMarker = new window.maplibregl.Marker({ element: dotEl })
        .setLngLat([lng, lat])
        .addTo(state.planMap);
    } else {
      state.blueDotMarker.setLngLat([lng, lat]);
    }
  } else {
    if (!state.leafletAccuracyCircle) {
      state.leafletAccuracyCircle = L.circle([lat, lng], {
        radius: accM,
        fillColor: '#1a73e8',
        fillOpacity: 0.15,
        stroke: false,
      }).addTo(state.planMap);
    } else {
      state.leafletAccuracyCircle.setLatLng([lat, lng]);
      state.leafletAccuracyCircle.setRadius(accM);
    }
    if (!state.blueDotMarker) {
      const icon = L.divIcon({
        className: 'wp-marker-icon',
        html: dotEl.cloneNode(true),
        iconSize: [48, 48],
        iconAnchor: [24, 24],
      });
      state.blueDotMarker = L.marker([lat, lng], { icon, interactive: false }).addTo(state.planMap);
    } else {
      state.blueDotMarker.setLatLng([lat, lng]);
    }
  }
}

function handlePlanGpsFix(pos, easeToZoom16 = false) {
  hideError();
  state.gpsGranted = true;
  const acc = pos.coords.accuracy;
  state.gpsAccuracyM = typeof acc === 'number' ? acc : 15;
  state.origin = { lat: pos.coords.latitude, lng: pos.coords.longitude };
  state.hasGpsOrigin = true;

  const heading = pos.coords.heading;
  let speed = pos.coords.speed;
  const nowMs = pos.timestamp || Date.now();
  if (speed === null || speed === undefined || Number.isNaN(speed) || speed < 0) {
    if (state.lockLastPos && state.lockLastTs && nowMs > state.lockLastTs) {
      const dt = (nowMs - state.lockLastTs) / 1000;
      if (dt >= 0.3) {
        const toRad = Math.PI / 180;
        const dLat = (state.origin.lat - state.lockLastPos.lat) * toRad;
        const dLng = (state.origin.lng - state.lockLastPos.lng) * toRad;
        const a =
          Math.sin(dLat / 2) ** 2 +
          Math.cos(state.lockLastPos.lat * toRad) *
            Math.cos(state.origin.lat * toRad) *
            Math.sin(dLng / 2) ** 2;
        speed = (2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(a)))) / dt;
      } else {
        speed = null;
      }
    }
  }
  state.lockLastPos = { ...state.origin };
  state.lockLastTs = nowMs;

  const moving = (typeof speed === 'number' && !Number.isNaN(speed) && speed > 0.5) || (speed == null && typeof heading === 'number' && !Number.isNaN(heading));
  state.gpsHeadingDeg = moving && typeof heading === 'number' && !Number.isNaN(heading) ? heading : null;

  updateWeakGpsChip(acc);
  if (typeof acc === 'number' && acc > 1000) {
    updatePreDriveGpsChip('none', acc);
    showError('Precise location is off. Turn on Precise Location for your browser in phone settings.');
  } else {
    updatePreDriveGpsChip(acc < 20 ? 'good' : acc <= 50 ? 'weak' : 'none', acc);
  }

  if (typeof speed === 'number' && !Number.isNaN(speed) && speed >= 0) {
    state.drivingLock.updateSpeed(speed, nowMs, {
      demoMode: state.settings.demoMode,
      passengerMode: state.passengerMode,
      forceLock: state.forceLockParam,
    });
    applyDrivingLockUI();
  }

  if (state.gpsState === 'off') {
    state.gpsState = 'located';
  }
  updateGpsButtonUI();
  syncBlueDotOverlay();

  if (easeToZoom16 || state.gpsState === 'following') {
    setMapPosition(state.planMap, state.origin.lat, state.origin.lng, easeToZoom16 ? 16 : (state.planMap?.getZoom?.() || 16), true);
  }
  if (state.settings.autoDayNight) {
    refreshActiveMapStyles();
  }
}

function handlePlanGpsError(err) {
  updatePreDriveGpsChip('none');
  if (err?.code === 1) {
    stopPlanGpsWatch();
    state.gpsGranted = false;
    state.gpsState = 'off';
    updateGpsButtonUI();
    showError('Location access blocked. Tap the lock icon in your browser address bar, allow Location, and try again.');
    return;
  }
  showError('Could not acquire GPS position.');
}

function stopPlanGpsWatch() {
  if (state.planWatchId !== null && navigator.geolocation) {
    navigator.geolocation.clearWatch(state.planWatchId);
    state.planWatchId = null;
  }
}

function startPlanGpsWatch() {
  if (!navigator.geolocation || state.planWatchId !== null) return;
  if (state.activeTab !== 'plan' || state.isDriving || document.hidden) return;
  state.planWatchId = navigator.geolocation.watchPosition(
    (pos) => handlePlanGpsFix(pos, false),
    (err) => handlePlanGpsError(err),
    { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 }
  );
}

function handleGpsOrbTap() {
  if (!navigator.geolocation) {
    updatePreDriveGpsChip('none');
    showError('Geolocation is not supported by this browser.');
    return;
  }
  if (state.gpsState === 'following' && state.hasGpsOrigin) {
    state.gpsState = 'located';
    updateGpsButtonUI();
    return;
  }
  if (state.gpsState === 'located' && state.hasGpsOrigin) {
    state.gpsState = 'following';
    updateGpsButtonUI();
    setMapPosition(state.planMap, state.origin.lat, state.origin.lng, 16, true);
    startPlanGpsWatch();
    return;
  }

  navigator.geolocation.getCurrentPosition(
    (pos) => {
      state.gpsState = 'following';
      handlePlanGpsFix(pos, true);
      startPlanGpsWatch();
    },
    (err) => handlePlanGpsError(err),
    { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 }
  );
}

function insertCurrentLocationAsStart(lat, lng) {
  cancelDestinationAnnounce();
  hideError();
  const startWp = { lat, lng, name: 'Current location', isCurrentLocation: true };
  if (state.waypoints[0]?.isCurrentLocation) {
    state.waypoints[0] = startWp;
  } else {
    state.waypoints.unshift(startWp);
  }
  invalidateCalculatedRoute();
  renderWaypointMarkers();
  setMapPosition(state.planMap, lat, lng, Math.max(15, state.planMap?.getZoom?.() || 16), true);
}

function handleStartFromHere() {
  if (state.hasGpsOrigin) {
    insertCurrentLocationAsStart(state.origin.lat, state.origin.lng);
    return;
  }
  if (!navigator.geolocation) {
    showError('Geolocation is not supported by this browser.');
    return;
  }
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      state.gpsState = 'located';
      handlePlanGpsFix(pos, false);
      startPlanGpsWatch();
      insertCurrentLocationAsStart(pos.coords.latitude, pos.coords.longitude);
    },
    (err) => handlePlanGpsError(err),
    { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 }
  );
}

function showMapFallbackError(message) {
  el.mapSpinner?.classList.add('hidden');
  if (el.mapPlaceholderText) {
    el.mapPlaceholderText.textContent = message;
  }
  el.mapPlaceholder?.classList.remove('hidden');
  showError(message);
}

function resizeMap(map) {
  if (!map) return;
  if (state.mapEngine === 'maplibre') {
    map.resize();
  } else {
    map.invalidateSize();
  }
}

function setMapPosition(map, lat, lng, zoom, animate = false) {
  if (!map) return;
  if (state.mapEngine === 'maplibre') {
    if (animate) {
      map.easeTo({ center: [lng, lat], zoom, duration: 500 });
    } else {
      map.jumpTo({ center: [lng, lat], zoom });
    }
  } else {
    map.setView([lat, lng], zoom, { animate });
  }
}

function isWebGLAvailable() {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext('webgl2') || canvas.getContext('webgl') || canvas.getContext('experimental-webgl'))
    );
  } catch {
    return false;
  }
}

function getEffectiveStyleIds() {
  const coords = state.hasGpsOrigin
    ? state.origin
    : state.planMap
      ? { lat: state.planMap.getCenter().lat, lng: state.planMap.getCenter().lng }
      : null;
  const planId = resolveEffectiveStyleId({
    selectedStyle: state.settings.mapStyle || 'gta',
    autoDayNight: Boolean(state.settings.autoDayNight),
    mirrorMode: false,
    mirrorHudBlack: false,
    forDriveHud: false,
    coords,
  });
  const driveId = resolveEffectiveStyleId({
    selectedStyle: state.settings.mapStyle || 'gta',
    autoDayNight: Boolean(state.settings.autoDayNight),
    mirrorMode: Boolean(state.settings.mirrorMode),
    mirrorHudBlack: state.settings.mirrorHudBlack !== false,
    forDriveHud: true,
    coords,
  });
  return { planId, driveId };
}

function getStyleBuildOverrides() {
  const allow3d = state.settings.buildings3d !== false && !state.perfDowngraded;
  const overrides = { buildings3d: allow3d };
  if (state.perfDowngraded) {
    overrides.roadGlow = false;
  }
  return overrides;
}

function updateDriveAttributionText(styleId) {
  if (!el.driveAttrib) return;
  const base = 'OpenFreeMap \u00b7 OpenMapTiles \u00b7 OSRM \u00b7 \u00a9 OpenStreetMap contributors';
  if (state.mapEngine === 'leaflet') {
    el.driveAttrib.textContent = 'OSRM \u00b7 \u00a9 OpenStreetMap contributors';
  } else if (styleId === 'terrain') {
    el.driveAttrib.textContent = `${base} \u00b7 ${AWS_TERRAIN_ATTRIBUTION}`;
  } else {
    el.driveAttrib.textContent = base;
  }
}

function getDriveCameraPadding() {
  const h = el.driveScreen?.clientHeight || window.innerHeight || 844;
  return { top: Math.round(h * 0.34), bottom: 0, left: 0, right: 0 };
}

function destroyMaps() {
  for (const m of state.waypointMarkers) m.remove();
  state.waypointMarkers = [];
  if (state.blueDotMarker) {
    try { state.blueDotMarker.remove(); } catch {}
    state.blueDotMarker = null;
  }
  if (state.leafletAccuracyCircle) {
    try { state.leafletAccuracyCircle.remove(); } catch {}
    state.leafletAccuracyCircle = null;
  }
  clearRouteOverlays();
  if (state.planMap) {
    try { state.planMap.remove(); } catch {}
    state.planMap = null;
  }
  if (state.driveMap) {
    try { state.driveMap.remove(); } catch {}
    state.driveMap = null;
  }
  state.lastPlanStyleSig = '';
  state.lastDriveStyleSig = '';
}

function buildRouteGeoJson(points, corners, styleId, isDrive, distAlongM = 0) {
  const palette = STYLE_BY_ID[styleId]?.palette || STYLE_BY_ID.gta.palette;
  const features = buildSegmentedRouteFeatures(points, corners || [], {
    mode: state.settings.routeColorMode === 'orange' ? 'orange' : 'difficulty',
    fallbackColor: palette.route || '#ff5a00',
    windowStartM: isDrive ? distAlongM : null,
    windowLenM: 500,
  });
  return {
    type: 'FeatureCollection',
    features,
  };
}

function buildForwardGeoJson(points, distAlongM) {
  if (!points || points.length < 2) {
    return { type: 'FeatureCollection', features: [] };
  }
  const endDist = distAlongM + 300;
  const coords = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (p.dist >= distAlongM && p.dist <= endDist) {
      coords.push([p.lng, p.lat]);
    } else if (p.dist > endDist && coords.length > 0) {
      coords.push([p.lng, p.lat]);
      break;
    }
  }
  if (coords.length < 2) return { type: 'FeatureCollection', features: [] };
  return {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: coords },
    }],
  };
}

function buildCornersGeoJson(corners) {
  return {
    type: 'FeatureCollection',
    features: (corners || []).map((c) => ({
      type: 'Feature',
      properties: { isHairpin: c.severity === 'hairpin' ? 1 : 0 },
      geometry: { type: 'Point', coordinates: [c.apexPoint.lng, c.apexPoint.lat] },
    })),
  };
}

function syncMapLibreOverlays(map, styleId, isDrive) {
  if (!map || state.mapEngine !== 'maplibre') return;
  const entry = STYLE_BY_ID[styleId] || STYLE_BY_ID.gta;
  const palette = entry.palette || STYLE_BY_ID.gta.palette;
  const opts = entry.options || {};
  const distAlong = state.caller?.currentDistM || 0;
  const routeGeo = buildRouteGeoJson(state.analysis?.points, state.analysis?.corners, styleId, isDrive, distAlong);

  if (!map.getSource('rally-route')) {
    map.addSource('rally-route', { type: 'geojson', data: routeGeo });
  } else {
    map.getSource('rally-route').setData(routeGeo);
  }

  const showGlow = !opts.minimalRoads && !state.perfDowngraded;
  if (showGlow && !map.getLayer('rally-route-glow')) {
    map.addLayer({
      id: 'rally-route-glow',
      type: 'line',
      source: 'rally-route',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ['coalesce', ['get', 'color'], palette.routeGlow || palette.route || '#ff5a00'],
        'line-width': 14,
        'line-blur': 8,
        'line-opacity': 0.35,
      },
    });
  }
  if (!map.getLayer('rally-route-casing')) {
    map.addLayer({
      id: 'rally-route-casing',
      type: 'line',
      source: 'rally-route',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#ffffff',
        'line-width': opts.minimalRoads ? 10 : 9,
      },
    });
  }
  if (!map.getLayer('rally-route-line')) {
    map.addLayer({
      id: 'rally-route-line',
      type: 'line',
      source: 'rally-route',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ['coalesce', ['get', 'color'], palette.route || '#ff5a00'],
        'line-width': opts.routeWidth || 6,
      },
    });
  }

  if (isDrive) {
    const fwdGeo = buildForwardGeoJson(state.analysis?.points, state.caller?.currentDistM || 0);
    if (!map.getSource('rally-forward')) {
      map.addSource('rally-forward', { type: 'geojson', data: fwdGeo });
    } else {
      map.getSource('rally-forward').setData(fwdGeo);
    }
    if (!map.getLayer('rally-forward-line')) {
      map.addLayer({
        id: 'rally-forward-line',
        type: 'line',
        source: 'rally-forward',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#ffffff',
          'line-width': 3.5,
          'line-dasharray': [2, 2],
          'line-opacity': 0.92,
        },
      });
    }
  } else {
    const cornerGeo = buildCornersGeoJson(state.analysis?.corners);
    if (!map.getSource('rally-corners')) {
      map.addSource('rally-corners', { type: 'geojson', data: cornerGeo });
    } else {
      map.getSource('rally-corners').setData(cornerGeo);
    }
    if (!map.getLayer('rally-corners-dots')) {
      map.addLayer({
        id: 'rally-corners-dots',
        type: 'circle',
        source: 'rally-corners',
        paint: {
          'circle-radius': ['case', ['==', ['get', 'isHairpin'], 1], 6, 4.5],
          'circle-color': ['case', ['==', ['get', 'isHairpin'], 1], '#ef4444', '#e85d04'],
          'circle-stroke-color': '#000000',
          'circle-stroke-width': 1.5,
        },
      });
    }
    const emptyCircle = { type: 'FeatureCollection', features: [] };
    if (!map.getSource('rally-user-accuracy')) {
      map.addSource('rally-user-accuracy', { type: 'geojson', data: emptyCircle });
    }
    if (!map.getLayer('rally-user-accuracy-fill')) {
      map.addLayer({
        id: 'rally-user-accuracy-fill',
        type: 'fill',
        source: 'rally-user-accuracy',
        paint: { 'fill-color': '#1a73e8', 'fill-opacity': 0.15 },
      });
    }
    if (state.hasGpsOrigin) {
      syncBlueDotOverlay();
    }
  }
}

function initLeafletMaps(centerLat, centerLng, planZoom) {
  if (typeof window.L === 'undefined') {
    showMapFallbackError('Failed to load map library. Check your network connection.');
    return false;
  }
  destroyMaps();
  state.mapEngine = 'leaflet';
  el.driveMapRotator?.classList.remove('maplibre-mode');
  updateDriveAttributionText('classic');

  el.mapSpinner?.classList.add('hidden');
  el.mapPlaceholder.classList.add('hidden');

  state.planMap = L.map('plan-map', {
    center: [centerLat, centerLng],
    zoom: planZoom,
    zoomControl: false,
    attributionControl: true,
  });
  L.tileLayer(OSM_TILE_URL, {
    maxZoom: 19,
    attribution: OSM_ATTRIBUTION,
  }).addTo(state.planMap);

  state.planMap.on('click', (e) => {
    if (isDrivingLocked()) return;
    addWaypointFromMapTap({ lat: e.latlng.lat, lng: e.latlng.lng });
  });

  state.planMap.on('dragstart', () => {
    if (state.gpsState === 'following') {
      state.gpsState = 'located';
      updateGpsButtonUI();
    }
  });

  state.driveMap = L.map('drive-map', {
    center: [centerLat, centerLng],
    zoom: 16.5,
    zoomSnap: 0.25,
    zoomDelta: 0.5,
    zoomControl: false,
    attributionControl: false,
    interactive: false,
  });
  L.tileLayer(OSM_TILE_URL, {
    maxZoom: 19,
  }).addTo(state.driveMap);

  renderWaypointMarkers();
  if (state.analysis) {
    renderRouteOnMaps(state.analysis);
  }
  return true;
}

function initMapLibreMaps(centerLat, centerLng, planZoom) {
  if (typeof window.maplibregl === 'undefined' || !isWebGLAvailable()) {
    return initLeafletMaps(centerLat, centerLng, planZoom);
  }
  const { planId, driveId } = getEffectiveStyleIds();
  if (planId === 'classic') {
    return initLeafletMaps(centerLat, centerLng, planZoom);
  }

  destroyMaps();
  const overrides = getStyleBuildOverrides();
  const planStyle = buildStyleById(planId, overrides);
  const driveStyle = buildStyleById(driveId, overrides);

  try {
    state.mapEngine = 'maplibre';
    state.planEffectiveStyleId = planId;
    state.driveEffectiveStyleId = driveId;
    state.lastPlanStyleSig = `${planId}:${overrides.buildings3d}:${overrides.roadGlow ?? 'd'}`;
    state.lastDriveStyleSig = `${driveId}:${overrides.buildings3d}:${overrides.roadGlow ?? 'd'}`;

    el.driveMapRotator?.classList.add('maplibre-mode');
    el.driveMapRotator.style.transform = '';
    updateDriveAttributionText(driveId);

    el.mapSpinner?.classList.add('hidden');
    el.mapPlaceholder.classList.add('hidden');

    const cappedPixelRatio = Math.min(window.devicePixelRatio || 1, 2);

    state.planMap = new window.maplibregl.Map({
      container: 'plan-map',
      style: planStyle,
      center: [centerLng, centerLat],
      zoom: planZoom,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      attributionControl: false,
      pixelRatio: cappedPixelRatio,
    });
    state.planMap.touchZoomRotate.disableRotation();
    state.planMap.addControl(
      new window.maplibregl.AttributionControl({
        compact: false,
        customAttribution: 'OSRM \u00b7 Photon \u00b7 \u00a9 OpenStreetMap contributors',
      }),
      'bottom-right'
    );

    state.planMap.on('click', (e) => {
      if (isDrivingLocked()) return;
      addWaypointFromMapTap({ lat: e.lngLat.lat, lng: e.lngLat.lng });
    });

    state.planMap.on('dragstart', () => {
      if (state.gpsState === 'following') {
        state.gpsState = 'located';
        updateGpsButtonUI();
      }
    });

    state.planMap.on('style.load', () => {
      syncMapLibreOverlays(state.planMap, state.planEffectiveStyleId, false);
    });

    let fatalFallenBack = false;
    const handleFatalError = (e) => {
      if (fatalFallenBack) return;
      const msg = String(e?.error?.message || '');
      if (msg.includes('WebGL') || e?.error?.status === 404 && !state.planMap?.isStyleLoaded()) {
        fatalFallenBack = true;
        initLeafletMaps(centerLat, centerLng, planZoom);
      }
    };
    state.planMap.on('error', handleFatalError);

    state.driveMap = new window.maplibregl.Map({
      container: 'drive-map',
      style: driveStyle,
      center: [centerLng, centerLat],
      zoom: 17.5,
      pitch: state.settings.cameraTilt ?? 55,
      bearing: 0,
      interactive: false,
      attributionControl: false,
      pixelRatio: cappedPixelRatio,
    });

    state.driveMap.on('style.load', () => {
      syncMapLibreOverlays(state.driveMap, state.driveEffectiveStyleId, true);
    });
    state.driveMap.on('error', handleFatalError);

    renderWaypointMarkers();
    if (state.analysis) {
      renderRouteOnMaps(state.analysis);
    }
    return true;
  } catch {
    return initLeafletMaps(centerLat, centerLng, planZoom);
  }
}

function refreshActiveMapStyles() {
  if (!state.planMap || !state.driveMap) return;
  const { planId, driveId } = getEffectiveStyleIds();
  const desiredEngine = planId === 'classic' || !isWebGLAvailable() || typeof window.maplibregl === 'undefined'
    ? 'leaflet'
    : 'maplibre';

  if (desiredEngine !== state.mapEngine) {
    const c = state.planMap.getCenter();
    const z = state.planMap.getZoom();
    if (desiredEngine === 'leaflet') {
      initLeafletMaps(c.lat, c.lng, z);
    } else {
      initMapLibreMaps(c.lat, c.lng, z);
    }
    return;
  }

  if (state.mapEngine !== 'maplibre') return;

  const overrides = getStyleBuildOverrides();
  const planSig = `${planId}:${overrides.buildings3d}:${overrides.roadGlow ?? 'd'}`;
  const driveSig = `${driveId}:${overrides.buildings3d}:${overrides.roadGlow ?? 'd'}`;

  state.planEffectiveStyleId = planId;
  state.driveEffectiveStyleId = driveId;
  updateDriveAttributionText(driveId);

  if (planSig !== state.lastPlanStyleSig) {
    state.lastPlanStyleSig = planSig;
    state.planMap.setStyle(buildStyleById(planId, overrides));
  } else {
    syncMapLibreOverlays(state.planMap, planId, false);
  }

  if (driveSig !== state.lastDriveStyleSig) {
    state.lastDriveStyleSig = driveSig;
    state.driveMap.setStyle(buildStyleById(driveId, overrides));
  } else {
    syncMapLibreOverlays(state.driveMap, driveId, true);
  }
}

function renderMapStylePicker() {
  if (!el.mapStyleStrip) return;
  el.mapStyleStrip.replaceChildren();
  const activeId = state.settings.mapStyle || 'gta';

  for (const styleEntry of MAP_STYLES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `map-style-card${styleEntry.id === activeId ? ' active' : ''}`;
    btn.dataset.styleId = styleEntry.id;
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', String(styleEntry.id === activeId));

    const img = document.createElement('img');
    img.className = 'map-style-thumb';
    img.src = `./img/map-styles/${styleEntry.id}.webp`;
    img.alt = `${styleEntry.name} map preview`;

    const check = document.createElement('span');
    check.className = 'map-style-check';
    check.setAttribute('aria-hidden', 'true');
    check.textContent = '\u2713';

    const info = document.createElement('div');
    info.className = 'map-style-info';
    const nameSpan = document.createElement('span');
    nameSpan.className = 'map-style-name';
    nameSpan.textContent = styleEntry.name;
    const descSpan = document.createElement('span');
    descSpan.className = 'map-style-desc';
    descSpan.textContent = styleEntry.description;
    info.append(nameSpan, descSpan);

    btn.append(img, check, info);
    btn.addEventListener('click', () => {
      state.settings.mapStyle = styleEntry.id;
      if (state.settings.autoDayNight) {
        state.settings.autoDayNight = false;
      }
      saveSettings();
      syncSettingsUI();
      refreshActiveMapStyles();
    });
    el.mapStyleStrip.appendChild(btn);
  }
}

function initMapsAndSearch() {
  initMapLibreMaps(state.origin.lat, state.origin.lng, 13);
  updatePreDriveGpsChip('none');
  updateGpsButtonUI();
}

function renderWaypointMarkers() {
  for (const m of state.waypointMarkers) m.remove();
  state.waypointMarkers = [];

  if (state.planMap) {
    state.waypoints.forEach((wp, idx) => {
      if (state.mapEngine === 'maplibre') {
        const badge = document.createElement('div');
        badge.className = 'wp-badge';
        badge.textContent = String(idx + 1);
        const marker = new window.maplibregl.Marker({ element: badge })
          .setLngLat([wp.lng, wp.lat])
          .addTo(state.planMap);
        state.waypointMarkers.push(marker);
      } else {
        const badge = document.createElement('div');
        badge.className = 'wp-badge';
        badge.textContent = String(idx + 1);
        const icon = L.divIcon({
          className: 'wp-marker-icon',
          html: badge,
          iconSize: [28, 28],
          iconAnchor: [14, 14],
        });
        const marker = L.marker([wp.lat, wp.lng], { icon }).addTo(state.planMap);
        state.waypointMarkers.push(marker);
      }
    });
  }

  const count = state.waypoints.length;
  el.wpCountPill.textContent = `${count} Waypoint${count === 1 ? '' : 's'}`;
  applyDrivingLockUI();
}

function addWaypoint(pt) {
  hideError();
  const wp = { lat: pt.lat, lng: pt.lng, name: pt.name || '' };
  state.waypoints.push(wp);
  invalidateCalculatedRoute();
  renderWaypointMarkers();
  return wp;
}

async function addWaypointFromMapTap(pt) {
  cancelDestinationAnnounce();
  const wp = addWaypoint(pt);
  const idx = state.waypoints.length - 1;
  if (isStageActive()) return;

  if (pt.name) {
    state.routeLabel = pt.name;
    announceDestination(pt.name);
    return;
  }

  const ctrl = new AbortController();
  state.reverseAbort = ctrl;
  const timeoutId = setTimeout(() => ctrl.abort(), 1200);
  let resolvedName = `Waypoint ${idx + 1}`;
  try {
    const latQ = Number(pt.lat).toFixed(4);
    const lngQ = Number(pt.lng).toFixed(4);
    const url = `https://photon.komoot.io/reverse?lat=${latQ}&lon=${lngQ}&limit=1`;
    const cacheKey = `rev:${latQ}:${lngQ}`;
    const { data } = await photonFetcher.fetchJson(url, { cacheKey, signal: ctrl.signal });
    const feat = data.features?.[0];
    if (feat) {
      resolvedName = formatPhotonDestinationName(feat);
    }
  } catch {
    // Offline, rate-limited, or aborted reverse geocode falls back to Waypoint label.
  } finally {
    clearTimeout(timeoutId);
    if (state.reverseAbort === ctrl) state.reverseAbort = null;
  }

  if (state.waypoints[idx] !== wp || isStageActive()) return;
  wp.name = resolvedName;
  state.routeLabel = resolvedName;
  announceDestination(resolvedName);
}

function undoWaypoint() {
  if (state.waypoints.length === 0) return;
  cancelDestinationAnnounce();
  state.waypoints.pop();
  invalidateCalculatedRoute();
  renderWaypointMarkers();
}

function invalidateCalculatedRoute() {
  state.analysis = null;
  state.paceNotes = [];
  clearRouteOverlays();
  el.startBtn.disabled = true;
  el.summaryDist.textContent = '—';
  el.summaryCorners.textContent = '—';
  el.debugWrap.classList.add('hidden');
}

function formatPhotonSubtitle(props) {
  const street = [props.housenumber, props.street].filter(Boolean).join(' ');
  const locality = props.city || props.town || props.village || props.county;
  return [street, locality, props.state, props.country].filter(Boolean).join(', ');
}

function hideSearchResults() {
  el.searchResults.classList.add('hidden');
  el.searchResults.replaceChildren();
}

function renderSearchResults(features) {
  el.searchResults.replaceChildren();
  if (!features || features.length === 0) {
    hideSearchResults();
    return;
  }

  for (const feat of features) {
    const coords = feat.geometry?.coordinates;
    if (!coords || coords.length < 2) continue;
    const props = feat.properties || {};
    const name = formatPhotonDestinationName(feat);
    const sub = formatPhotonSubtitle(props);

    const li = document.createElement('li');
    li.className = 'search-result-item';
    li.setAttribute('role', 'option');

    const titleEl = document.createElement('span');
    titleEl.className = 'search-result-name';
    titleEl.textContent = props.name || props.street || props.city || name;
    li.appendChild(titleEl);

    if (sub) {
      const subEl = document.createElement('span');
      subEl.className = 'search-result-sub';
      subEl.textContent = sub;
      li.appendChild(subEl);
    }

    li.addEventListener('click', () => {
      cancelDestinationAnnounce();
      el.destInput.value = sub ? `${name}, ${sub}` : name;
      hideSearchResults();
      state.routeLabel = name;

      if (state.waypoints.length === 0) {
        const startPt = state.hasGpsOrigin
          ? { ...state.origin }
          : state.planMap
            ? { lat: state.planMap.getCenter().lat, lng: state.planMap.getCenter().lng }
            : { ...state.origin };
        state.waypoints = [startPt, { lat: coords[1], lng: coords[0], name }];
      } else {
        state.waypoints.push({ lat: coords[1], lng: coords[0], name });
      }

      renderWaypointMarkers();
      planWaypointsRoute(state.waypoints);
      announceDestination(name);
    });

    el.searchResults.appendChild(li);
  }

  el.searchResults.classList.toggle('hidden', el.searchResults.children.length === 0);
}

async function searchDestination(query) {
  const cleanQuery = String(query || '').trim();
  if (cleanQuery.length < 3) {
    hideSearchResults();
    return;
  }
  if (state.searchAbort) {
    state.searchAbort.abort();
  }
  state.searchAbort = new AbortController();

  const center = state.planMap ? state.planMap.getCenter() : state.origin;
  const latQ = Number(center.lat).toFixed(3);
  const lngQ = Number(center.lng).toFixed(3);
  const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(
    cleanQuery
  )}&limit=6&lat=${latQ}&lon=${lngQ}`;
  const cacheKey = `search:${cleanQuery.toLowerCase()}:${latQ}:${lngQ}`;

  try {
    const { data } = await photonFetcher.fetchJson(url, {
      cacheKey,
      signal: state.searchAbort.signal,
    });
    renderSearchResults(data.features || []);
  } catch (err) {
    if (err.name === 'AbortError') return;
    if (err.name === 'ApiRateLimitError') {
      showError(err.message);
      return;
    }
    showError('Could not reach Photon destination search. Check network connection.');
  }
}

async function fetchOsrmWaypoints(waypoints) {
  const coordsList = waypoints.map((w) => `${Number(w.lng).toFixed(5)},${Number(w.lat).toFixed(5)}`);
  const coordsStr = coordsList.join(';');
  const url = `https://router.project-osrm.org/route/v1/driving/${coordsStr}?overview=full&geometries=polyline`;
  const cacheKey = `osrm:${coordsStr}`;
  const { data } = await osrmFetcher.fetchJson(url, { cacheKey });
  const geometry = data.routes?.[0]?.geometry;
  if (data.code !== 'Ok' || !geometry) {
    throw new Error(data.message || 'No drivable route found between these waypoints.');
  }
  const rawPoints = decodePolyline(geometry);
  if (rawPoints.length < 2) {
    throw new Error('Route returned too few points.');
  }
  return { rawPoints, steps: [] };
}

async function planWaypointsRoute(waypoints) {
  if (!waypoints || waypoints.length < 2) return false;
  hideError();
  el.startBtn.disabled = true;
  el.calcRouteBtn.disabled = true;

  try {
    const { rawPoints, steps } = await fetchOsrmWaypoints(waypoints);
    const analysis = analyzeRoute(rawPoints, { steps });
    state.analysis = analysis;
    rebuildPaceNotes();
    renderRouteOnMaps(analysis);
    renderSummaryAndDebug();
    el.startBtn.disabled = false;
    el.calcRouteBtn.disabled = false;
    return true;
  } catch (err) {
    showError(err.message || 'Could not calculate route.');
    el.calcRouteBtn.disabled = state.waypoints.length < 2;
    return false;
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
      voiceEnabled: state.settings.voiceEnabled !== false,
      callStyle: state.settings.callStyle,
    });
  }
}

function clearRouteOverlays() {
  for (const line of [
    state.planOutlinePolyline,
    state.planPolyline,
    state.driveOutlinePolyline,
    state.drivePolyline,
  ]) {
    if (line) line.remove();
  }
  state.planOutlinePolyline = null;
  state.planPolyline = null;
  state.driveOutlinePolyline = null;
  state.drivePolyline = null;
  for (const m of state.cornerMarkers) m.remove();
  state.cornerMarkers = [];

  if (state.mapEngine === 'maplibre') {
    const emptyGeo = { type: 'FeatureCollection', features: [] };
    state.planMap?.getSource?.('rally-route')?.setData(emptyGeo);
    state.planMap?.getSource?.('rally-corners')?.setData(emptyGeo);
    state.driveMap?.getSource?.('rally-route')?.setData(emptyGeo);
    state.driveMap?.getSource?.('rally-forward')?.setData(emptyGeo);
  }
}

function renderRouteOnMaps(analysis) {
  clearRouteOverlays();
  if (!state.planMap || !state.driveMap) return;

  if (state.mapEngine === 'maplibre') {
    syncMapLibreOverlays(state.planMap, state.planEffectiveStyleId, false);
    syncMapLibreOverlays(state.driveMap, state.driveEffectiveStyleId, true);

    const pts = analysis.points || [];
    if (pts.length >= 2) {
      let minLng = Infinity;
      let maxLng = -Infinity;
      let minLat = Infinity;
      let maxLat = -Infinity;
      for (const p of pts) {
        if (p.lng < minLng) minLng = p.lng;
        if (p.lng > maxLng) maxLng = p.lng;
        if (p.lat < minLat) minLat = p.lat;
        if (p.lat > maxLat) maxLat = p.lat;
      }
      state.planMap.fitBounds(
        [[minLng, minLat], [maxLng, maxLat]],
        { padding: { top: 84, right: 24, bottom: 270, left: 24 }, maxZoom: 16, duration: 500 }
      );
    }
    return;
  }

  const latLngs = analysis.points.map((p) => [p.lat, p.lng]);
  const planSegs = buildSegmentedRouteFeatures(analysis.points, analysis.corners, {
    mode: state.settings.routeColorMode === 'orange' ? 'orange' : 'difficulty',
    fallbackColor: '#ff5a00',
  });

  state.planOutlinePolyline = L.polyline(latLngs, {
    color: '#ffffff',
    opacity: 0.92,
    weight: 9,
  }).addTo(state.planMap);

  state.planPolyline = L.featureGroup(
    planSegs.map((f) =>
      L.polyline(
        f.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
        { color: f.properties.color || '#ff5a00', opacity: 1, weight: 6 }
      )
    )
  ).addTo(state.planMap);

  state.driveOutlinePolyline = L.polyline(latLngs, {
    color: '#ffffff',
    opacity: 0.92,
    weight: 9,
  }).addTo(state.driveMap);

  const driveSegs = buildSegmentedRouteFeatures(analysis.points, analysis.corners, {
    mode: state.settings.routeColorMode === 'orange' ? 'orange' : 'difficulty',
    fallbackColor: '#ff5a00',
    windowStartM: 0,
    windowLenM: 500,
  });
  state.drivePolyline = L.featureGroup(
    driveSegs.map((f) =>
      L.polyline(
        f.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
        { color: f.properties.color || '#ff5a00', opacity: 1, weight: 6 }
      )
    )
  ).addTo(state.driveMap);

  state.planMap.fitBounds(state.planPolyline.getBounds(), {
    paddingTopLeft: [24, 84],
    paddingBottomRight: [24, 270],
  });

  for (const corner of analysis.corners) {
    const fmt = formatCornerCall(corner, state.settings.callStyle);
    const marker = L.circleMarker([corner.apexPoint.lat, corner.apexPoint.lng], {
      radius: corner.severity === 'hairpin' ? 6 : 4.5,
      fillColor: corner.severity === 'hairpin' ? '#ef4444' : '#e85d04',
      fillOpacity: 0.95,
      color: '#000000',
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

  el.summaryDist.textContent = formatDistance(totalDistanceM, state.settings.units);
  el.summaryCorners.textContent = String(corners.length);
  el.debugWrap.classList.remove('hidden');

  el.debugList.replaceChildren();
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
    rightSpan.style.color = '#8e96a4';
    rightSpan.textContent = `R=${corner.minRadius}m · ${corner.totalAngle}° · ${corner.length}m`;
    li.append(leftSpan, rightSpan);
    el.debugList.appendChild(li);
  }
}

async function requestWakeLock() {
  if (!('wakeLock' in navigator)) {
    showError('Keep the screen on and RallyCall open. GPS stops in the background.');
    return;
  }
  try {
    state.wakeLock = await navigator.wakeLock.request('screen');
  } catch {
    showError('Keep the screen on and RallyCall open. GPS stops in the background.');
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

function clearCountdownTimers() {
  for (const id of state.countdownTimers) clearTimeout(id);
  state.countdownTimers = [];
}

function clearGpsWait() {
  if (state.gpsWaitWatchId !== null && navigator.geolocation) {
    navigator.geolocation.clearWatch(state.gpsWaitWatchId);
    state.gpsWaitWatchId = null;
  }
  if (state.gpsWaitTimeoutId !== null) {
    clearTimeout(state.gpsWaitTimeoutId);
    state.gpsWaitTimeoutId = null;
  }
}

function waitForAccurateGpsThenCountdown() {
  if (!state.analysis) return;
  cancelDestinationAnnounce();
  clearCountdownTimers();
  clearGpsWait();
  unlockSpeech();
  state.voiceEngine?.unlock();

  if (state.settings.demoMode || !navigator.geolocation) {
    runCountdownThenStart();
    return;
  }

  applyMirrorMode();
  el.countdownNum.classList.add('waiting-gps');
  el.countdownNum.textContent = 'Waiting for GPS...';
  el.countdownSub.textContent = 'Seeking accuracy under 30 m (max 20 s)';
  el.countdownSub.classList.remove('hidden');
  el.countdownOverlay.classList.remove('hidden');

  let done = false;
  const finishWait = (warningMsg = '') => {
    if (done) return;
    done = true;
    clearGpsWait();
    el.countdownNum.classList.remove('waiting-gps');
    el.countdownSub.classList.add('hidden');
    if (warningMsg) showError(warningMsg);
    runCountdownThenStart();
  };

  state.gpsWaitTimeoutId = setTimeout(() => {
    finishWait('Starting with weak GPS signal...');
  }, 20000);

  state.gpsWaitWatchId = navigator.geolocation.watchPosition(
    (pos) => {
      const acc = pos.coords.accuracy;
      if (typeof acc === 'number' && acc > 1000) {
        updatePreDriveGpsChip('none', acc);
        showError('Precise location is off. Turn on Precise Location for your browser in phone settings.');
        el.countdownSub.textContent = `Accuracy ${Math.round(acc)} m — turn on Precise Location`;
        return;
      }
      updatePreDriveGpsChip(acc < 20 ? 'good' : acc <= 50 ? 'weak' : 'none', acc);
      if (typeof acc === 'number') {
        el.countdownSub.textContent = `GPS accuracy: ${Math.round(acc)} m`;
      }
      if (typeof acc !== 'number' || acc < 30) {
        finishWait();
      }
    },
    () => {
      // Wait for timeout or allow user to cancel.
    },
    { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 }
  );
}

function runCountdownThenStart() {
  if (!state.analysis) return;
  cancelDestinationAnnounce();
  clearCountdownTimers();
  clearGpsWait();
  if (isSpeechSupported()) {
    window.speechSynthesis.cancel();
  }
  state.voiceEngine?.stop();
  state.voiceEngine?.unlock();

  applyMirrorMode();
  el.countdownNum.classList.remove('waiting-gps');
  el.countdownSub.classList.add('hidden');
  el.countdownOverlay.classList.remove('hidden');

  if (state.settings.voiceEnabled !== false) {
    state.voiceEngine?.speakCall('three, two, one, go');
  }

  const beats = [
    { label: '3', delay: 0 },
    { label: '2', delay: 380 },
    { label: '1', delay: 760 },
    { label: 'GO', delay: 1140 },
  ];

  for (const beat of beats) {
    const tid = setTimeout(() => {
      el.countdownNum.textContent = beat.label;
    }, beat.delay);
    state.countdownTimers.push(tid);
  }

  const launchTid = setTimeout(() => {
    el.countdownOverlay.classList.add('hidden');
    enterTrackHud();
  }, 1650);
  state.countdownTimers.push(launchTid);
}

function cancelCountdown() {
  clearCountdownTimers();
  clearGpsWait();
  state.voiceEngine?.stop();
  if (isSpeechSupported()) {
    window.speechSynthesis.cancel();
  }
  el.countdownNum.classList.remove('waiting-gps');
  el.countdownSub.classList.add('hidden');
  el.countdownOverlay.classList.add('hidden');
}

function setMapRotation(deg) {
  if (state.mapEngine === 'maplibre') return;
  el.driveMapRotator.style.transform = `translate(-50%, -50%) rotate(${-deg}deg)`;
}

function stopFpsMonitor() {
  if (state.fpsRafId !== null) {
    cancelAnimationFrame(state.fpsRafId);
    state.fpsRafId = null;
  }
  state.fpsFrames = 0;
  state.fpsLastTs = 0;
  state.fpsLowStreakSec = 0;
}

function startFpsMonitor() {
  stopFpsMonitor();
  if (state.mapEngine !== 'maplibre' || state.perfDowngraded) return;
  state.fpsLastTs = performance.now();
  const tick = (now) => {
    if (!state.isDriving || state.mapEngine !== 'maplibre' || state.perfDowngraded) {
      stopFpsMonitor();
      return;
    }
    state.fpsFrames++;
    const elapsed = now - state.fpsLastTs;
    if (elapsed >= 1000) {
      const fps = (state.fpsFrames * 1000) / elapsed;
      state.fpsFrames = 0;
      state.fpsLastTs = now;
      if (fps < 24) {
        state.fpsLowStreakSec++;
        if (state.fpsLowStreakSec >= 5) {
          state.perfDowngraded = true;
          stopFpsMonitor();
          refreshActiveMapStyles();
          if (el.mapPerfNote) {
            el.mapPerfNote.textContent = '3D buildings & glow paused (low FPS)';
            el.mapPerfNote.classList.remove('hidden');
          }
          return;
        }
      } else {
        state.fpsLowStreakSec = 0;
      }
    }
    state.fpsRafId = requestAnimationFrame(tick);
  };
  state.fpsRafId = requestAnimationFrame(tick);
}

function resetRunStats() {
  state.runStats = {
    topSpeedMps: 0,
    minSpeedMps: Infinity,
    avgSpeedMps: 0,
    movingTimeMs: 0,
    lastSampleMs: null,
    lastDistM: 0,
    lastTraceDistM: -100,
    trace: [],
  };
}

function enterTrackHud() {
  if (!state.analysis) return;
  hideError();

  const hasAudioSupport =
    typeof AudioContext !== 'undefined' || typeof webkitAudioContext !== 'undefined' || isSpeechSupported();
  if (state.settings.voiceEnabled !== false && !hasAudioSupport) {
    showError('Audio playback is not supported in this browser. Pace notes will show on screen only.');
  }

  state.isDriving = true;
  stopPlanGpsWatch();
  state.hasFinished = false;
  state.driveStartMs = Date.now();
  state.prevCarPos = null;
  state.lastCallKey = null;
  state.lastDriveZoom = 16.5;
  state.lastZoomAtMs = 0;
  state.lastRouteColorDistM = -100;
  resetRunStats();

  const pts = state.analysis.points;
  state.currentHeadingDeg = pts.length >= 2 ? bearingDeg(pts[0], pts[Math.min(2, pts.length - 1)]) : 0;
  setMapRotation(state.currentHeadingDeg);

  el.elapsedTime.textContent = '00:00';
  if (el.wsTimer) el.wsTimer.textContent = '00:00';
  if (el.wsSpeed) el.wsSpeed.textContent = state.settings.units === 'imperial' ? '0 mph' : '0 km/h';
  const initDist = formatDistanceParts(0, state.settings.units);
  el.distanceDriven.textContent = initDist.value;
  el.distanceUnit.textContent = initDist.unit;
  el.routeRailFill.style.height = '0%';
  el.routeRailDot.style.bottom = '0%';

  el.planScreen.classList.remove('active');
  el.timesScreen.classList.remove('active');
  el.settingsScreen.classList.remove('active');
  el.bottomNav.classList.add('hidden');
  el.driveScreen.classList.add('active');
  applyMirrorMode();
  el.demoSpeedBtns.classList.toggle('hidden', !state.settings.demoMode);
  setDemoMultiplier(1);

  if (state.driveMap) {
    const startPt = pts[0];
    requestAnimationFrame(() => {
      resizeMap(state.driveMap);
      if (state.mapEngine === 'maplibre') {
        state.driveMap.jumpTo({
          center: [startPt.lng, startPt.lat],
          zoom: 17.5,
          bearing: state.currentHeadingDeg,
          pitch: state.settings.cameraTilt ?? 55,
          padding: getDriveCameraPadding(),
        });
        syncMapLibreOverlays(state.driveMap, state.driveEffectiveStyleId, true);
      } else {
        state.driveMap.setView([startPt.lat, startPt.lng], state.lastDriveZoom, { animate: false });
      }
    });
  }

  requestWakeLock();
  startFpsMonitor();

  if (state.elapsedTimerId) clearInterval(state.elapsedTimerId);
  state.elapsedTimerId = setInterval(() => {
    if (state.isDriving && !state.hasFinished) {
      const formatted = formatElapsed(Date.now() - state.driveStartMs);
      el.elapsedTime.textContent = formatted;
      if (el.wsTimer) el.wsTimer.textContent = formatted;
    }
  }, 1000);

  updateHudGpsChip(state.settings.demoMode ? 'demo' : 'none');

  if (!state.settings.demoMode) {
    state.currentDriveLog = {
      id: state.driveStartMs,
      startedAt: new Date(state.driveStartMs).toISOString(),
      routeLabel: state.routeLabel || el.destInput.value.trim() || 'Live Stage',
      fixes: [],
      calls: [],
    };
  } else {
    state.currentDriveLog = null;
  }

  state.caller = new PaceCaller({
    points: pts,
    paceNotes: state.paceNotes,
    leadSeconds: state.settings.leadSeconds,
    speechRate: state.settings.speechRate,
    voiceURI: state.settings.voiceURI,
    voiceEnabled: state.settings.voiceEnabled !== false,
    callStyle: state.settings.callStyle,
    voiceEngine: state.voiceEngine,
    isDemo: state.settings.demoMode,
    onUpdate: handleCallerUpdate,
    onSpeak: (text, note, distAtSpeak) => {
      if (state.currentDriveLog && !state.settings.demoMode) {
        state.currentDriveLog.calls.push({
          t: Date.now(),
          id: note?.id || '',
          text,
          distToCornerM: distAtSpeak ?? 0,
        });
      }
    },
    onGpsStatus: (status, accM) => {
      updateHudGpsChip(status);
      if (status !== 'lost') {
        updatePreDriveGpsChip(status, accM);
      }
    },
    onRerouteNeeded: handleReroute,
    onGpsError: (msg) => showError(msg),
    onFinish: handleRouteCompleted,
  });

  state.caller.start();

  if (state.settings.demoMode) {
    state.demoDriver = new DemoDriver(
      pts,
      state.caller,
      state.settings.demoSpeedKmh * state.demoMultiplier
    );
    state.demoDriver.start();
  }
}

function stopDrive(targetTab = 'plan') {
  state.isDriving = false;
  stopFpsMonitor();
  clearCountdownTimers();
  clearGpsWait();
  persistCurrentDriveLog();
  if (state.elapsedTimerId) {
    clearInterval(state.elapsedTimerId);
    state.elapsedTimerId = null;
  }
  if (state.demoDriver) {
    state.demoDriver.stop();
    state.demoDriver = null;
  }
  if (state.caller) {
    state.caller.stop();
    state.caller = null;
  }
  releaseWakeLock();

  el.finishModal.classList.add('hidden');
  el.driveScreen.classList.remove('active');
  el.bottomNav.classList.remove('hidden');
  switchTab(targetTab);
}

function handleRouteCompleted() {
  if (state.hasFinished) return;
  state.hasFinished = true;
  state.finishTimeMs = Date.now() - state.driveStartMs;
  persistCurrentDriveLog();

  if (state.elapsedTimerId) {
    clearInterval(state.elapsedTimerId);
    state.elapsedTimerId = null;
  }
  if (state.demoDriver) {
    state.demoDriver.stop();
    state.demoDriver = null;
  }
  if (state.caller && state.caller.watchId !== null && navigator.geolocation) {
    navigator.geolocation.clearWatch(state.caller.watchId);
    state.caller.watchId = null;
  }

  const totalDistanceM = state.analysis?.totalDistanceM || state.runStats.lastDistM || 0;
  let avgSpeedMps = 0;
  if (state.settings.demoMode) {
    // Demo runs ignore x4/x16 multiplier and record base speed.
    const baseMps = state.settings.demoSpeedKmh / 3.6;
    avgSpeedMps = baseMps;
    state.runStats.topSpeedMps = baseMps;
    state.runStats.minSpeedMps = baseMps;
  } else {
    const movingSec =
      state.runStats.movingTimeMs > 0
        ? state.runStats.movingTimeMs / 1000
        : state.finishTimeMs / 1000;
    avgSpeedMps = movingSec > 0 ? totalDistanceM / movingSec : 0;
  }

  const minSpeedMps = Number.isFinite(state.runStats.minSpeedMps)
    ? state.runStats.minSpeedMps
    : 0;
  state.runStats.avgSpeedMps = avgSpeedMps;
  state.runStats.minSpeedMps = minSpeedMps;

  if (state.settings.voiceEnabled !== false) {
    state.voiceEngine?.speakCall({ id: 'stage-complete', type: 'stage_complete', spokenText: 'Stage complete' });
  }

  renderMainCornerCard({ type: 'finish' }, 0);
  renderAfterCallCard(null, 0);
  el.routeRailFill.style.height = '100%';
  el.routeRailDot.style.bottom = '100%';

  el.finishTimeDisplay.textContent = formatTimeCentis(state.finishTimeMs);
  el.finishTopSpeed.textContent = formatSpeedText(state.runStats.topSpeedMps, state.settings.units);
  el.finishMinSpeed.textContent =
    minSpeedMps > 0 ? formatSpeedText(minSpeedMps, state.settings.units) : '—';
  el.finishAvgSpeed.textContent = formatSpeedText(avgSpeedMps, state.settings.units);
  el.finishDistance.textContent = formatDistance(totalDistanceM, state.settings.units);

  const defaultName =
    state.routeLabel ||
    el.destInput.value.trim() ||
    `Stage ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  el.finishRouteName.value = defaultName;
  el.finishModal.classList.remove('hidden');
}

function downsampleTrace(rawTrace, fallbackPoints) {
  const src = rawTrace && rawTrace.length >= 2 ? rawTrace : fallbackPoints || [];
  if (src.length < 2) return [];
  const maxPts = 56;
  const step = Math.max(1, Math.floor(src.length / maxPts));
  const out = [];
  for (let i = 0; i < src.length; i += step) {
    const p = src[i];
    out.push([
      Number(p.lat.toFixed(5)),
      Number(p.lng.toFixed(5)),
      Number((p.speedMps ?? 16).toFixed(2)),
    ]);
  }
  const last = src[src.length - 1];
  const tail = out[out.length - 1];
  if (!tail || tail[0] !== Number(last.lat.toFixed(5)) || tail[1] !== Number(last.lng.toFixed(5))) {
    out.push([
      Number(last.lat.toFixed(5)),
      Number(last.lng.toFixed(5)),
      Number((last.speedMps ?? 16).toFixed(2)),
    ]);
  }
  return out;
}

function saveCompletedRoute() {
  const rawName = el.finishRouteName.value.trim().slice(0, 60);
  const name = rawName || 'Untitled Stage';
  const waypointsCopy = state.waypoints.map((w) => ({
    lat: w.lat,
    lng: w.lng,
    name: w.name || '',
  }));

  const fallbackPts = (state.analysis?.points || []).map((p) => ({
    lat: p.lat,
    lng: p.lng,
    speedMps: state.runStats.avgSpeedMps,
  }));

  const entry = {
    id: `run-${Date.now()}`,
    name,
    routeKey: computeRouteKey(waypointsCopy, name),
    isDemo: Boolean(state.settings.demoMode),
    timeMs: state.finishTimeMs,
    timeFormatted: formatTimeCentis(state.finishTimeMs),
    distanceM: Math.round(state.analysis?.totalDistanceM || 0),
    cornersCount: state.analysis?.corners?.length || 0,
    topSpeedMps: state.runStats.topSpeedMps,
    minSpeedMps: Number.isFinite(state.runStats.minSpeedMps) ? state.runStats.minSpeedMps : 0,
    avgSpeedMps: state.runStats.avgSpeedMps,
    trace: downsampleTrace(state.runStats.trace, fallbackPts),
    waypoints: waypointsCopy,
    createdAt: new Date().toISOString(),
  };

  state.savedRoutes.unshift(entry);
  persistSavedRoutes();
  state.expandedTimeId = entry.id;
  stopDrive('times');
}

function speedToTraceColor(t) {
  // 0.0 = cyan (#38bdf8), 0.5 = amber (#f59e0b), 1.0 = red (#ef4444)
  const clamped = Math.max(0, Math.min(1, t));
  if (clamped < 0.5) {
    const k = clamped * 2;
    const r = Math.round(56 + (245 - 56) * k);
    const g = Math.round(189 + (158 - 189) * k);
    const b = Math.round(248 + (11 - 248) * k);
    return `rgb(${r},${g},${b})`;
  }
  const k = (clamped - 0.5) * 2;
  const r = Math.round(245 + (239 - 245) * k);
  const g = Math.round(158 + (68 - 158) * k);
  const b = Math.round(11 + (68 - 11) * k);
  return `rgb(${r},${g},${b})`;
}

function buildSpeedTraceSvgEl(item) {
  const pts =
    Array.isArray(item.trace) && item.trace.length >= 2
      ? item.trace.map((t) => ({ lat: t[0], lng: t[1], speedMps: t[2] || 0 }))
      : (item.waypoints || []).map((w) => ({ lat: w.lat, lng: w.lng, speedMps: item.avgSpeedMps || 16 }));

  const W = 120;
  const H = 96;
  if (pts.length < 2) {
    return createSvgEl('svg', { viewBox: `0 0 ${W} ${H}` });
  }

  const midLat = pts.reduce((s, p) => s + p.lat, 0) / pts.length;
  const cosLat = Math.cos((midLat * Math.PI) / 180) || 1;
  const proj = pts.map((p) => ({
    x: p.lng * cosLat,
    y: -p.lat,
    speedMps: p.speedMps,
  }));

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minSpd = Infinity;
  let maxSpd = -Infinity;

  for (const p of proj) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
    if (p.speedMps < minSpd) minSpd = p.speedMps;
    if (p.speedMps > maxSpd) maxSpd = p.speedMps;
  }

  const pad = 14;
  const spanX = Math.max(1e-6, maxX - minX);
  const spanY = Math.max(1e-6, maxY - minY);
  const scale = Math.min((W - pad * 2) / spanX, (H - pad * 2) / spanY);
  const offX = (W - spanX * scale) / 2;
  const offY = (H - spanY * scale) / 2;

  const mapped = proj.map((p) => ({
    x: offX + (p.x - minX) * scale,
    y: offY + (p.y - minY) * scale,
    speedMps: p.speedMps,
  }));

  const gridLines = [
    createSvgEl('line', { x1: 0, y1: 24, x2: W, y2: 24 }),
    createSvgEl('line', { x1: 0, y1: 48, x2: W, y2: 48 }),
    createSvgEl('line', { x1: 0, y1: 72, x2: W, y2: 72 }),
    createSvgEl('line', { x1: 30, y1: 0, x2: 30, y2: H }),
    createSvgEl('line', { x1: 60, y1: 0, x2: 60, y2: H }),
    createSvgEl('line', { x1: 90, y1: 0, x2: 90, y2: H }),
  ];
  const gridGroup = createSvgEl('g', { opacity: 0.16, stroke: '#ffffff', 'stroke-width': 0.6 }, gridLines);

  const hasRange = maxSpd - minSpd >= 4;
  const segEls = [];
  for (let i = 0; i < mapped.length - 1; i++) {
    const a = mapped[i];
    const b = mapped[i + 1];
    const avgSpd = (a.speedMps + b.speedMps) / 2;
    const t = hasRange
      ? (avgSpd - minSpd) / (maxSpd - minSpd)
      : i / Math.max(1, mapped.length - 2);
    const col = speedToTraceColor(t);
    segEls.push(createSvgEl('line', {
      x1: a.x.toFixed(1),
      y1: a.y.toFixed(1),
      x2: b.x.toFixed(1),
      y2: b.y.toFixed(1),
      stroke: col,
      'stroke-width': 3,
      'stroke-linecap': 'round',
    }));
  }

  const start = mapped[0];
  const end = mapped[mapped.length - 1];
  const fx = Math.min(W - 14, Math.max(8, end.x));
  const fy = Math.min(H - 6, Math.max(16, end.y));

  const startDot = createSvgEl('circle', {
    cx: start.x.toFixed(1),
    cy: start.y.toFixed(1),
    r: 3.5,
    fill: '#38bdf8',
    stroke: '#ffffff',
    'stroke-width': 1,
  });

  const flagGroup = createSvgEl('g', { transform: `translate(${fx.toFixed(1)}, ${fy.toFixed(1)})` }, [
    createSvgEl('line', { x1: 0, y1: 0, x2: 0, y2: -13, stroke: '#e5e7eb', 'stroke-width': 1.3 }),
    createSvgEl('rect', { x: 0, y: -13, width: 11, height: 7.5, fill: '#ffffff', stroke: '#111827', 'stroke-width': 0.5 }),
    createSvgEl('rect', { x: 0, y: -13, width: 3.6, height: 3.7, fill: '#111827' }),
    createSvgEl('rect', { x: 7.2, y: -13, width: 3.8, height: 3.7, fill: '#111827' }),
    createSvgEl('rect', { x: 3.6, y: -9.3, width: 3.6, height: 3.8, fill: '#111827' }),
  ]);

  return createSvgEl('svg', { viewBox: `0 0 ${W} ${H}` }, [gridGroup, ...segEls, startDot, flagGroup]);
}

function renderTimesList() {
  const list = state.savedRoutes;
  el.timesCountText.textContent = `${list.length} Run${list.length === 1 ? '' : 's'}`;
  el.timesEmpty.classList.toggle('hidden', list.length > 0);
  el.timesList.replaceChildren();

  // Only real (non-Demo) runs compete for BEST per routeKey.
  const bestByRoute = new Map();
  for (const item of list) {
    if (item.isDemo) continue;
    const key = item.routeKey || computeRouteKey(item.waypoints, item.name);
    const existing = bestByRoute.get(key);
    if (!existing || item.timeMs < existing.timeMs) {
      bestByRoute.set(key, { id: item.id, timeMs: item.timeMs });
    }
  }

  for (const item of list) {
    const key = item.routeKey || computeRouteKey(item.waypoints, item.name);
    const best = item.isDemo ? null : bestByRoute.get(key);
    const isBest = Boolean(best && best.id === item.id);
    const deltaMs = best ? item.timeMs - best.timeMs : 0;

    const li = document.createElement('li');
    li.className = 'run-card smoked-glass';

    const head = document.createElement('div');
    head.className = 'run-card-head';

    const left = document.createElement('div');
    const titleWrap = document.createElement('div');
    titleWrap.className = 'run-card-title-wrap';

    const nameEl = document.createElement('span');
    nameEl.className = 'run-card-name';
    nameEl.textContent = item.name;
    titleWrap.appendChild(nameEl);

    if (item.isDemo) {
      const demoTag = document.createElement('span');
      demoTag.className = 'tag-demo';
      demoTag.textContent = 'DEMO';
      titleWrap.appendChild(demoTag);
    }

    if (isBest) {
      const bestTag = document.createElement('span');
      bestTag.className = 'tag-best';
      bestTag.textContent = 'BEST';
      titleWrap.appendChild(bestTag);
    }

    left.appendChild(titleWrap);

    const isExpanded = state.expandedTimeId === item.id;
    const topSpd = formatSpeed(item.topSpeedMps || 0, state.settings.units);
    const minSpd = formatSpeed(item.minSpeedMps || 0, state.settings.units);
    const avgSpd = formatSpeed(item.avgSpeedMps || 0, state.settings.units);
    const distParts = formatDistanceParts(item.distanceM || 0, state.settings.units);

    if (!isExpanded) {
      const sumEl = document.createElement('div');
      sumEl.className = 'run-card-summary';
      sumEl.textContent = `Top ${topSpd.value} · Min ${minSpd.value} · Avg ${avgSpd.value} ${avgSpd.unit} · ${distParts.value} ${distParts.unit} · ${item.cornersCount || 0} corners`;
      left.appendChild(sumEl);
    }

    const timeCol = document.createElement('div');
    timeCol.className = 'run-card-time-col';
    const clockEl = document.createElement('div');
    clockEl.className = 'run-card-clock';
    clockEl.textContent = item.timeFormatted;
    timeCol.appendChild(clockEl);

    if (!item.isDemo && !isBest && deltaMs > 0) {
      const deltaEl = document.createElement('div');
      deltaEl.className = 'run-card-delta';
      deltaEl.textContent = formatDeltaTenths(deltaMs);
      timeCol.appendChild(deltaEl);
    }

    head.append(left, timeCol);
    li.appendChild(head);

    if (isExpanded) {
      const body = document.createElement('div');
      body.className = 'run-card-body';

      const grid = document.createElement('div');
      grid.className = 'run-telemetry-grid';
      const cells = [
        { label: 'TOP', val: topSpd.value, unit: topSpd.unit },
        { label: 'AVG', val: avgSpd.value, unit: avgSpd.unit },
        { label: 'DIST', val: distParts.value, unit: distParts.unit },
        { label: 'CORNERS', val: String(item.cornersCount || 0), unit: '' },
      ];
      for (const c of cells) {
        const cell = document.createElement('div');
        cell.className = 'run-stat-cell';
        const lbl = document.createElement('span');
        lbl.className = 'stat-label';
        lbl.textContent = c.label;
        const valEl = document.createElement('div');
        valEl.className = 'run-stat-val';
        valEl.append(document.createTextNode(c.val));
        const unitSpan = document.createElement('span');
        unitSpan.className = 'run-stat-unit';
        unitSpan.textContent = c.unit;
        valEl.appendChild(unitSpan);
        cell.append(lbl, valEl);
        grid.appendChild(cell);
      }

      const traceBox = document.createElement('div');
      traceBox.className = 'run-trace-box';
      traceBox.replaceChildren(buildSpeedTraceSvgEl(item));

      body.append(grid, traceBox);
      li.appendChild(body);

      const actions = document.createElement('div');
      actions.className = 'run-card-actions';

      const repeatBtn = document.createElement('button');
      repeatBtn.type = 'button';
      repeatBtn.className = 'btn btn-primary btn-repeat-matte';
      repeatBtn.textContent = 'Repeat';
      repeatBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        repeatSavedRoute(item);
      });

      const deleteBtn = document.createElement('button');
      deleteBtn.type = 'button';
      deleteBtn.className = 'btn-delete-matte';
      deleteBtn.textContent = 'Delete';
      deleteBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        deleteSavedRoute(item.id);
      });

      actions.append(repeatBtn, deleteBtn);
      li.appendChild(actions);
    }

    li.addEventListener('click', () => {
      state.expandedTimeId = state.expandedTimeId === item.id ? null : item.id;
      renderTimesList();
    });

    el.timesList.appendChild(li);
  }
}

async function repeatSavedRoute(item) {
  unlockSpeech();
  state.voiceEngine?.unlock();
  if (!item.waypoints || item.waypoints.length < 2) {
    showError('Saved route has invalid waypoints.');
    return;
  }
  state.settings.demoMode = Boolean(item.isDemo);
  saveSettings();
  state.waypoints = item.waypoints.map((w) => ({ ...w }));
  state.routeLabel = item.name;
  el.destInput.value = item.name;
  switchTab('plan');
  renderWaypointMarkers();
  const ok = await planWaypointsRoute(state.waypoints);
  if (ok) {
    runCountdownThenStart();
  }
}

function deleteSavedRoute(id) {
  state.savedRoutes = state.savedRoutes.filter((r) => r.id !== id);
  if (state.expandedTimeId === id) state.expandedTimeId = null;
  persistSavedRoutes();
  renderTimesList();
}

function setDemoMultiplier(mult) {
  state.demoMultiplier = mult;
  for (const btn of el.multButtons) {
    btn.classList.toggle('active', Number(btn.dataset.mult) === mult);
  }
  if (state.demoDriver) {
    state.demoDriver.speedKmh = state.settings.demoSpeedKmh * mult;
  }
}

function getSeverityColorClass(call) {
  if (!call || call.type === 'finish') return 'sev-blue';
  const c = call.corner;
  if (!c) return 'sev-blue';
  if (c.isJunction) return 'sev-amber';
  if (c.severity === 'hairpin' || c.severity === 1) return 'sev-red';
  if (c.severity === 2) return 'sev-orange';
  if (c.severity === 3 || c.severity === 4) return 'sev-amber';
  return 'sev-green';
}

function getTargetSpeedKmh(call) {
  if (!call || call.type === 'finish' || !call.corner) return null;
  const c = call.corner;
  if (c.isJunction) return null;
  const speeds = state.settings.cornerSpeeds || DEFAULT_SETTINGS.cornerSpeeds;
  if (c.severity === 'hairpin' || c.severity === 1) return speeds[1];
  if (c.severity >= 2 && c.severity <= 4) return speeds[c.severity];
  return null;
}

function getCallPresentation(call) {
  if (!call || call.type === 'finish') {
    return {
      dirLabel: 'Finish',
      tileLabel: 'FIN',
      modifiers: [],
      sevClass: 'sev-blue',
      arrowType: 'finish',
      targetKmh: null,
    };
  }

  const c = call.corner;
  const dirTitle = c.direction === 'right' ? 'Right' : 'Left';
  const sevClass = getSeverityColorClass(call);
  const targetKmh = getTargetSpeedKmh(call);

  if (c.isJunction) {
    return {
      dirLabel: `Junction ${dirTitle}`,
      tileLabel: 'JCT',
      modifiers: [],
      sevClass,
      arrowType: `jct-${c.direction}`,
      targetKmh: null,
    };
  }

  const tileLabel = c.severity === 'hairpin' ? 'HP' : String(c.severity);
  let arrowType = c.direction;
  if (c.severity === 'hairpin') {
    arrowType = `hp-${c.direction}`;
  } else if (c.modifiers.includes('square')) {
    arrowType = `sq-${c.direction}`;
  }

  return {
    dirLabel: c.severity === 'hairpin' ? `Hairpin ${dirTitle}` : `${dirTitle} ${c.severity}`,
    tileLabel,
    modifiers: c.modifiers,
    sevClass,
    arrowType,
    targetKmh,
  };
}

function buildArrowSvgEl(arrowType, size = 34) {
  const baseAttrs = {
    viewBox: '0 0 24 24',
    width: size,
    height: size,
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': 2.6,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
  };
  if (arrowType === 'finish') {
    return createSvgEl('svg', baseAttrs, [
      createSvgEl('path', { d: 'M12 19V5' }),
      createSvgEl('path', { d: 'M5 12l7-7 7 7' }),
    ]);
  }
  const gAttrs = arrowType.endsWith('left')
    ? { transform: 'scale(-1, 1)', 'transform-origin': '12 12' }
    : {};
  let paths;
  if (arrowType.startsWith('hp-')) {
    paths = [
      createSvgEl('path', { d: 'M5 19V9a5 5 0 0 1 10 0v9' }),
      createSvgEl('path', { d: 'M11 14l4 4 4-4' }),
    ];
  } else if (arrowType.startsWith('jct-') || arrowType.startsWith('sq-')) {
    paths = [
      createSvgEl('path', { d: 'M6 19V8h11' }),
      createSvgEl('path', { d: 'M13 4l4 4-4 4' }),
    ];
  } else {
    paths = [
      createSvgEl('path', { d: 'M6 19v-5a6 6 0 0 1 6-6h6' }),
      createSvgEl('path', { d: 'M14 4l4 4-4 4' }),
    ];
  }
  return createSvgEl('svg', baseAttrs, [createSvgEl('g', gAttrs, paths)]);
}

function getUpcomingTwoCalls(paceNotes, distAlongM) {
  const steps = [];
  for (const note of paceNotes) {
    if (note.type === 'corner') {
      steps.push({
        type: 'corner',
        corner: note.corner,
        entryDist: note.corner.entryDist,
        exitDist: note.corner.exitDist,
      });
      const linkedList = note.linkedCorners || (note.linkedCorner ? [note.linkedCorner] : []);
      for (const lc of linkedList) {
        steps.push({
          type: 'corner',
          corner: lc,
          entryDist: lc.entryDist,
          exitDist: lc.exitDist,
        });
      }
    } else if (note.type === 'finish') {
      steps.push({
        type: 'finish',
        entryDist: note.entryDist,
        exitDist: note.exitDist,
      });
    }
  }

  const upcoming = steps.filter((s) => distAlongM <= s.exitDist + 5);
  return {
    first: upcoming[0] || { type: 'finish', entryDist: distAlongM, exitDist: distAlongM },
    second: upcoming[1] || null,
  };
}

function renderMainCornerCard(call, distAlongM) {
  const callKey = `${call?.type || 'none'}-${Math.round(call?.entryDist || 0)}`;
  if (state.lastCallKey && state.lastCallKey !== callKey) {
    el.nextCallCard.classList.remove('card-swap');
    void el.nextCallCard.offsetWidth;
    el.nextCallCard.classList.add('card-swap');
  }
  state.lastCallKey = callKey;

  const pres = getCallPresentation(call);
  const swapClass = el.nextCallCard.classList.contains('card-swap') ? ' card-swap' : '';
  el.nextCallCard.className = `pacenote-card smoked-glass ${pres.sevClass}${swapClass}`;
  const tileLbl = document.createElement('span');
  tileLbl.className = 'turn-tile-label';
  tileLbl.textContent = pres.tileLabel;
  el.nextCornerTile.replaceChildren(buildArrowSvgEl(pres.arrowType, 34), tileLbl);
  el.nextCallDir.textContent = pres.dirLabel;

  if (pres.targetKmh !== null) {
    el.nextTargetSpeed.textContent = formatKmhInUnits(pres.targetKmh, state.settings.units);
    el.nextTargetSpeed.classList.remove('hidden');
  } else {
    el.nextTargetSpeed.classList.add('hidden');
  }

  el.nextCallMods.replaceChildren();
  for (const mod of pres.modifiers) {
    const tag = document.createElement('span');
    tag.className = 'mod-tag';
    tag.textContent = mod;
    el.nextCallMods.appendChild(tag);
  }

  const distM = Math.max(0, (call?.entryDist || 0) - distAlongM);
  el.nextCallDist.textContent = formatCallMeters(distM, state.settings.units);

  const pct = Math.max(0, Math.min(100, ((300 - distM) / 300) * 100));
  el.nextCallProgress.style.width = `${pct.toFixed(1)}%`;
  el.nextCallDot.style.left = `${pct.toFixed(1)}%`;
}

function renderAfterCallCard(call, distAlongM) {
  if (!call) {
    el.afterCallCard.className = 'next-pill smoked-glass sev-blue';
    el.afterCornerChip.replaceChildren();
    el.afterCallText.textContent = '—';
    el.afterCallDist.textContent = '—';
    return;
  }
  const pres = getCallPresentation(call);
  el.afterCallCard.className = `next-pill smoked-glass ${pres.sevClass}`;
  const chipLbl = document.createElement('span');
  chipLbl.textContent = pres.tileLabel;
  el.afterCornerChip.replaceChildren(buildArrowSvgEl(pres.arrowType, 14), chipLbl);
  el.afterCallText.textContent = pres.modifiers.length
    ? `${pres.dirLabel} ${pres.modifiers.join(' ')}`
    : pres.dirLabel;
  const distM = Math.max(0, call.entryDist - distAlongM);
  el.afterCallDist.textContent = formatCallMeters(distM, state.settings.units);
}

function buildUpcomingCallChips(paceNotes, distAlongM) {
  const chips = [];
  for (const note of paceNotes || []) {
    if (chips.length >= 3) break;
    if (note.type === 'corner' && note.corner) {
      if (note.corner.exitDist + 5 >= distAlongM) {
        const fmt = formatCornerCall(note.corner, state.settings.callStyle);
        chips.push({ label: fmt.shortText, sevClass: getSeverityColorClass({ corner: note.corner }) });
      }
      const linked = note.linkedCorners || (note.linkedCorner ? [note.linkedCorner] : []);
      for (const lc of linked) {
        if (chips.length >= 3) break;
        if (lc.exitDist + 5 >= distAlongM) {
          const fmt = formatCornerCall(lc, state.settings.callStyle);
          chips.push({ label: fmt.shortText, sevClass: getSeverityColorClass({ corner: lc }) });
        }
      }
      const gapMatch = /\u00b7\s*(\d+)\s*$/.exec(note.shortText || '');
      if (gapMatch && chips.length < 3 && note.exitDist + 5 >= distAlongM) {
        chips.push({ label: gapMatch[1], sevClass: 'sev-blue' });
      }
    } else if (note.type === 'straight' && note.exitDist - 25 >= distAlongM) {
      chips.push({ label: note.shortText, sevClass: 'sev-blue' });
    } else if (note.type === 'finish' && note.exitDist >= distAlongM) {
      chips.push({ label: 'FINISH', sevClass: 'sev-blue' });
    }
  }
  return chips.slice(0, 3);
}

function renderCallRibbon(paceNotes, distAlongM) {
  if (!el.callRibbon) return;
  if (state.settings.showCallText === false) {
    el.callRibbon.classList.add('hidden');
    el.callRibbon.replaceChildren();
    return;
  }
  const chips = buildUpcomingCallChips(paceNotes, distAlongM);
  el.callRibbon.replaceChildren();
  for (const ch of chips) {
    const span = document.createElement('span');
    span.className = `call-ribbon-chip ${ch.sevClass}`;
    span.textContent = ch.label;
    el.callRibbon.appendChild(span);
  }
  el.callRibbon.classList.toggle('hidden', chips.length === 0);
}

function renderWindscreenHud(first, second, info, spd) {
  if (!el.windscreenHud || !isWindscreenHudActive()) return;

  const p1 = getCallPresentation(first);
  if (el.wsMainTile) {
    el.wsMainTile.className = `ws-main-tile ${p1.sevClass}`;
    const numSpan = document.createElement('span');
    numSpan.className = 'ws-sev-num';
    numSpan.textContent = p1.tileLabel;
    el.wsMainTile.replaceChildren(buildArrowSvgEl(p1.arrowType, 44), numSpan);
  }
  if (el.wsMainDist) {
    const d1 = Math.max(0, (first?.entryDist || 0) - info.distAlongM);
    el.wsMainDist.textContent = formatCallMeters(d1, state.settings.units);
  }

  if (second) {
    const p2 = getCallPresentation(second);
    el.wsNextGroup?.classList.remove('hidden');
    if (el.wsNextGroup) el.wsNextGroup.className = `ws-next-group ${p2.sevClass}`;
    if (el.wsNextTile) {
      const nextLbl = document.createElement('span');
      nextLbl.textContent = p2.tileLabel;
      el.wsNextTile.replaceChildren(buildArrowSvgEl(p2.arrowType, 22), nextLbl);
    }
    if (el.wsNextDist) {
      const d2 = Math.max(0, second.entryDist - info.distAlongM);
      el.wsNextDist.textContent = formatCallMeters(d2, state.settings.units);
    }
  } else {
    el.wsNextGroup?.classList.add('hidden');
  }

  if (el.wsSpeed && spd) {
    el.wsSpeed.textContent = `${spd.value} ${spd.unit}`;
  }

  if (el.wsRouteSvg && state.analysis?.points) {
    const paths = buildHeadingUpRouteSvgPaths(
      state.analysis.points,
      state.analysis.corners,
      info.carPos,
      state.currentHeadingDeg,
      info.distAlongM,
      600,
      state.settings.routeColorMode === 'orange' ? 'orange' : 'difficulty'
    );
    const svgNodes = paths.map((seg) =>
      createSvgEl('path', {
        d: seg.d,
        stroke: seg.color,
        'stroke-width': 4,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        fill: 'none',
      })
    );
    svgNodes.push(createSvgEl('polygon', { points: '120,173 113,189 120,185 127,189', fill: '#ffffff' }));
    el.wsRouteSvg.replaceChildren(...svgNodes);
  }
}

function computeRouteHeading(distAlongM, fallbackPos) {
  const pts = state.analysis?.points || [];
  if (pts.length >= 2) {
    let idx = pts.findIndex((p) => p.dist >= distAlongM);
    if (idx < 0) idx = pts.length - 1;
    const aheadIdx = Math.min(pts.length - 1, idx + 2);
    const backIdx = Math.max(0, aheadIdx - 2);
    if (aheadIdx > backIdx) {
      return bearingDeg(pts[backIdx], pts[aheadIdx]);
    }
  }
  if (state.prevCarPos && fallbackPos) {
    return bearingDeg(state.prevCarPos, fallbackPos);
  }
  return state.currentHeadingDeg;
}

function updateRunStats(info) {
  const now = Date.now();
  const effectiveSpeedMps = state.settings.demoMode
    ? info.speedMps / Math.max(1, state.demoMultiplier)
    : info.speedMps;

  if (state.runStats.lastSampleMs !== null) {
    const dtMs = Math.max(0, Math.min(3000, now - state.runStats.lastSampleMs));
    if (effectiveSpeedMps >= MIN_MOVING_SPEED_MPS) {
      state.runStats.movingTimeMs += dtMs;
    }
  }
  state.runStats.lastSampleMs = now;
  state.runStats.lastDistM = info.distAlongM;

  if (effectiveSpeedMps > state.runStats.topSpeedMps) {
    state.runStats.topSpeedMps = effectiveSpeedMps;
  }
  if (effectiveSpeedMps >= MIN_MOVING_SPEED_MPS && effectiveSpeedMps < state.runStats.minSpeedMps) {
    state.runStats.minSpeedMps = effectiveSpeedMps;
  }

  if (info.carPos && info.distAlongM - state.runStats.lastTraceDistM >= 20) {
    state.runStats.lastTraceDistM = info.distAlongM;
    state.runStats.trace.push({
      lat: info.carPos.lat,
      lng: info.carPos.lng,
      speedMps: effectiveSpeedMps,
    });
  }
}

function computeAdaptiveZoom(speedMps) {
  const speedKmh = (Number(speedMps) || 0) * 3.6;
  if (speedKmh <= 40) return 17.5;
  if (speedKmh >= 100) return 15.5;
  const raw = 17.5 - ((speedKmh - 40) / 60) * 2.0;
  return Math.round(raw * 20) / 20;
}

function handleCallerUpdate(info) {
  if (state.hasFinished) return;

  if (!info.isDeadReckoned) {
    updateRunStats(info);
    if (state.currentDriveLog && !state.settings.demoMode && info.carPos) {
      state.currentDriveLog.fixes.push({
        t: Date.now(),
        lat: Number(info.carPos.lat.toFixed(6)),
        lon: Number(info.carPos.lng.toFixed(6)),
        acc: info.accuracyM !== null ? Math.round(info.accuracyM) : null,
        speed: Number(info.speedMps.toFixed(2)),
        idx: info.snapIndex ?? 0,
      });
    }
  }

  const { first, second } = getUpcomingTwoCalls(state.paceNotes, info.distAlongM);
  renderMainCornerCard(first, info.distAlongM);
  renderAfterCallCard(second, info.distAlongM);
  renderCallRibbon(state.paceNotes, info.distAlongM);

  const totalDist = Math.max(1, state.analysis?.totalDistanceM || 1);
  const railPct = Math.max(0, Math.min(100, (info.distAlongM / totalDist) * 100));
  el.routeRailFill.style.height = `${railPct.toFixed(1)}%`;
  el.routeRailDot.style.bottom = `${railPct.toFixed(1)}%`;

  const displayedSpeedMps = state.settings.demoMode
    ? info.speedMps / Math.max(1, state.demoMultiplier)
    : info.speedMps;
  const spd = formatSpeed(displayedSpeedMps, state.settings.units);
  el.currentSpeed.textContent = String(spd.value);
  el.speedUnit.textContent = spd.unit;

  renderWindscreenHud(first, second, info, spd);

  const distParts = formatDistanceParts(info.distAlongM, state.settings.units);
  el.distanceDriven.textContent = distParts.value;
  el.distanceUnit.textContent = distParts.unit;

  if (info.carPos && state.driveMap) {
    const targetHeading =
      info.movementHeadingDeg !== null && info.movementHeadingDeg !== undefined
        ? info.movementHeadingDeg
        : computeRouteHeading(info.distAlongM, info.carPos);
    state.currentHeadingDeg = smoothAngleDeg(state.currentHeadingDeg, targetHeading, 0.4);
    state.prevCarPos = info.carPos;

    setMapRotation(state.currentHeadingDeg);

    const targetZoom = computeAdaptiveZoom(displayedSpeedMps);
    if (state.mapEngine === 'maplibre') {
      const fwdGeo = buildForwardGeoJson(state.analysis?.points, info.distAlongM);
      state.driveMap.getSource?.('rally-forward')?.setData(fwdGeo);
      if (Math.abs(info.distAlongM - state.lastRouteColorDistM) >= 15) {
        state.lastRouteColorDistM = info.distAlongM;
        const routeGeo = buildRouteGeoJson(
          state.analysis?.points,
          state.analysis?.corners,
          state.driveEffectiveStyleId,
          true,
          info.distAlongM
        );
        state.driveMap.getSource?.('rally-route')?.setData(routeGeo);
      }
      state.driveMap.easeTo({
        center: [info.carPos.lng, info.carPos.lat],
        bearing: state.currentHeadingDeg,
        pitch: state.settings.cameraTilt ?? 55,
        zoom: targetZoom,
        padding: getDriveCameraPadding(),
        duration: 900,
        easing: (t) => t,
      });
    } else {
      const now = Date.now();
      if (Math.abs(targetZoom - state.lastDriveZoom) >= 0.25 && now - state.lastZoomAtMs > 900) {
        state.lastDriveZoom = targetZoom;
        state.lastZoomAtMs = now;
        state.driveMap.setView([info.carPos.lat, info.carPos.lng], targetZoom, { animate: true });
      } else {
        state.driveMap.panTo([info.carPos.lat, info.carPos.lng], { animate: false });
      }
    }
  }
}

async function handleReroute(currentPos) {
  if (!state.waypoints.length || !state.isDriving) return;
  const remainingWaypoints = [currentPos, state.waypoints[state.waypoints.length - 1]];
  try {
    const { rawPoints, steps } = await fetchOsrmWaypoints(remainingWaypoints);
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
  }
}

async function handleTryDemo() {
  unlockSpeech();
  state.voiceEngine?.unlock();
  state.settings.demoMode = true;
  saveSettings();
  syncSettingsUI();

  if (state.analysis) {
    runCountdownThenStart();
    return;
  }

  el.tryDemoBtn.disabled = true;
  state.waypoints = DEMO_STAGE_WAYPOINTS.map((w) => ({ ...w }));
  state.routeLabel = 'Col de Turini (Demo Stage)';
  el.destInput.value = state.routeLabel;
  renderWaypointMarkers();
  const ok = await planWaypointsRoute(state.waypoints);
  el.tryDemoBtn.disabled = false;
  if (ok) {
    runCountdownThenStart();
  }
}

function bindEvents() {
  el.errorClose.addEventListener('click', hideError);
  el.swUpdateBanner?.addEventListener('click', () => {
    if (state.waitingSw) {
      state.waitingSw.postMessage({ type: 'SKIP_WAITING' });
    } else {
      window.location.reload();
    }
  });
  el.checkVoiceChip?.addEventListener('click', () => testVoice('right three, eighty, left five tightens to two'));
  el.testVoiceBtn?.addEventListener('click', () => testVoice());
  el.exportLogBtn?.addEventListener('click', exportLatestDriveLog);
  el.exportLogCancelBtn?.addEventListener('click', () => el.exportLogModal?.classList.add('hidden'));
  el.exportLogConfirmBtn?.addEventListener('click', performDriveLogDownload);
  el.deleteLogsBtn?.addEventListener('click', deleteAllDriveLogs);
  el.showTutorialBtn?.addEventListener('click', () => openTutorial(0));
  el.creditsBtn?.addEventListener('click', () => el.creditsModal?.classList.remove('hidden'));
  el.creditsCloseBtn?.addEventListener('click', () => el.creditsModal?.classList.add('hidden'));
  el.safetyNoticeBtn?.addEventListener('click', () => el.disclaimerModal?.classList.remove('hidden'));
  el.tutSkipBtn?.addEventListener('click', () => closeTutorial(true));
  el.tutBackBtn?.addEventListener('click', () => {
    if (tutorialStepIndex > 0) {
      tutorialStepIndex--;
      renderTutorialStep();
    }
  });
  el.tutNextBtn?.addEventListener('click', () => {
    if (tutorialStepIndex < TUTORIAL_STEPS.length - 1) {
      tutorialStepIndex++;
      renderTutorialStep();
    } else {
      closeTutorial(true);
    }
  });

  for (const btn of el.navButtons) {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  }

  el.planZoomIn.addEventListener('click', () => state.planMap?.zoomIn());
  el.planZoomOut.addEventListener('click', () => state.planMap?.zoomOut());
  el.gpsOrbBtn.addEventListener('click', handleGpsOrbTap);
  el.startHereBtn?.addEventListener('click', handleStartFromHere);

  el.undoWpBtn.addEventListener('click', undoWaypoint);
  el.calcRouteBtn.addEventListener('click', () => planWaypointsRoute(state.waypoints));

  el.destInput.addEventListener('pointerdown', (e) => {
    if (isDrivingLocked()) {
      e.preventDefault();
      el.destInput.blur();
      el.lockModal?.classList.remove('hidden');
    }
  });

  el.destInput.addEventListener('click', () => {
    if (isDrivingLocked()) {
      el.destInput.blur();
      el.lockModal?.classList.remove('hidden');
    }
  });

  el.destInput.addEventListener('focus', () => {
    if (isDrivingLocked()) {
      el.destInput.blur();
      el.lockModal?.classList.remove('hidden');
    }
  });

  el.destInput.addEventListener('input', () => {
    if (isDrivingLocked()) return;
    clearTimeout(state.searchTimer);
    const query = el.destInput.value.trim();
    if (query.length < 3) {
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

  for (const btn of el.routeColorButtons || []) {
    btn.addEventListener('click', () => {
      state.settings.routeColorMode = btn.dataset.routeColor === 'orange' ? 'orange' : 'difficulty';
      saveSettings();
      syncSettingsUI();
      if (state.analysis) {
        renderRouteOnMaps(state.analysis);
      }
    });
  }

  el.autoDayNightToggle?.addEventListener('change', () => {
    state.settings.autoDayNight = el.autoDayNightToggle.checked;
    saveSettings();
    refreshActiveMapStyles();
  });

  el.mirrorHudToggle?.addEventListener('change', () => {
    state.settings.mirrorHudBlack = el.mirrorHudToggle.checked;
    saveSettings();
    refreshActiveMapStyles();
  });

  el.buildings3dToggle?.addEventListener('change', () => {
    state.settings.buildings3d = el.buildings3dToggle.checked;
    state.perfDowngraded = false;
    el.mapPerfNote?.classList.add('hidden');
    saveSettings();
    refreshActiveMapStyles();
  });

  el.cameraTiltSlider?.addEventListener('input', () => {
    const tilt = Math.max(30, Math.min(65, Number(el.cameraTiltSlider.value) || 55));
    state.settings.cameraTilt = tilt;
    if (el.cameraTiltVal) el.cameraTiltVal.textContent = `${tilt}\u00b0`;
    updateSliderFill(el.cameraTiltSlider);
    saveSettings();
    if (state.mapEngine === 'maplibre' && state.driveMap) {
      state.driveMap.easeTo({ pitch: tilt, duration: 250 });
    }
  });

  for (const btn of el.hudLayoutButtons || []) {
    btn.addEventListener('click', () => {
      state.settings.hudLayout = btn.dataset.hudLayout === 'windscreen' ? 'windscreen' : 'map';
      saveSettings();
      syncSettingsUI();
    });
  }

  el.autoWindscreenMirrorToggle?.addEventListener('change', () => {
    state.settings.autoWindscreenMirror = el.autoWindscreenMirrorToggle.checked;
    saveSettings();
    applyHudLayoutAndBrightness();
  });

  el.hudBrightnessSlider?.addEventListener('input', () => {
    const pct = Math.max(30, Math.min(100, Number(el.hudBrightnessSlider.value) || 100));
    state.settings.hudBrightness = pct;
    if (el.hudBrightnessVal) el.hudBrightnessVal.textContent = `${pct}%`;
    updateSliderFill(el.hudBrightnessSlider);
    applyHudLayoutAndBrightness();
    saveSettings();
  });

  el.wsStopBtn?.addEventListener('click', () => stopDrive('plan'));

  el.oledModeToggle.addEventListener('change', () => {
    state.settings.oledMode = el.oledModeToggle.checked;
    saveSettings();
    applyOledMode();
  });

  el.mirrorModeToggle.addEventListener('change', () => {
    state.settings.mirrorMode = el.mirrorModeToggle.checked;
    saveSettings();
    applyMirrorMode();
  });

  el.hudMirrorBtn.addEventListener('click', () => {
    state.settings.mirrorMode = !state.settings.mirrorMode;
    saveSettings();
    applyMirrorMode();
  });

  for (const btn of el.unitsButtons) {
    btn.addEventListener('click', () => {
      state.settings.units = btn.dataset.units;
      saveSettings();
      syncSettingsUI();
      rebuildPaceNotes();
      renderSummaryAndDebug();
      renderTimesList();
    });
  }

  el.voiceCalloutsToggle.addEventListener('change', () => {
    state.settings.voiceEnabled = el.voiceCalloutsToggle.checked;
    saveSettings();
    syncSettingsUI();
    rebuildPaceNotes();
    if (!state.settings.voiceEnabled) {
      state.voiceEngine?.stop();
      if (isSpeechSupported()) {
        window.speechSynthesis.cancel();
      }
    }
  });

  el.showCallTextToggle?.addEventListener('change', () => {
    state.settings.showCallText = el.showCallTextToggle.checked;
    saveSettings();
    renderCallRibbon(state.paceNotes, state.caller?.currentDistM || 0);
  });

  for (const btn of el.timingButtons) {
    btn.addEventListener('click', () => {
      state.settings.leadSeconds = Number(btn.dataset.lead);
      saveSettings();
      syncSettingsUI();
      rebuildPaceNotes();
    });
  }

  for (const btn of el.voiceStyleButtons) {
    btn.addEventListener('click', () => {
      state.settings.voiceStyle = btn.dataset.style;
      saveSettings();
      syncSettingsUI();
    });
  }

  el.voiceVolumeSlider?.addEventListener('input', () => {
    const pct = Math.max(0, Math.min(100, Number(el.voiceVolumeSlider.value) || 0));
    state.settings.voiceVolume = pct / 100;
    if (el.voiceVolumeVal) el.voiceVolumeVal.textContent = `${pct}%`;
    updateSliderFill(el.voiceVolumeSlider);
    state.voiceEngine?.setSettings({ volume: state.settings.voiceVolume });
    saveSettings();
  });

  el.voiceLangSelect?.addEventListener('change', () => {
    state.settings.voiceLang = el.voiceLangSelect.value;
    saveSettings();
  });

  el.passengerModeToggle?.addEventListener('change', () => {
    if (el.passengerModeToggle.checked) {
      el.passengerModeToggle.checked = false;
      el.passengerModal?.classList.remove('hidden');
    } else {
      state.passengerMode = false;
      applyDrivingLockUI();
    }
  });

  el.passengerCancelBtn?.addEventListener('click', () => {
    state.passengerMode = false;
    if (el.passengerModeToggle) el.passengerModeToggle.checked = false;
    el.passengerModal?.classList.add('hidden');
    applyDrivingLockUI();
  });

  el.passengerConfirmBtn?.addEventListener('click', () => {
    state.passengerMode = true;
    if (el.passengerModeToggle) el.passengerModeToggle.checked = true;
    el.passengerModal?.classList.add('hidden');
    applyDrivingLockUI();
  });

  el.lockOkBtn?.addEventListener('click', () => {
    el.lockModal?.classList.add('hidden');
  });

  el.lockVoiceBtn?.addEventListener('click', () => {
    el.lockModal?.classList.add('hidden');
    openVoiceSearch();
  });

  for (const item of el.cornerSliders) {
    item.input.addEventListener('input', () => {
      const kmh = Number(item.input.value);
      state.settings.cornerSpeeds[item.sev] = kmh;
      item.valEl.textContent = formatKmhInUnits(kmh, state.settings.units);
      updateSliderFill(item.input);
      saveSettings();
    });
  }

  for (const btn of el.multButtons) {
    btn.addEventListener('click', () => setDemoMultiplier(Number(btn.dataset.mult)));
  }

  el.startBtn.addEventListener('click', () => {
    state.settings.demoMode = false;
    saveSettings();
    waitForAccurateGpsThenCountdown();
  });
  el.tryDemoBtn.addEventListener('click', handleTryDemo);
  el.countdownCancel.addEventListener('click', cancelCountdown);
  el.stopBtn.addEventListener('click', () => stopDrive('plan'));
  el.finishCancelBtn.addEventListener('click', () => stopDrive('plan'));
  el.finishSaveBtn.addEventListener('click', saveCompletedRoute);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      if (state.isDriving) {
        requestWakeLock();
      } else if (state.activeTab === 'plan' && state.gpsGranted) {
        startPlanGpsWatch();
      }
    } else {
      stopPlanGpsWatch();
      stopBackgroundLockMonitor();
      stopActiveRecognition();
    }
  });

  window.addEventListener('pagehide', () => {
    stopPlanGpsWatch();
    stopBackgroundLockMonitor();
    stopActiveRecognition();
  });

  if (isSpeechSupported()) {
    window.speechSynthesis.addEventListener('voiceschanged', refreshPreDriveChips);
  }
}

function bootstrap() {
  window.__rallyBooted = true;
  window.addEventListener('error', (event) => {
    showMapFallbackError(event.message || 'Unexpected error occurred.');
  });
  window.addEventListener('unhandledrejection', (event) => {
    const msg = event.reason?.message || String(event.reason || 'Unexpected async error.');
    showError(msg);
  });

  state.voiceEngine = new VoiceEngine({
    voiceId: state.settings.voiceId || getDefaultVoiceId(),
    style: state.settings.voiceStyle || DEFAULT_VOICE_STYLE,
    volume: state.settings.voiceVolume ?? 1.0,
    enabled: state.settings.voiceEnabled !== false,
    speechRate: state.settings.speechRate,
    onFallbackSpeech: (text) => speakWebSpeechFallback(text),
    onFallbackNotice: () => {
      if (!state.fallbackNoticeShown) {
        state.fallbackNoticeShown = true;
        showError('Voice pack unavailable — using device speech fallback.');
      }
    },
  });

  renderMapStylePicker();
  renderVoicePicker();
  syncSettingsUI();
  bindEvents();
  initDisclaimer();
  initVoiceSearch();
  refreshPreDriveChips();
  renderWaypointMarkers();
  renderTimesList();
  registerServiceWorker();
  initMapsAndSearch();
}

try {
  bootstrap();
} catch (err) {
  showMapFallbackError(err?.message || 'Failed to initialize RallyCall.');
}
