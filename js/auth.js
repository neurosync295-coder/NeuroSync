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
  const oauthErr = searchParams.get('error_description') || hashParams.get('error_description') || searchParams.get('error') || hashParams.get('error');
  if (oauthErr && window.authPage) {
    window.authPage.showError(decodeURIComponent(oauthErr.replace(/\+/g, ' ')));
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

      // Resolve dashboard redirect relative to current location so subpaths & root both work
      const redirectTo = new URL('dashboard.html', window.location.href).href;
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
