export class ApiRateLimitError extends Error {
  constructor(message, status = 429) {
    super(message);
    this.name = 'ApiRateLimitError';
    this.status = status;
  }
}

/**
 * Create a per-service rate-limited JSON fetcher (max 1 req/sec by default)
 * with an in-memory TTL cache (10 minutes default) and friendly HTTP error messages.
 */
export function createServiceFetcher({
  serviceName = 'API',
  minIntervalMs = 1000,
  cacheTtlMs = 10 * 60 * 1000,
  maxCacheEntries = 60,
  fetchFn = null,
  nowFn = () => Date.now(),
} = {}) {
  let lastNetworkAt = -Infinity;
  const cache = new Map();

  function getCached(cacheKey) {
    if (!cacheKey || !cache.has(cacheKey)) return null;
    const entry = cache.get(cacheKey);
    if (nowFn() - entry.ts > cacheTtlMs) {
      cache.delete(cacheKey);
      return null;
    }
    return entry.data;
  }

  function setCached(cacheKey, data) {
    if (!cacheKey) return;
    if (cache.size >= maxCacheEntries) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey !== undefined) cache.delete(oldestKey);
    }
    cache.set(cacheKey, { ts: nowFn(), data });
  }

  async function waitTurn(signal) {
    const elapsed = nowFn() - lastNetworkAt;
    const waitMs = minIntervalMs - elapsed;
    if (waitMs > 0) {
      await new Promise((resolve, reject) => {
        if (signal?.aborted) {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
          return;
        }
        let settled = false;
        const onAbort = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
        };
        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          signal?.removeEventListener('abort', onAbort);
          resolve();
        }, waitMs);
        signal?.addEventListener('abort', onAbort, { once: true });
      });
    }
    lastNetworkAt = nowFn();
  }

  async function fetchJson(url, { cacheKey = url, signal, bypassCache = false } = {}) {
    if (!bypassCache) {
      const hit = getCached(cacheKey);
      if (hit !== null) {
        return { data: hit, cached: true };
      }
    }

    await waitTurn(signal);
    const activeFetch = fetchFn || ((u, o) => fetch(u, o));
    const resp = await activeFetch(url, {
      signal,
      referrerPolicy: 'strict-origin-when-cross-origin',
    });

    if (resp.status === 429 || resp.status === 503) {
      throw new ApiRateLimitError(
        `${serviceName} is busy or rate-limited right now. Please wait a moment and try again.`,
        resp.status
      );
    }
    if (resp.status === 403 || resp.status === 401) {
      throw new ApiRateLimitError(
        `${serviceName} temporarily blocked or declined this request. Try again shortly.`,
        resp.status
      );
    }
    if (!resp.ok) {
      throw new Error(`${serviceName} request failed (HTTP ${resp.status}).`);
    }

    const data = await resp.json();
    setCached(cacheKey, data);
    return { data, cached: false };
  }

  return {
    fetchJson,
    clearCache: () => cache.clear(),
    getCacheSize: () => cache.size,
  };
}
