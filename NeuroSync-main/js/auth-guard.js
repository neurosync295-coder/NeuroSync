/**
 * NeuroSync Auth Guard
 * Protects restricted routes and redirects unauthenticated users to the auth page.
 */

import { supabase } from '/js/supabase.js';

const PUBLIC_PATHS = [
    '/',
    '/index.html',
    '/html/auth.html',
    '/html/about.html',
    '/html/admin-login.html'
];

function isPublicRoute(pathname) {
    let normalized = pathname || '/';
    if (normalized === '' || normalized === '/') {
        normalized = '/index.html';
    }
    return PUBLIC_PATHS.some(path => {
        if (path === '/') return normalized === '/index.html' || normalized === '/';
        const withoutExt = path.replace(/\.html$/i, '');
        return normalized.endsWith(path) || normalized.endsWith(withoutExt) || normalized.endsWith(`${withoutExt}/`);
    });
}

function isRetryableError(err) {
    const msg = err?.message || '';
    return msg.includes('Lock') ||
        msg.includes('NetworkError') ||
        msg.includes('fetch') ||
        err?.name === 'TypeError';
}

function getOAuthErrorFromUrl() {
    const searchParams = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const error = searchParams.get('error') || hashParams.get('error') || '';
    const errorDescription = searchParams.get('error_description') || hashParams.get('error_description') || '';
    const errorCode = searchParams.get('error_code') || hashParams.get('error_code') || '';
    if (!error && !errorDescription && !errorCode) return null;
    return { error, errorDescription, errorCode };
}

function hasOAuthCallbackParams() {
    const searchParams = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    return Boolean(
        searchParams.get('code') ||
        hashParams.get('access_token') ||
        hashParams.get('refresh_token')
    );
}

function buildAuthRedirectUrl(authError) {
    const url = new URL('/html/auth.html', window.location.origin);
    const urlError = getOAuthErrorFromUrl();
    if (urlError) {
        if (urlError.error) url.searchParams.set('error', urlError.error);
        if (urlError.errorDescription) url.searchParams.set('error_description', urlError.errorDescription);
        if (urlError.errorCode) url.searchParams.set('error_code', urlError.errorCode);
    } else if (authError?.message) {
        url.searchParams.set('error', authError.code || 'auth_callback_error');
        url.searchParams.set('error_description', authError.message);
    }
    return url.href;
}

async function waitForOAuthSession(timeoutMs = 2500) {
    return new Promise((resolve) => {
        let settled = false;
        let subscription = null;

        const finish = (session) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            subscription?.unsubscribe();
            resolve(session || null);
        };

        const timer = setTimeout(async () => {
            try {
                const { data } = await supabase.auth.getSession();
                finish(data?.session || null);
            } catch {
                finish(null);
            }
        }, timeoutMs);

        const { data } = supabase.auth.onAuthStateChange((event, session) => {
            if (session && (event === 'SIGNED_IN' || event === 'INITIAL_SESSION' || event === 'TOKEN_REFRESHED')) {
                finish(session);
            }
        });
        subscription = data?.subscription || null;
    });
}

function revealProtectedContent() {
    document.documentElement.style.visibility = 'visible';
    const pageContent = document.getElementById('page-content');
    if (pageContent) pageContent.style.visibility = 'visible';
}

// Hide protected page content immediately until auth is verified (#98)
if (!isPublicRoute(window.location.pathname)) {
    document.documentElement.style.visibility = 'hidden';
}

async function checkAuth() {
    const isPublic = isPublicRoute(window.location.pathname);
    const urlOAuthError = getOAuthErrorFromUrl();

    if (urlOAuthError && !isPublic) {
        console.warn('NeuroSync Guard: OAuth callback returned error:', urlOAuthError);
        window.location.href = buildAuthRedirectUrl(null);
        return;
    }

    let session = null;
    let lastAuthError = null;
    let retries = 0;
    const maxRetries = 3;

    while (retries < maxRetries) {
        try {
            const { data, error } = await supabase.auth.getSession();
            if (error) throw error;
            session = data.session;
            break;
        } catch (err) {
            lastAuthError = err;
            console.warn(`NeuroSync Guard: Session fetch attempt ${retries + 1} failed:`, err.message);
            if (isRetryableError(err)) {
                retries++;
                await new Promise(r => setTimeout(r, 500 * retries));
            } else {
                break;
            }
        }
    }

    if (!session && !lastAuthError && hasOAuthCallbackParams()) {
        session = await waitForOAuthSession();
    }

    if (!session && !isPublic) {
        console.warn('NeuroSync Guard: Unauthorized access attempt. Redirecting to auth sector.');
        window.location.href = buildAuthRedirectUrl(lastAuthError);
        return;
    }

    revealProtectedContent();

    if (session) {
        console.log('NeuroSync Guard: Sync active. Session verified for UID:', session.user.id.substring(0, 8));
    }
}

// Run check immediately
checkAuth();

// Track realtime channels for cleanup on sign-out
let realtimeChannels = new Set();

function cleanupRealtimeChannels() {
    for (const channel of realtimeChannels) {
        try {
            supabase.removeChannel(channel);
        } catch (e) {
            console.warn('[AuthGuard] Failed to remove realtime channel:', e.message);
        }
    }
    realtimeChannels.clear();
}

// Listen for auth state changes
supabase.auth.onAuthStateChange((event) => {
    console.log(`[AuthGuard] Event: ${event}`);
    if (event === 'SIGNED_OUT' && !isPublicRoute(window.location.pathname)) {
        cleanupRealtimeChannels();
        window.location.href = '/html/auth.html';
    }
});

// Register a realtime channel for cleanup tracking
export function registerRealtimeChannel(channel) {
    realtimeChannels.add(channel);
    return channel;
}

// Clean up on page unload (beforeunload) to prevent memory leaks
window.addEventListener('beforeunload', () => {
    cleanupRealtimeChannels();
});
