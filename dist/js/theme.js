/**
 * NeuroSync Global Theme Handler
 * Manages dark/light mode transitions and persistence.
 * Matches the Obsidian Stream design system.
 */

const THEMES = {
    dark: {
        name: 'Obsidian Dark',
        vars: {
            '--bg-primary': '#0D0D0E',
            '--bg-secondary': '#111112',
            '--bg-tertiary': '#161618',
            '--bg-obsidian': '#0D0D0E',
            '--bg-graphite': '#161618',
            '--text-primary': '#FAFAFA',
            '--text-secondary': '#A1A1AA',
            '--text-muted': '#52525B',
            '--border-primary': '#27272A',
            '--border-raw': '#27272A',
            '--accent-signal': '#F97316',
            '--accent-signal-dim': 'rgba(249,115,22,0.15)',
            '--bg-primary-legacy': '#0D0D0E',
            '--bg-secondary-legacy': '#111112',
            '--bg-tertiary-legacy': '#1C1C1E',
            '--text-primary-legacy': '#FAFAFA',
            '--text-secondary-legacy': '#A1A1AA',
            '--border-primary-legacy': '#27272A',
        },
        isDark: true
    },
    light: {
        name: 'Obsidian Light',
        vars: {
            '--bg-primary': '#EDF4F5',
            '--bg-secondary': '#F4F9F9',
            '--bg-tertiary': '#E3ECEE',
            '--bg-obsidian': '#EDF4F5',
            '--bg-graphite': '#E3ECEE',
            '--text-primary': '#09090B',
            '--text-secondary': '#52525B',
            '--text-muted': '#71717A',
            '--border-primary': '#D4D4D8',
            '--border-raw': '#D4D4D8',
            '--accent-signal': '#EA580C',
            '--accent-signal-dim': 'rgba(234,88,12,0.10)',
            '--bg-primary-legacy': '#EDF4F5',
            '--bg-secondary-legacy': '#F4F9F9',
            '--bg-tertiary-legacy': '#E3ECEE',
            '--text-primary-legacy': '#09090B',
            '--text-secondary-legacy': '#52525B',
            '--border-primary-legacy': '#D4D4D8',
        },
        isDark: false
    },
    crimson: {
        name: 'Crimson Red',
        vars: {
            '--bg-primary': '#0B0B0C',
            '--bg-secondary': '#140E0F',
            '--bg-tertiary': '#1D1416',
            '--bg-obsidian': '#0B0B0C',
            '--bg-graphite': '#1D1416',
            '--text-primary': '#FFFFFF',
            '--text-secondary': '#F4E2E4',
            '--text-muted': '#A58B8F',
            '--border-primary': '#3D1419',
            '--border-raw': '#3D1419',
            '--accent-signal': '#EF4444',
            '--accent-signal-dim': 'rgba(239,68,68,0.15)',
            '--bg-primary-legacy': '#0B0B0C',
            '--bg-secondary-legacy': '#140E0F',
            '--bg-tertiary-legacy': '#1D1416',
            '--text-primary-legacy': '#FFFFFF',
            '--text-secondary-legacy': '#F4E2E4',
            '--border-primary-legacy': '#3D1419',
        },
        isDark: true
    },
    emerald: {
        name: 'Emerald Pulse',
        vars: {
            '--bg-primary': '#060E0D',
            '--bg-secondary': '#0B1413',
            '--bg-tertiary': '#12211E',
            '--bg-obsidian': '#060E0D',
            '--bg-graphite': '#12211E',
            '--text-primary': '#ECFDF5',
            '--text-secondary': '#A7F3D0',
            '--text-muted': '#667C74',
            '--border-primary': '#112E27',
            '--border-raw': '#112E27',
            '--accent-signal': '#10B981',
            '--accent-signal-dim': 'rgba(16,185,129,0.15)',
            '--bg-primary-legacy': '#060E0D',
            '--bg-secondary-legacy': '#0B1413',
            '--bg-tertiary-legacy': '#12211E',
            '--text-primary-legacy': '#ECFDF5',
            '--text-secondary-legacy': '#A7F3D0',
            '--border-primary-legacy': '#112E27',
        },
        isDark: true
    },
    cobalt: {
        name: 'Midnight Cobalt',
        vars: {
            '--bg-primary': '#040814',
            '--bg-secondary': '#081026',
            '--bg-tertiary': '#0C1838',
            '--bg-obsidian': '#040814',
            '--bg-graphite': '#0C1838',
            '--text-primary': '#EFF6FF',
            '--text-secondary': '#BFDBFE',
            '--text-muted': '#60A5FA',
            '--border-primary': '#182E63',
            '--border-raw': '#182E63',
            '--accent-signal': '#3B82F6',
            '--accent-signal-dim': 'rgba(59,130,246,0.15)',
            '--bg-primary-legacy': '#040814',
            '--bg-secondary-legacy': '#081026',
            '--bg-tertiary-legacy': '#0C1838',
            '--text-primary-legacy': '#EFF6FF',
            '--text-secondary-legacy': '#BFDBFE',
            '--border-primary-legacy': '#182E63',
        },
        isDark: true
    },
    cyberpunk: {
        name: 'Cyberpunk Amber',
        vars: {
            '--bg-primary': '#000000',
            '--bg-secondary': '#0B0B0C',
            '--bg-tertiary': '#141416',
            '--bg-obsidian': '#000000',
            '--bg-graphite': '#141416',
            '--text-primary': '#FDE047',
            '--text-secondary': '#EAB308',
            '--text-muted': '#854D0E',
            '--border-primary': '#2E2A08',
            '--border-raw': '#2E2A08',
            '--accent-signal': '#FACC15',
            '--accent-signal-dim': 'rgba(250,204,21,0.15)',
            '--bg-primary-legacy': '#000000',
            '--bg-secondary-legacy': '#0B0B0C',
            '--bg-tertiary-legacy': '#141416',
            '--text-primary-legacy': '#FDE047',
            '--text-secondary-legacy': '#EAB308',
            '--border-primary-legacy': '#2E2A08',
        },
        isDark: true
    },
    amethyst: {
        name: 'Amethyst Velvet',
        vars: {
            '--bg-primary': '#0A0512',
            '--bg-secondary': '#120A1F',
            '--bg-tertiary': '#1A0F2E',
            '--bg-obsidian': '#0A0512',
            '--bg-graphite': '#1A0F2E',
            '--text-primary': '#F3E8FF',
            '--text-secondary': '#D8B4FE',
            '--text-muted': '#7E22CE',
            '--border-primary': '#3B0764',
            '--border-raw': '#3B0764',
            '--accent-signal': '#A855F7',
            '--accent-signal-dim': 'rgba(168,85,247,0.15)',
            '--bg-primary-legacy': '#0A0512',
            '--bg-secondary-legacy': '#120A1F',
            '--bg-tertiary-legacy': '#1A0F2E',
            '--text-primary-legacy': '#F3E8FF',
            '--text-secondary-legacy': '#D8B4FE',
            '--border-primary-legacy': '#3B0764',
        },
        isDark: true
    },
    sakura: {
        name: 'Rose Gold / Sakura',
        vars: {
            '--bg-primary': '#FFF5F5',
            '--bg-secondary': '#FFF0F0',
            '--bg-tertiary': '#FFE3E3',
            '--bg-obsidian': '#FFF5F5',
            '--bg-graphite': '#FFE3E3',
            '--text-primary': '#2D161A',
            '--text-secondary': '#7A4F53',
            '--text-muted': '#A58386',
            '--border-primary': '#F8D7DA',
            '--border-raw': '#F8D7DA',
            '--accent-signal': '#E5989B',
            '--accent-signal-dim': 'rgba(229,152,155,0.15)',
            '--bg-primary-legacy': '#FFF5F5',
            '--bg-secondary-legacy': '#FFF0F0',
            '--bg-tertiary-legacy': '#FFE3E3',
            '--text-primary-legacy': '#2D161A',
            '--text-secondary-legacy': '#7A4F53',
            '--border-primary-legacy': '#F8D7DA',
        },
        isDark: false
    },
    solarized: {
        name: 'Solarized Retro',
        vars: {
            '--bg-primary': '#FDF6E3',
            '--bg-secondary': '#EEE8D5',
            '--bg-tertiary': '#E4DBCE',
            '--bg-obsidian': '#FDF6E3',
            '--bg-graphite': '#E4DBCE',
            '--text-primary': '#002B36',
            '--text-secondary': '#586E75',
            '--text-muted': '#93A1A1',
            '--border-primary': '#D3C6AA',
            '--border-raw': '#D3C6AA',
            '--accent-signal': '#B58900',
            '--accent-signal-dim': 'rgba(181,137,0,0.15)',
            '--bg-primary-legacy': '#FDF6E3',
            '--bg-secondary-legacy': '#EEE8D5',
            '--bg-tertiary-legacy': '#E4DBCE',
            '--text-primary-legacy': '#002B36',
            '--text-secondary-legacy': '#586E75',
            '--border-primary-legacy': '#D3C6AA',
        },
        isDark: false
    },
    oled: {
        name: 'OLED Pitch Dark',
        vars: {
            '--bg-primary': '#000000',
            '--bg-secondary': '#050505',
            '--bg-tertiary': '#0C0C0C',
            '--bg-obsidian': '#000000',
            '--bg-graphite': '#0C0C0C',
            '--text-primary': '#FFFFFF',
            '--text-secondary': '#E5E5E5',
            '--text-muted': '#737373',
            '--border-primary': '#262626',
            '--border-raw': '#262626',
            '--accent-signal': '#F5F5F5',
            '--accent-signal-dim': 'rgba(255,255,255,0.15)',
            '--bg-primary-legacy': '#000000',
            '--bg-secondary-legacy': '#050505',
            '--bg-tertiary-legacy': '#0C0C0C',
            '--text-primary-legacy': '#FFFFFF',
            '--text-secondary-legacy': '#E5E5E5',
            '--border-primary-legacy': '#262626',
        },
        isDark: true
    }
};

// Make THEMES and applyTheme globally accessible (#16)
window.NEUROSYNC_THEMES = THEMES;

function applyTheme(themeKey, isUserAction = true) {
    const themeObj = THEMES[themeKey] || THEMES['dark'];
    const root = document.documentElement;

    // Apply CSS variables
    Object.entries(themeObj.vars).forEach(([key, val]) => root.style.setProperty(key, val));

    // Toggle body & html classes
    const isDark = themeObj.isDark;

    root.classList.toggle('dark', isDark);
    root.classList.toggle('light', !isDark);
    root.classList.toggle('theme-dark', isDark);
    root.classList.toggle('theme-light', !isDark);

    if (document.body) {
        document.body.classList.toggle('dark', isDark);
        document.body.classList.toggle('light', !isDark);
    }

    // Update icon on ALL toggle buttons (including navbar toggle)
    document.querySelectorAll('#theme-toggle .material-symbols-outlined, #nav-theme-toggle .material-symbols-outlined').forEach(icon => {
        icon.textContent = !isDark ? 'light_mode' : 'dark_mode';
    });

    // Save to local storage
    localStorage.setItem('ns-theme', themeKey);
    localStorage.setItem('theme', themeKey); // Migrate legacy key too
    if (isDark) {
        localStorage.setItem('ns-last-dark-theme', themeKey);
    }

    // Award Chameleon badge on user-initiated theme changes (#16)
    if (isUserAction) {
        import('/js/supabase.js').then(async ({ supabase }) => {
            const { data: { session } } = await supabase.auth.getSession();
            if (session?.user) {
                import('/js/rewards.js').then(({ awardBadgeDirect }) => {
                    awardBadgeDirect(session.user.id, 'theme_switch');
                }).catch(() => { });
            }
        }).catch(() => { });
    }
}
window.applyTheme = applyTheme;

// Apply immediately from localStorage to prevent flash
(function () {
    const saved = localStorage.getItem('ns-theme') || 'dark';
    const themeObj = THEMES[saved] || THEMES['dark'];
    const vars = themeObj.vars;
    const root = document.documentElement;

    // Apply CSS variables immediately
    Object.entries(vars).forEach(([key, val]) => root.style.setProperty(key, val));

    root.setAttribute('data-theme', saved);

    // Minimal early-apply (no DOM icons yet, just HTML classes)
    const isDark = themeObj.isDark;
    if (isDark) {
        root.classList.add('theme-dark', 'dark');
        root.classList.remove('theme-light', 'light');
    } else {
        root.classList.add('theme-light', 'light');
        root.classList.remove('theme-dark', 'dark');
    }

    document.addEventListener('DOMContentLoaded', () => {
        // Full variable + class apply once DOM is ready (to catch body)
        applyTheme(saved, false);

        // Wire ALL toggle buttons
        document.querySelectorAll('#theme-toggle').forEach(btn => {
            btn.addEventListener('click', () => {
                const current = localStorage.getItem('ns-theme') || 'dark';
                // Toggle: if currently light, switch to last saved dark theme; if currently dark, switch to light.
                const newTheme = (current === 'light') ? (localStorage.getItem('ns-last-dark-theme') || 'dark') : 'light';
                applyTheme(newTheme, true);
            });
        });
    });
})();
