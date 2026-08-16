"use strict";
/**
 * Configuration for AniBest application
 * All magic numbers and constants should be defined here
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.VALIDATION_PATTERNS = exports.PLAYER_CONFIG = exports.LS_KEYS = exports.PLACEHOLDER_IMAGE = exports.ALLOWED_CATALOG_TYPES = exports.MAX_INPUT_LENGTH = exports.CORS_ORIGINS = exports.RETRY_CONFIG = exports.LIMIT_MIN = exports.LIMIT_MAX = exports.LIMIT_DEFAULT = exports.CACHE_TTL = exports.RATE_LIMIT_MAX_REQUESTS = exports.RATE_LIMIT_WINDOW_MS = exports.USER_AGENT = exports.API_TIMEOUT_MS = exports.ANILIBRIA_SITE = exports.ANILIBRIA_API = exports.NODE_ENV = exports.PORT = void 0;
// Server Configuration
exports.PORT = Number(process.env.PORT) || 3000;
exports.NODE_ENV = process.env.NODE_ENV || 'development';
// API Configuration
exports.ANILIBRIA_API = process.env.ANILIBRIA_API || 'https://anilibria.top/api/v1';
exports.ANILIBRIA_SITE = 'https://anilibria.top';
exports.API_TIMEOUT_MS = Number(process.env.API_TIMEOUT_MS) || 15000;
exports.USER_AGENT = 'AniBest/1.0 (+https://github.com/anilibria/docs)';
// Rate Limiting
exports.RATE_LIMIT_WINDOW_MS = Number(process.env.RATE_LIMIT_WINDOW_MS) || 60000; // 1 minute
exports.RATE_LIMIT_MAX_REQUESTS = Number(process.env.RATE_LIMIT_MAX_REQUESTS) || 100; // per window
// Cache Configuration (TTL in milliseconds)
exports.CACHE_TTL = {
    latest: Number(process.env.CACHE_TTL_LATEST_MS) || 5 * 60 * 1000, // 5 minutes
    search: Number(process.env.CACHE_TTL_SEARCH_MS) || 60 * 1000, // 1 minute
    title: Number(process.env.CACHE_TTL_TITLE_MS) || 10 * 60 * 1000, // 10 minutes
    catalog: Number(process.env.CACHE_TTL_CATALOG_MS) || 5 * 60 * 1000, // 5 minutes
};
// Pagination & Limits
exports.LIMIT_DEFAULT = Number(process.env.LIMIT_DEFAULT) || 20;
exports.LIMIT_MAX = Number(process.env.LIMIT_MAX) || 50;
exports.LIMIT_MIN = Number(process.env.LIMIT_MIN) || 1;
// Retry Configuration
exports.RETRY_CONFIG = {
    maxRetries: Number(process.env.RETRY_MAX) || 3,
    baseDelayMs: Number(process.env.RETRY_BASE_DELAY_MS) || 1000,
    maxDelayMs: Number(process.env.RETRY_MAX_DELAY_MS) || 10000,
};
// CORS Configuration
exports.CORS_ORIGINS = process.env.CORS_ORIGINS?.split(',') || ['*'];
// Security
exports.MAX_INPUT_LENGTH = Number(process.env.MAX_INPUT_LENGTH) || 200;
exports.ALLOWED_CATALOG_TYPES = ['all', 'movie', 'ongoing', 'completed'];
// Frontend
exports.PLACEHOLDER_IMAGE = 'https://placehold.co/300x420/141722/ff7a00?text=No+Image';
// Local Storage Keys
exports.LS_KEYS = {
    search: 'anibest:search',
    watch: 'anibest:watch',
    favorites: 'anibest:favorites',
    continue: 'anibest:continue',
};
// Player Configuration
exports.PLAYER_CONFIG = {
    defaultQuality: 'fhd',
    autoplayDelaySec: 5,
    controlsHideDelayMs: 2800,
    doubleClickDelayMs: 300,
    skipIntroThresholdSec: 5,
};
// Validation Patterns
exports.VALIDATION_PATTERNS = {
    alias: /^[a-zA-Z0-9_-]+$/,
    query: /^[a-zA-Zа-яА-ЯёЁ0-9\s\-_]+$/,
};
