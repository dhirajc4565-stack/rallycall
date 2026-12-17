import { haversineMeters, formatCornerCall } from './corners.js';

export const CALLER_CONFIG = {
  DEFAULT_LEAD_SECONDS: 6,
  MIN_LEAD_METERS: 80,
  OFF_ROUTE_THRESHOLD_M: 40,
  OFF_ROUTE_DURATION_MS: 5000,
  REROUTE_COOLDOWN_MS: 15000,
  PASS_GRACE_M: 12,
  MAX_GPS_ACCURACY_M: 50,
  GOOD_GPS_ACCURACY_M: 20,
  PRECISE_OFF_ACCURACY_M: 1000,
  SNAP_BACK_M: 50,
  SNAP_AHEAD_M: 300,
  MAX_BACKWARD_M: 20,
  GPS_LOST_WARN_MS: 5000,
  GPS_STALE_MUTE_MS: 15000,
  DR_TICK_MS: 200,
};

export function isSpeechSupported() {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function getAvailableVoices() {
  if (!isSpeechSupported()) return [];
  return window.speechSynthesis.getVoices() || [];
}

export function playFallbackBeep(count = 2) {
  if (typeof window === 'undefined') return false;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return false;
  try {
    const ctx = new AudioCtx();
    for (let i = 0; i < count; i++) {
      const start = ctx.currentTime + i * 0.16;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(i === 0 ? 880 : 1046, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.18, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.12);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.13);
    }
    setTimeout(() => ctx.close().catch(() => {}), count * 200 + 200);
    return true;
  } catch {
    return false;
  }
}

export function unlockSpeech() {
  if (!isSpeechSupported()) return;
  try {
    const u = new SpeechSynthesisUtterance(' ');
    u.volume = 0;
    u.rate = 2;
    window.speechSynthesis.speak(u);
  } catch {
    // Ignore unlock failures on restricted devices.
  }
}

function calcBearingDeg(a, b) {
  const toRad = Math.PI / 180;
  const lat1 = a.lat * toRad;
  const lat2 = b.lat * toRad;
  const dLng = (b.lng - a.lng) * toRad;
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

export function sampleRouteAtDist(points, distM) {
  if (!points || points.length === 0) return null;
  if (distM <= points[0].dist) return { lat: points[0].lat, lng: points[0].lng, index: 0 };
  const last = points[points.length - 1];
  if (distM >= last.dist) return { lat: last.lat, lng: last.lng, index: points.length - 1 };

  let lo = 0;
  let hi = points.length - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (points[mid].dist <= distM) lo = mid;
    else hi = mid;
  }
  const p0 = points[lo];
  const p1 = points[hi];
  const span = p1.dist - p0.dist;
  const t = span > 1e-6 ? Math.max(0, Math.min(1, (distM - p0.dist) / span)) : 0;
  return {
    lat: p0.lat + (p1.lat - p0.lat) * t,
    lng: p0.lng + (p1.lng - p0.lng) * t,
    index: lo,
  };
}

/**
 * Snap a { lat, lng } GPS coordinate to the nearest point on the resampled route
 * within [lastDist - 50 m, lastDist + 300 m] once initialized.
 */
export function snapToRoute(pos, points, hintIndex = 0, allowFullSearch = false) {
  if (!points || points.length === 0) {
    return { index: 0, distAlongM: 0, offRouteM: Infinity, point: pos };
  }

  const hintDist = points[Math.min(points.length - 1, Math.max(0, hintIndex))]?.dist || 0;
  const minDist = allowFullSearch ? 0 : Math.max(0, hintDist - CALLER_CONFIG.SNAP_BACK_M);
  const maxDist = allowFullSearch ? Infinity : hintDist + CALLER_CONFIG.SNAP_AHEAD_M;

  let bestIdx = Math.min(points.length - 1, Math.max(0, hintIndex));
  let bestDist = Infinity;

  for (let i = 0; i < points.length; i++) {
    const dAlong = points[i].dist;
    if (dAlong < minDist) continue;
    if (dAlong > maxDist) break;
    const d = haversineMeters(pos, points[i]);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }

  return {
    index: bestIdx,
    distAlongM: points[bestIdx].dist,
    offRouteM: bestDist,
    point: points[bestIdx],
  };
}

export class PaceCaller {
  constructor(options = {}) {
    this.points = options.points || [];
    this.paceNotes = options.paceNotes || [];
    this.leadSeconds = options.leadSeconds ?? CALLER_CONFIG.DEFAULT_LEAD_SECONDS;
    this.speechRate = options.speechRate ?? 1.05;
    this.voiceURI = options.voiceURI || '';
    this.voiceEnabled = options.voiceEnabled ?? true;
    this.callStyle = options.callStyle || 'rally';
    this.voiceEngine = options.voiceEngine || null;
    this.isDemo = Boolean(options.isDemo);

    this.onUpdate = options.onUpdate || (() => {});
    this.onSpeak = options.onSpeak || (() => {});
    this.onRerouteNeeded = options.onRerouteNeeded || (() => {});
    this.onFinish = options.onFinish || (() => {});
    this.onGpsError = options.onGpsError || (() => {});
    this.onGpsStatus = options.onGpsStatus || (() => {});

    this.spokenIds = new Set();
    this.speechQueue = [];
    this.isSpeaking = false;
    this.lastSnapIndex = 0;
    this.hasInitialSnap = false;
    this.currentDistM = 0;
    this.maxDistAlongM = 0;
    this.lastPos = null;
    this.lastTimestamp = null;
    this.lastValidFixMs = null;
    this.filteredSpeedMps = 0;
    this.hasSpeedSample = false;
    this.movementHeadingDeg = null;
    this.gpsStatus = this.isDemo ? 'demo' : 'none';
    this.gpsLost = false;
    this.offRouteSinceMs = null;
    this.lastRerouteMs = 0;
    this.isRerouting = false;
    this.active = false;
    this.watchId = null;
    this.drTimerId = null;
    this.lastDrTickMs = 0;
    this.lastSpokenText = '';
  }

  setSettings({ leadSeconds, speechRate, voiceURI, voiceEnabled, callStyle, voiceEngine }) {
    if (leadSeconds !== undefined) this.leadSeconds = leadSeconds;
    if (speechRate !== undefined) this.speechRate = speechRate;
    if (voiceURI !== undefined) this.voiceURI = voiceURI;
    if (voiceEnabled !== undefined) this.voiceEnabled = voiceEnabled;
    if (callStyle !== undefined) this.callStyle = callStyle;
    if (voiceEngine !== undefined) this.voiceEngine = voiceEngine;
  }

  updateRoute(points, paceNotes, keepStarted = true) {
    this.points = points || [];
    this.paceNotes = paceNotes || [];
    this.lastSnapIndex = 0;
    this.hasInitialSnap = false;
    this.currentDistM = 0;
    this.maxDistAlongM = 0;
    this.offRouteSinceMs = null;
    this.isRerouting = false;
    this.speechQueue = [];
    this.spokenIds = new Set();
    if (keepStarted) {
      this.spokenIds.add('start');
    }
  }

  start() {
    this.active = true;
    this.spokenIds.clear();
    this.speechQueue = [];
    this.isSpeaking = false;
    this.lastSnapIndex = 0;
    this.hasInitialSnap = false;
    this.currentDistM = 0;
    this.maxDistAlongM = 0;
    this.lastPos = null;
    this.lastTimestamp = null;
    this.lastValidFixMs = Date.now();
    this.filteredSpeedMps = 0;
    this.hasSpeedSample = false;
    this.movementHeadingDeg = null;
    this.gpsStatus = this.isDemo ? 'demo' : 'none';
    this.gpsLost = false;
    this.offRouteSinceMs = null;
    this.lastRerouteMs = 0;
    this.isRerouting = false;

    if (isSpeechSupported()) {
      window.speechSynthesis.cancel();
    }
    this.voiceEngine?.stop();
    this.voiceEngine?.unlock();

    const startNote = this.paceNotes.find((n) => n.type === 'start');
    if (startNote) {
      this.spokenIds.add(startNote.id);
      this.enqueueSpeech(startNote, startNote.spokenText);
    }

    if (!this.isDemo) {
      this.startWatchPosition();
      this.startDeadReckoning();
    }
  }

  stop() {
    this.active = false;
    if (this.watchId !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(this.watchId);
      this.watchId = null;
    }
    if (this.drTimerId !== null) {
      clearInterval(this.drTimerId);
      this.drTimerId = null;
    }
    this.speechQueue = [];
    this.isSpeaking = false;
    if (isSpeechSupported()) {
      window.speechSynthesis.cancel();
    }
    this.voiceEngine?.stop();
  }

  startWatchPosition() {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      this.gpsStatus = 'none';
      this.onGpsStatus('none', null);
      this.onGpsError('Geolocation is not supported by this browser.');
      return;
    }
    this.watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const acc = pos.coords.accuracy;
        const nowMs = pos.timestamp || Date.now();
        if (typeof acc === 'number' && acc > CALLER_CONFIG.PRECISE_OFF_ACCURACY_M) {
          this.gpsStatus = 'none';
          this.onGpsStatus('none', acc);
          this.onGpsError('Precise location is off. Turn on Precise Location for your browser in phone settings.');
          return;
        }
        if (typeof acc === 'number' && acc > CALLER_CONFIG.MAX_GPS_ACCURACY_M) {
          return;
        }

        const status = typeof acc === 'number' && acc < CALLER_CONFIG.GOOD_GPS_ACCURACY_M ? 'good' : 'weak';
        this.gpsStatus = status;
        this.gpsLost = false;
        this.lastValidFixMs = Date.now();
        this.onGpsStatus(status, acc);

        const coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        let rawSpeed = pos.coords.speed;
        if (rawSpeed === null || rawSpeed === undefined || Number.isNaN(rawSpeed) || rawSpeed < 0) {
          rawSpeed = this.estimateSpeed(coords, nowMs);
        }
        rawSpeed = Math.max(0, rawSpeed);

        this.filteredSpeedMps = this.hasSpeedSample
          ? 0.35 * rawSpeed + 0.65 * this.filteredSpeedMps
          : rawSpeed;
        this.hasSpeedSample = true;

        if (this.filteredSpeedMps > 3 && this.lastPos && haversineMeters(this.lastPos, coords) > 2) {
          this.movementHeadingDeg = calcBearingDeg(this.lastPos, coords);
        } else if (this.filteredSpeedMps <= 3) {
          this.movementHeadingDeg = null;
        }

        this.updatePosition(coords, this.filteredSpeedMps, nowMs, acc);
      },
      (err) => {
        this.gpsStatus = 'none';
        this.onGpsStatus('none', null);
        const msg =
          err.code === 1
            ? 'Location permission denied. Enable GPS access or switch to Demo mode.'
            : err.code === 2
              ? 'GPS position unavailable. Check device location signal.'
              : 'GPS lookup timed out.';
        this.onGpsError(msg);
      },
      {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 10000,
      }
    );
  }

  startDeadReckoning() {
    this.lastDrTickMs = Date.now();
    this.drTimerId = setInterval(() => {
      if (!this.active || this.isDemo || !this.hasInitialSnap) return;
      const now = Date.now();
      const dt = (now - this.lastDrTickMs) / 1000;
      this.lastDrTickMs = now;
      if (this.lastValidFixMs === null) return;

      const sinceFix = now - this.lastValidFixMs;
      if (sinceFix >= CALLER_CONFIG.GPS_STALE_MUTE_MS) {
        if (!this.gpsLost || this.gpsStatus !== 'lost') {
          this.gpsLost = true;
          this.gpsStatus = 'lost';
          this.onGpsStatus('lost', null);
        }
        return;
      }

      if (sinceFix >= CALLER_CONFIG.GPS_LOST_WARN_MS && !this.gpsLost) {
        this.gpsLost = true;
        this.gpsStatus = 'lost';
        this.onGpsStatus('lost', null);
        this.enqueueSpeech({ id: `gps-lost-${now}`, type: 'gps_lost' }, 'GPS lost');
      }

      // Interpolate between 1 Hz GPS fixes only when moving.
      if (sinceFix >= 350 && this.filteredSpeedMps > 0.5) {
        const nextDist = this.currentDistM + this.filteredSpeedMps * dt;
        const sampled = sampleRouteAtDist(this.points, nextDist);
        if (sampled) {
          this.currentDistM = nextDist;
          this.lastSnapIndex = sampled.index;
          if (this.currentDistM > this.maxDistAlongM) {
            this.maxDistAlongM = this.currentDistM;
          }
          this.evaluateNotesAndNotify(sampled, this.filteredSpeedMps, 0, null, true);
        }
      }
    }, CALLER_CONFIG.DR_TICK_MS);
  }

  estimateSpeed(coords, nowMs) {
    if (!this.lastPos || !this.lastTimestamp || nowMs <= this.lastTimestamp) {
      return 0;
    }
    const dt = (nowMs - this.lastTimestamp) / 1000;
    if (dt < 0.2) return 0;
    const dist = haversineMeters(this.lastPos, coords);
    return dist / dt;
  }

  updatePosition(pos, speedMps = 0, nowMs = Date.now(), accuracyM = null) {
    if (!this.active) return;

    this.lastPos = pos;
    this.lastTimestamp = nowMs;
    this.lastDrTickMs = Date.now();
    if (this.isDemo) {
      this.filteredSpeedMps = speedMps;
    }

    const snap = snapToRoute(pos, this.points, this.lastSnapIndex, !this.hasInitialSnap);
    this.hasInitialSnap = true;

    // Never allow progress along the route to jump backwards by more than 20 m.
    if (snap.distAlongM < this.maxDistAlongM - CALLER_CONFIG.MAX_BACKWARD_M) {
      const clampedSample = sampleRouteAtDist(this.points, this.currentDistM);
      this.lastSnapIndex = clampedSample ? clampedSample.index : this.lastSnapIndex;
    } else {
      this.lastSnapIndex = snap.index;
      this.currentDistM = snap.distAlongM;
      if (snap.distAlongM > this.maxDistAlongM) {
        this.maxDistAlongM = snap.distAlongM;
      }
    }

    // Off-route rerouting check (> 40 m for 5 s, minimum 15 s between reroutes).
    if (!this.isDemo) {
      if (snap.offRouteM > CALLER_CONFIG.OFF_ROUTE_THRESHOLD_M) {
        if (this.offRouteSinceMs === null) {
          this.offRouteSinceMs = nowMs;
        } else if (
          nowMs - this.offRouteSinceMs >= CALLER_CONFIG.OFF_ROUTE_DURATION_MS &&
          !this.isRerouting &&
          Date.now() - this.lastRerouteMs >= CALLER_CONFIG.REROUTE_COOLDOWN_MS
        ) {
          this.isRerouting = true;
          this.lastRerouteMs = Date.now();
          this.enqueueSpeech({ id: `reroute-${this.lastRerouteMs}`, type: 'reroute' }, 'Rerouting');
          this.onRerouteNeeded(pos);
        }
      } else {
        this.offRouteSinceMs = null;
      }
    }

    this.evaluateNotesAndNotify(pos, speedMps, snap.offRouteM, accuracyM, false, snap.point);
  }

  evaluateNotesAndNotify(pos, speedMps, offRouteM = 0, accuracyM = null, isDeadReckoned = false, snappedPoint = null) {
    // Do not speak calls based on stale data after 15 s GPS loss.
    const staleMuted = !this.isDemo && this.lastValidFixMs !== null && Date.now() - this.lastValidFixMs >= CALLER_CONFIG.GPS_STALE_MUTE_MS;
    const leadDistM = Math.max(CALLER_CONFIG.MIN_LEAD_METERS, speedMps * this.leadSeconds);

    if (!staleMuted) {
      for (const note of this.paceNotes) {
        if (this.spokenIds.has(note.id)) continue;

        if (note.type === 'start') {
          this.spokenIds.add(note.id);
          continue;
        }

        if (note.type === 'straight') {
          if (this.currentDistM > note.exitDist - 25) {
            this.spokenIds.add(note.id);
            continue;
          }
          if (this.currentDistM >= note.triggerDist - 15) {
            this.spokenIds.add(note.id);
            this.enqueueSpeech(note, note.spokenText, 0);
          }
          continue;
        }

        if (note.type === 'finish') {
          if (this.currentDistM >= note.entryDist) {
            this.spokenIds.add(note.id);
            this.enqueueSpeech(note, note.spokenText, 0);
            this.onFinish();
          }
          continue;
        }

        // Corner note.
        const distToEntry = note.entryDist - this.currentDistM;
        if (distToEntry < -CALLER_CONFIG.PASS_GRACE_M) {
          this.spokenIds.add(note.id);
          continue;
        }

        if (distToEntry <= leadDistM) {
          this.spokenIds.add(note.id);
          this.enqueueSpeech(note, note.spokenText, distToEntry);
        }
      }

      this.processQueue();
    }

    const nextDisplay = this.getNextDisplayCall();
    this.onUpdate({
      carPos: pos,
      snappedPos: snappedPoint || pos,
      snapIndex: this.lastSnapIndex,
      distAlongM: this.currentDistM,
      offRouteM,
      accuracyM,
      gpsStatus: this.gpsStatus,
      gpsLost: this.gpsLost,
      isDeadReckoned,
      movementHeadingDeg: this.movementHeadingDeg,
      speedMps,
      nextNote: nextDisplay.note,
      nextDirection: nextDisplay.direction,
      displayShortText: nextDisplay.shortText,
      isCaution: nextDisplay.isCaution,
      distanceToNextM: nextDisplay.distanceM,
      lastSpokenText: this.lastSpokenText,
      isRerouting: this.isRerouting,
    });
  }

  getNextDisplayCall() {
    for (const note of this.paceNotes) {
      if (note.type === 'start' || note.type === 'straight') continue;

      if (note.type === 'corner') {
        const linkedList = note.linkedCorners || (note.linkedCorner ? [note.linkedCorner] : []);
        for (const lc of linkedList) {
          if (this.currentDistM > note.corner.exitDist && this.currentDistM <= lc.exitDist + 5) {
            const fmt = formatCornerCall(lc, this.callStyle);
            return {
              note,
              direction: lc.direction,
              shortText: fmt.shortText,
              isCaution: fmt.isCaution,
              distanceM: Math.max(0, lc.entryDist - this.currentDistM),
            };
          }
        }
        if (this.currentDistM <= note.exitDist + 5) {
          return {
            note,
            direction: note.corner.direction,
            shortText: note.shortText,
            isCaution: note.isCaution,
            distanceM: Math.max(0, note.entryDist - this.currentDistM),
          };
        }
      }

      if (note.type === 'finish') {
        return {
          note,
          direction: null,
          shortText: note.shortText,
          isCaution: false,
          distanceM: Math.max(0, note.entryDist - this.currentDistM),
        };
      }
    }

    return {
      note: null,
      direction: null,
      shortText: 'FINISH',
      isCaution: false,
      distanceM: 0,
    };
  }

  enqueueSpeech(note, text, distToCornerM = 0) {
    this.speechQueue.push({ note, text, distToCornerM });
    if (this.speechQueue.length > 2) {
      // Cancel backlog if queue falls behind by more than 2 calls.
      this.speechQueue = this.speechQueue.slice(-2);
      this.voiceEngine?.stop();
      if (isSpeechSupported()) {
        window.speechSynthesis.cancel();
      }
      this.isSpeaking = false;
    }
    this.processQueue();
  }

  processQueue() {
    // Drop queued items that are already behind the car.
    this.speechQueue = this.speechQueue.filter((item) => {
      if (item.note.type === 'corner') {
        return this.currentDistM <= item.note.entryDist + CALLER_CONFIG.PASS_GRACE_M;
      }
      if (item.note.type === 'straight') {
        return this.currentDistM <= item.note.exitDist - 20;
      }
      return true;
    });

    if (this.isSpeaking || this.speechQueue.length === 0) return;

    const next = this.speechQueue.shift();
    this.lastSpokenText = next.text;
    const distAtSpeak =
      next.note.type === 'corner'
        ? Math.max(0, Math.round(next.note.entryDist - this.currentDistM))
        : next.distToCornerM;
    this.onSpeak(next.text, next.note, distAtSpeak);

    if (!this.voiceEnabled) return;

    if (this.voiceEngine) {
      this.isSpeaking = true;
      const callInput = next.note && next.note.type ? next.note : next.text;
      this.voiceEngine
        .speakCall(callInput, {
          isStale: () =>
            !this.active ||
            (next.note.type === 'corner' && this.currentDistM > next.note.entryDist + CALLER_CONFIG.PASS_GRACE_M),
        })
        .catch(() => {})
        .finally(() => {
          this.isSpeaking = false;
          if (this.active) this.processQueue();
        });
      return;
    }

    if (!isSpeechSupported() || getAvailableVoices().length === 0) {
      playFallbackBeep(next.note.isCaution ? 3 : 2);
      return;
    }

    const utterance = new SpeechSynthesisUtterance(next.text);
    utterance.rate = this.speechRate;

    if (this.voiceURI) {
      const voices = getAvailableVoices();
      const match = voices.find((v) => v.voiceURI === this.voiceURI);
      if (match) utterance.voice = match;
    }

    this.isSpeaking = true;
    let finished = false;
    const watchdog = setTimeout(() => {
      if (!finished) {
        finished = true;
        this.isSpeaking = false;
        if (this.active) this.processQueue();
      }
    }, 9000);

    const finishUtterance = () => {
      if (finished) return;
      finished = true;
      clearTimeout(watchdog);
      this.isSpeaking = false;
      if (this.active) this.processQueue();
    };
    utterance.onend = finishUtterance;
    utterance.onerror = finishUtterance;

    window.speechSynthesis.speak(utterance);
  }
}

export const LOCK_CONFIG = {
  LOCK_SPEED_MPS: 8 / 3.6,
  UNLOCK_SPEED_MPS: 3 / 3.6,
  LOCK_HOLD_MS: 3000,
  UNLOCK_HOLD_MS: 5000,
};

export class DrivingLockController {
  constructor() {
    this.locked = false;
    this.aboveSinceMs = null;
    this.belowSinceMs = null;
    this.filteredSpeedMps = 0;
    this.hasSample = false;
  }

  reset() {
    this.locked = false;
    this.aboveSinceMs = null;
    this.belowSinceMs = null;
    this.filteredSpeedMps = 0;
    this.hasSample = false;
  }

  updateSpeed(rawSpeedMps, nowMs = Date.now(), opts = {}) {
    const { demoMode = false, passengerMode = false, forceLock = false } = opts;
    const clamped = Math.max(0, Number(rawSpeedMps) || 0);
    this.filteredSpeedMps = this.hasSample
      ? 0.35 * clamped + 0.65 * this.filteredSpeedMps
      : clamped;
    this.hasSample = true;

    if (demoMode || passengerMode) {
      this.locked = false;
      this.aboveSinceMs = null;
      this.belowSinceMs = null;
      return false;
    }

    if (forceLock) {
      this.locked = true;
      return true;
    }

    if (!this.locked) {
      if (this.filteredSpeedMps >= LOCK_CONFIG.LOCK_SPEED_MPS) {
        if (this.aboveSinceMs === null) {
          this.aboveSinceMs = nowMs;
        } else if (nowMs - this.aboveSinceMs >= LOCK_CONFIG.LOCK_HOLD_MS) {
          this.locked = true;
          this.belowSinceMs = null;
        }
      } else {
        this.aboveSinceMs = null;
      }
    } else {
      if (this.filteredSpeedMps < LOCK_CONFIG.UNLOCK_SPEED_MPS) {
        if (this.belowSinceMs === null) {
          this.belowSinceMs = nowMs;
        } else if (nowMs - this.belowSinceMs >= LOCK_CONFIG.UNLOCK_HOLD_MS) {
          this.locked = false;
          this.aboveSinceMs = null;
        }
      } else {
        this.belowSinceMs = null;
      }
    }

    return this.locked;
  }

  isLocked({ demoMode = false, passengerMode = false, forceLock = false } = {}) {
    if (demoMode || passengerMode) return false;
    if (forceLock) return true;
    return this.locked;
  }
}

export class DemoDriver {
  constructor(points, caller, speedKmh = 60) {
    this.points = points || [];
    this.caller = caller;
    this.speedKmh = speedKmh;
    this.distM = 0;
    this.timerId = null;
    this.lastTickMs = 0;
    this.segIdx = 0;
  }

  setSpeedKmh(speedKmh) {
    this.speedKmh = Math.max(10, Math.min(200, Number(speedKmh) || 60));
  }

  start() {
    if (this.points.length < 2) return;
    this.distM = 0;
    this.segIdx = 0;
    this.lastTickMs = Date.now();

    this.caller.updatePosition(this.points[0], this.speedKmh / 3.6, this.lastTickMs);

    this.timerId = setInterval(() => {
      const now = Date.now();
      const dt = (now - this.lastTickMs) / 1000;
      this.lastTickMs = now;
      const speedMps = this.speedKmh / 3.6;
      this.distM += speedMps * dt;

      const totalDist = this.points[this.points.length - 1].dist;
      if (this.distM >= totalDist) {
        this.distM = totalDist;
        this.caller.updatePosition(this.points[this.points.length - 1], speedMps, now);
        this.stop();
        return;
      }

      const pos = this.sampleAtDist(this.distM);
      this.caller.updatePosition(pos, speedMps, now);
    }, 200);
  }

  sampleAtDist(distM) {
    while (this.segIdx < this.points.length - 2 && this.points[this.segIdx + 1].dist < distM) {
      this.segIdx++;
    }
    const p0 = this.points[this.segIdx];
    const p1 = this.points[this.segIdx + 1];
    const span = p1.dist - p0.dist;
    const t = span > 1e-6 ? Math.max(0, Math.min(1, (distM - p0.dist) / span)) : 0;
    return {
      lat: p0.lat + (p1.lat - p0.lat) * t,
      lng: p0.lng + (p1.lng - p0.lng) * t,
    };
  }

  stop() {
    if (this.timerId !== null) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
  }
}
