import { initFeedback, loadUserFeedback } from '/js/feedback.js';
import { supabase } from '/js/supabase.js';

initFeedback();

let initialLoaded = false;

async function handleAuthenticatedSession(session) {
    if (!session?.user) return;
    await loadUserProfile(session.user);
    loadUserFeedback();
}

supabase.auth.onAuthStateChange(async (event, session) => {
    if (!session && event !== 'INITIAL_SESSION') {
        window.location.href = '/html/auth.html';
    } else if (session && !initialLoaded) {
        initialLoaded = true;
        await handleAuthenticatedSession(session);
    }
});

(async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
        window.location.href = 'auth.html';
        return;
    }
    if (!initialLoaded) {
        initialLoaded = true;
        await handleAuthenticatedSession(session);
    }
})();

async function loadUserProfile(user) {
    if (!user) return;
    try {
        const { data: profile } = await supabase
            .from('profiles')
            .select('first_name, last_name, class_grade, role')
            .eq('id', user.id)
            .single();

        const data = profile || {};
        const displayName = `${data.first_name || ''} ${data.last_name || ''}`.trim()
            || user.email?.split('@')[0]
            || 'USER_UNK';

        const elements = {
            'display-name': displayName,
            'display-email': user.email || '',
            'display-class': data.class_grade || 'UNKNOWN',
            'display-role': data.role || 'STUDENT'
        };

        for (const [id, value] of Object.entries(elements)) {
            const el = document.getElementById(id);
            if (el) el.textContent = String(value).toUpperCase();
        }
    } catch (error) {
        console.error('Error loading profile:', error);
    }
}

document.addEventListener('DOMContentLoaded', () => {
    const nodes = document.querySelectorAll('.star-node');
    const ratingInput = document.getElementById('feedback-rating');
    const ratingDisplay = document.getElementById('rating-display');

    nodes.forEach((node, idx) => {
        node.addEventListener('click', () => {
            const rating = idx + 1;
            if (ratingInput) ratingInput.value = rating;

            if (ratingDisplay) {
                ratingDisplay.textContent = (rating * 1.0).toFixed(2);
                ratingDisplay.classList.add('animate-pulse');
                setTimeout(() => ratingDisplay.classList.remove('animate-pulse'), 500);
            }

            nodes.forEach((n, i) => {
                if (i < rating) {
                    n.classList.add('active');
                    setTimeout(() => { n.style.transform = 'scale(1.1)'; }, i * 50);
                } else {
                    n.classList.remove('active');
                    n.style.transform = 'scale(1)';
                }
            });
        });

        node.addEventListener('mouseenter', () => {
            if (ratingInput?.value) return;
            nodes.forEach((n, i) => {
                if (i <= idx) n.style.backgroundColor = 'rgba(249, 115, 22, 0.4)';
            });
        });

        node.addEventListener('mouseleave', () => {
            if (ratingInput?.value) return;
            nodes.forEach((n) => { n.style.backgroundColor = ''; });
        });
    });

    const style = document.createElement('style');
    style.textContent = `
        .custom-scrollbar::-webkit-scrollbar { width: 4px; }
        .custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
        .custom-scrollbar::-webkit-scrollbar-thumb { background: #27272A; }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover { background: var(--accent-signal); }
    `;
    document.head.appendChild(style);
});
