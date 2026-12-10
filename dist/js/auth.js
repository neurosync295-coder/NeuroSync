import { supabase } from './supabase.js';
import { checkAuthRateLimit, recordAttempt, resetOnSuccess, checkServerRateLimit } from './rate-limiter.js';
import { validate, firstError } from './input-validator.js';

// DOM elements
const authForm = document.getElementById('auth-form');
const googleSignInButton = document.getElementById('google-signin');

// Surface any OAuth redirect errors returned in query/hash on page load
(function showOAuthRedirectError() {
  const searchParams = new URLSearchParams(window.location.search);
  const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const rawErr =
    searchParams.get('error_description') ||
    hashParams.get('error_description') ||
    searchParams.get('error') ||
    hashParams.get('error');
  if (rawErr && window.authPage) {
    let displayErr = rawErr;
    try {
      displayErr = decodeURIComponent(rawErr.replace(/\+/g, ' '));
    } catch {
      displayErr = rawErr;
    }
    window.authPage.showError(displayErr);
    if (window.history?.replaceState) {
      const cleanUrl = window.location.pathname;
      window.history.replaceState(window.history.state, '', cleanUrl);
    }
  }
})();

// Google Sign-In functionality (Supabase OAuth)
if (googleSignInButton) {
  window.__neurosyncGoogleReady = true;
  googleSignInButton.addEventListener('click', async () => {
    const labelSpan = googleSignInButton.querySelector('span');
    const originalLabel = labelSpan ? labelSpan.textContent : 'Google';
    googleSignInButton.disabled = true;
    googleSignInButton.style.opacity = '0.7';
    if (labelSpan) labelSpan.textContent = 'Connecting...';

    let redirecting = false;
    try {
      if (window.authPage) window.authPage.clearError();

      // Rate limit check (IP-only for OAuth, no email available yet)
      const rlCheck = checkAuthRateLimit(null);
      if (!rlCheck.allowed) {
        if (window.authPage) window.authPage.showError(rlCheck.message);
        return;
      }

      // Server-side rate limit check (authoritative when deployed, fast fail-open otherwise)
      const srvCheck = await checkServerRateLimit('auth', null);
      if (!srvCheck.allowed) {
        if (window.authPage) window.authPage.showError(srvCheck.message);
        return;
      }

      // Resolve dashboard redirect relative to /html/auth(.html) so clean URLs & subpaths both work
      const authBaseUrl = window.location.href.replace(/\/auth(\.html)?\/?([?#].*)?$/i, '/auth.html');
      const redirectTo = new URL('dashboard.html', authBaseUrl).href;
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo }
      });

      if (error) throw error;
      if (!data?.url) throw new Error('OAuth URL not received. Please try again.');

      redirecting = true;
      // Fallback if WebView or browser did not immediately trigger navigation inside signInWithOAuth
      setTimeout(() => {
        if (document.visibilityState === 'visible') {
          window.location.assign(data.url);
        }
      }, 150);
    } catch (error) {
      console.error('Google sign-in error:', error);
      recordAttempt('AUTH', null, true);
      if (window.authPage) window.authPage.showError(mapAuthError(error));
    } finally {
      if (!redirecting) {
        googleSignInButton.disabled = false;
        googleSignInButton.style.opacity = '';
        if (labelSpan) labelSpan.textContent = originalLabel;
      }
    }
  });
}

// Map custom UI error strings
function mapAuthError(error) {
  const message = (error?.message || '').toLowerCase();
  if (message.includes('rate limit') || message.includes('too many')) return 'Too many attempts. Please wait and try again.';
  if (message.includes('invalid format')) return 'Invalid email address format.';
  if (message.includes('invalid login credentials')) return 'Invalid email or password.';
  if (message.includes('already registered')) return 'This email is already registered.';
  if (message.includes('database error saving new user')) {
    return 'Account setup failed while creating your profile. Please try again or contact support.';
  }
  if (message.includes('signups not allowed')) {
    return 'New account signups are currently disabled.';
  }
  if (message.includes('at least 6 characters') || message.includes('at least 8 characters')) {
    return 'Password must be between 8 and 72 characters.';
  }
  return 'Authentication failed. Please try again.';
}

// Email/Password Submit Handler
if (authForm) {
  authForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (window.authPage) window.authPage.clearError();

    const email = document.getElementById('email').value.trim();
    const password = document.getElementById('password').value;
    const nameInput = document.getElementById('display-name') || document.getElementById('name'); // Hoisted before branching (#11)

    if (!email || !password) {
      if (window.authPage) window.authPage.showError('Please fill in all required fields.');
      return;
    }

    // UI state tracks whether we're on sign up or sign in
    const isSignUp = window.authPage && window.authPage.isSignUp ? window.authPage.isSignUp.val : false;

    // Strict schema validation
    const schemaName = isSignUp ? 'AUTH_SIGNUP' : 'AUTH_LOGIN';
    const validationData = { email, password };
    if (isSignUp) {
      validationData.fullName = nameInput ? nameInput.value.trim() : '';
    }
    const vResult = validate(schemaName, validationData);
    if (!vResult.valid) {
      if (window.authPage) window.authPage.showError(firstError(vResult));
      return;
    }

    // Rate limit check (per-IP + per-account)
    const rlCheck = checkAuthRateLimit(email);
    if (!rlCheck.allowed) {
      if (window.authPage) window.authPage.showError(rlCheck.message);
      return;
    }

    // Server-side rate limit check (authoritative)
    const srvCheck = await checkServerRateLimit('auth', email);
    if (!srvCheck.allowed) {
      if (window.authPage) window.authPage.showError(srvCheck.message);
      return;
    }

    if (window.authPage) window.authPage.setLoading(true);

    try {
      if (isSignUp) {
        // Handle Sign Up
        const fullName = nameInput ? nameInput.value.trim() : '';
        const nameParts = fullName.split(' ');
        const firstName = nameParts[0] || '';
        const lastName = nameParts.length > 1 ? nameParts.slice(1).join(' ') : '';

        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: window.location.origin + '/html/profile.html',
            data: {
              first_name: firstName,
              last_name: lastName,
              full_name: fullName
            }
          }
        });

        if (error) throw error;

        // Successful signup — reset backoff
        resetOnSuccess('AUTH', email);

        if (data.session) {
          window.location.href = '/html/profile.html';
        } else {
          if (window.authPage) window.authPage.showError('Please check your email for confirmation.');
        }

      } else {
        // Handle Sign In
        const { data, error } = await supabase.auth.signInWithPassword({
          email,
          password
        });

        if (error) throw error;

        // Successful login — reset backoff
        resetOnSuccess('AUTH', email);

        // Redirect to dashboard
        window.location.href = '/html/dashboard.html';
      }
    } catch (error) {
      console.error('Auth error:', error);
      recordAttempt('AUTH', email, true);
      if (window.authPage) window.authPage.showError(mapAuthError(error));
    } finally {
      if (window.authPage) window.authPage.setLoading(false);
    }
  });
}

// Forgot Password Handler (#24)
const forgotLink = document.getElementById('forgot-link');
if (forgotLink) {
  forgotLink.addEventListener('click', async (e) => {
    e.preventDefault();
    if (window.authPage) window.authPage.clearError();

    const email = document.getElementById('email')?.value.trim() || '';
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      if (window.authPage) window.authPage.showError('Enter your registered email address first, then click Forgot Password.');
      return;
    }

    const rlCheck = checkAuthRateLimit(email);
    if (!rlCheck.allowed) {
      if (window.authPage) window.authPage.showError(rlCheck.message);
      return;
    }

    const srvCheck = await checkServerRateLimit('auth', email);
    if (!srvCheck.allowed) {
      if (window.authPage) window.authPage.showError(srvCheck.message);
      return;
    }

    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: new URL('auth.html', window.location.href).href,
      });
      if (error) throw error;
      if (window.authPage) {
        window.authPage.showError('Password reset instructions sent. Check your inbox.');
      }
    } catch (error) {
      console.error('Password reset error:', error);
      recordAttempt('AUTH', email, true);
      if (window.authPage) window.authPage.showError(mapAuthError(error));
    }
  });
}

// Realtime Auth Page Highlights (Active Users & User Rating via RLS-safe RPC)
const STATS_REFRESH_INTERVAL_MS = 30000;

function formatUserCount(count) {
  if (!Number.isFinite(count) || count < 0) return '—';
  if (count >= 10000) {
    return `${(count / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  }
  return new Intl.NumberFormat('en-US').format(count);
}

function renderPlatformStats(stats) {
  const usersEl = document.getElementById('stat-active-users');
  const ratingEl = document.getElementById('stat-user-rating');
  const ratingLabelEl = document.getElementById('stat-rating-label');
  if (!usersEl && !ratingEl) return;

  const activeUsers = Number(stats?.active_users);
  if (usersEl) {
    if (Number.isFinite(activeUsers) && activeUsers >= 0) {
      usersEl.textContent = formatUserCount(activeUsers);
      usersEl.title = `${new Intl.NumberFormat('en-US').format(activeUsers)} registered ${activeUsers === 1 ? 'user' : 'users'}`;
    } else {
      usersEl.textContent = '—';
      usersEl.removeAttribute('title');
    }
  }

  const ratingCount = Number(stats?.rating_count || 0);
  const avgRating = stats?.avg_rating !== null && stats?.avg_rating !== undefined
    ? Number(stats.avg_rating)
    : NaN;

  if (ratingEl) {
    if (ratingCount > 0 && Number.isFinite(avgRating)) {
      ratingEl.textContent = `${avgRating.toFixed(1)}★`;
      const reviewWord = ratingCount === 1 ? 'review' : 'reviews';
      ratingEl.title = `Average from ${new Intl.NumberFormat('en-US').format(ratingCount)} user ${reviewWord}`;
      if (ratingLabelEl) ratingLabelEl.textContent = `User Rating (${formatUserCount(ratingCount)})`;
    } else {
      ratingEl.textContent = '—';
      ratingEl.title = 'No ratings submitted yet';
      if (ratingLabelEl) ratingLabelEl.textContent = 'User Rating';
    }
  }
}

async function fetchPlatformStats() {
  try {
    const { data, error } = await supabase.rpc('get_public_platform_stats');
    if (error) throw error;
    if (data) renderPlatformStats(data);
  } catch (error) {
    console.warn('[Auth] Live platform stats unavailable:', error?.message || error);
  }
}

function initRealtimePlatformStats() {
  if (!document.getElementById('stat-active-users') && !document.getElementById('stat-user-rating')) {
    return;
  }

  let lastFetchedAt = Date.now();
  fetchPlatformStats();

  const timerId = window.setInterval(() => {
    if (document.hidden) return;
    lastFetchedAt = Date.now();
    fetchPlatformStats();
  }, STATS_REFRESH_INTERVAL_MS);

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && Date.now() - lastFetchedAt >= STATS_REFRESH_INTERVAL_MS) {
      lastFetchedAt = Date.now();
      fetchPlatformStats();
    }
  });

  window.addEventListener('pagehide', () => window.clearInterval(timerId), { once: true });
}

initRealtimePlatformStats();

// Exemplar Student Demo Sign-In (requires supabase/seed_exemplar_users.sql)
const DEMO_ACCOUNTS = {
  aditya: {
    email: 'aditya4.demo@neurosync.app',
    password: 'NeuroSyncDemo!2026',
    label: 'Aditya_4'
  },
  aryan: {
    email: 'aryan11.demo@neurosync.app',
    password: 'NeuroSyncDemo!2026',
    label: 'Aryan_11'
  }
};

document.querySelectorAll('[data-demo-user]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const key = btn.getAttribute('data-demo-user');
    const account = DEMO_ACCOUNTS[key];
    if (!account) return;

    if (window.authPage) window.authPage.clearError();

    const rlCheck = checkAuthRateLimit(account.email);
    if (!rlCheck.allowed) {
      if (window.authPage) window.authPage.showError(rlCheck.message);
      return;
    }

    const originalHtml = btn.innerHTML;
    btn.disabled = true;
    btn.style.opacity = '0.7';
    btn.textContent = `Signing in as ${account.label}...`;

    try {
      const srvCheck = await checkServerRateLimit('auth', account.email);
      if (!srvCheck.allowed) {
        if (window.authPage) window.authPage.showError(srvCheck.message);
        return;
      }

      const { error } = await supabase.auth.signInWithPassword({
        email: account.email,
        password: account.password
      });

      if (error) throw error;
      resetOnSuccess('AUTH', account.email);
      window.location.href = '/html/dashboard.html';
    } catch (error) {
      console.error('Demo login error:', error);
      const msg = (error?.message || '').toLowerCase().includes('invalid login credentials')
        ? `Demo user ${account.label} is not seeded yet. Run supabase/seed_exemplar_users.sql in Supabase SQL Editor.`
        : mapAuthError(error);
      if (window.authPage) window.authPage.showError(msg);
      btn.disabled = false;
      btn.style.opacity = '';
      btn.innerHTML = originalHtml;
    }
  });
});
