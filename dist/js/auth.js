import { supabase } from '/js/supabase.js';
import { checkAuthRateLimit, recordAttempt, resetOnSuccess } from '/js/rate-limiter.js';
import { validate, firstError } from '/js/input-validator.js';

// DOM elements
const authForm = document.getElementById('auth-form');
const googleSignInButton = document.getElementById('google-signin');

// Google Sign-In functionality (Supabase OAuth)
if (googleSignInButton) {
  googleSignInButton.addEventListener('click', async () => {
    try {
      if (window.authPage) window.authPage.clearError();

      // Rate limit check (IP-only for OAuth, no email available yet)
      const rlCheck = checkAuthRateLimit(null);
      if (!rlCheck.allowed) {
        if (window.authPage) window.authPage.showError(rlCheck.message);
        return;
      }

      // Check if running inside Capacitor native app
      const isCapacitor = window.Capacitor && window.Capacitor.Plugins;

      if (isCapacitor) {
        const { Browser } = window.Capacitor.Plugins;

        // 1. Request OAuth URL from Supabase with deep link redirect, skipping redirect in the WebView
        const { data, error } = await supabase.auth.signInWithOAuth({
          provider: 'google',
          options: {
            redirectTo: 'com.neurosync.app://auth-callback',
            skipBrowserRedirect: true
          }
        });

        if (error) throw error;

        // 2. Open the Google Consent Screen in the System Browser / Custom Tab
        if (data && data.url) {
          await Browser.open({ url: data.url });
        }
      } else {
        // Standard Web Login Redirect
        const { data, error } = await supabase.auth.signInWithOAuth({
          provider: 'google',
          options: {
            redirectTo: window.location.origin + '/html/dashboard.html'
          }
        });

        if (error) throw error;
      }
    } catch (error) {
      console.error('Google sign-in error:', error);
      recordAttempt('AUTH', null, true);
      if (window.authPage) window.authPage.showError(mapAuthError(error));
    }
  });
}

// Map custom UI error strings
function mapAuthError(error) {
  const message = error.message.toLowerCase();
  if (message.includes('rate limit') || message.includes('too many')) return 'Too many attempts. Please wait and try again.';
  if (message.includes('invalid format')) return 'Invalid email address format.';
  if (message.includes('invalid login credentials')) return 'Invalid email or password.';
  if (message.includes('already registered')) return 'This email is already registered.';
  if (message.includes('at least 6 characters')) return 'Password should be at least 6 characters.';
  return 'Authentication failed. Please try again.';
}

// Email/Password Submit Handler
if (authForm) {
  authForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (window.authPage) window.authPage.clearError();

    const email = document.getElementById('email').value.trim();
    const password = document.getElementById('password').value;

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
      const nameInput = document.getElementById('name');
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
          window.location.href = 'profile.html';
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
        window.location.href = 'dashboard.html';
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
