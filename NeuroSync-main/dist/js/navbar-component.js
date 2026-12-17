/**
 * NeuroSync Universal Navbar (The Horizon)
 * Handles dynamic top-bar injection and user state synchronization across all pages.
 */

const NAVBAR_SCRIPT_SRC = document.currentScript ? document.currentScript.src : '';
const NAVBAR_SCRIPT_BASE = NAVBAR_SCRIPT_SRC.substring(0, NAVBAR_SCRIPT_SRC.lastIndexOf('/') + 1);

let lastDispatchedAuthKey = null;
let notifSubscription = null;
let notificationsInitialized = false;

document.addEventListener('DOMContentLoaded', () => {
    initUniversalNavbar();
});

async function initUniversalNavbar() {
    const pfx = '/';
    const htmlPfx = '/html/';

    const navbarHTML = `
        <header id="universal-navbar" class="fixed top-0 left-0 right-0 z-40 h-16 border-b border-white/5 bg-black/80 backdrop-blur-xl">
            <div class="max-w-[1600px] mx-auto h-full px-6 flex items-center justify-between">
                <!-- Left: Branding & Site Trigger -->
                <div class="flex items-center gap-6">
                    <button id="mobile-menu-btn" class="hidden items-center justify-center p-2 -ml-2 hover:bg-white/5 transition-colors group">
                        <span class="material-symbols-outlined text-white/50 group-hover:text-red-500 transition-colors">menu</span>
                    </button>
                    <a href="${pfx}index.html" class="flex items-center gap-3 group">
                        <img src="${pfx}assets/Navbar_logo copy.png" alt="NeuroSync Logo" class="h-6 w-auto grayscale contrast-125 group-hover:grayscale-0 transition-all">
                        <span class="hidden md:block text-[10px] font-black tracking-[0.4em] uppercase text-white/30 group-hover:text-white transition-colors">NeuroSync // Horizon</span>
                    </a>
                </div>

                <!-- Center: Primary Navigation (Desktop) -->
                <nav class="hidden lg:flex items-center gap-8">
                    <a href="${htmlPfx}profile.html" class="nav-link-std">Profile</a>
                    <a href="${htmlPfx}dashboard.html" class="nav-link-std">Dashboard</a>
                    <a href="${htmlPfx}social.html" class="nav-link-std">Social</a>
                    <a href="${htmlPfx}study-library.html" class="nav-link-std">Vault</a>
                    <a href="${htmlPfx}rewards.html" class="nav-link-std">Rewards</a>
                    <a href="${htmlPfx}about.html" class="nav-link-std">About Us</a>
                    <div id="nav-auth-links" class="hidden items-center gap-8"></div>
                </nav>

                <!-- Right: Profile & Controls -->
                <div class="flex items-center gap-4">
                    <!-- Theme Toggle -->
                    <button id="nav-theme-toggle" class="size-10 flex items-center justify-center border border-white/10 hover:border-red-500 transition-colors">
                        <span class="material-symbols-outlined text-sm text-white/50">dark_mode</span>
                    </button>

                    <!-- Notifications Dropdown (Auth only) -->
                    <div id="nav-notif-container" class="hidden relative">
                        <button id="nav-notif-btn" class="size-10 flex items-center justify-center border border-white/10 hover:border-red-500 transition-all relative group">
                            <span class="material-symbols-outlined text-sm text-white/50 group-hover:text-white transition-colors">notifications</span>
                            <div id="nav-notif-badge" class="hidden absolute top-0 right-0 size-2 bg-red-600 border border-black animate-pulse"></div>
                        </button>

                        <div id="nav-notif-panel" class="hidden absolute top-full right-0 mt-2 w-80 bg-black/95 border border-white/10 shadow-2xl backdrop-blur-3xl z-50 overflow-hidden">
                            <div class="px-4 py-3 border-b border-white/5 flex items-center justify-between">
                                <span class="text-[9px] font-black uppercase tracking-widest text-white/40">Synchronization Alerts</span>
                                <button id="nav-notif-clear" class="text-[8px] font-bold text-red-500 hover:text-white uppercase tracking-tighter transition-colors">Clear All</button>
                            </div>
                            <div id="nav-notif-list" class="max-h-[400px] overflow-y-auto custom-scrollbar">
                                <div class="p-8 text-center text-[10px] text-white/20 uppercase tracking-widest italic">No Link Established</div>
                            </div>
                        </div>
                    </div>

                    <!-- Auth Action (Login/Connect if not logged in) -->
                    <button id="nav-auth-btn" class="hidden h-10 px-6 items-center justify-center bg-red-600 text-black text-[10px] font-black uppercase tracking-widest hover:bg-white transition-all">
                        Connect
                    </button>

                    <!-- User Profile Box -->
                    <div id="nav-profile-box" class="flex items-center gap-3 cursor-pointer group/nav-prof">
                        <div class="flex flex-col items-end">
                            <div id="nav-user-name" class="text-[9px] font-black text-white/90 uppercase tracking-widest group-hover/nav-prof:text-red-500 transition-colors">--</div>
                            <div id="nav-user-class" class="text-[7px] font-mono text-zinc-500 uppercase tracking-tighter">--</div>
                        </div>
                        <div id="nav-user-photo" class="size-10 border border-white/10 group-hover/nav-prof:border-red-500 transition-colors bg-cover bg-center flex items-center justify-center overflow-hidden">
                            <span class="material-symbols-outlined text-lg text-white/20">person</span>
                        </div>
                    </div>
                </div>
            </div>

            <style>
                .nav-link-std {
                    font-size: 9px;
                    font-weight: 900;
                    text-transform: uppercase;
                    letter-spacing: 0.3em;
                    color: rgba(255, 255, 255, 0.4);
                    transition: all 0.3s;
                    position: relative;
                }
                .nav-link-std:hover {
                    color: #FFFFFF;
                }
                .nav-link-std.is-active {
                    color: #EF4444;
                }
                .nav-link-std.is-active::after {
                    content: '';
                    position: absolute;
                    bottom: -4px;
                    left: 0;
                    width: 100%;
                    height: 1px;
                    background: #EF4444;
                }
                .custom-scrollbar::-webkit-scrollbar { width: 4px; }
                .custom-scrollbar::-webkit-scrollbar-track { background: rgba(255, 255, 255, 0.02); }
                .custom-scrollbar::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.1); border-radius: 0; }
                .custom-scrollbar::-webkit-scrollbar-thumb:hover { background: #EF4444; }
                @keyframes pulse {
                    0%, 100% { opacity: 1; transform: scale(1); }
                    50% { opacity: 0.5; transform: scale(1.2); }
                }
                .animate-pulse { animation: pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite; }
            </style>
        </header>
        <div class="h-16 w-full"></div>
    `;

    const navContainer = document.createElement('div');
    navContainer.id = 'universal-navbar-container';
    document.body.prepend(navContainer);
    navContainer.innerHTML = navbarHTML;

    highlightActiveLink();
    setupAuthSync(pfx);
    setupThemeToggle();
    initModalLogic();

    const authBtn = document.getElementById('nav-auth-btn');
    if (authBtn) {
        authBtn.addEventListener('click', () => window.openAuthModal());
    }

    window.profileBoxClick = () => {
        import('/js/supabase.js').then(async ({ supabase }) => {
            const { data: { session } } = await supabase.auth.getSession();
            if (session?.user) {
                window.location.href = `${htmlPfx}profile.html`;
            } else {
                window.openAuthModal();
            }
        });
    };

    const profileBox = document.getElementById('nav-profile-box');
    if (profileBox) {
        profileBox.addEventListener('click', () => window.profileBoxClick());
    }

    if (typeof window.initSideMenuInteractivity === 'function') {
        window.initSideMenuInteractivity();
    }

    import('/js/bottom-nav.js').catch(err =>
        console.warn('[Navbar] Bottom nav load error:', err)
    );
}

function highlightActiveLink() {
    const path = window.location.pathname.split('/').pop() || 'index.html';
    const links = document.querySelectorAll('.nav-link-std');
    links.forEach(link => {
        const href = link.getAttribute('href').split('/').pop();
        if (href === path) {
            link.classList.add('is-active');
        }
    });
}

function setupAuthSync(pfx) {
    const importPath = '/js/supabase.js';
    import(importPath).then(({ supabase }) => {
        // onAuthStateChange emits INITIAL_SESSION in Supabase JS v2; deduplicate per (event, userId) (#21)
        supabase.auth.onAuthStateChange((event, session) => {
            const authKey = `${event}:${session?.user?.id || 'guest'}`;
            if (authKey === lastDispatchedAuthKey) return;
            lastDispatchedAuthKey = authKey;

            handleAuthState(event, session, supabase);
            if (session?.user) {
                initNotifications(supabase, session.user);
                logSiteAccess(supabase, session.user);
            } else if (event === 'SIGNED_OUT') {
                notificationsInitialized = false;
                const list = document.getElementById('nav-notif-list');
                const badge = document.getElementById('nav-notif-badge');
                if (list) list.innerHTML = '<div class="p-8 text-center text-[10px] text-white/20 uppercase tracking-widest italic">No Link Established</div>';
                if (badge) badge.classList.add('hidden');
            }
        });
    });
}

async function handleAuthState(event, session, supabase) {
    if (!session) {
        try {
            const { data, error } = await supabase.auth.getSession();
            if (error) throw error;
            session = data?.session;
        } catch (err) {
            console.warn('[Navbar] Session fetch error (likely lock contention):', err.message);
            if (err.message.includes('Lock')) {
                await new Promise(r => setTimeout(r, 1000));
                const { data } = await supabase.auth.getSession();
                session = data?.session;
            }
        }
    }

    const authBtn = document.getElementById('nav-auth-btn');
    const authLinks = document.getElementById('nav-auth-links');
    const mobileMenuBtn = document.getElementById('mobile-menu-btn');
    const profileBox = document.getElementById('nav-profile-box');
    const notifContainer = document.getElementById('nav-notif-container');

    window.__neurosync_auth = { session, supabase, event };

    if (session?.user) {
        if (authBtn) {
            authBtn.classList.add('hidden');
            authBtn.classList.remove('flex');
        }
        if (authLinks) {
            authLinks.classList.remove('hidden');
            authLinks.classList.add('flex');
        }
        if (mobileMenuBtn) {
            mobileMenuBtn.classList.remove('hidden');
            mobileMenuBtn.classList.add('flex');
        }
        if (profileBox) {
            syncNavbarProfile(supabase, session.user);
        }
        if (notifContainer) {
            notifContainer.classList.remove('hidden');
            notifContainer.classList.add('block');
        }
    } else {
        if (authBtn) {
            authBtn.classList.remove('hidden');
            authBtn.classList.add('flex');
        }
        if (authLinks) {
            authLinks.classList.add('hidden');
            authLinks.classList.remove('flex');
        }
        if (mobileMenuBtn) {
            mobileMenuBtn.classList.add('hidden');
            mobileMenuBtn.classList.remove('flex');
        }
        if (profileBox) {
            syncNavbarProfile(supabase, null);
        }
        if (notifContainer) {
            notifContainer.classList.add('hidden');
            notifContainer.classList.remove('block');
        }
    }

    // Dispatch shared event once per auth change (#21)
    document.dispatchEvent(new CustomEvent('neurosync:auth-update', {
        detail: { session, supabase, event }
    }));
}

function initNotifications(supabase, user) {
    const btn = document.getElementById('nav-notif-btn');
    const panel = document.getElementById('nav-notif-panel');
    const clearBtn = document.getElementById('nav-notif-clear');

    if (!btn || !panel) return;
    if (notificationsInitialized) {
        syncNotifications(supabase, user);
        return;
    }
    notificationsInitialized = true;

    btn.addEventListener('click', (e) => {
        e.stopPropagation();
        panel.classList.toggle('hidden');
        if (!panel.classList.contains('hidden')) {
            syncNotifications(supabase, user);
        }
    });

    document.addEventListener('click', (e) => {
        if (!panel.contains(e.target) && !btn.contains(e.target)) {
            panel.classList.add('hidden');
        }
    });

    if (clearBtn) {
        clearBtn.addEventListener('click', async () => {
            const { error } = await supabase
                .from('notifications')
                .update({ is_read: true })
                .eq('user_id', user.id)
                .eq('is_read', false);

            if (!error) syncNotifications(supabase, user);
        });
    }

    syncNotifications(supabase, user);
    setupNotificationRealtime(supabase, user);
}

async function handleNotificationClick(supabase, user, id, type) {
    const { error } = await supabase
        .from('notifications')
        .update({ is_read: true })
        .eq('id', id)
        .eq('user_id', user.id);

    if (!error) {
        syncNotifications(supabase, user);
        if (type === 'friend_request' || type === 'chat' || type === 'challenge') {
            window.location.href = '/html/social.html';
        }
    }
}

async function syncNotifications(supabase, user) {
    const list = document.getElementById('nav-notif-list');
    const badge = document.getElementById('nav-notif-badge');
    if (!list) return;

    const { data: notifs, error } = await supabase
        .from('notifications')
        .select('id, message, type, is_read, created_at')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(10);

    if (error) {
        console.error('[Notifications] Sync error:', error);
        return;
    }

    const unreadCount = notifs.filter(n => !n.is_read).length;
    if (badge) {
        badge.classList.toggle('hidden', unreadCount === 0);
    }

    // Build notification items safely using DOM APIs to prevent Stored XSS (#6)
    list.innerHTML = '';
    if (notifs.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'p-8 text-center text-[10px] text-white/20 uppercase tracking-widest italic';
        empty.textContent = 'No Link Established';
        list.appendChild(empty);
        return;
    }

    const typeColorMap = {
        friend_request: 'text-orange-500',
        chat: 'text-teal-400',
        challenge: 'text-yellow-500',
        approval: 'text-green-500',
        rejection: 'text-red-500',
    };

    notifs.forEach(n => {
        const item = document.createElement('div');
        item.className = `p-4 border-b border-white/5 hover:bg-white/[0.02] transition-colors cursor-pointer group/notif ${n.is_read ? 'opacity-50' : ''}`;
        item.addEventListener('click', () => handleNotificationClick(supabase, user, n.id, n.type || 'system'));

        const header = document.createElement('div');
        header.className = 'flex justify-between items-start mb-1';

        const typeSpan = document.createElement('span');
        typeSpan.className = `text-[8px] font-black uppercase tracking-tighter ${typeColorMap[n.type] || 'text-blue-500'}`;
        typeSpan.textContent = `${n.type || 'SYSTEM'} // ALERT`;

        const timeSpan = document.createElement('span');
        timeSpan.className = 'text-[7px] font-mono text-white/20 uppercase';
        timeSpan.textContent = new Date(n.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

        header.append(typeSpan, timeSpan);

        const msgP = document.createElement('p');
        msgP.className = 'text-[10px] text-zinc-400 group-hover/notif:text-white transition-colors leading-relaxed';
        msgP.textContent = n.message || '';

        item.append(header, msgP);
        list.appendChild(item);
    });
}

function setupNotificationRealtime(supabase, user) {
    if (notifSubscription) {
        supabase.removeChannel(notifSubscription);
    }

    notifSubscription = supabase
        .channel('public:notifications')
        .on('postgres_changes', {
            event: 'INSERT',
            schema: 'public',
            table: 'notifications',
            filter: `user_id=eq.${user.id}`
        }, () => {
            syncNotifications(supabase, user);
        })
        .subscribe();
    import('/js/auth-guard.js')
        .then(({ registerRealtimeChannel }) => {
            if (typeof registerRealtimeChannel === 'function') {
                registerRealtimeChannel(notifSubscription);
            }
        })
        .catch(err => console.warn('[Navbar] Realtime channel registration skipped:', err?.message || err));
}

async function syncNavbarProfile(supabase, user) {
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

    const nameEl = document.getElementById('nav-user-name');
    const classEl = document.getElementById('nav-user-class');
    const photoEl = document.getElementById('nav-user-photo');

    if (user) {
        try {
            const { data: profile } = await supabase
                .from('profiles')
                .select('first_name, last_name, class_grade, photo_url')
                .eq('id', user.id)
                .single();

            if (profile) {
                const fullName = `${profile.first_name || ''} ${profile.last_name || ''}`.trim() || user.email.split('@')[0];
                if (nameEl) nameEl.textContent = fullName;
                if (classEl) classEl.textContent = profile.class_grade || 'New Student';

                if (photoEl) {
                    photoEl.style.backgroundImage = 'none';
                    photoEl.innerHTML = '';
                    if (isSafeImageUrl(profile.photo_url)) {
                        const img = document.createElement('img');
                        img.src = profile.photo_url;
                        img.alt = 'Profile Avatar';
                        img.className = 'w-full h-full object-cover';
                        photoEl.appendChild(img);
                    } else {
                        photoEl.innerHTML = '<span class="material-symbols-outlined text-lg text-white/20">person</span>';
                    }
                }
            }
        } catch (err) {
            console.warn('[Navbar] Profile sync error:', err.message);
        }
    } else {
        if (nameEl) nameEl.textContent = 'Guest';
        if (classEl) classEl.textContent = 'Not Connected';
        if (photoEl) {
            photoEl.style.backgroundImage = 'none';
            photoEl.innerHTML = '<span class="material-symbols-outlined text-lg text-white/20">person</span>';
        }
    }
}

function setupThemeToggle() {
    const btn = document.getElementById('nav-theme-toggle');
    if (!btn) return;

    btn.addEventListener('click', () => {
        const current = localStorage.getItem('ns-theme') || 'dark';
        const nextTheme = current === 'light'
            ? (localStorage.getItem('ns-last-dark-theme') || 'dark')
            : 'light';

        if (typeof window.applyTheme === 'function') {
            window.applyTheme(nextTheme, true);
            return;
        }

        const isDark = nextTheme !== 'light';
        document.documentElement.classList.toggle('dark', isDark);
        document.documentElement.classList.toggle('light', !isDark);
        if (document.body) {
            document.body.classList.toggle('dark', isDark);
            document.body.classList.toggle('light', !isDark);
        }
        const icon = btn.querySelector('span');
        if (icon) icon.textContent = isDark ? 'dark_mode' : 'light_mode';
        localStorage.setItem('ns-theme', nextTheme);
        localStorage.setItem('theme', nextTheme);
    });

    const saved = localStorage.getItem('ns-theme') || 'dark';
    const isLight = saved === 'light';
    const icon = btn.querySelector('span');
    if (icon) icon.textContent = isLight ? 'light_mode' : 'dark_mode';
}

function initModalLogic() {
    window.openAuthModal = () => {
        window.location.href = '/html/auth.html';
    };
    window.closeAuthModal = () => { };
    window.toggleAuthMode = () => { };
}

const ACCESS_LOG_COOLDOWN_MS = 30 * 60 * 1000;
let accessLogInFlight = false;

async function logSiteAccess(supabase, user) {
    const pathname = window.location.pathname || '/index.html';
    if (pathname.endsWith('dashboard-lab.html')) return;
    if (!user?.id || accessLogInFlight) return;

    const storageKey = `ns_access_logged_${user.id}`;
    const lastLogged = Number(sessionStorage.getItem(storageKey) || 0);
    const now = Date.now();
    if (lastLogged && now - lastLogged < ACCESS_LOG_COOLDOWN_MS) return;

    accessLogInFlight = true;
    try {
        const { error } = await supabase
            .from('site_access_logs')
            .insert({ user_id: user.id, page: pathname });

        if (!error) {
            sessionStorage.setItem(storageKey, String(now));
            document.dispatchEvent(new CustomEvent('neurosync:access-logged'));
        } else {
            console.warn('[Navbar] site_access_logs insert skipped:', error.message);
        }
    } catch (err) {
        console.warn('[Navbar] site_access_logs tracking unavailable:', err.message);
    } finally {
        accessLogInFlight = false;
    }
}
