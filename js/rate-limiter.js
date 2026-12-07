/**
 * NeuroSync Rate Limiter
 * 
 * Client-side rate limiting engine with sliding-window counters,
 * exponential backoff for auth routes, and per-IP/per-account tracking.
 * All thresholds are pulled from rate-limit-config.js.
 * 
 * --------------------------------------------------------------------------
 * SECURITY NOTICE:
 * This is a UX layer only. Server-side enforcement is mandatory.
 * Client-side storage can be cleared or manipulated in browser DevTools.
 * For authoritative security, all privileged operations must verify limits
 * through checkServerRateLimit() or backend database/Edge Function guards.
 * --------------------------------------------------------------------------
 */

import { RATE_LIMIT_CONFIG } from './rate-limit-config.js';

const STORAGE_PREFIX = 'ns_rl_';

// In-memory store fallback when localStorage/sessionStorage is blocked, full, or cleared
const memoryStore = new Map();

/**
 * Generate a client fingerprint for tracking.
 * Combines localStorage, sessionStorage, and browser attributes so clearing
 * only one storage area does not reset the identifier.
 */
function getClientFingerprint() {
  let fp = null;

  // 1. Try reading persistent fingerprint from localStorage
  try {
    fp = localStorage.getItem('ns_rl_fp');
  } catch (err) {
    // Graceful degradation when localStorage is blocked
  }

  // 2. Fall back to sessionStorage if localStorage was cleared
  if (!fp) {
    try {
      fp = sessionStorage.getItem('ns_rl_fp');
    } catch (err) {
      // Graceful degradation
    }
  }

  // 3. Fall back to in-memory store
  if (!fp) {
    fp = memoryStore.get('ns_rl_fp');
  }

  if (fp) {
    // Synchronize both storages if one was cleared
    try { localStorage.setItem('ns_rl_fp', fp); } catch { }
    try { sessionStorage.setItem('ns_rl_fp', fp); } catch { }
    memoryStore.set('ns_rl_fp', fp);
    return fp;
  }

  // 4. Generate new stable fingerprint combining hardware attributes + persistent token
  try {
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
    const token = Math.random().toString(36).substring(2, 10);
    fp = 'fp_' + Math.abs(hash).toString(36) + '_' + token;
  } catch (e) {
    fp = 'fp_fallback_' + Date.now().toString(36);
  }

  try { localStorage.setItem('ns_rl_fp', fp); } catch { }
  try { sessionStorage.setItem('ns_rl_fp', fp); } catch { }
  memoryStore.set('ns_rl_fp', fp);

  return fp;
}

/**
 * Read a rate-limit record from localStorage with memory fallback.
 * @returns {{ attempts: number[], failCount: number }}
 */
function readRecord(key) {
  const fullKey = STORAGE_PREFIX + key;
  try {
    const raw = localStorage.getItem(fullKey);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.attempts)) {
        memoryStore.set(fullKey, parsed);
        return parsed;
      }
    }
  } catch (err) {
    // Graceful degradation: read from memory cache
  }

  const mem = memoryStore.get(fullKey);
  if (mem) return mem;

  return { attempts: [], failCount: 0 };
}

/**
 * Write a rate-limit record to localStorage with memory backup.
 */
function writeRecord(key, record) {
  const fullKey = STORAGE_PREFIX + key;
  memoryStore.set(fullKey, record);

  try {
    localStorage.setItem(fullKey, JSON.stringify(record));
  } catch (err) {
    // Storage full, quota exceeded, or disabled — fail gracefully using memoryStore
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

  // Linear backoff scales linearly with failure count (#48)
  const delay = tierConfig.backoffBaseMs * failCount * (tierConfig.backoffMultiplier || 1);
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
  const safeId = identifier ? String(identifier).replace(/[^a-zA-Z0-9@._-]/g, '_') : getClientFingerprint();
  return `${tier}_${safeId}`;
}

/**
 * Check if a request is allowed under the rate limit.
 * Note: For AUTH callers that only count failures via recordAttempt(..., true),
 * pass autoRecord=false and call recordAttempt manually on failure.
 * For social/upload/mood actions, pass autoRecord=true so every allowed request is counted (#50).
 * 
 * @param {'AUTH' | 'PUBLIC' | 'AUTHENTICATED'} tier
 * @param {string} [identifier] — email, userId, or omit for IP-based
 * @param {boolean} [autoRecord=false] — automatically record attempt when allowed
 * @returns {{ allowed: boolean, retryAfterMs: number, message: string }}
 */
export function checkRateLimit(tier, identifier, autoRecord = false) {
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
    const retryAfterMs = Math.max((oldestInWindow + config.windowMs) - now, 0);
    return {
      allowed: false,
      retryAfterMs,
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

  if (autoRecord) {
    recordAttempt(tier, identifier, false);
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
      const windowExpiresAt = oldestInWindow + config.windowMs;
      const retryAfterMs = Math.max(windowExpiresAt - Date.now(), 0);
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
 * Server-Side Rate Limit Check (Authoritative Security Boundary)
 * Calls the Supabase Edge Function 'rate-limit-check'.
 * Validates request limits server-side against database/IP counters.
 * 
 * @param {'auth' | 'upload' | 'social' | 'authenticated' | 'public'} action
 * @param {string} [identifier]
 * @returns {Promise<{ allowed: boolean, retryAfterMs: number, message: string }>}
 */
export async function checkServerRateLimit(action, identifier) {
  try {
    const { supabase } = await import('./supabase.js');
    // Fail open quickly if Edge Function is not deployed or slow, so auth/UI never stalls
    const timeoutFallback = new Promise((resolve) =>
      setTimeout(() => resolve({ data: null, error: { message: 'timeout' } }), 1500)
    );
    const { data, error } = await Promise.race([
      supabase.functions.invoke('rate-limit-check', {
        body: {
          action: String(action).toLowerCase(),
          identifier: identifier || null,
        },
      }),
      timeoutFallback,
    ]);

    if (error) {
      // Inspect HTTP 429 returned by Supabase FunctionsHttpError instead of failing open (R1)
      if (error.context && error.context.status === 429) {
        const body = await error.context.json().catch(() => ({}));
        const retryMs = (body.retry_after_sec || 60) * 1000;
        return {
          allowed: false,
          retryAfterMs: retryMs,
          message: body.message || `Too many requests. Please wait ${formatWaitTime(retryMs)}.`,
        };
      }
      // If function is not yet deployed or temporarily unreachable, log warning and let client guard protect
      console.warn('[RateLimiter] Server check fallback:', error.message);
      return { allowed: true, retryAfterMs: 0, message: '' };
    }

    if (data && data.allowed === false) {
      const retryMs = (data.retry_after_sec || 60) * 1000;
      return {
        allowed: false,
        retryAfterMs: retryMs,
        message: data.message || `Too many requests. Please wait ${formatWaitTime(retryMs)}.`,
      };
    }

    return { allowed: true, retryAfterMs: 0, message: '' };
  } catch (err) {
    console.warn('[RateLimiter] Server rate limit check encountered network error:', err);
    return { allowed: true, retryAfterMs: 0, message: '' };
  }
}

/**
 * Convenience: wrap an async action with rate limiting (Client UX + Server enforcement).
 * 
 * @param {'AUTH' | 'PUBLIC' | 'AUTHENTICATED'} tier
 * @param {string} [identifier]
 * @param {() => Promise<any>} action
 * @returns {Promise<{ rateLimited: boolean, retryAfterMs?: number, message?: string, result?: any }>}
 */
export async function withRateLimit(tier, identifier, action) {
  // 1. Client UX check (instant feedback)
  const clientCheck = tier === 'AUTH'
    ? checkAuthRateLimit(identifier)
    : checkRateLimit(tier, identifier);

  if (!clientCheck.allowed) {
    return {
      rateLimited: true,
      retryAfterMs: clientCheck.retryAfterMs,
      message: clientCheck.message,
    };
  }

  // 2. Authoritative server-side check
  const serverAction = tier === 'AUTH' ? 'auth' : (tier === 'PUBLIC' ? 'public' : 'authenticated');
  const serverCheck = await checkServerRateLimit(serverAction, identifier);
  if (!serverCheck.allowed) {
    return {
      rateLimited: true,
      retryAfterMs: serverCheck.retryAfterMs,
      message: serverCheck.message,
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
