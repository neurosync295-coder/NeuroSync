import { createClient } from "./vendor/supabase-js.js";

// Public anon fallback allows static previews to boot if gitignored js/config.js is absent.
// Security is enforced by Supabase Row-Level Security (RLS); never place service_role keys here.
const FALLBACK_SUPABASE_URL = "https://wpluzesjitwmklpwvqlv.supabase.co";
const FALLBACK_SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndwbHV6ZXNqaXR3bWtscHd2cWx2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzI3MTU4NTQsImV4cCI6MjA4ODI5MTg1NH0.eTiaHms5sKjd1SM136xtzJn7_6JmnAJg5elbs9PvQ2c";

let supabaseUrl = FALLBACK_SUPABASE_URL;
let supabaseAnonKey = FALLBACK_SUPABASE_ANON_KEY;

try {
    const cfg = await import("./config.js");
    if (cfg?.SUPABASE_URL) supabaseUrl = cfg.SUPABASE_URL;
    if (cfg?.SUPABASE_ANON_KEY) supabaseAnonKey = cfg.SUPABASE_ANON_KEY;
} catch {
    console.warn("[Supabase] ./config.js unavailable; using public anon fallback config.");
}

/**
 * Session timeout configuration
 * Auto-logout after inactivity to protect against unauthorized access
 * Set SESSION_TIMEOUT_MINUTES = 0 to disable (not recommended)
 */
const SESSION_TIMEOUT_MINUTES = 30;
const INACTIVITY_CHECK_INTERVAL_MS = 60000; // Check every minute

let inactivityTimeoutId = null;
let refreshTimeoutId = null;

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        // Session timeout - auto logout after inactivity
        logout({ scope }) {
            clearTimeout(inactivityTimeoutId);
            clearTimeout(refreshTimeoutId);
            return supabase.auth.signOut(scope);
        }
    }
});

// Track user activity for automatic logout
function resetInactivityTimer() {
    if (!SESSION_TIMEOUT_MINUTES || SESSION_TIMEOUT_MINUTES <= 0) return;

    clearTimeout(inactivityTimeoutId);
    clearTimeout(refreshTimeoutId);

    inactivityTimeoutId = setTimeout(async () => {
        try {
            await supabase.auth.signOut();
        } catch (e) {
            console.warn('Session auto-logout error:', e);
        }
    }, SESSION_TIMEOUT_MINUTES * 60 * 1000);
}

// Reset timer on user activity
function handleActivity() {
    resetInactivityTimer();
}

// Event listeners for user activity
if (typeof window !== 'undefined') {
    ['mousedown', 'mousemove', 'keypress', 'scroll', 'touchstart', 'visibilitychange'].forEach(event => {
        document.addEventListener(event, handleActivity, { passive: true });
    });

    // Also reset timer on auth state changes
    supabase.auth.onAuthStateChange((event) => {
        if (event === 'SIGNED_IN') {
            handleActivity();
        } else if (event === 'SIGNED_OUT' || event === 'USER_DELETED') {
            clearTimeout(inactivityTimeoutId);
            clearTimeout(refreshTimeoutId);
        }
    });
}
