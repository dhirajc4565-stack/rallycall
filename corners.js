const EARTH_RADIUS_M = 6371000;
const RAD_TO_DEG = 180 / Math.PI;
const DEG_TO_RAD = Math.PI / 180;

export const SEVERITY_THRESHOLDS = {
  HAIRPIN_MAX_M: 15,
  SEV_1_MAX_M: 25,
  SEV_2_MAX_M: 40,
  SEV_3_MAX_M: 60,
  SEV_4_MAX_M: 90,
  SEV_5_MAX_M: 150,
  SEV_6_MAX_M: 250,
};

export const CORNER_CONFIG = {
  RESAMPLE_STEP_M: 10,
  WINDOW_SIDE_M: 30,
  RADIUS_CAP_M: 1000,
  RADIUS_SMOOTH_HALF: 1,
  MAX_CORNER_RADIUS_M: 250,
  MIN_CORNER_ANGLE_DEG: 15,
  TIGHTENS_OPENS_RATIO: 0.3,
  LONG_CORNER_M: 80,
  SQUARE_MAX_CORE_M: 25,
  SQUARE_MIN_ANGLE_DEG: 70,
  SQUARE_MAX_ANGLE_DEG: 110,
  JUNCTION_STRAIGHT_RADIUS_M: 280,
  JUNCTION_MAX_CORE_M: 25,
  JUNCTION_MAX_LOCAL_RADIUS_M: 14,
  JUNCTION_MIN_ANGLE_DEG: 55,
  JUNCTION_MAX_ANGLE_DEG: 130,
  INTO_MAX_GAP_M: 30,
  AND_MAX_GAP_M: 40,
  FLAT_MIN_GAP_M: 400,
  MAX_CHAIN_CORNERS: 3,
};

/**
 * Decode a Google Encoded Polyline string into [{ lat, lng }, ...].
 */
export function decodePolyline(encoded) {
  const points = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let byte;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;

    shift = 0;
    result = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lng += result & 1 ? ~(result >> 1) : result >> 1;

    points.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }
  return points;
}

/**
 * Spherical distance between two { lat, lng } points in meters.
 */
export function haversineMeters(a, b) {
  const dLat = (b.lat - a.lat) * DEG_TO_RAD;
  const dLng = (b.lng - a.lng) * DEG_TO_RAD;
  const lat1 = a.lat * DEG_TO_RAD;
  const lat2 = b.lat * DEG_TO_RAD;
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Resample a polyline to evenly spaced points every stepM meters (default 10 m).
 */
export function resamplePolyline(rawPoints, stepM = CORNER_CONFIG.RESAMPLE_STEP_M) {
  if (!rawPoints || rawPoints.length === 0) return [];
  if (rawPoints.length === 1) return [{ ...rawPoints[0], dist: 0 }];

  const cumDist = [0];
  for (let i = 1; i < rawPoints.length; i++) {
    cumDist.push(cumDist[i - 1] + haversineMeters(rawPoints[i - 1], rawPoints[i]));
  }

  const totalDist = cumDist[cumDist.length - 1];
  if (totalDist < stepM) {
    return rawPoints.map((p, idx) => ({ lat: p.lat, lng: p.lng, dist: cumDist[idx] }));
  }

  const resampled = [{ lat: rawPoints[0].lat, lng: rawPoints[0].lng, dist: 0 }];
  let segIdx = 0;

  for (let d = stepM; d <= totalDist; d += stepM) {
    while (segIdx < cumDist.length - 2 && cumDist[segIdx + 1] < d) {
      segIdx++;
    }
    const segStart = cumDist[segIdx];
    const segEnd = cumDist[segIdx + 1];
    const segLen = segEnd - segStart;
    const t = segLen > 1e-6 ? (d - segStart) / segLen : 0;
    const p0 = rawPoints[segIdx];
    const p1 = rawPoints[segIdx + 1];
    resampled.push({
      lat: p0.lat + (p1.lat - p0.lat) * t,
      lng: p0.lng + (p1.lng - p0.lng) * t,
      dist: d,
    });
  }

  const last = rawPoints[rawPoints.length - 1];
  const lastSample = resampled[resampled.length - 1];
  if (totalDist - lastSample.dist > 1) {
    resampled.push({ lat: last.lat, lng: last.lng, dist: totalDist });
  }
  return resampled;
}

// Convert { lat, lng } to local East/North meter offsets relative to origin.
function toLocalMeters(point, origin) {
  const cosLat = Math.cos(origin.lat * DEG_TO_RAD);
  return {
    x: (point.lng - origin.lng) * DEG_TO_RAD * EARTH_RADIUS_M * cosLat,
    y: (point.lat - origin.lat) * DEG_TO_RAD * EARTH_RADIUS_M,
  };
}

// Signed turn angle from vector v1 to v2 in degrees.
// In East(+x)/North(+y) coordinates, clockwise (Right) has negative 2D cross product,
// so negating cross yields positive = Right and negative = Left.
function signedAngleDeg(v1, v2) {
  const cross = v1.x * v2.y - v1.y * v2.x;
  const dot = v1.x * v2.x + v1.y * v2.y;
  return Math.atan2(-cross, dot) * RAD_TO_DEG;
}

// Three-point circumcircle radius R = (a * b * c) / (4 * Area).
function threePointRadius(aPt, bPt, cPt) {
  const a = Math.hypot(bPt.x - cPt.x, bPt.y - cPt.y);
  const b = Math.hypot(aPt.x - cPt.x, aPt.y - cPt.y);
  const c = Math.hypot(aPt.x - bPt.x, aPt.y - bPt.y);
  const doubleArea = Math.abs(
    (aPt.x - bPt.x) * (cPt.y - bPt.y) - (aPt.y - bPt.y) * (cPt.x - bPt.x)
  );
  if (doubleArea < 1e-3 || a < 1e-3 || b < 1e-3 || c < 1e-3) {
    return CORNER_CONFIG.RADIUS_CAP_M;
  }
  return Math.min(CORNER_CONFIG.RADIUS_CAP_M, (a * b * c) / (2 * doubleArea));
}

function smoothArray(values, halfWindow) {
  const n = values.length;
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    const start = Math.max(0, i - halfWindow);
    const end = Math.min(n - 1, i + halfWindow);
    let sum = 0;
    for (let j = start; j <= end; j++) sum += values[j];
    out[i] = sum / (end - start + 1);
  }
  return out;
}

export function mapRadiusToSeverity(radiusM) {
  if (radiusM < SEVERITY_THRESHOLDS.HAIRPIN_MAX_M) return 'hairpin';
  if (radiusM < SEVERITY_THRESHOLDS.SEV_1_MAX_M) return 1;
  if (radiusM < SEVERITY_THRESHOLDS.SEV_2_MAX_M) return 2;
  if (radiusM < SEVERITY_THRESHOLDS.SEV_3_MAX_M) return 3;
  if (radiusM < SEVERITY_THRESHOLDS.SEV_4_MAX_M) return 4;
  if (radiusM < SEVERITY_THRESHOLDS.SEV_5_MAX_M) return 5;
  return 6;
}

function detectJunction(apexIdx, coreLengthM, absAngle, minLocalRadius, smoothedRadius, points, steps) {
  // Check Google navigation step maneuvers near the corner if provided.
  if (steps && steps.length > 0) {
    const midPt = points[apexIdx];
    for (const step of steps) {
      const man = (step.maneuver || '').toLowerCase();
      if (
        man.includes('turn') &&
        !man.includes('uturn') &&
        step.startLocation &&
        haversineMeters(midPt, step.startLocation) < 45
      ) {
        return true;
      }
    }
  }

  if (
    coreLengthM > CORNER_CONFIG.JUNCTION_MAX_CORE_M ||
    minLocalRadius > CORNER_CONFIG.JUNCTION_MAX_LOCAL_RADIUS_M ||
    absAngle < CORNER_CONFIG.JUNCTION_MIN_ANGLE_DEG ||
    absAngle > CORNER_CONFIG.JUNCTION_MAX_ANGLE_DEG
  ) {
    return false;
  }

  // Verify the road is straight 40-70 m before and after the apex (outside the 30 m window).
  const beforeStart = Math.max(0, apexIdx - 7);
  const beforeEnd = Math.max(0, apexIdx - 4);
  const afterStart = Math.min(smoothedRadius.length - 1, apexIdx + 4);
  const afterEnd = Math.min(smoothedRadius.length - 1, apexIdx + 7);

  if (beforeEnd <= beforeStart || afterEnd <= afterStart) return false;

  let minBefore = Infinity;
  for (let i = beforeStart; i <= beforeEnd; i++) {
    if (smoothedRadius[i] < minBefore) minBefore = smoothedRadius[i];
  }
  let minAfter = Infinity;
  for (let i = afterStart; i <= afterEnd; i++) {
    if (smoothedRadius[i] < minAfter) minAfter = smoothedRadius[i];
  }

  return (
    minBefore >= CORNER_CONFIG.JUNCTION_STRAIGHT_RADIUS_M &&
    minAfter >= CORNER_CONFIG.JUNCTION_STRAIGHT_RADIUS_M
  );
}

/**
 * Analyze a route polyline (encoded string or [{ lat, lng }] array) and return
 * resampled points, detected corners, and total distance.
 */
export function analyzeRoute(polylineOrPoints, options = {}) {
  const rawPoints =
    typeof polylineOrPoints === 'string'
      ? decodePolyline(polylineOrPoints)
      : polylineOrPoints;

  const stepM = options.stepM || CORNER_CONFIG.RESAMPLE_STEP_M;
  const points = resamplePolyline(rawPoints, stepM);
  const n = points.length;
  const totalDistanceM = n > 0 ? points[n - 1].dist : 0;

  if (n < 7) {
    return { points, corners: [], totalDistanceM };
  }

  const windowSteps = Math.max(1, Math.round(CORNER_CONFIG.WINDOW_SIDE_M / stepM));
  const windowAngles = new Array(n).fill(0);
  const rawRadii = new Array(n).fill(CORNER_CONFIG.RADIUS_CAP_M);

  // Compute 30 m windowed turn angle and 3-point circle radius at each interior point.
  for (let i = windowSteps; i < n - windowSteps; i++) {
    const origin = points[i];
    const aPt = toLocalMeters(points[i - windowSteps], origin);
    const bPt = { x: 0, y: 0 };
    const cPt = toLocalMeters(points[i + windowSteps], origin);

    const v1 = { x: bPt.x - aPt.x, y: bPt.y - aPt.y };
    const v2 = { x: cPt.x - bPt.x, y: cPt.y - bPt.y };

    windowAngles[i] = signedAngleDeg(v1, v2);
    rawRadii[i] = threePointRadius(aPt, bPt, cPt);
  }

  const smoothedRadius = smoothArray(rawRadii, CORNER_CONFIG.RADIUS_SMOOTH_HALF);

  // Step-to-step (10 m) signed heading delta and local 10 m radius for tight hairpins & core bounds.
  const stepAngles = new Array(n).fill(0);
  const localRadii = new Array(n).fill(CORNER_CONFIG.RADIUS_CAP_M);
  for (let i = 1; i < n - 1; i++) {
    const origin = points[i];
    const pPrev = toLocalMeters(points[i - 1], origin);
    const pNext = toLocalMeters(points[i + 1], origin);
    const v1 = { x: -pPrev.x, y: -pPrev.y };
    const v2 = { x: pNext.x, y: pNext.y };
    stepAngles[i] = signedAngleDeg(v1, v2);
    localRadii[i] = threePointRadius(pPrev, { x: 0, y: 0 }, pNext);
  }

  // Group consecutive points with smoothed radius < 250 m and consistent turn sign.
  const groups = [];
  let current = null;

  for (let i = windowSteps; i < n - windowSteps; i++) {
    const r = smoothedRadius[i];
    const angle = windowAngles[i];
    const isCornerPt = r < CORNER_CONFIG.MAX_CORNER_RADIUS_M && Math.abs(angle) > 1.5;

    if (!isCornerPt) {
      if (current) {
        groups.push(current);
        current = null;
      }
      continue;
    }

    const dir = angle >= 0 ? 'right' : 'left';
    if (!current) {
      current = { entryIndex: i, exitIndex: i, direction: dir };
    } else if (current.direction === dir) {
      current.exitIndex = i;
    } else {
      // Split immediately on S-bend direction reversal.
      groups.push(current);
      current = { entryIndex: i, exitIndex: i, direction: dir };
    }
  }
  if (current) groups.push(current);

  const corners = [];
  for (const grp of groups) {
    const { entryIndex, exitIndex, direction } = grp;
    let totalSignedAngle = 0;
    let minRadius = Infinity;
    let minLocalRadius = Infinity;
    let apexIndex = entryIndex;
    const coreIndices = [];

    for (let i = entryIndex; i <= exitIndex; i++) {
      totalSignedAngle += stepAngles[i];
      if (smoothedRadius[i] < minRadius) {
        minRadius = smoothedRadius[i];
        apexIndex = i;
      }
      if (Math.abs(stepAngles[i]) >= 2.5) {
        coreIndices.push(i);
        if (localRadii[i] < minLocalRadius) {
          minLocalRadius = localRadii[i];
        }
      }
    }

    const absAngle = Math.abs(totalSignedAngle);
    if (absAngle < CORNER_CONFIG.MIN_CORNER_ANGLE_DEG) continue;

    // For tight bends shorter than the 60 m window, use the local 10 m radius at the apex
    // so straight approach/exit segments do not inflate the estimated radius.
    if (minRadius < 35 && minLocalRadius < minRadius) {
      minRadius = minLocalRadius;
    }

    const lengthM = Math.max(stepM, (exitIndex - entryIndex) * stepM);
    const coreLengthM = Math.max(stepM, coreIndices.length * stepM);

    const isJunction = detectJunction(
      apexIndex,
      coreLengthM,
      absAngle,
      minLocalRadius,
      smoothedRadius,
      points,
      options.steps
    );

    let severity = isJunction ? 'junction' : mapRadiusToSeverity(minRadius);
    const modifiers = [];
    let tightensTo = null;
    let opensTo = null;

    if (!isJunction) {
      // Compare entry third vs exit third interior core radius for tightens / opens (> 30% change).
      const validCore = coreIndices.filter((idx) => localRadii[idx] < CORNER_CONFIG.MAX_CORNER_RADIUS_M);
      if (coreLengthM >= 60 && validCore.length >= 6) {
        const interior = validCore.slice(1, -1);
        const chunk = Math.max(2, Math.floor(interior.length / 3));
        let entrySum = 0;
        let exitSum = 0;
        for (let k = 0; k < chunk; k++) {
          entrySum += localRadii[interior[k]];
        }
        for (let k = interior.length - chunk; k < interior.length; k++) {
          exitSum += localRadii[interior[k]];
        }
        const entryR = entrySum / chunk;
        const exitR = exitSum / chunk;
        const sevRank = (s) => (s === 'hairpin' ? 0 : s);
        const entrySev = mapRadiusToSeverity(entryR);
        const exitSev = mapRadiusToSeverity(exitR);

        if (exitR < entryR * (1 - CORNER_CONFIG.TIGHTENS_OPENS_RATIO)) {
          modifiers.push('tightens');
          if (sevRank(entrySev) > sevRank(exitSev)) {
            severity = entrySev;
            tightensTo = exitSev;
          }
        } else if (exitR > entryR * (1 + CORNER_CONFIG.TIGHTENS_OPENS_RATIO)) {
          modifiers.push('opens');
          if (sevRank(exitSev) > sevRank(entrySev)) {
            severity = entrySev;
            opensTo = exitSev;
          }
        }
      }

      if (lengthM > CORNER_CONFIG.LONG_CORNER_M) {
        modifiers.push('long');
      }

      if (
        coreLengthM <= CORNER_CONFIG.SQUARE_MAX_CORE_M &&
        absAngle >= CORNER_CONFIG.SQUARE_MIN_ANGLE_DEG &&
        absAngle <= CORNER_CONFIG.SQUARE_MAX_ANGLE_DEG
      ) {
        modifiers.push('square');
      }
    }

    corners.push({
      id: `corner-${corners.length + 1}`,
      direction,
      entryIndex,
      exitIndex,
      apexIndex,
      entryDist: points[entryIndex].dist,
      exitDist: points[exitIndex].dist,
      entryPoint: points[entryIndex],
      apexPoint: points[apexIndex],
      exitPoint: points[exitIndex],
      minRadius: Math.round(minRadius),
      totalAngle: Math.round(totalSignedAngle),
      length: Math.round(lengthM),
      coreLength: Math.round(coreLengthM),
      severity,
      tightensTo,
      opensTo,
      isJunction,
      modifiers,
    });
  }

  return { points, corners, totalDistanceM };
}

const SPOKEN_DIGITS = {
  hairpin: 'hairpin',
  1: 'one',
  2: 'two',
  3: 'three',
  4: 'four',
  5: 'five',
  6: 'six',
};

function roundGapDistance(meters, units = 'metric') {
  const raw = units === 'imperial' ? meters * 1.09361 : meters;
  const unitLabel = units === 'imperial' ? 'yards' : '';
  let value;
  if (raw <= 200) {
    value = Math.max(40, Math.round(raw / 10) * 10);
  } else {
    value = Math.round(raw / 50) * 50;
  }
  return { value: Math.min(1000, value), unitLabel };
}

function spokenDistanceWord(value) {
  if (value >= 1000) return 'one thousand';
  return String(value);
}

function mapSeverityToSimple(severity) {
  if (severity === 'hairpin' || severity === 1 || severity === 2) return 'Hard';
  if (severity === 3 || severity === 4) return 'Medium';
  return 'Easy';
}

function formatModifiersText(corner, spoken = false) {
  const parts = [];
  for (const m of corner.modifiers) {
    if (m === 'tightens' && corner.tightensTo !== null && corner.tightensTo !== undefined) {
      const target = spoken
        ? SPOKEN_DIGITS[corner.tightensTo] || corner.tightensTo
        : corner.tightensTo === 'hairpin'
          ? 'HP'
          : corner.tightensTo;
      parts.push(`tightens to ${target}`);
    } else if (m === 'opens' && corner.opensTo !== null && corner.opensTo !== undefined) {
      const target = spoken
        ? SPOKEN_DIGITS[corner.opensTo] || corner.opensTo
        : corner.opensTo;
      parts.push(`opens to ${target}`);
    } else {
      parts.push(m);
    }
  }
  return parts.length ? ` ${parts.join(' ')}` : '';
}

export function formatCornerCall(corner, style = 'rally') {
  const dirWord = corner.direction === 'right' ? 'Right' : 'Left';
  const dirAbbr = corner.direction === 'right' ? 'R' : 'L';
  const shortMods = formatModifiersText(corner, false);
  const spokenMods = formatModifiersText(corner, true);

  if (corner.isJunction) {
    return {
      shortText: `JCT ${dirAbbr}`,
      spokenText: `Junction ${corner.direction}`,
      isCaution: false,
    };
  }

  if (corner.severity === 'hairpin') {
    return {
      shortText: `${dirAbbr} HP${shortMods}`,
      spokenText: `Hairpin ${corner.direction}${spokenMods}`,
      isCaution: true,
    };
  }

  if (style === 'simple') {
    const simpleLabel = mapSeverityToSimple(corner.severity);
    return {
      shortText: `${dirAbbr} ${simpleLabel.toUpperCase()}${shortMods}`,
      spokenText: `${simpleLabel} ${corner.direction}${spokenMods}`,
      isCaution: false,
    };
  }

  const sevWord = SPOKEN_DIGITS[corner.severity] || corner.severity;
  return {
    shortText: `${dirAbbr}${corner.severity}${shortMods}`,
    spokenText: `${dirWord} ${sevWord}${spokenMods}`,
    isCaution: false,
  };
}

/**
 * Convert detected corners into ordered pace-note call events.
 */
export function buildPaceNotes(corners, totalDistanceM, options = {}) {
  const style = options.style || 'rally';
  const units = options.units || 'metric';
  const notes = [];

  notes.push({
    id: 'start',
    type: 'start',
    entryDist: 0,
    exitDist: 0,
    triggerDist: 0,
    shortText: 'START',
    spokenText: 'Start',
    isCaution: false,
  });

  if (corners.length === 0) {
    appendStraightCall(notes, 0, totalDistanceM, units, 'straight-start');
    notes.push({
      id: 'finish',
      type: 'finish',
      entryDist: Math.max(0, totalDistanceM - 25),
      exitDist: totalDistanceM,
      triggerDist: Math.max(0, totalDistanceM - 25),
      shortText: 'FINISH',
      spokenText: 'Finish',
      isCaution: false,
    });
    return notes;
  }

  if (corners[0].entryDist >= CORNER_CONFIG.AND_MAX_GAP_M) {
    appendStraightCall(notes, 0, corners[0].entryDist, units, 'straight-0');
  }

  let idx = 0;
  while (idx < corners.length) {
    const c1 = corners[idx];
    const fmt1 = formatCornerCall(c1, style);
    let shortText = fmt1.shortText;
    let spokenText = fmt1.isCaution ? `Caution, ${fmt1.spokenText}` : fmt1.spokenText;
    let isCaution = fmt1.isCaution;
    let exitDist = c1.exitDist;
    let tailCorner = c1;
    const linkedCorners = [];

    // Chain at most MAX_CHAIN_CORNERS (3) corners with "into" (<30 m) or "and" (30-40 m).
    let chainCount = 1;
    while (chainCount < CORNER_CONFIG.MAX_CHAIN_CORNERS && idx + chainCount < corners.length) {
      const nextC = corners[idx + chainCount];
      const gap = nextC.entryDist - tailCorner.exitDist;
      if (gap >= CORNER_CONFIG.AND_MAX_GAP_M) break;

      const linkWord = gap < CORNER_CONFIG.INTO_MAX_GAP_M ? 'into' : 'and';
      const fmtNext = formatCornerCall(nextC, style);
      const nextPart = fmtNext.isCaution ? `caution ${fmtNext.spokenText}` : fmtNext.spokenText;
      shortText = `${shortText} ${linkWord === 'into' ? '>' : '&'} ${fmtNext.shortText}`;
      spokenText = `${spokenText}, ${linkWord} ${nextPart}`;
      isCaution = isCaution || fmtNext.isCaution;
      exitDist = nextC.exitDist;
      tailCorner = nextC;
      linkedCorners.push(nextC);
      chainCount++;
    }

    const nextFeatureIdx = idx + chainCount;
    const nextCorner = corners[nextFeatureIdx];
    const nextDist = nextCorner ? nextCorner.entryDist : totalDistanceM;
    const gapAfter = nextDist - tailCorner.exitDist;

    if (gapAfter >= CORNER_CONFIG.AND_MAX_GAP_M && gapAfter <= CORNER_CONFIG.FLAT_MIN_GAP_M && nextCorner) {
      const rounded = roundGapDistance(gapAfter, units);
      const distPhrase = rounded.unitLabel
        ? `${spokenDistanceWord(rounded.value)} ${rounded.unitLabel}`
        : spokenDistanceWord(rounded.value);
      shortText = `${shortText} · ${rounded.value}`;
      spokenText = `${spokenText}, ${distPhrase}`;
    }

    notes.push({
      id: c1.id,
      type: 'corner',
      corner: c1,
      linkedCorner: linkedCorners[0] || null,
      linkedCorners,
      entryDist: c1.entryDist,
      exitDist,
      shortText,
      spokenText,
      isCaution,
    });

    if (gapAfter > CORNER_CONFIG.FLAT_MIN_GAP_M) {
      appendStraightCall(notes, tailCorner.exitDist, nextDist, units, `straight-${tailCorner.id}`);
    }

    idx += chainCount;
  }

  notes.push({
    id: 'finish',
    type: 'finish',
    entryDist: Math.max(0, totalDistanceM - 25),
    exitDist: totalDistanceM,
    triggerDist: Math.max(0, totalDistanceM - 25),
    shortText: 'FINISH',
    spokenText: 'Finish',
    isCaution: false,
  });

  return notes;
}

function appendStraightCall(notes, fromDist, toDist, units, idPrefix) {
  const gap = toDist - fromDist;
  if (gap < CORNER_CONFIG.AND_MAX_GAP_M) return;

  const rounded = roundGapDistance(gap, units);
  const distPhrase = rounded.unitLabel
    ? `${spokenDistanceWord(rounded.value)} ${rounded.unitLabel}`
    : spokenDistanceWord(rounded.value);

  const isFlat = gap > CORNER_CONFIG.FLAT_MIN_GAP_M;
  const spokenText = isFlat ? `Flat ${distPhrase}` : distPhrase;
  const shortText = isFlat
    ? `FLAT ${rounded.value}${units === 'imperial' ? 'yd' : 'm'}`
    : `${rounded.value}${units === 'imperial' ? 'yd' : 'm'}`;

  notes.push({
    id: idPrefix,
    type: 'straight',
    entryDist: fromDist + 15,
    exitDist: toDist,
    triggerDist: fromDist + 15,
    shortText,
    spokenText,
    isCaution: false,
  });
}
