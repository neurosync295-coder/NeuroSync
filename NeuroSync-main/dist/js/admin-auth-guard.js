/**
 * NeuroSync Admin Auth Guard
 * Server-verified role check via Supabase Auth + profiles table.
 * Hides document content immediately until Admin role is confirmed.
 */

import { supabase } from '/js/supabase.js';

const isLoginPage = window.location.pathname.endsWith('admin-login.html');

if (!isLoginPage) {
    document.documentElement.style.visibility = 'hidden';
}

function revealAdminPage() {
    document.documentElement.style.visibility = 'visible';
}

(async () => {
    const { data: { session }, error: sessionError } = await supabase.auth.getSession();

    if (sessionError) {
        console.error('NeuroSync Admin Guard: Session fetch failed.', sessionError.message);
    }

    if (!session) {
        if (!isLoginPage) {
            window.location.href = 'admin-login.html';
        }
        return;
    }

    // Session exists — verify server-side role
    const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select('role')
        .eq('id', session.user.id)
        .single();

    if (profileError || !profile) {
        console.error('NeuroSync Admin Guard: Profile lookup failed.', profileError?.message);
        window.location.href = 'admin-login.html?error=profile_error';
        return;
    }

    if (profile.role !== 'Admin') {
        console.warn('NeuroSync Admin Guard: Insufficient role. Redirecting.');
        window.location.href = 'admin-login.html?error=unauthorized';
        return;
    }

    // role === 'Admin' — allow page to continue loading
    if (isLoginPage) {
        // Already authenticated admin hitting the login page — skip to dashboard
        window.location.href = 'admin-dashboard.html';
        return;
    }

    revealAdminPage();
})();
