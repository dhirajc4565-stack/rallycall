export const VOICE_PACKS = [
  { id: 'bf_emma', name: 'Emma', label: 'Emma (UK female)', accent: 'UK', gender: 'female' },
  { id: 'bm_george', name: 'George', label: 'George (UK male)', accent: 'UK', gender: 'male' },
  { id: 'am_adam', name: 'Adam', label: 'Adam (US male)', accent: 'US', gender: 'male' },
  { id: 'af_heart', name: 'Heart', label: 'Heart (US female)', accent: 'US', gender: 'female' },
];

export const VOICE_STYLES = ['natural', 'radio', 'basic'];
export const DEFAULT_VOICE_STYLE = 'natural';

const DIGIT_WORDS = { 1: 'one', 2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six', 7: 'seven', 8: 'eight', 9: 'nine' };
const WORD_TO_DIGIT = Object.fromEntries(Object.entries(DIGIT_WORDS).map(([k, v]) => [v, Number(k)]));
const TENS_WORDS = {
  10: 'ten', 20: 'twenty', 30: 'thirty', 40: 'forty', 50: 'fifty',
  60: 'sixty', 70: 'seventy', 80: 'eighty', 90: 'ninety',
};

export const KNOWN_WORD_KEYS = new Set([
  'left', 'right', 'one', 'two', 'three', 'four', 'five', 'six',
  'hairpin', 'square', 'tightens', 'opens', 'long', 'into', 'and', 'to',
  'caution', 'flat', 'junction', 'start', 'finish', 'go', 'rerouting',
  'stage_complete', 'gps_lost', 'destination_set',
  'ten', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety',
  'hundred', 'thousand', 'kilometre',
]);

const TEXT_TO_DIST_KEY = new Map();
const KNOWN_PHRASE_KEYS = new Set([
  'caution', 'flat', 'into', 'and', 'start', 'finish', 'go',
  'three_two_one_go', 'rerouting', 'stage_complete', 'gps_lost', 'destination_set',
]);

(function initCatalogSets() {
  for (const dir of ['left', 'right']) {
    KNOWN_PHRASE_KEYS.add(`hairpin_${dir}`);
    KNOWN_PHRASE_KEYS.add(`hairpin_${dir}_long`);
    KNOWN_PHRASE_KEYS.add(`square_${dir}`);
    KNOWN_PHRASE_KEYS.add(`square_${dir}_long`);
    KNOWN_PHRASE_KEYS.add(`junction_${dir}`);
    for (let s = 1; s <= 6; s++) {
      KNOWN_PHRASE_KEYS.add(`${dir}_${s}`);
      KNOWN_PHRASE_KEYS.add(`${dir}_${s}_tightens`);
      KNOWN_PHRASE_KEYS.add(`${dir}_${s}_opens`);
      KNOWN_PHRASE_KEYS.add(`${dir}_${s}_long`);
      for (let n = 1; n < s; n++) KNOWN_PHRASE_KEYS.add(`${dir}_${s}_tightens_to_${n}`);
      for (let n = s + 1; n <= 6; n++) KNOWN_PHRASE_KEYS.add(`${dir}_${s}_opens_to_${n}`);
    }
  }

  const dists = [];
  for (let d = 10; d <= 200; d += 10) dists.push(d);
  for (let d = 250; d <= 1000; d += 50) dists.push(d);
  for (const d of dists) {
    const key = String(d);
    KNOWN_PHRASE_KEYS.add(key);
    TEXT_TO_DIST_KEY.set(key, key);
    const words = numberToWordTokens(d, false);
    if (words) {
      TEXT_TO_DIST_KEY.set(words.join(' '), key);
      if (d >= 100 && d < 200) {
        TEXT_TO_DIST_KEY.set(words.slice(1).join(' '), key);
      }
    }
  }
})();

export { KNOWN_PHRASE_KEYS };

/**
 * Select default voice ID from navigator language: Emma for en-GB, Heart otherwise.
 */
export function getDefaultVoiceId(lang = typeof navigator !== 'undefined' ? navigator.language : '') {
  return /^en-GB/i.test(String(lang || '')) ? 'bf_emma' : 'af_heart';
}

/**
 * Convert a meter distance (10..1000) into basic voice clip word tokens.
 */
export function numberToWordTokens(n, requireKnownWords = true) {
  const num = Number(n);
  if (!Number.isFinite(num) || num <= 0) return null;
  let words;
  if (num === 1000) {
    words = ['one', 'thousand'];
  } else if (num < 100) {
    const t = TENS_WORDS[num];
    if (!t) return null;
    words = [t];
  } else {
    const hundredsDigit = DIGIT_WORDS[Math.floor(num / 100)];
    if (!hundredsDigit) return null;
    const rem = num % 100;
    if (rem === 0) {
      words = [hundredsDigit, 'hundred'];
    } else if (TENS_WORDS[rem]) {
      words = [hundredsDigit, 'hundred', TENS_WORDS[rem]];
    } else {
      return null;
    }
  }
  if (requireKnownWords && !words.every((w) => KNOWN_WORD_KEYS.has(w))) {
    return null;
  }
  return words;
}

function buildModifierWords(corner) {
  const words = [];
  for (const mod of corner.modifiers || []) {
    if (mod === 'tightens' && corner.tightensTo != null) {
      const target = corner.tightensTo === 'hairpin' ? 'hairpin' : DIGIT_WORDS[corner.tightensTo];
      if (!target) return null;
      words.push('tightens', 'to', target);
    } else if (mod === 'opens' && corner.opensTo != null) {
      const target = DIGIT_WORDS[corner.opensTo];
      if (!target) return null;
      words.push('opens', 'to', target);
    } else if (KNOWN_WORD_KEYS.has(mod)) {
      words.push(mod);
    } else {
      return null;
    }
  }
  return words;
}

function cornerObjectToSegment(corner) {
  if (!corner || !corner.direction) return null;
  const dir = corner.direction;
  const mods = corner.modifiers || [];

  if (corner.isJunction || corner.severity === 'junction') {
    return { phraseKey: `junction_${dir}`, words: ['junction', dir] };
  }

  if (corner.severity === 'hairpin') {
    const words = ['hairpin', dir];
    const modWords = buildModifierWords(corner);
    if (!modWords) return null;
    words.push(...modWords);
    let phraseKey = null;
    if (mods.length === 0) phraseKey = `hairpin_${dir}`;
    else if (mods.length === 1 && mods[0] === 'long') phraseKey = `hairpin_${dir}_long`;
    return { phraseKey, words };
  }

  const sev = Number(corner.severity);
  const sevWord = DIGIT_WORDS[sev];
  if (!sevWord || sev < 1 || sev > 6) return null;

  if (mods.includes('square')) {
    if (mods.length === 1) {
      return { phraseKey: `square_${dir}`, words: ['square', dir] };
    }
    if (mods.length === 2 && mods.includes('long')) {
      return { phraseKey: `square_${dir}_long`, words: ['square', dir, 'long'] };
    }
    const modWords = buildModifierWords(corner);
    return modWords ? { phraseKey: null, words: [dir, sevWord, ...modWords] } : null;
  }

  const modWords = buildModifierWords(corner);
  if (!modWords) return null;
  const words = [dir, sevWord, ...modWords];

  let phraseKey = null;
  if (mods.length === 0) {
    phraseKey = `${dir}_${sev}`;
  } else if (mods.length === 1 && mods[0] === 'long') {
    phraseKey = `${dir}_${sev}_long`;
  } else if (mods.length === 1 && mods[0] === 'tightens') {
    const t = corner.tightensTo;
    if (t == null) phraseKey = `${dir}_${sev}_tightens`;
    else if (Number.isInteger(t) && t >= 1 && t < sev) phraseKey = `${dir}_${sev}_tightens_to_${t}`;
  } else if (mods.length === 1 && mods[0] === 'opens') {
    const o = corner.opensTo;
    if (o == null) phraseKey = `${dir}_${sev}_opens`;
    else if (Number.isInteger(o) && o > sev && o <= 6) phraseKey = `${dir}_${sev}_opens_to_${o}`;
  }

  return { phraseKey, words };
}

function parseCornerClause(clause) {
  let text = clause.trim().toLowerCase().replace(/[.!?]+$/g, '');
  if (!text) return { segments: [], supported: true };

  if (TEXT_TO_DIST_KEY.has(text)) {
    const distKey = TEXT_TO_DIST_KEY.get(text);
    const words = numberToWordTokens(distKey);
    return words
      ? { segments: [{ phraseKey: distKey, words }], supported: true }
      : { segments: [], supported: false };
  }

  const segs = [];
  if (text.startsWith('into ')) {
    segs.push({ phraseKey: 'into', words: ['into'] });
    text = text.slice(5).trim();
  } else if (text.startsWith('and ')) {
    segs.push({ phraseKey: 'and', words: ['and'] });
    text = text.slice(4).trim();
  }

  if (text.startsWith('caution ')) {
    segs.push({ phraseKey: 'caution', words: ['caution'] });
    text = text.slice(8).trim();
  }

  if (text === 'caution' || text === 'flat' || text === 'into' || text === 'and' ||
      text === 'start' || text === 'finish' || text === 'go' || text === 'rerouting') {
    segs.push({ phraseKey: text, words: [text] });
    return { segments: segs, supported: true };
  }

  if (text.startsWith('flat ')) {
    const rest = text.slice(5).trim();
    const distKey = TEXT_TO_DIST_KEY.get(rest);
    const words = distKey ? numberToWordTokens(distKey) : null;
    if (!distKey || !words) return { segments: [], supported: false };
    segs.push({ phraseKey: 'flat', words: ['flat'] });
    segs.push({ phraseKey: distKey, words });
    return { segments: segs, supported: true };
  }

  const jctMatch = /^junction\s+(left|right)$/.exec(text);
  if (jctMatch) {
    const dir = jctMatch[1];
    segs.push({ phraseKey: `junction_${dir}`, words: ['junction', dir] });
    return { segments: segs, supported: true };
  }

  const hpMatch = /^hairpin\s+(left|right)(?:\s+(long))?$/.exec(text);
  if (hpMatch) {
    const [, dir, isLong] = hpMatch;
    segs.push({
      phraseKey: isLong ? `hairpin_${dir}_long` : `hairpin_${dir}`,
      words: isLong ? ['hairpin', dir, 'long'] : ['hairpin', dir],
    });
    return { segments: segs, supported: true };
  }

  const sqMatch = /^(?:square\s+(left|right)|(left|right)\s+(?:[1-6]|one|two|three|four|five|six)\s+square)(?:\s+(long))?$/.exec(text);
  if (sqMatch) {
    const dir = sqMatch[1] || sqMatch[2];
    const isLong = Boolean(sqMatch[3]);
    segs.push({
      phraseKey: isLong ? `square_${dir}_long` : `square_${dir}`,
      words: isLong ? ['square', dir, 'long'] : ['square', dir],
    });
    return { segments: segs, supported: true };
  }

  const cornerMatch = /^(left|right)\s+([1-6]|one|two|three|four|five|six)(?:\s+(.+))?$/.exec(text);
  if (!cornerMatch) {
    return { segments: [], supported: false };
  }

  const dir = cornerMatch[1];
  const rawSev = cornerMatch[2];
  const sev = WORD_TO_DIGIT[rawSev] || Number(rawSev);
  const rest = (cornerMatch[3] || '').trim();

  if (!rest) {
    segs.push({ phraseKey: `${dir}_${sev}`, words: [dir, DIGIT_WORDS[sev]] });
    return { segments: segs, supported: true };
  }
  if (rest === 'long' || rest === 'tightens' || rest === 'opens') {
    segs.push({ phraseKey: `${dir}_${sev}_${rest}`, words: [dir, DIGIT_WORDS[sev], rest] });
    return { segments: segs, supported: true };
  }

  const modToMatch = /^(tightens|opens)\s+to\s+([1-6]|one|two|three|four|five|six|hairpin)$/.exec(rest);
  if (modToMatch) {
    const [, mod, rawTarget] = modToMatch;
    if (rawTarget === 'hairpin') {
      segs.push({ phraseKey: null, words: [dir, DIGIT_WORDS[sev], mod, 'to', 'hairpin'] });
      return { segments: segs, supported: true };
    }
    const target = WORD_TO_DIGIT[rawTarget] || Number(rawTarget);
    const validTarget = (mod === 'tightens' && target < sev) || (mod === 'opens' && target > sev);
    segs.push({
      phraseKey: validTarget ? `${dir}_${sev}_${mod}_to_${target}` : null,
      words: [dir, DIGIT_WORDS[sev], mod, 'to', DIGIT_WORDS[target]],
    });
    return { segments: segs, supported: true };
  }

  return { segments: [], supported: false };
}

function parseTextToSegments(text) {
  const clean = String(text || '').trim();
  if (!clean) return { segments: [], supported: false };
  const lower = clean.toLowerCase().replace(/[.!?]+$/g, '');

  if (lower === 'three, two, one, go' || lower === 'three two one go') {
    return {
      segments: [{
        phraseKey: 'three_two_one_go',
        words: ['three', 'two', 'one', 'go'],
        basicSubCalls: [['three'], ['two'], ['one'], ['go']],
      }],
      supported: true,
    };
  }
  if (lower === 'stage complete') {
    return { segments: [{ phraseKey: 'stage_complete', words: ['stage_complete'] }], supported: true };
  }
  if (lower === 'gps lost') {
    return { segments: [{ phraseKey: 'gps_lost', words: ['gps_lost'] }], supported: true };
  }
  if (lower === 'destination set' || lower.startsWith('destination set,') || lower.startsWith('destination set ')) {
    return { segments: [{ phraseKey: 'destination_set', words: ['destination_set'] }], supported: true };
  }

  const clauses = clean.split(',').map((c) => c.trim()).filter(Boolean);
  const allSegs = [];
  for (const clause of clauses) {
    const parsed = parseCornerClause(clause);
    if (!parsed.supported || parsed.segments.length === 0) {
      return { segments: [], supported: false };
    }
    allSegs.push(...parsed.segments);
  }
  return { segments: allSegs, supported: allSegs.length > 0 };
}

function noteObjectToSegments(note) {
  const type = note.type || '';
  const id = note.id || '';
  if (type === 'start') return { segments: [{ phraseKey: 'start', words: ['start'] }], supported: true };
  if (type === 'finish') return { segments: [{ phraseKey: 'finish', words: ['finish'] }], supported: true };
  if (type === 'reroute') return { segments: [{ phraseKey: 'rerouting', words: ['rerouting'] }], supported: true };
  if (type === 'gps_lost' || id === 'gps-lost') {
    return { segments: [{ phraseKey: 'gps_lost', words: ['gps_lost'] }], supported: true };
  }
  if (type === 'stage_complete' || id === 'stage-complete') {
    return { segments: [{ phraseKey: 'stage_complete', words: ['stage_complete'] }], supported: true };
  }
  if (type === 'destination_set' || id === 'destination-set') {
    return { segments: [{ phraseKey: 'destination_set', words: ['destination_set'] }], supported: true };
  }

  if (type === 'straight') {
    return parseTextToSegments(note.spokenText || note.shortText || '');
  }

  if (type === 'corner' && note.corner) {
    const spoken = String(note.spokenText || '');
    if (/\byards?\b/i.test(spoken) || /^(Easy|Medium|Hard)\b/i.test(spoken)) {
      return { segments: [], supported: false };
    }

    const segs = [];
    const appendCorner = (corner) => {
      if (corner.severity === 'hairpin' && !corner.isJunction) {
        segs.push({ phraseKey: 'caution', words: ['caution'] });
      }
      const cSeg = cornerObjectToSegment(corner);
      if (!cSeg) return false;
      segs.push(cSeg);
      return true;
    };

    if (!appendCorner(note.corner)) return { segments: [], supported: false };

    let prevCorner = note.corner;
    const linked = note.linkedCorners || (note.linkedCorner ? [note.linkedCorner] : []);
    for (let i = 0; i < linked.length; i++) {
      const nextC = linked[i];
      let linkWord = 'into';
      if (nextC.entryDist != null && prevCorner.exitDist != null) {
        linkWord = nextC.entryDist - prevCorner.exitDist < 30 ? 'into' : 'and';
      } else if (spoken.includes(', and ')) {
        linkWord = 'and';
      }
      segs.push({ phraseKey: linkWord, words: [linkWord] });
      if (!appendCorner(nextC)) return { segments: [], supported: false };
      prevCorner = nextC;
    }

    const tailDistMatch = /,\s*(\d+|one thousand)\s*$/i.exec(spoken);
    if (tailDistMatch) {
      const distKey = TEXT_TO_DIST_KEY.get(tailDistMatch[1].toLowerCase());
      const words = distKey ? numberToWordTokens(distKey) : null;
      if (!distKey || !words) return { segments: [], supported: false };
      segs.push({ phraseKey: distKey, words });
    }

    return { segments: segs, supported: segs.length > 0 };
  }

  return parseTextToSegments(note.spokenText || '');
}

/**
 * Convert a pace note object or spoken phrase string into scheduled clip descriptors.
 * Continuing segments get ".c" and the final segment gets ".f".
 */
export function buildCallClipPlan(noteOrText, style = DEFAULT_VOICE_STYLE, availablePhrases = KNOWN_PHRASE_KEYS) {
  const fallbackText =
    typeof noteOrText === 'string'
      ? noteOrText
      : noteOrText?.spokenText || noteOrText?.shortText || '';

  const parsed =
    noteOrText && typeof noteOrText === 'object'
      ? noteObjectToSegments(noteOrText)
      : parseTextToSegments(noteOrText);

  if (!parsed.supported || parsed.segments.length === 0) {
    return {
      style,
      segments: [],
      clips: [],
      requiresFallback: true,
      fallbackText,
    };
  }

  const phraseSet = availablePhrases instanceof Set ? availablePhrases : KNOWN_PHRASE_KEYS;
  const totalSegs = parsed.segments.length;
  const segments = parsed.segments.map((seg, idx) => {
    const variant = idx < totalSegs - 1 ? 'c' : 'f';
    const hasPhrase = Boolean(seg.phraseKey && phraseSet.has(seg.phraseKey));
    return {
      ...seg,
      variant,
      clipKey: hasPhrase ? `${seg.phraseKey}.${variant}` : null,
    };
  });

  const clips = [];
  if (style === 'basic') {
    for (let sIdx = 0; sIdx < segments.length; sIdx++) {
      const seg = segments[sIdx];
      const subCalls = seg.basicSubCalls || [seg.words];
      if (!subCalls.every((group) => Array.isArray(group) && group.every((w) => KNOWN_WORD_KEYS.has(w)))) {
        return { style, segments, clips: [], requiresFallback: true, fallbackText };
      }
      for (let gIdx = 0; gIdx < subCalls.length; gIdx++) {
        const group = subCalls[gIdx];
        const isVeryLast = sIdx === segments.length - 1 && gIdx === subCalls.length - 1;
        for (let wIdx = 0; wIdx < group.length; wIdx++) {
          const isLastWordInGroup = wIdx === group.length - 1;
          clips.push({
            clipKey: group[wIdx],
            phraseKey: group[wIdx],
            variant: isVeryLast ? 'f' : 'c',
            words: [group[wIdx]],
            isPhrase: false,
            gapAfterSec: isLastWordInGroup ? (isVeryLast ? 0 : 0.150) : 0.040,
          });
        }
      }
    }
    return { style, segments, clips, requiresFallback: false, fallbackText };
  }

  for (let sIdx = 0; sIdx < segments.length; sIdx++) {
    const seg = segments[sIdx];
    const isLastSeg = sIdx === segments.length - 1;
    if (seg.clipKey) {
      clips.push({
        clipKey: seg.clipKey,
        phraseKey: seg.phraseKey,
        variant: seg.variant,
        words: seg.words,
        isPhrase: true,
        gapAfterSec: null,
      });
    } else if (Array.isArray(seg.words) && seg.words.every((w) => KNOWN_WORD_KEYS.has(w))) {
      for (let wIdx = 0; wIdx < seg.words.length; wIdx++) {
        const isLastWord = wIdx === seg.words.length - 1;
        clips.push({
          clipKey: seg.words[wIdx],
          phraseKey: seg.words[wIdx],
          variant: isLastWord ? seg.variant : 'c',
          words: [seg.words[wIdx]],
          isPhrase: false,
          gapAfterSec: isLastWord ? (isLastSeg ? 0 : null) : 0.040,
        });
      }
    } else {
      return { style, segments, clips: [], requiresFallback: true, fallbackText };
    }
  }

  return { style, segments, clips, requiresFallback: false, fallbackText };
}

/**
 * Plan monotonic, non-overlapping Web Audio schedule timestamps for an ordered list of clips.
 * Each entry needs { duration, variant ('c'|'f'), gapAfterSec? }.
 */
export function planClipSchedule(entries, startTimeSec = 0, opts = {}) {
  const {
    style = DEFAULT_VOICE_STYLE,
    randomFn = Math.random,
  } = opts;
  const useIntercom = style === 'radio';
  const useMicroVariations = style !== 'basic';

  let t = startTimeSec + (useIntercom ? 0.045 : 0);
  const items = [];
  let lastEndTime = startTimeSec;

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const isLast = i === entries.length - 1;
    const rate = useMicroVariations ? 0.98 + randomFn() * 0.04 : 1.0;
    const gainDb = useMicroVariations ? randomFn() * 2 - 1 : 0;
    const gain = Math.pow(10, gainDb / 20);
    const dur = Math.max(0.01, (Number(entry.duration) || 0.25) / rate);
    const startTime = t;
    const endTime = startTime + dur;

    let gapAfterSec = 0;
    if (!isLast) {
      if (entry.gapAfterSec != null) {
        gapAfterSec = entry.gapAfterSec;
      } else if (entry.variant === 'c') {
        gapAfterSec = 0.060 + randomFn() * 0.060;
      } else {
        gapAfterSec = 0.200;
      }
    }

    items.push({
      ...entry,
      startTime,
      endTime,
      duration: dur,
      playbackRate: rate,
      gain,
      gapAfterSec,
    });

    lastEndTime = endTime;
    t = endTime + gapAfterSec;
  }

  return {
    items,
    openClickAt: useIntercom ? startTimeSec : null,
    closeClickAt: useIntercom ? lastEndTime + 0.020 : null,
    totalEndTime: useIntercom ? lastEndTime + 0.060 : lastEndTime,
  };
}

/**
 * Create a mild waveshaper saturation curve matching the rally intercom filter.
 */
export function makeSaturationCurve(drive = 1.4) {
  const n = 1024;
  const curve = new Float32Array(n);
  const norm = Math.tanh(drive);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / (n - 1) - 1;
    curve[i] = Math.tanh(x * drive) / norm;
  }
  return curve;
}

export class VoiceEngine {
  constructor(options = {}) {
    this.voiceId = options.voiceId || getDefaultVoiceId();
    this.style = VOICE_STYLES.includes(options.style) ? options.style : DEFAULT_VOICE_STYLE;
    this.volume = options.volume ?? 1.0;
    this.enabled = options.enabled !== false;
    this.speechRate = options.speechRate ?? 1.05;
    this.baseUrl = options.baseUrl || './voices';
    this.onFallbackSpeech = options.onFallbackSpeech || null;
    this.onFallbackNotice = options.onFallbackNotice || null;
    this.clipLoader = options.clipLoader || null;

    this.audioCtx = options.audioCtx || null;
    this.masterGain = null;
    this.intercomInput = null;
    this.bufferCache = new Map();
    this.inflightCache = new Map();
    this.manifestPhrasesByVoice = new Map();
    this.manifestPromise = null;

    this.queue = [];
    this.isPlaying = false;
    this.activeSources = [];
    this.settlePlayback = null;
    this.playGen = 0;
  }

  setSettings({ voiceId, style, volume, enabled, speechRate } = {}) {
    if (voiceId && VOICE_PACKS.some((v) => v.id === voiceId)) this.voiceId = voiceId;
    if (style && VOICE_STYLES.includes(style)) this.style = style;
    if (volume !== undefined) {
      this.volume = Math.max(0, Math.min(1, Number(volume)));
      if (this.masterGain) {
        this.masterGain.gain.value = this.volume;
      }
    }
    if (enabled !== undefined) this.enabled = Boolean(enabled);
    if (speechRate !== undefined) this.speechRate = speechRate;
  }

  ensureAudio() {
    if (!this.audioCtx && typeof window !== 'undefined') {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.audioCtx = new AC();
    }
    if (!this.audioCtx) return null;
    if (this.audioCtx.state === 'suspended' && typeof this.audioCtx.resume === 'function') {
      this.audioCtx.resume().catch(() => {});
    }
    if (!this.masterGain) {
      this.masterGain = this.audioCtx.createGain();
      this.masterGain.gain.value = this.volume;
      this.masterGain.connect(this.audioCtx.destination);

      const hp = this.audioCtx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 280;

      const lp = this.audioCtx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 3600;

      const shaper = this.audioCtx.createWaveShaper();
      shaper.curve = makeSaturationCurve(1.4);
      shaper.oversample = '2x';

      const comp = this.audioCtx.createDynamicsCompressor();
      comp.threshold.value = -24;
      comp.ratio.value = 4;
      comp.knee.value = 6;
      comp.attack.value = 0.003;
      comp.release.value = 0.15;

      const outTrim = this.audioCtx.createGain();
      outTrim.gain.value = 1.15;

      hp.connect(lp);
      lp.connect(shaper);
      shaper.connect(comp);
      comp.connect(outTrim);
      outTrim.connect(this.masterGain);
      this.intercomInput = hp;
    }
    return this.audioCtx;
  }

  unlock() {
    this.ensureAudio();
    this.loadManifest().catch(() => {});
  }

  async loadManifest() {
    if (this.manifestPromise) return this.manifestPromise;
    if (typeof fetch !== 'function') return null;
    this.manifestPromise = fetch(`${this.baseUrl}/manifest.json`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        for (const v of data?.voices || []) {
          if (Array.isArray(v.phrases)) {
            this.manifestPhrasesByVoice.set(v.id, new Set(v.phrases));
          }
        }
        return data;
      })
      .catch(() => null);
    return this.manifestPromise;
  }

  async fetchAndDecodeClip(voiceId, clipKey) {
    const cacheKey = `${voiceId}/${clipKey}`;
    if (this.bufferCache.has(cacheKey)) {
      return this.bufferCache.get(cacheKey);
    }
    if (this.inflightCache.has(cacheKey)) {
      return this.inflightCache.get(cacheKey);
    }

    const promise = (async () => {
      if (this.clipLoader) {
        const buf = await this.clipLoader(voiceId, clipKey, this.ensureAudio());
        this.bufferCache.set(cacheKey, buf);
        return buf;
      }
      const ctx = this.ensureAudio();
      if (!ctx || typeof fetch !== 'function') {
        throw new Error('Web Audio unavailable');
      }
      const url = `${this.baseUrl}/${voiceId}/${clipKey}.mp3`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status} loading ${url}`);
      const arr = await res.arrayBuffer();
      const buf = await ctx.decodeAudioData(arr);
      this.bufferCache.set(cacheKey, buf);
      return buf;
    })().finally(() => {
      this.inflightCache.delete(cacheKey);
    });

    this.inflightCache.set(cacheKey, promise);
    return promise;
  }

  async resolveClipsWithBuffers(plan, voiceId) {
    const resolved = [];
    for (const clip of plan.clips) {
      try {
        const buffer = await this.fetchAndDecodeClip(voiceId, clip.clipKey);
        resolved.push({ ...clip, buffer });
      } catch (err) {
        // Exact phrase clip failed -> rebuild this segment from basic word clips.
        if (clip.isPhrase && Array.isArray(clip.words) && clip.words.length > 0 && clip.words.every((w) => KNOWN_WORD_KEYS.has(w))) {
          for (let wIdx = 0; wIdx < clip.words.length; wIdx++) {
            const word = clip.words[wIdx];
            const isLastWord = wIdx === clip.words.length - 1;
            const buffer = await this.fetchAndDecodeClip(voiceId, word);
            resolved.push({
              clipKey: word,
              phraseKey: word,
              variant: isLastWord ? clip.variant : 'c',
              isPhrase: false,
              gapAfterSec: isLastWord ? null : 0.040,
              buffer,
            });
          }
        } else {
          throw err;
        }
      }
    }
    return resolved;
  }

  scheduleMicClick(ctx, dest, when, gainLevel, freqHz) {
    const dur = 0.040;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const env = i < len * 0.12 ? i / (len * 0.12) : Math.exp(-6 * (i / len));
      data[i] = (Math.random() * 2 - 1) * env;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freqHz;
    bp.Q.value = 2.0;

    const g = ctx.createGain();
    g.gain.setValueAtTime(gainLevel, when);

    src.connect(bp);
    bp.connect(g);
    g.connect(dest);
    src.start(when);
    src.stop(when + dur);
    this.activeSources.push(src);
  }

  playScheduledBuffers(resolved, style) {
    const ctx = this.ensureAudio();
    if (!ctx) throw new Error('AudioContext unavailable');

    const speechDest = style === 'radio' ? this.intercomInput : this.masterGain;
    const schedule = planClipSchedule(
      resolved.map((r) => ({ ...r, duration: r.buffer.duration })),
      ctx.currentTime + 0.03,
      { style }
    );

    if (schedule.openClickAt !== null) {
      this.scheduleMicClick(ctx, this.masterGain, schedule.openClickAt, 0.18, 1900);
    }

    return new Promise((resolve) => {
      if (schedule.items.length === 0) {
        resolve();
        return;
      }
      const gen = this.playGen;
      let lastNode = null;
      for (const item of schedule.items) {
        const src = ctx.createBufferSource();
        src.buffer = item.buffer;
        if (src.playbackRate) {
          src.playbackRate.value = item.playbackRate;
        }
        const g = ctx.createGain();
        g.gain.value = item.gain;
        src.connect(g);
        g.connect(speechDest);
        src.start(item.startTime);
        this.activeSources.push(src);
        lastNode = src;
      }
      if (schedule.closeClickAt !== null) {
        this.scheduleMicClick(ctx, this.masterGain, schedule.closeClickAt, 0.07, 1300);
      }

      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        if (this.settlePlayback === done) {
          this.settlePlayback = null;
        }
        if (this.playGen === gen) {
          this.activeSources = [];
        }
        resolve();
      };
      this.settlePlayback = done;
      if (lastNode) {
        lastNode.onended = done;
      } else {
        done();
      }
    });
  }

  speakFallback(text) {
    if (this.onFallbackNotice) {
      this.onFallbackNotice();
    }
    if (this.onFallbackSpeech) {
      return Promise.resolve(this.onFallbackSpeech(text));
    }
    return Promise.resolve();
  }

  speakCall(noteOrText, opts = {}) {
    if (!this.enabled && !opts.ignoreEnabled) {
      return Promise.resolve(false);
    }
    return new Promise((resolve) => {
      this.queue.push({ noteOrText, opts, resolve });
      if (this.queue.length > 2) {
        const dropped = this.queue.splice(0, this.queue.length - 2);
        for (const item of dropped) item.resolve(false);
      }
      this.drainQueue();
    });
  }

  async speakImmediatePreview(voiceId = this.voiceId, style = this.style) {
    this.stop();
    this.unlock();
    return this.speakCall('right three, eighty, left five tightens to two', {
      voiceId,
      style,
      ignoreEnabled: true,
    });
  }

  stop() {
    this.playGen++;
    if (this.settlePlayback) {
      const settle = this.settlePlayback;
      this.settlePlayback = null;
      settle();
    }
    for (const src of this.activeSources) {
      try {
        src.onended = null;
        src.stop();
      } catch {
        // Ignore already stopped sources.
      }
    }
    this.activeSources = [];
    this.isPlaying = false;
    while (this.queue.length > 0) {
      const item = this.queue.shift();
      item.resolve(false);
    }
  }

  async drainQueue() {
    if (this.isPlaying || this.queue.length === 0) return;

    while (this.queue.length > 0) {
      // Drop stale corner calls already passed by the car.
      const head = this.queue[0];
      if (typeof head.opts?.isStale === 'function' && head.opts.isStale()) {
        this.queue.shift().resolve(false);
        continue;
      }

      const next = this.queue.shift();
      const voiceId = next.opts.voiceId || this.voiceId;
      const style = next.opts.style || this.style;
      const knownPhrases = this.manifestPhrasesByVoice.get(voiceId) || KNOWN_PHRASE_KEYS;
      const plan = buildCallClipPlan(next.noteOrText, style, knownPhrases);

      this.isPlaying = true;
      const gen = this.playGen;
      try {
        if (plan.requiresFallback) {
          await this.speakFallback(plan.fallbackText);
        } else {
          const resolved = await this.resolveClipsWithBuffers(plan, voiceId);
          if (this.playGen !== gen) {
            next.resolve(false);
            return;
          }
          await this.playScheduledBuffers(resolved, style);
        }
        next.resolve(true);
      } catch {
        if (this.playGen !== gen) {
          next.resolve(false);
          return;
        }
        try {
          await this.speakFallback(plan.fallbackText);
        } catch {
          // Ignore secondary fallback failures.
        }
        next.resolve(false);
      } finally {
        if (this.playGen === gen) {
          this.isPlaying = false;
        }
      }
    }
  }
}

const STREET_POI_TYPES = new Set(['street', 'house', 'poi', 'amenity', 'building', 'address']);
const PLACE_TYPES = new Set([
  'city', 'town', 'village', 'municipality', 'county',
  'state', 'country', 'district', 'locality', 'region',
]);
const POI_OSM_KEYS = new Set([
  'highway', 'amenity', 'shop', 'tourism', 'leisure',
  'building', 'historic', 'healthcare', 'office', 'craft', 'railway', 'aeroway',
]);

function sanitizePlacePart(value) {
  if (!value) return '';
  return String(value)
    .split(',')[0]
    .replace(/\b(district|tehsil|taluka)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Format a concise spoken/toast destination name from a Photon GeoJSON feature.
 * Strips admin words (District/Tehsil/Taluka) and trailing comma clauses,
 * appending the sanitized city for streets, POIs, and houses.
 */
export function formatPhotonDestinationName(feature) {
  const props = feature?.properties || feature || {};
  const rawName = props.name || props.street || props.city || props.town || props.village || '';
  const baseName = sanitizePlacePart(rawName) || 'Destination';

  const type = String(props.type || '').toLowerCase();
  const osmKey = String(props.osm_key || '').toLowerCase();
  const osmValue = String(props.osm_value || '').toLowerCase();
  const isExplicitPlace =
    PLACE_TYPES.has(type) ||
    (osmKey === 'place' && !STREET_POI_TYPES.has(type) && !['house', 'building'].includes(osmValue));

  const isStreetPoiOrHouse =
    STREET_POI_TYPES.has(type) ||
    (!isExplicitPlace && (POI_OSM_KEYS.has(osmKey) || Boolean(props.street || props.housenumber)));

  if (isStreetPoiOrHouse) {
    const city = sanitizePlacePart(props.city || props.town || props.village || '');
    if (city && city.toLowerCase() !== baseName.toLowerCase()) {
      return `${baseName}, ${city}`;
    }
  }
  return baseName;
}

/**
 * Pick the best speechSynthesis voice for destination names:
 * prefer en-IN, else en-GB for UK voice packs or en-US for US voice packs.
 */
export function selectSpeechVoiceForName(voices = [], voiceId = '') {
  if (!Array.isArray(voices) || voices.length === 0) return null;
  const enIn = voices.find((v) => /^en[-_]in\b/i.test(v?.lang || ''));
  if (enIn) return enIn;
  const pack = VOICE_PACKS.find((p) => p.id === voiceId);
  const preferPrefix = pack?.accent === 'UK' ? /^en[-_]gb\b/i : /^en[-_]us\b/i;
  return voices.find((v) => preferPrefix.test(v?.lang || '')) || null;
}
