import { supabase } from '/js/supabase.js';

let initialized = false;

async function startRewardsIfAuthed(session) {
    if (!session) return;
    if (initialized) return;
    initialized = true;
    const module = await import('/js/rewards.js');
    module.initRewards();
}

document.addEventListener('neurosync:auth-update', async (e) => {
    const { session, event } = e.detail || {};
    if (session) {
        await startRewardsIfAuthed(session);
    } else if (event === 'SIGNED_OUT' || event === 'INITIAL_SESSION') {
        window.location.href = '/html/auth.html';
    }
});

document.addEventListener('DOMContentLoaded', async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (session) {
        await startRewardsIfAuthed(session);
    }
});
