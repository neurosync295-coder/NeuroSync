/**
 * NeuroSync Rate Limit Configuration
 * 
 * Centralized, configurable thresholds for all rate limiting tiers.
 * Modify values here to adjust limits across the entire application
 * without touching any rate limiter logic.
 */

export const RATE_LIMIT_CONFIG = {

  /**
   * AUTH tier — strictest limits.
   * Applies to: login, signup, password reset, OAuth.
   * Uses per-IP AND per-account tracking with exponential backoff.
   */
  AUTH: {
    windowMs: 15 * 60 * 1000,       // 15-minute sliding window
    maxAttempts: 5,                   // max attempts per IP in window
    maxPerAccount: 3,                 // max failed attempts per account in window
    backoffType: 'exponential',       // 'exponential' | 'linear' | 'none'
    backoffBaseMs: 1000,              // initial backoff delay: 1 second
    backoffMultiplier: 2,             // each failure doubles the delay
    backoffMaxMs: 5 * 60 * 1000,     // cap backoff at 5 minutes
    resetOnSuccess: true,             // clear backoff state after successful auth
  },

  /**
   * PUBLIC tier — moderate limits.
   * Applies to: landing page data, public reads, unauthenticated browsing.
   */
  PUBLIC: {
    windowMs: 60 * 1000,             // 1-minute sliding window
    maxAttempts: 30,                  // 30 requests per minute
    backoffType: 'linear',            // linear delay between requests when near limit
    backoffBaseMs: 1000,              // 1-second delay when throttled
    backoffMultiplier: 1,
    backoffMaxMs: 5000,               // cap at 5 seconds
    resetOnSuccess: false,
  },

  /**
   * AUTHENTICATED tier — limits for logged-in users.
   * Applies to: profile saves, mood logs, feedback, social writes, uploads.
   * Lowered to 20/window to restrict casual abuse before server-side rate limits enforce.
   */
  AUTHENTICATED: {
    windowMs: 60 * 1000,             // 1-minute sliding window
    maxAttempts: 20,                  // 20 requests per minute (hardened from 60)
    backoffType: 'linear',
    backoffBaseMs: 500,               // 0.5-second delay when throttled
    backoffMultiplier: 1,
    backoffMaxMs: 3000,               // cap at 3 seconds
    resetOnSuccess: false,
  },
};
