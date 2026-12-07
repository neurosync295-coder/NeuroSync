import { supabase } from '/js/supabase.js';

let authChecked = false;

async function verifyAndLoadPortal(user) {
    if (!user || authChecked) return;

    try {
        const startedAt = performance.now();
        const { data: profile, error } = await supabase
            .from('profiles')
            .select('first_name, last_name, role')
            .eq('id', user.id)
            .single();

        if (error || !profile || !profile.role || profile.role.toLowerCase() !== 'admin') {
            window.location.href = '/html/dashboard.html';
            return;
        }

        authChecked = true;
        const nameEl = document.getElementById('display-name');
        const roleEl = document.getElementById('display-role');
        if (nameEl) {
            nameEl.textContent = `${profile.first_name || ''} ${profile.last_name || ''}`.trim()
                || user.email?.split('@')[0]
                || 'ADMIN';
        }
        if (roleEl) roleEl.textContent = profile.role.toUpperCase();

        await loadLiveTelemetry(startedAt);

        const scanOverlay = document.getElementById('security-scan');
        if (scanOverlay) scanOverlay.style.display = 'none';
    } catch (error) {
        console.error('Error loading admin portal:', error);
        window.location.href = '/html/dashboard.html';
    }
}

async function loadLiveTelemetry(startedAt) {
    const latencyEl = document.getElementById('core-latency');
    const usersEl = document.getElementById('active-users-count');
    const dbStatusEl = document.getElementById('database-status');

    try {
        const { count, error } = await supabase
            .from('public_profiles')
            .select('*', { count: 'exact', head: true });

        const latencyMs = Math.max(1, Math.round(performance.now() - startedAt));
        if (latencyEl) latencyEl.textContent = `${latencyMs}ms`;

        if (error) throw error;
        if (usersEl) usersEl.textContent = Number(count || 0).toLocaleString();
        if (dbStatusEl) dbStatusEl.textContent = 'SYNCED';
    } catch (err) {
        console.warn('Live telemetry fallback:', err);
        if (dbStatusEl) {
            dbStatusEl.textContent = 'DEGRADED';
            dbStatusEl.classList.remove('text-green-500');
            dbStatusEl.classList.add('text-yellow-400');
        }
    }
}

document.addEventListener('DOMContentLoaded', async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
        window.location.href = '/html/admin-login.html';
        return;
    }
    await verifyAndLoadPortal(session.user);
});

supabase.auth.onAuthStateChange(async (event, session) => {
    if (!session && event === 'SIGNED_OUT') {
        window.location.href = '/html/admin-login.html';
    } else if (session && event !== 'INITIAL_SESSION') {
        await verifyAndLoadPortal(session.user);
    }
});
