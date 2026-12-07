import { supabase } from '/js/supabase.js';

let initialized = false;

async function bootStudyLibrary() {
    if (initialized) return;
    initialized = true;
    const module = await import('/js/study-library.js');
    module.initStudyLibrary();
}

document.addEventListener('neurosync:auth-update', () => {
    bootStudyLibrary();
});

document.addEventListener('DOMContentLoaded', async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (session) {
        bootStudyLibrary();
    }
});
