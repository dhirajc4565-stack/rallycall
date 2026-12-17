import { haversineMeters, formatCornerCall } from './corners.js';

export const CALLER_CONFIG = {
  DEFAULT_LEAD_SECONDS: 6,
  MIN_LEAD_METERS: 80,
  OFF_ROUTE_THRESHOLD_M: 40,
  OFF_ROUTE_DURATION_MS: 5000,
  PASS_GRACE_M: 12,
};

export function isSpeechSupported() {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function getAvailableVoices() {
  if (!isSpeechSupported()) return [];
  return window.speechSynthesis.getVoices() || [];
}

/**
 * Snap a { lat, lng } GPS coordinate to the nearest point on the resampled route.
 */
export function snapToRoute(pos, points, hintIndex = 0) {
  if (!points || points.length === 0) {
    return { index: 0, distAlongM: 0, offRouteM: Infinity, point: pos };
  }

  const start = Math.max(0, hintIndex - 5);
  const end = Math.min(points.length - 1, hintIndex + 40);

  let bestIdx = start;
  let bestDist = Infinity;

  for (let i = start; i <= end; i++) {
    const d = haversineMeters(pos, points[i]);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }

  if (bestDist > 35 || hintIndex === 0) {
    for (let i = 0; i < points.length; i++) {
      const d = haversineMeters(pos, points[i]);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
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
    this.callStyle = options.callStyle || 'rally';
    this.isDemo = Boolean(options.isDemo);

    this.onUpdate = options.onUpdate || (() => {});
    this.onSpeak = options.onSpeak || (() => {});
    this.onRerouteNeeded = options.onRerouteNeeded || (() => {});
    this.onFinish = options.onFinish || (() => {});
    this.onGpsError = options.onGpsError || (() => {});

    this.spokenIds = new Set();
    this.speechQueue = [];
    this.isSpeaking = false;
    this.lastSnapIndex = 0;
    this.currentDistM = 0;
    this.lastPos = null;
    this.lastTimestamp = null;
    this.offRouteSinceMs = null;
    this.isRerouting = false;
    this.active = false;
    this.watchId = null;
    this.lastSpokenText = '';
  }

  setSettings({ leadSeconds, speechRate, voiceURI, callStyle }) {
    if (leadSeconds !== undefined) this.leadSeconds = leadSeconds;
    if (speechRate !== undefined) this.speechRate = speechRate;
    if (voiceURI !== undefined) this.voiceURI = voiceURI;
    if (callStyle !== undefined) this.callStyle = callStyle;
  }

  updateRoute(points, paceNotes, keepStarted = true) {
    this.points = points || [];
    this.paceNotes = paceNotes || [];
    this.lastSnapIndex = 0;
    this.currentDistM = 0;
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
    this.currentDistM = 0;
    this.offRouteSinceMs = null;
    this.isRerouting = false;

    if (isSpeechSupported()) {
      window.speechSynthesis.cancel();
    }

    const startNote = this.paceNotes.find((n) => n.type === 'start');
    if (startNote) {
      this.spokenIds.add(startNote.id);
      this.enqueueSpeech(startNote, startNote.spokenText);
    }

    if (!this.isDemo) {
      this.startWatchPosition();
    }
  }

  stop() {
    this.active = false;
    if (this.watchId !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(this.watchId);
      this.watchId = null;
    }
    this.speechQueue = [];
    this.isSpeaking = false;
    if (isSpeechSupported()) {
      window.speechSynthesis.cancel();
    }
  }

  startWatchPosition() {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      this.onGpsError('Geolocation is not supported by this browser.');
      return;
    }
    this.watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        let speedMps = pos.coords.speed;
        if (speedMps === null || speedMps === undefined || Number.isNaN(speedMps)) {
          speedMps = this.estimateSpeed(coords, pos.timestamp || Date.now());
        }
        this.updatePosition(coords, Math.max(0, speedMps), pos.timestamp || Date.now());
      },
      (err) => {
        const msg =
          err.code === 1
            ? 'Location permission denied. Enable GPS access or switch to Demo mode in Settings.'
            : err.code === 2
              ? 'GPS position unavailable. Check device location signal.'
              : 'GPS lookup timed out.';
        this.onGpsError(msg);
      },
      {
        enableHighAccuracy: true,
        maximumAge: 1000,
        timeout: 10000,
      }
    );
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

  updatePosition(pos, speedMps = 0, nowMs = Date.now()) {
    if (!this.active) return;

    this.lastPos = pos;
    this.lastTimestamp = nowMs;

    const snap = snapToRoute(pos, this.points, this.lastSnapIndex);
    this.lastSnapIndex = snap.index;
    this.currentDistM = snap.distAlongM;

    // Off-route rerouting check (> 40 m for 5 seconds, real GPS only).
    if (!this.isDemo) {
      if (snap.offRouteM > CALLER_CONFIG.OFF_ROUTE_THRESHOLD_M) {
        if (this.offRouteSinceMs === null) {
          this.offRouteSinceMs = nowMs;
        } else if (nowMs - this.offRouteSinceMs >= CALLER_CONFIG.OFF_ROUTE_DURATION_MS && !this.isRerouting) {
          this.isRerouting = true;
          this.onRerouteNeeded(pos);
        }
      } else {
        this.offRouteSinceMs = null;
      }
    }

    const leadDistM = Math.max(CALLER_CONFIG.MIN_LEAD_METERS, speedMps * this.leadSeconds);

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
          this.enqueueSpeech(note, note.spokenText);
        }
        continue;
      }

      if (note.type === 'finish') {
        if (this.currentDistM >= note.entryDist) {
          this.spokenIds.add(note.id);
          this.enqueueSpeech(note, note.spokenText);
          this.onFinish();
        }
        continue;
      }

      // Corner note.
      const distToEntry = note.entryDist - this.currentDistM;
      if (distToEntry < -CALLER_CONFIG.PASS_GRACE_M) {
        // Already behind the car; drop silently.
        this.spokenIds.add(note.id);
        continue;
      }

      if (distToEntry <= leadDistM) {
        this.spokenIds.add(note.id);
        this.enqueueSpeech(note, note.spokenText);
      }
    }

    this.processQueue();

    const nextDisplay = this.getNextDisplayCall();
    this.onUpdate({
      carPos: pos,
      snappedPos: snap.point,
      distAlongM: this.currentDistM,
      offRouteM: snap.offRouteM,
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
        if (note.linkedCorner && this.currentDistM > note.corner.exitDist && this.currentDistM <= note.linkedCorner.exitDist + 5) {
          const fmt = formatCornerCall(note.linkedCorner, this.callStyle);
          return {
            note,
            direction: note.linkedCorner.direction,
            shortText: fmt.shortText,
            isCaution: fmt.isCaution,
            distanceM: Math.max(0, note.linkedCorner.entryDist - this.currentDistM),
          };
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

  enqueueSpeech(note, text) {
    this.speechQueue.push({ note, text });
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
    this.onSpeak(next.text, next.note);

    if (!isSpeechSupported()) return;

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
