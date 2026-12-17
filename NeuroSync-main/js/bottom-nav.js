/**
 * NeuroSync Mobile Bottom Navigation
 * Instagram-style 5-tab fixed bottom bar for mobile (≤768px).
 *
 * Auto-injected by navbar-component.js — no HTML changes needed.
 * Tabs: Home (smart) | Dashboard | Social | Library | Profile (photo)
 * Floating ≡ button (top-left) triggers side menu.
 */

(function initBottomNav() {
    const htmlPfx = '/html/';

    // ── Guard: skip on auth/admin-login pages ──
    const currentPath = window.location.pathname;
    const NO_NAV_PAGES = ['auth.html', 'admin-login.html'];
    if (NO_NAV_PAGES.some(p => currentPath.endsWith(p))) return;

    // ── 1. BUILD HTML ─────────────────────────────────────────────
    const navHTML = `
        <nav id="mobile-bottom-nav" role="navigation" aria-label="Main Mobile Navigation">

            <!-- 1. Home (Smart: logged-in → dashboard, guest → auth) -->
            <button class="mobile-nav-item" id="mobile-nav-home" aria-label="Home">
                <span class="material-symbols-outlined mobile-nav-icon">home</span>
                <span class="mobile-nav-label">Home</span>
                <span class="mobile-nav-dot"></span>
            </button>

            <!-- 2. Dashboard -->
            <a href="${htmlPfx}dashboard.html" class="mobile-nav-item" id="mobile-nav-dashboard" aria-label="Dashboard">
                <span class="material-symbols-outlined mobile-nav-icon">dashboard</span>
                <span class="mobile-nav-label">Dashboard</span>
                <span class="mobile-nav-dot"></span>
            </a>

            <!-- 3. Social -->
            <a href="${htmlPfx}social.html" class="mobile-nav-item" id="mobile-nav-social" aria-label="Social">
                <span class="material-symbols-outlined mobile-nav-icon">group</span>
                <span class="mobile-nav-label">Social</span>
                <span class="mobile-nav-dot"></span>
            </a>

            <!-- 4. Study Library -->
            <a href="${htmlPfx}study-library.html" class="mobile-nav-item" id="mobile-nav-library" aria-label="Study Library">
                <span class="material-symbols-outlined mobile-nav-icon">library_books</span>
                <span class="mobile-nav-label">Library</span>
                <span class="mobile-nav-dot"></span>
            </a>

            <!-- 5. Profile (shows photo when logged in) -->
            <a href="${htmlPfx}profile.html" class="mobile-nav-item" id="mobile-nav-profile" aria-label="Profile">
                <div class="mobile-nav-photo" id="mobile-nav-photo-el">
                    <span class="material-symbols-outlined mobile-nav-icon" style="font-size:20px;">person</span>
                </div>
                <span class="mobile-nav-label">Profile</span>
                <span class="mobile-nav-dot"></span>
            </a>
        </nav>

        <!-- Floating ≡ Menu Button — top-left, triggers side menu (Option B) -->
        <button id="mobile-float-menu-btn" aria-label="Open Menu" title="Open Menu">
            <span class="material-symbols-outlined">menu</span>
        </button>
    `;

    // Inject container at end of body
    const container = document.createElement('div');
    container.id = 'mobile-bottom-nav-container';
    document.body.appendChild(container);
    container.innerHTML = navHTML;

    // ── 2. HIGHLIGHT ACTIVE TAB ───────────────────────────────────
    const page = currentPath.split('/').pop() || 'index.html';

    const tabMap = {
        'index.html': 'mobile-nav-home',
        'dashboard.html': 'mobile-nav-dashboard',
        'social.html': 'mobile-nav-social',
        'study-library.html': 'mobile-nav-library',
        'profile.html': 'mobile-nav-profile',
        // Mood, rewards etc. don't have a tab but don't need highlighting
    };

    const activePage = (page === '' || page === '/') ? 'index.html' : page;
    const activeTabId = tabMap[activePage];
    if (activeTabId) {
        const activeEl = document.getElementById(activeTabId);
        if (activeEl) activeEl.classList.add('mobile-nav-active');
    }

    // ── 3. SMART HOME BUTTON ──────────────────────────────────────
    const homeBtn = document.getElementById('mobile-nav-home');
    if (homeBtn) {
        homeBtn.addEventListener('click', async () => {
            try {
                const { supabase } = await import('/js/supabase.js');
                const { data: { session } } = await supabase.auth.getSession();
                window.location.href = session?.user
                    ? `${htmlPfx}dashboard.html`
                    : `${htmlPfx}auth.html`;
            } catch (err) {
                console.warn('[BottomNav] Smart home error:', err);
                window.location.href = `${htmlPfx}auth.html`;
            }
        });
    }

    function isSafeImageUrl(url) {
        if (!url || typeof url !== 'string') return false;
        if (/[\s'"()\\<>\x00-\x1F\x7F]/.test(url)) return false;
        try {
            const parsed = new URL(url);
            return parsed.protocol === 'https:' && !parsed.username && !parsed.password && parsed.hostname === 'wpluzesjitwmklpwvqlv.supabase.co';
        } catch {
            return false;
        }
    }

    // ── 4. PROFILE PHOTO SYNC ─────────────────────────────────────
    async function syncProfilePhoto(supabase, user) {
        const photoEl = document.getElementById('mobile-nav-photo-el');
        if (!photoEl) return;

        if (!user) {
            // Guest state — show person icon
            photoEl.style.backgroundImage = 'none';
            photoEl.innerHTML = '<span class="material-symbols-outlined mobile-nav-icon" style="font-size:20px;">person</span>';
            return;
        }

        try {
            const { data: profile } = await supabase
                .from('profiles')
                .select('photo_url')
                .eq('id', user.id)
                .single();

            photoEl.style.backgroundImage = 'none';
            photoEl.innerHTML = '';
            if (isSafeImageUrl(profile?.photo_url)) {
                const img = document.createElement('img');
                img.src = profile.photo_url;
                img.alt = 'Profile Avatar';
                img.className = 'w-full h-full object-cover';
                photoEl.appendChild(img);
            } else {
                photoEl.innerHTML = '<span class="material-symbols-outlined mobile-nav-icon" style="font-size:20px;">person</span>';
            }
        } catch (err) {
            console.warn('[BottomNav] Profile photo sync error:', err);
        }
    }

    // Listen for auth events from navbar-component.js
    document.addEventListener('neurosync:auth-update', (e) => {
        const { session, supabase } = e.detail;
        syncProfilePhoto(supabase, session?.user || null);
    });

    // Immediate sync if auth state already resolved (race-condition guard)
    if (window.__neurosync_auth) {
        const { session, supabase } = window.__neurosync_auth;
        if (supabase) syncProfilePhoto(supabase, session?.user || null);
    }

    // ── 5. FLOATING MENU BUTTON → TOGGLE SIDE MENU ───────────────
    /**
     * Exposes a global toggle for the side menu.
     * Uses same class manipulation as sidemenu.js toggleMenu().
     */
    window.toggleSideMenu = () => {
        const sideMenu = document.getElementById('side-menu');
        const overlay = document.getElementById('menu-overlay');
        if (!sideMenu || !overlay) {
            console.warn('[BottomNav] Side menu elements not found.');
            return;
        }
        const isHidden = sideMenu.classList.contains('-translate-x-full');
        if (isHidden) {
            sideMenu.classList.remove('-translate-x-full');
            overlay.classList.remove('invisible', 'opacity-0');
        } else {
            sideMenu.classList.add('-translate-x-full');
            overlay.classList.add('opacity-0');
            setTimeout(() => overlay.classList.add('invisible'), 300);
        }
    };

    const floatBtn = document.getElementById('mobile-float-menu-btn');
    if (floatBtn) {
        floatBtn.addEventListener('click', () => window.toggleSideMenu());
    }

    console.log('[BottomNav] Mobile bottom navigation injected.');
})();
