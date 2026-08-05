const axios = require('axios');

const API_BASE = process.env.ANILIBRIA_API || 'https://anilibria.top/api/v1';
const SITE_BASE = 'https://anilibria.top';
const TIMEOUT_MS = 15000;
const USER_AGENT = 'AniBest/1.0 (+https://github.com/anilibria/docs)';
const LIMIT_DEFAULT = 20;

const http = axios.create({
  baseURL: API_BASE,
  timeout: TIMEOUT_MS,
  headers: { 'User-Agent': USER_AGENT },
});

// ---- simple TTL cache to avoid hammering the upstream API ----
const cache = new Map();
const CACHE_TTL = {
  latest: 5 * 60 * 1000,
  search: 60 * 1000,
  title: 10 * 60 * 1000,
};

function cached(key, ttl, fn) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.value;
  return fn().then((value) => {
    cache.set(key, { at: Date.now(), value });
    return value;
  });
}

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
async function getLatest(limit = 20) {
  const key = `latest:${limit}`;
  return cached(key, CACHE_TTL.latest, async () => {
    const { data } = await http.get('/anime/releases/latest', {
      params: { limit },
    });
    return (Array.isArray(data) ? data : []).map((item) => mapRelease(item));
  });
}

async function getTitle(idOrAlias) {
  const key = `title:${idOrAlias}`;
  return cached(key, CACHE_TTL.title, async () => {
    const { data } = await http.get(`/anime/releases/${encodeURIComponent(idOrAlias)}`);
    if (!data || typeof data !== 'object') return null;
    return mapRelease(data, { withEpisodes: true });
  });
}

async function search(query, limit = 20) {
  const key = `search:${query}`;
  return cached(key, CACHE_TTL.search, async () => {
    const { data } = await http.get('/app/search/releases', { params: { query } });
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
  const { type, limit = LIMIT_DEFAULT } = opts;
  const key = `catalog:${type || 'all'}:${limit}`;
  return cached(key, CACHE_TTL.latest, async () => {
    const params = { limit, page: 1 };
    if (type === 'movie') params['f[types]'] = 'MOVIE';
    if (type === 'ongoing') params['f[publish_statuses]'] = 'IS_ONGOING';
    if (type === 'completed') params['f[publish_statuses]'] = 'IS_NOT_ONGOING';
    const { data } = await http.get('/anime/catalog/releases', { params });
    const items = (data && Array.isArray(data.data) ? data.data : []);
    return items.map((item) => mapRelease(item));
  });
}

module.exports = { getLatest, getTitle, search, getCatalog };