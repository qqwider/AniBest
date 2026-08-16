const axios = require('axios');
const { 
  ANILIBRIA_API, 
  ANILIBRIA_SITE, 
  API_TIMEOUT_MS, 
  USER_AGENT, 
  CACHE_TTL, 
  LIMIT_DEFAULT,
  RETRY_CONFIG,
  REDIS_URL,
  IS_PRODUCTION,
  LOG_LEVEL
} = require('./config');

const API_BASE = ANILIBRIA_API;
const SITE_BASE = ANILIBRIA_SITE;
const TIMEOUT_MS = API_TIMEOUT_MS;
const USER_AGENT_HEADER = USER_AGENT;
const LIMIT_DEF = LIMIT_DEFAULT;

// Logger utility
const logger = {
  log(level, message, meta = {}) {
    const shouldLog = IS_PRODUCTION 
      ? ['error', 'warn', 'info'].includes(level)
      : ['error', 'warn', 'info', 'debug'].includes(level);
    
    if (!shouldLog) return;
    
    const logEntry = {
      timestamp: new Date().toISOString(),
      level,
      message,
      ...meta
    };
    
    const output = JSON.stringify(logEntry);
    if (level === 'error') console.error(output);
    else if (level === 'warn') console.warn(output);
    else console.log(output);
  },
  error: (msg, meta) => logger.log('error', msg, meta),
  warn: (msg, meta) => logger.log('warn', msg, meta),
  info: (msg, meta) => logger.log('info', msg, meta),
  debug: (msg, meta) => logger.log('debug', msg, meta),
};

// Retry with exponential backoff and jitter
async function retryWithBackoff(fn, context = 'API call') {
  let lastError;
  for (let attempt = 1; attempt <= RETRY_CONFIG.maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      const statusCode = error.response?.status;
      const errorCode = error.code;
      
      const isRetryable = 
        RETRY_CONFIG.retryableCodes.includes(errorCode) ||
        RETRY_CONFIG.retryableStatuses.includes(statusCode);
      
      if (!isRetryable || attempt === RETRY_CONFIG.maxRetries) {
        logger.error(`[${context}] Failed after ${attempt} attempts`, {
          error: error.message,
          code: errorCode,
          status: statusCode,
          attempt,
          maxRetries: RETRY_CONFIG.maxRetries
        });
        break;
      }
      
      // Exponential backoff with jitter
      const baseDelay = RETRY_CONFIG.baseDelayMs * Math.pow(2, attempt - 1);
      const jitter = Math.random() * 0.3 * baseDelay;
      const delay = Math.min(baseDelay + jitter, RETRY_CONFIG.maxDelayMs);
      
      logger.warn(`[${context}] Attempt ${attempt} failed, retrying in ${Math.round(delay)}ms...`, {
        error: error.message,
        code: errorCode,
        status: statusCode
      });
      
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
  throw lastError;
}

const http = axios.create({
  baseURL: API_BASE,
  timeout: TIMEOUT_MS,
  headers: { 
    'User-Agent': USER_AGENT_HEADER,
    'Accept': 'application/json',
    'Content-Type': 'application/json'
  },
  validateStatus: (status) => status < 500, // Don't throw on 4xx errors
});

// Add response interceptor for better error handling
http.interceptors.response.use(
  response => response,
  error => {
    if (error.response) {
      logger.debug(`HTTP ${error.response.status} from ${error.config?.url}`, {
        status: error.response.status,
        statusText: error.response.statusText,
        url: error.config?.url
      });
    }
    return Promise.reject(error);
  }
);

// ---- Redis cache manager for production (with in-memory fallback) ----
class CacheManager {
  constructor() {
    this.memoryCache = new Map();
    this.redisClient = null;
    this.useRedis = false;
    this.stats = { hits: 0, misses: 0, sets: 0 };
    
    // Try to connect to Redis if available
    if (REDIS_URL) {
      try {
        // Lazy load redis to avoid dependency if not used
        const Redis = require('ioredis');
        this.redisClient = new Redis(REDIS_URL, {
          maxRetriesPerRequest: 3,
          retryDelayOnFailover: 100,
          lazyConnect: true,
        });
        
        this.redisClient.on('error', (err) => {
          logger.warn('[Cache] Redis connection error', { error: err.message });
          this.useRedis = false;
        });
        
        this.redisClient.on('connect', () => {
          logger.info('[Cache] Redis connected successfully');
          this.useRedis = true;
        });
        
        this.useRedis = true;
        logger.info('[Cache] Using Redis cache', { url: REDIS_URL.replace(/:\/\/.*@/, '://***@') });
      } catch (e) {
        logger.warn('[Cache] Redis not available, using in-memory cache', { error: e.message });
      }
    } else {
      logger.info('[Cache] Using in-memory cache (no REDIS_URL configured)');
    }
    
    // Periodic cleanup for memory cache
    if (!this.useRedis) {
      setInterval(() => this.cleanupMemoryCache(), 5 * 60 * 1000); // Every 5 minutes
    }
  }

  cleanupMemoryCache() {
    const now = Date.now();
    for (const [key, entry] of this.memoryCache.entries()) {
      if (now - entry.at >= entry.ttl) {
        this.memoryCache.delete(key);
      }
    }
    logger.debug('[Cache] Memory cleanup completed', { size: this.memoryCache.size });
  }

  async get(key) {
    if (this.useRedis && this.redisClient) {
      try {
        const data = await this.redisClient.get(key);
        if (data !== null) {
          this.stats.hits++;
          return JSON.parse(data);
        }
        this.stats.misses++;
        return null;
      } catch (err) {
        logger.error('[Cache] Redis GET error', { key, error: err.message });
        this.useRedis = false;
        // Fallback to memory cache
        return this.getFromMemory(key);
      }
    }
    return this.getFromMemory(key);
  }

  getFromMemory(key) {
    const hit = this.memoryCache.get(key);
    if (hit && Date.now() - hit.at < hit.ttl) {
      this.stats.hits++;
      return hit.value;
    }
    this.stats.misses++;
    return null;
  }

  async set(key, value, ttl) {
    this.stats.sets++;
    if (this.useRedis && this.redisClient) {
      try {
        await this.redisClient.setex(key, Math.floor(ttl / 1000), JSON.stringify(value));
      } catch (err) {
        logger.error('[Cache] Redis SET error', { key, error: err.message });
        this.useRedis = false;
        // Fallback to memory cache
        this.setInMemory(key, value, ttl);
      }
    } else {
      this.setInMemory(key, value, ttl);
    }
  }

  setInMemory(key, value, ttl) {
    this.memoryCache.set(key, { at: Date.now(), ttl, value });
  }

  async cached(key, ttl, fn) {
    const cached = await this.get(key);
    if (cached !== null) {
      logger.debug('[Cache] HIT', { key, ttl });
      return cached;
    }
    
    logger.debug('[Cache] MISS, fetching...', { key, ttl });
    const value = await fn();
    await this.set(key, value, ttl);
    return value;
  }

  async clear() {
    if (this.useRedis && this.redisClient) {
      await this.redisClient.flushall();
      logger.info('[Cache] Redis cache cleared');
    } else {
      this.memoryCache.clear();
      logger.info('[Cache] Memory cache cleared');
    }
    this.stats = { hits: 0, misses: 0, sets: 0 };
  }

  getStats() {
    return {
      ...this.stats,
      hitRate: this.stats.hits + this.stats.misses > 0
        ? (this.stats.hits / (this.stats.hits + this.stats.misses) * 100).toFixed(2) + '%'
        : '0%',
      memorySize: this.memoryCache.size,
      usingRedis: this.useRedis,
    };
  }
}

const cache = new CacheManager();

// Export cache for health checks
module.exports.cache = cache;

// ---- helpers ----
function toAbsolute(url) {
  if (!url) return '';
  if (/^https?:\/\//i.test(url)) return url;
  return SITE_BASE + url;
}

function pickPoster(image) {
  if (!image) return '';
  return toAbsolute(image.src || image.preview || image);
}

function mapRelease(item, { withEpisodes = false } = {}) {
  const base = {
    id: item.id,
    alias: item.alias,
    names: {
      ru: (item.name && item.name.main) || '',
      en: (item.name && item.name.english) || '',
      alternative: (item.name && item.name.alternative) || null,
    },
    year: item.year || null,
    poster: pickPoster(item.poster),
    type: item.type ? item.type.description : null,
    typeValue: item.type ? item.type.value : null,
    season: item.season ? item.season.description : null,
    status: item.is_ongoing ? 'Онгоинг' : 'Завершен',
    ageRating: (item.age_rating && item.age_rating.label) || null,
    genres: (item.genres || []).map((g) => g.name),
    latestEpisode: item.latest_episode ? item.latest_episode.ordinal : null,
  };

  if (!withEpisodes) return base;

  return {
    ...base,
    description: item.description || '',
    episodes: (item.episodes || [])
      .slice()
      .sort((a, b) => (a.sort_order ?? a.ordinal) - (b.sort_order ?? b.ordinal))
      .map(mapEpisode),
  };
}

function mapEpisode(ep) {
  const qualities = {};
  if (ep.hls_1080) qualities.fhd = ep.hls_1080;
  if (ep.hls_720) qualities.hd = ep.hls_720;
  if (ep.hls_480) qualities.sd = ep.hls_480;

  const opening = ep.opening && ep.opening.start != null && ep.opening.stop != null
    ? { start: Number(ep.opening.start), end: Number(ep.opening.stop) } : null;
  const ending = ep.ending && ep.ending.start != null && ep.ending.stop != null
    ? { start: Number(ep.ending.start), end: Number(ep.ending.stop) } : null;

  return {
    id: ep.id,
    ordinal: ep.ordinal,
    name: ep.name || null,
    preview: pickPoster(ep.preview),
    duration: Number(ep.duration) || 0,
    opening,
    ending,
    qualities,
  };
}

// ---- public API ----
// Note: the upstream API returns full release objects (including genres,
// latest_episode, episodes) by default — the `include` param acts as a
// strict whitelist, so we intentionally omit it.
async function getLatest(limit = LIMIT_DEF) {
  const key = `latest:${limit}`;
  return cache.cached(key, CACHE_TTL.latest, async () => {
    const { data } = await retryWithBackoff(
      () => http.get('/anime/releases/latest', { params: { limit } }),
      'getLatest'
    );
    return (Array.isArray(data) ? data : []).map((item) => mapRelease(item));
  });
}

async function getTitle(idOrAlias) {
  // Validate input
  if (!idOrAlias || typeof idOrAlias !== 'string') {
    throw new Error('Invalid id or alias');
  }
  
  const sanitizedAlias = String(idOrAlias).trim().slice(0, 100);
  const key = `title:${sanitizedAlias}`;
  
  return cache.cached(key, CACHE_TTL.title, async () => {
    const { data } = await retryWithBackoff(
      () => http.get(`/anime/releases/${encodeURIComponent(sanitizedAlias)}`),
      'getTitle'
    );
    if (!data || typeof data !== 'object') return null;
    return mapRelease(data, { withEpisodes: true });
  });
}

async function search(query, limit = LIMIT_DEF) {
  // Validate and sanitize query
  if (!query || typeof query !== 'string') {
    return [];
  }
  
  const sanitizedQuery = String(query).trim().slice(0, 200);
  if (!sanitizedQuery) return [];
  
  const key = `search:${sanitizedQuery}`;
  
  return cache.cached(key, CACHE_TTL.search, async () => {
    const { data } = await retryWithBackoff(
      () => http.get('/app/search/releases', { params: { query: sanitizedQuery } }),
      'search'
    );
    return (Array.isArray(data) ? data : []).slice(0, limit).map((item) => mapRelease(item));
  });
}

/**
 * Catalog with filters.
 * @param {object} [opts]
 * @param {'movie'|'ongoing'} [opts.type] - shortcut filter
 * @param {number} [opts.limit]
 */
async function getCatalog(opts = {}) {
  const { type, limit = LIMIT_DEF } = opts;
  const key = `catalog:${type || 'all'}:${limit}`;
  
  return cache.cached(key, CACHE_TTL.catalog, async () => {
    const params = { limit, page: 1 };
    if (type === 'movie') params['f[types]'] = 'MOVIE';
    if (type === 'ongoing') params['f[publish_statuses]'] = 'IS_ONGOING';
    if (type === 'completed') params['f[publish_statuses]'] = 'IS_NOT_ONGOING';
    
    const { data } = await retryWithBackoff(
      () => http.get('/anime/catalog/releases', { params }),
      'getCatalog'
    );
    
    const items = (data && Array.isArray(data.data) ? data.data : []);
    return items.map((item) => mapRelease(item));
  });
}

module.exports = { getLatest, getTitle, search, getCatalog };