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
        return normalized.endsWith(path);
    });
}

function isRetryableError(err) {
    const msg = err?.message || '';
    return msg.includes('Lock') ||
        msg.includes('NetworkError') ||
        msg.includes('fetch') ||
        err?.name === 'TypeError';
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
    let session = null;
    let retries = 0;
    const maxRetries = 3;

    while (retries < maxRetries) {
        try {
            const { data, error } = await supabase.auth.getSession();
            if (error) throw error;
            session = data.session;
            break;
        } catch (err) {
            console.warn(`NeuroSync Guard: Session fetch attempt ${retries + 1} failed:`, err.message);
            if (isRetryableError(err)) {
                retries++;
                await new Promise(r => setTimeout(r, 500 * retries));
            } else {
                break;
            }
        }
    }

    const isPublic = isPublicRoute(window.location.pathname);

    if (!session && !isPublic) {
        console.warn('NeuroSync Guard: Unauthorized access attempt. Redirecting to auth sector.');
        window.location.href = '/html/auth.html';
        return;
    }

    revealProtectedContent();

    if (session) {
        console.log('NeuroSync Guard: Sync active. Session verified for UID:', session.user.id.substring(0, 8));
    }
}

// Run check immediately
checkAuth();

// Listen for auth state changes
supabase.auth.onAuthStateChange((event) => {
    console.log(`[AuthGuard] Event: ${event}`);
    if (event === 'SIGNED_OUT' && !isPublicRoute(window.location.pathname)) {
        window.location.href = '/html/auth.html';
    }
});
