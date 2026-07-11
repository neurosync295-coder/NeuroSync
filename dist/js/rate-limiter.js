/**
 * NeuroSync Rate Limiter
 * 
 * Client-side rate limiting engine with sliding-window counters,
 * exponential backoff for auth routes, and per-IP/per-account tracking.
 * All thresholds are pulled from rate-limit-config.js.
 */

import { RATE_LIMIT_CONFIG } from '/js/rate-limit-config.js';

const STORAGE_PREFIX = 'ns_rl_';

/**
 * Generate a simple client fingerprint for per-IP-like tracking.
 * Not a real IP — uses browser characteristics as a stable identifier.
 */
function getClientFingerprint() {
  const cached = sessionStorage.getItem('ns_rl_fp');
  if (cached) return cached;

  const raw = [
    navigator.userAgent,
    navigator.language,
    screen.width + 'x' + screen.height,
    Intl.DateTimeFormat().resolvedOptions().timeZone,
  ].join('|');

  let hash = 0;
  for (let i = 0; i < raw.length; i++) {
    hash = ((hash << 5) - hash + raw.charCodeAt(i)) | 0;
  }
  const fp = 'fp_' + Math.abs(hash).toString(36);
  sessionStorage.setItem('ns_rl_fp', fp);
  return fp;
}

/**
 * Read a rate-limit record from localStorage.
 * @returns {{ attempts: number[], failCount: number }}
 */
function readRecord(key) {
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + key);
    if (!raw) return { attempts: [], failCount: 0 };
    return JSON.parse(raw);
  } catch {
    return { attempts: [], failCount: 0 };
  }
}

/**
 * Write a rate-limit record to localStorage.
 */
function writeRecord(key, record) {
  try {
    localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(record));
  } catch {
    // Storage full or unavailable — fail open
  }
}

/**
 * Remove expired timestamps from the sliding window.
 */
function pruneWindow(attempts, windowMs) {
  const cutoff = Date.now() - windowMs;
  return attempts.filter(ts => ts > cutoff);
}

/**
 * Calculate backoff delay based on tier config and failure count.
 */
function calculateBackoff(tierConfig, failCount) {
  if (tierConfig.backoffType === 'none' || failCount <= 0) return 0;

  if (tierConfig.backoffType === 'exponential') {
    const delay = tierConfig.backoffBaseMs * Math.pow(tierConfig.backoffMultiplier, failCount - 1);
    return Math.min(delay, tierConfig.backoffMaxMs);
  }

  // Linear
  const delay = tierConfig.backoffBaseMs * tierConfig.backoffMultiplier;
  return Math.min(delay, tierConfig.backoffMaxMs);
}

/**
 * Format milliseconds into a human-readable string.
 */
function formatWaitTime(ms) {
  const seconds = Math.ceil(ms / 1000);
  if (seconds < 60) return `${seconds} second${seconds !== 1 ? 's' : ''}`;
  const minutes = Math.ceil(seconds / 60);
  return `${minutes} minute${minutes !== 1 ? 's' : ''}`;
}

/**
 * Build the storage key for a given tier and identifier.
 */
function buildKey(tier, identifier) {
  const safeId = identifier ? identifier.replace(/[^a-zA-Z0-9@._-]/g, '_') : getClientFingerprint();
  return `${tier}_${safeId}`;
}

/**
 * Check if a request is allowed under the rate limit.
 * 
 * @param {'AUTH' | 'PUBLIC' | 'AUTHENTICATED'} tier
 * @param {string} [identifier] — email, userId, or omit for IP-based
 * @returns {{ allowed: boolean, retryAfterMs: number, message: string }}
 */
export function checkRateLimit(tier, identifier) {
  const config = RATE_LIMIT_CONFIG[tier];
  if (!config) return { allowed: true, retryAfterMs: 0, message: '' };

  const key = buildKey(tier, identifier);
  const record = readRecord(key);
  const now = Date.now();

  // Prune expired attempts
  record.attempts = pruneWindow(record.attempts, config.windowMs);

  // Check sliding window limit
  if (record.attempts.length >= config.maxAttempts) {
    const oldestInWindow = record.attempts[0];
    const retryAfterMs = (oldestInWindow + config.windowMs) - now;
    return {
      allowed: false,
      retryAfterMs: Math.max(retryAfterMs, 0),
      message: `Too many requests. Please wait ${formatWaitTime(retryAfterMs)}.`,
    };
  }

  // Check backoff delay (AUTH tier uses exponential based on fail count)
  if (record.failCount > 0) {
    const backoffMs = calculateBackoff(config, record.failCount);
    const lastAttempt = record.attempts.length > 0
      ? record.attempts[record.attempts.length - 1]
      : 0;
    const elapsed = now - lastAttempt;

    if (elapsed < backoffMs) {
      const retryAfterMs = backoffMs - elapsed;
      return {
        allowed: false,
        retryAfterMs,
        message: `Please wait ${formatWaitTime(retryAfterMs)} before trying again.`,
      };
    }
  }

  return { allowed: true, retryAfterMs: 0, message: '' };
}

/**
 * Check rate limit specifically for AUTH tier with per-account limits.
 * Checks BOTH per-IP and per-account limits.
 * 
 * @param {string} accountIdentifier — email or user ID
 * @returns {{ allowed: boolean, retryAfterMs: number, message: string }}
 */
export function checkAuthRateLimit(accountIdentifier) {
  // Check per-IP first
  const ipCheck = checkRateLimit('AUTH');
  if (!ipCheck.allowed) return ipCheck;

  // Then check per-account
  if (accountIdentifier) {
    const config = RATE_LIMIT_CONFIG.AUTH;
    const key = buildKey('AUTH', accountIdentifier);
    const record = readRecord(key);
    record.attempts = pruneWindow(record.attempts, config.windowMs);

    if (record.attempts.length >= config.maxPerAccount) {
      const oldestInWindow = record.attempts[0];
      const retryAfterMs = (oldestInWindow + config.windowMs) - record.attempts[record.attempts.length - 1];
      const backoffMs = calculateBackoff(config, record.failCount);
      const totalWait = Math.max(retryAfterMs, backoffMs);

      return {
        allowed: false,
        retryAfterMs: totalWait,
        message: `Too many attempts for this account. Please wait ${formatWaitTime(totalWait)}.`,
      };
    }

    // Check backoff on account
    if (record.failCount > 0) {
      const backoffMs = calculateBackoff(config, record.failCount);
      const lastAttempt = record.attempts.length > 0
        ? record.attempts[record.attempts.length - 1]
        : 0;
      const elapsed = Date.now() - lastAttempt;

      if (elapsed < backoffMs) {
        const retryAfterMs = backoffMs - elapsed;
        return {
          allowed: false,
          retryAfterMs,
          message: `Please wait ${formatWaitTime(retryAfterMs)} before trying again.`,
        };
      }
    }
  }

  return { allowed: true, retryAfterMs: 0, message: '' };
}

/**
 * Record a request attempt (call AFTER making the request).
 * For auth, call this on FAILURE to increment backoff.
 * 
 * @param {'AUTH' | 'PUBLIC' | 'AUTHENTICATED'} tier
 * @param {string} [identifier]
 * @param {boolean} [failed=false] — if true, increments fail counter for backoff
 */
export function recordAttempt(tier, identifier, failed = false) {
  const config = RATE_LIMIT_CONFIG[tier];
  if (!config) return;

  const key = buildKey(tier, identifier);
  const record = readRecord(key);

  record.attempts = pruneWindow(record.attempts, config.windowMs);
  record.attempts.push(Date.now());

  if (failed) {
    record.failCount = (record.failCount || 0) + 1;
  }

  writeRecord(key, record);

  // For AUTH tier, also record on the IP-level key
  if (tier === 'AUTH' && identifier) {
    const ipKey = buildKey('AUTH');
    const ipRecord = readRecord(ipKey);
    ipRecord.attempts = pruneWindow(ipRecord.attempts, config.windowMs);
    ipRecord.attempts.push(Date.now());
    if (failed) {
      ipRecord.failCount = (ipRecord.failCount || 0) + 1;
    }
    writeRecord(ipKey, ipRecord);
  }
}

/**
 * Reset backoff state after a successful action (e.g., successful login).
 * 
 * @param {'AUTH' | 'PUBLIC' | 'AUTHENTICATED'} tier
 * @param {string} [identifier]
 */
export function resetOnSuccess(tier, identifier) {
  const config = RATE_LIMIT_CONFIG[tier];
  if (!config || !config.resetOnSuccess) return;

  // Reset account-level
  if (identifier) {
    const key = buildKey(tier, identifier);
    const record = readRecord(key);
    record.failCount = 0;
    record.attempts = [];
    writeRecord(key, record);
  }

  // Reset IP-level
  const ipKey = buildKey(tier);
  const ipRecord = readRecord(ipKey);
  ipRecord.failCount = 0;
  ipRecord.attempts = [];
  writeRecord(ipKey, ipRecord);
}

/**
 * Convenience: wrap an async action with rate limiting.
 * Returns the action's result, or throws with a rate-limit message.
 * 
 * @param {'AUTH' | 'PUBLIC' | 'AUTHENTICATED'} tier
 * @param {string} [identifier]
 * @param {() => Promise<any>} action
 * @returns {Promise<{ rateLimited: boolean, retryAfterMs?: number, message?: string, result?: any }>}
 */
export async function withRateLimit(tier, identifier, action) {
  const check = tier === 'AUTH'
    ? checkAuthRateLimit(identifier)
    : checkRateLimit(tier, identifier);

  if (!check.allowed) {
    return {
      rateLimited: true,
      retryAfterMs: check.retryAfterMs,
      message: check.message,
    };
  }

  try {
    const result = await action();
    recordAttempt(tier, identifier, false);
    return { rateLimited: false, result };
  } catch (error) {
    recordAttempt(tier, identifier, true);
    throw error;
  }
}
