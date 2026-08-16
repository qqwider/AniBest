/**
 * Configuration for AniBest application
 * All magic numbers and constants should be defined here
 */

// Server Configuration
export const PORT = Number(process.env.PORT) || 3000;
export const NODE_ENV = process.env.NODE_ENV || 'development';
export const IS_PRODUCTION = NODE_ENV === 'production';

// API Configuration
export const ANILIBRIA_API = process.env.ANILIBRIA_API || 'https://anilibria.top/api/v1';
export const ANILIBRIA_SITE = 'https://anilibria.top';
export const API_TIMEOUT_MS = Number(process.env.API_TIMEOUT_MS) || 15000;
export const USER_AGENT = 'AniBest/1.0 (+https://github.com/anilibria/docs)';

// Rate Limiting
export const RATE_LIMIT_WINDOW_MS = Number(process.env.RATE_LIMIT_WINDOW_MS) || 60 * 1000; // 1 minute
export const RATE_LIMIT_MAX_REQUESTS = Number(process.env.RATE_LIMIT_MAX_REQUESTS) || 100; // per window

// Cache Configuration (TTL in milliseconds)
export const CACHE_TTL = {
  latest: Number(process.env.CACHE_TTL_LATEST_MS) || 5 * 60 * 1000,      // 5 minutes
  search: Number(process.env.CACHE_TTL_SEARCH_MS) || 60 * 1000,          // 1 minute
  title: Number(process.env.CACHE_TTL_TITLE_MS) || 10 * 60 * 1000,       // 10 minutes
  catalog: Number(process.env.CACHE_TTL_CATALOG_MS) || 5 * 60 * 1000,    // 5 minutes
};

// Pagination & Limits
export const LIMIT_DEFAULT = Number(process.env.LIMIT_DEFAULT) || 20;
export const LIMIT_MAX = Number(process.env.LIMIT_MAX) || 50;
export const LIMIT_MIN = Number(process.env.LIMIT_MIN) || 1;

// Retry Configuration
export const RETRY_CONFIG = {
  maxRetries: Number(process.env.RETRY_MAX) || 3,
  baseDelayMs: Number(process.env.RETRY_BASE_DELAY_MS) || 1000,
  maxDelayMs: Number(process.env.RETRY_MAX_DELAY_MS) || 10000,
  retryableStatuses: [500, 502, 503, 504],
  retryableCodes: ['ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'ECONNREFUSED'],
};

// CORS Configuration
export const CORS_ORIGINS = process.env.CORS_ORIGINS?.split(',') || ['*'];

// Security
export const MAX_INPUT_LENGTH = Number(process.env.MAX_INPUT_LENGTH) || 200;
export const MAX_ALIAS_LENGTH = 100;
export const ALLOWED_CATALOG_TYPES = ['all', 'movie', 'ongoing', 'completed'] as const;

// Frontend
export const PLACEHOLDER_IMAGE = 'https://placehold.co/300x420/141722/ff7a00?text=No+Image';

// Local Storage Keys
export const LS_KEYS = {
  search: 'anibest:search',
  watch: 'anibest:watch',
  favorites: 'anibest:favorites',
  continue: 'anibest:continue',
} as const;

// Player Configuration
export const PLAYER_CONFIG = {
  defaultQuality: 'fhd' as 'fhd' | 'hd' | 'sd' | 'auto',
  autoplayDelaySec: 5,
  controlsHideDelayMs: 2800,
  doubleClickDelayMs: 300,
  skipIntroThresholdSec: 5,
} as const;

// Validation Patterns
export const VALIDATION_PATTERNS = {
  alias: /^[a-zA-Z0-9_-]+$/,
  query: /^[a-zA-Zа-яА-ЯёЁ0-9\s\-_]+$/,
  id: /^\d+$/,
} as const;

// Redis Configuration
export const REDIS_URL = process.env.REDIS_URL || null;

// Logging
export const LOG_LEVEL = process.env.LOG_LEVEL || (IS_PRODUCTION ? 'info' : 'debug');
