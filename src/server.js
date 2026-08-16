const express = require('express');
const cors = require('cors');
const path = require('path');
const { getLatest, getTitle, search, getCatalog, cache } = require('./api/anilibria');
const config = require('./config');

const app = express();
const PORT = config.PORT;
const LIMIT_DEFAULT = config.LIMIT_DEFAULT;
const LIMIT_MAX = config.LIMIT_MAX;
const RATE_LIMIT_WINDOW_MS = config.RATE_LIMIT_WINDOW_MS;
const RATE_LIMIT_MAX_REQUESTS = config.RATE_LIMIT_MAX_REQUESTS;
const ALLOWED_CATALOG_TYPES = config.ALLOWED_CATALOG_TYPES;
const MAX_INPUT_LENGTH = config.MAX_INPUT_LENGTH;

// Rate limiting middleware (simple in-memory implementation)
const rateLimitStore = new Map();
function rateLimiter(req, res, next) {
  const ip = req.ip || req.connection.remoteAddress || 'unknown';
  const now = Date.now();
  const windowStart = now - RATE_LIMIT_WINDOW_MS;
  
  const userRequests = rateLimitStore.get(ip) || [];
  const recentRequests = userRequests.filter(timestamp => timestamp > windowStart);
  
  if (recentRequests.length >= RATE_LIMIT_MAX_REQUESTS) {
    const oldestInWindow = Math.min(...recentRequests);
    const resetTime = Math.ceil((oldestInWindow + RATE_LIMIT_WINDOW_MS - now) / 1000);
    res.set('X-RateLimit-Limit', String(RATE_LIMIT_MAX_REQUESTS));
    res.set('X-RateLimit-Remaining', '0');
    res.set('X-RateLimit-Reset', String(Math.floor((oldestInWindow + RATE_LIMIT_WINDOW_MS) / 1000)));
    return res.status(429).json({ error: 'Too many requests', retryAfter: resetTime });
  }
  
  recentRequests.push(now);
  rateLimitStore.set(ip, recentRequests);
  
  res.set('X-RateLimit-Limit', String(RATE_LIMIT_MAX_REQUESTS));
  res.set('X-RateLimit-Remaining', String(RATE_LIMIT_MAX_REQUESTS - recentRequests.length));
  res.set('X-RateLimit-Reset', String(Math.floor((now + RATE_LIMIT_WINDOW_MS) / 1000)));
  
  // Cleanup old entries periodically
  if (now % 60000 < 5000) {
    for (const [key, timestamps] of rateLimitStore.entries()) {
      const valid = timestamps.filter(ts => ts > windowStart);
      if (valid.length === 0) {
        rateLimitStore.delete(key);
      } else {
        rateLimitStore.set(key, valid);
      }
    }
  }
  
  next();
}

// Security headers middleware
function securityHeaders(req, res, next) {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('X-Frame-Options', 'DENY');
  res.set('X-XSS-Protection', '1; mode=block');
  res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
}

// Configure CORS with whitelist
const corsOptions = {
  origin: function (origin, callback) {
    // Allow requests with no origin (mobile apps, curl, etc.)
    if (!origin) return callback(null, true);
    
    if (config.CORS_ORIGINS.includes('*') || config.CORS_ORIGINS.includes(origin)) {
      callback(null, true);
    } else {
      callback(new Error('Not allowed by CORS'));
    }
  },
  methods: ['GET', 'HEAD', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  credentials: false,
  maxAge: 86400, // 24 hours
};

app.use(cors(corsOptions));
app.use(securityHeaders);
app.use(rateLimiter);
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, '../public'), {
  maxAge: '1d',
  etag: true,
  lastModified: true,
}));

// Wrap async handlers so rejected promises reach the error middleware
const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);

function normalizeLimit(raw) {
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n) || n < config.LIMIT_MIN) return LIMIT_DEFAULT;
  return Math.min(Math.max(n, config.LIMIT_MIN), LIMIT_MAX);
}

// Input sanitization helper
function sanitizeInput(str, maxLength = MAX_INPUT_LENGTH) {
  if (typeof str !== 'string') return '';
  return str.trim().slice(0, maxLength);
}

app.get('/api/updates', asyncHandler(async (req, res) => {
  const limit = normalizeLimit(req.query.limit);
  const data = await getLatest(limit);
  res.json(data);
}));

app.get('/api/title/:idOrAlias', asyncHandler(async (req, res) => {
  const idOrAlias = sanitizeInput(String(req.params.idOrAlias), 100);
  if (!idOrAlias) {
    return res.status(400).json({ error: 'Missing or invalid id/alias' });
  }
  
  try {
    const data = await getTitle(idOrAlias);
    if (!data) return res.status(404).json({ error: 'Title not found' });
    res.json(data);
  } catch (err) {
    if (err.message === 'Invalid id or alias') {
      return res.status(400).json({ error: 'Invalid id or alias format' });
    }
    throw err;
  }
}));

app.get('/api/search', asyncHandler(async (req, res) => {
  const q = sanitizeInput(String(req.query.q || ''), MAX_INPUT_LENGTH);
  if (!q) return res.json([]);
  
  // Validate query pattern (basic alphanumeric + cyrillic + allowed chars)
  if (!config.VALIDATION_PATTERNS.query.test(q)) {
    return res.status(400).json({ error: 'Invalid search query characters' });
  }
  
  const limit = normalizeLimit(req.query.limit);
  const data = await search(q, limit);
  res.json(data);
}));

const CATALOG_TYPES_SET = new Set(ALLOWED_CATALOG_TYPES);
app.get('/api/catalog', asyncHandler(async (req, res) => {
  const type = String(req.query.type || 'all');
  if (!CATALOG_TYPES_SET.has(type)) {
    return res.status(400).json({ 
      error: `Unknown type: ${type}`, 
      allowedTypes: ALLOWED_CATALOG_TYPES 
    });
  }
  const limit = normalizeLimit(req.query.limit);
  const data = await getCatalog({ type, limit });
  res.json(data);
}));

// Health check endpoint with cache stats
app.get('/api/health', asyncHandler(async (req, res) => {
  const startTime = Date.now();
  let apiStatus = 'up';
  let cacheStats = null;
  
  try {
    await getLatest(1);
  } catch (e) {
    apiStatus = 'down';
  }
  
  try {
    cacheStats = cache.getStats();
  } catch (e) {
    cacheStats = { error: e.message };
  }
  
  res.json({
    status: apiStatus === 'up' ? 'ok' : 'degraded',
    timestamp: new Date().toISOString(),
    version: '1.0.0',
    uptime: process.uptime(),
    responseTimeMs: Date.now() - startTime,
    environment: config.NODE_ENV,
    services: {
      api: apiStatus,
      cache: cacheStats?.usingRedis ? 'redis' : 'memory',
    },
    cache: cacheStats,
  });
}));

// 404 for unknown API routes
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// Central error handler with structured logging
app.use((err, req, res, next) => {
  const status = err.response && err.response.status;
  
  // Log error with context
  const logEntry = {
    timestamp: new Date().toISOString(),
    method: req.method,
    path: req.originalUrl,
    ip: req.ip || req.connection.remoteAddress,
    error: err.message,
    stack: config.NODE_ENV === 'development' ? err.stack : undefined,
  };
  
  if (status === 404) {
    console.warn(`[WARN] ${logEntry.timestamp} - Resource not found: ${logEntry.path}`);
    return res.status(404).json({ error: 'Resource not found' });
  }
  
  if (status === 429) {
    // Rate limit errors are already handled
    return;
  }
  
  // Log unexpected errors
  console.error('[ERROR]', JSON.stringify(logEntry));
  
  res.status(500).json({ 
    error: config.NODE_ENV === 'development' ? err.message : 'Internal server error',
    ...(config.NODE_ENV === 'development' && { stack: err.stack })
  });
});

// SPA fallback for non-API routes
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/index.html'));
});

// Graceful shutdown
let server;
const gracefulShutdown = (signal) => {
  console.log(`\n[${signal}] Received. Starting graceful shutdown...`);
  if (server) {
    server.close((err) => {
      if (err) {
        console.error('Error during shutdown:', err);
        process.exit(1);
      }
      console.log('Server closed. Exiting process.');
      process.exit(0);
    });
    
    // Force close after 10 seconds
    setTimeout(() => {
      console.error('Forced shutdown due to timeout');
      process.exit(1);
    }, 10000);
  } else {
    process.exit(0);
  }
};

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

server = app.listen(PORT, () => {
  console.log(`AniBest running at http://localhost:${PORT}`);
  console.log(`Environment: ${config.NODE_ENV}`);
  console.log(`Rate limiting: ${RATE_LIMIT_MAX_REQUESTS} requests per ${RATE_LIMIT_WINDOW_MS / 1000}s`);
});