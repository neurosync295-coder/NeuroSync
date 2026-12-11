import { supabase } from '/js/supabase.js';
import { initFocusTimer, setSessionDuration } from '/js/focus.js';
import { getLevelProgress, ALL_BADGES } from '/js/rewards.js';
import { escapeHtml } from '/js/utils.js';
import { createMathCarouselController } from '/js/math-carousel.js';
import { computeChallengeWinModel } from '/js/math-models.js';

let userProfile = null;
const statsState = {
    userId: null,
    rewards: null,
    focusSessions: [],
    moods: [],
    userMaterials: [],
    vaultMaterials: [],
    accessLogs: [],
    activeChallenge: null,
    accessTrackingMissing: false,
    activeTab: 'focus-points'
};

const mathCarousel = createMathCarouselController({
    isProduction: true,
    onApplyDuration: (mins) => {
        setSessionDuration(mins);
        document.querySelectorAll('#time-15, #time-25, #time-30, #time-45').forEach(b => {
            b.classList.remove('active-scroll', 'active-preset');
        });
        document.getElementById('focus-timer')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    },
    getData: () => ({
        points: statsState.rewards?.total_points || 0,
        focusSessions: statsState.focusSessions,
        moods: statsState.moods,
        userMaterials: statsState.userMaterials,
        vaultMaterials: statsState.vaultMaterials,
        accessLogs: statsState.accessLogs,
        challenge: statsState.activeChallenge,
        accessTrackingMissing: statsState.accessTrackingMissing
    })
});

function isProfileComplete(profile) {
    return profile && profile.first_name && profile.last_name && profile.age && profile.class_grade;
}

function initDashboardPageDom() {
    mathCarousel.init();
    document.querySelectorAll('[data-nav]').forEach(btn => {
        btn.addEventListener('click', () => {
            const dest = btn.getAttribute('data-nav');
            if (dest) window.location.href = dest;
        });
    });
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initDashboardPageDom);
} else {
    initDashboardPageDom();
}

document.addEventListener('neurosync:auth-update', async (e) => {
    const { session, event } = e.detail;
    const user = session?.user;

    if (user) {
        if (!window.focusTimerInitialized) {
            initFocusTimer();
            window.focusTimerInitialized = true;
        }

        const { data: profile } = await supabase
            .from('profiles')
            .select('*')
            .eq('id', user.id)
            .single();
        userProfile = profile || {};

        const displayName = `${userProfile.first_name || ''} ${userProfile.last_name || ''}`.trim() || user.email.split('@')[0] || 'Traveler';
        const firstName = userProfile.first_name || displayName.split(' ')[0];
        const welcomeMsg = document.getElementById('welcome-message');
        if (welcomeMsg) welcomeMsg.textContent = `Welcome back, ${firstName}! Let's make today productive.`;

        try {
            const { error: rpcErr } = await supabase.rpc('check_and_resolve_challenges');
            if (rpcErr) throw rpcErr;
        } catch (err) {
            console.log('Challenge resolution error:', err);
        }

        loadActiveChallengeBanner(user.id, 'active-challenge-banner-container');
        loadDashboardData(user.id);
        checkProfileCompletion();
    } else if (event === 'SIGNED_OUT') {
        const welcomeMsg = document.getElementById('welcome-message');
        if (welcomeMsg) welcomeMsg.textContent = 'Welcome, Traveler!';
    }
});

document.addEventListener('neurosync:focus-complete', () => {
    if (statsState.userId) {
        loadDashboardData(statsState.userId);
    }
});

document.addEventListener('neurosync:access-logged', async () => {
    if (statsState.userId) {
        await fetchAccessLogs(statsState.userId);
        mathCarousel.render();
    }
});

async function loadDashboardData(userId) {
    statsState.userId = userId;
    try {
        await Promise.all([
            fetchRewardsData(userId),
            fetchFocusSessions(userId),
            fetchMoods(userId),
            loadStudyMaterials(userId),
            fetchUserStudyMaterials(userId),
            fetchVaultStudyMaterials(),
            fetchAccessLogs(userId)
        ]);

        initTabListeners();
        renderStatsOverview();
        renderActiveTabDetail();
        mathCarousel.render();
    } catch (error) {
        console.error('Error loading dashboard data:', error);
    }
}

async function fetchRewardsData(userId) {
    try {
        const { data: rewards, error } = await supabase
            .from('rewards')
            .select('*')
            .eq('user_id', userId)
            .single();

        if (error && error.code !== 'PGRST116') throw error;
        statsState.rewards = rewards || { total_points: 0, avatar_level: 1 };
    } catch (error) {
        console.error('Error loading rewards:', error);
    }
}

async function fetchFocusSessions(userId) {
    try {
        const { data: sessions, error } = await supabase
            .from('focus_sessions')
            .select('*')
            .eq('user_id', userId);

        if (error) throw error;
        statsState.focusSessions = sessions || [];
    } catch (error) {
        console.error('Error loading focus sessions:', error);
    }
}

async function fetchMoods(userId) {
    try {
        const { data: moods, error } = await supabase
            .from('moods')
            .select('*')
            .eq('user_id', userId)
            .order('timestamp', { ascending: false });

        if (error) throw error;
        statsState.moods = moods || [];
    } catch (error) {
        console.error('Error loading moods:', error);
    }
}

async function fetchUserStudyMaterials(userId) {
    try {
        const { data, error } = await supabase
            .from('study_materials')
            .select('id, title, subject, status, created_at')
            .eq('uploader_id', userId);

        if (error) throw error;
        statsState.userMaterials = data || [];
    } catch (error) {
        console.error('Error loading user study materials:', error);
        statsState.userMaterials = [];
    }
}

async function fetchVaultStudyMaterials() {
    try {
        const { data, error } = await supabase
            .from('study_materials')
            .select('id, subject, status, created_at')
            .eq('status', 'approved')
            .limit(500);

        if (error) throw error;
        statsState.vaultMaterials = data || [];
    } catch (error) {
        console.error('Error loading vault study materials:', error);
        statsState.vaultMaterials = [];
    }
}

async function fetchAccessLogs(userId) {
    try {
        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

        const { data, error } = await supabase
            .from('site_access_logs')
            .select('accessed_at')
            .eq('user_id', userId)
            .gte('accessed_at', thirtyDaysAgo.toISOString())
            .order('accessed_at', { ascending: false });

        if (error) throw error;
        statsState.accessTrackingMissing = false;
        statsState.accessLogs = (data || []).map(row => row.accessed_at);
    } catch (error) {
        console.warn('Site access logs unavailable (run supabase/site_access_logs.sql):', error?.message || error);
        statsState.accessTrackingMissing = true;
        statsState.accessLogs = [];
    }
}

function renderStatsOverview() {
    const rewards = statsState.rewards;
    const stats = getLevelProgress(rewards ? rewards.total_points : 0);
    const pointsElement = document.getElementById('focus-points');
    const levelElement = document.getElementById('avatar-level');
    const progressBar = document.getElementById('level-progress');

    if (pointsElement) pointsElement.textContent = stats.points;
    if (levelElement) levelElement.textContent = `Lvl ${stats.level}`;

    if (progressBar) {
        progressBar.style.width = `${stats.percentage}%`;
    }

    const sessions = statsState.focusSessions;
    const completedSessions = sessions.filter(s => s.completed);

    const totalSessions = completedSessions.length;
    const totalMinutes = completedSessions.reduce((sum, s) => sum + (s.duration_minutes || 0), 0);

    const today = new Date().toDateString();
    const todaySessions = completedSessions.filter(s => s.start_time && new Date(s.start_time).toDateString() === today);
    const todayMinutes = todaySessions.reduce((sum, s) => sum + (s.duration_minutes || 0), 0);

    const totalSessionsEl = document.getElementById('total-sessions');
    const totalMinutesEl = document.getElementById('total-minutes');
    const todaySessionsEl = document.getElementById('today-sessions');
    const todayMinutesEl = document.getElementById('today-minutes');

    if (totalSessionsEl) totalSessionsEl.textContent = totalSessions;
    if (totalMinutesEl) totalMinutesEl.textContent = `${totalMinutes}`;
    if (todaySessionsEl) todaySessionsEl.textContent = todaySessions.length;
    if (todayMinutesEl) todayMinutesEl.textContent = `${todayMinutes}`;

    const moods = statsState.moods;
    const avgMoodEl = document.getElementById('avg-mood');
    const moodTrendEl = document.getElementById('mood-trend');

    const recentMoodsContainer = document.getElementById('recent-moods');
    if (recentMoodsContainer) {
        recentMoodsContainer.innerHTML = '';
        moods.slice(0, 5).forEach(m => {
            const date = new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
            const div = document.createElement('div');
            div.className = 'flex items-center justify-between p-3 bg-primary/20 rounded-lg border border-primary/30';
            div.innerHTML = `
                <div class="flex items-center gap-3">
                    <span class="text-2xl">${getMoodEmoji(m.mood)}</span>
                    <span class="text-sm font-medium text-primary">${escapeHtml(m.mood)}</span>
                </div>
                <span class="text-xs text-secondary">${escapeHtml(date)}</span>
            `;
            recentMoodsContainer.appendChild(div);
        });
    }

    if (avgMoodEl) {
        if (moods.length > 0) {
            const moodCounts = {};
            moods.forEach(m => {
                moodCounts[m.mood] = (moodCounts[m.mood] || 0) + 1;
            });

            let dominantMood = moods[0].mood;
            let maxCount = 0;
            for (const [moodName, count] of Object.entries(moodCounts)) {
                if (count > maxCount) {
                    maxCount = count;
                    dominantMood = moodName;
                }
            }
            avgMoodEl.textContent = getMoodEmoji(dominantMood);
            if (moodTrendEl) {
                const recentMood = moods[0].mood;
                moodTrendEl.textContent = `Dominant: ${dominantMood} (Recent: ${recentMood})`;
            }
        } else {
            avgMoodEl.textContent = '😐';
            if (moodTrendEl) moodTrendEl.textContent = 'No logs yet';
        }
    }

    const container = document.getElementById('recent-activity');
    if (container) {
        const activities = [
            ...moods.map(m => ({ type: 'mood', text: `Feeling ${m.mood}`, ts: m.timestamp, icon: 'mood' })),
            ...sessions.map(f => ({ type: 'focus', text: f.completed ? `Focused for ${f.duration_minutes}m` : `Incomplete Focus (${f.target_duration_minutes}m)`, ts: f.start_time, icon: f.completed ? 'timer' : 'timer_off' }))
        ].sort((a, b) => new Date(b.ts) - new Date(a.ts)).slice(0, 5);

        container.innerHTML = '';
        activities.forEach(act => {
            const date = new Date(act.ts).toLocaleDateString();
            const div = document.createElement('div');
            div.className = 'flex items-center gap-3 p-3 bg-primary/20 rounded-lg border border-primary/30';
            div.innerHTML = `
                <span class="material-symbols-outlined text-accent text-xl">${escapeHtml(act.icon)}</span>
                <div class="flex-1">
                    <p class="text-sm text-primary font-medium">${escapeHtml(act.text)}</p>
                    <p class="text-[10px] text-secondary uppercase tracking-widest">${escapeHtml(date)}</p>
                </div>
            `;
            container.appendChild(div);
        });
    }
}

function initTabListeners() {
    if (window.tabListenersInitialized) return;
    window.tabListenersInitialized = true;

    const tabs = document.querySelectorAll('.stat-tab-btn');
    tabs.forEach(tab => {
        tab.addEventListener('click', () => {
            const selectedTab = tab.getAttribute('data-tab');
            statsState.activeTab = selectedTab;

            tabs.forEach(t => {
                t.classList.remove('border-accent', 'ring-1', 'ring-accent/30', 'shadow-[0_0_15px_rgba(249,115,22,0.15)]', 'bg-secondary/85');
                t.classList.add('bg-secondary/50', 'backdrop-blur-sm', 'border-primary');
            });
            tab.classList.remove('bg-secondary/50', 'backdrop-blur-sm', 'border-primary');
            tab.classList.add('border-accent', 'ring-1', 'ring-accent/30', 'shadow-[0_0_15px_rgba(249,115,22,0.15)]', 'bg-secondary/85');

            renderActiveTabDetail();
        });
    });
}

async function renderActiveTabDetail() {
    const panel = document.getElementById('stats-detail-panel');
    if (!panel) return;

    panel.classList.remove('opacity-100', 'translate-y-0');
    panel.classList.add('opacity-0', 'translate-y-4');

    await new Promise(resolve => setTimeout(resolve, 150));

    let html = '';
    const activeTab = statsState.activeTab;

    if (activeTab === 'focus-points') {
        const rewards = statsState.rewards || { total_points: 0, avatar_level: 1 };
        const stats = getLevelProgress(rewards.total_points);
        const currentLevel = stats.level;
        const currentPoints = stats.points;
        const progressPercentage = stats.roundedPercentage;

        const xpSummary = stats.isMaxLevel
            ? `MAX LEVEL (${currentPoints} XP)`
            : `${currentPoints} / ${stats.nextThreshold} XP Total`;
        const progressText = stats.isMaxLevel
            ? 'MAX LEVEL ACHIEVED'
            : `${progressPercentage}% completed (${stats.pointsRemaining} XP to next level)`;

        html = `
            <div class="reveal-on-scroll">
                <div class="flex items-center justify-between mb-4">
                    <div>
                        <span class="text-xs font-bold text-accent tracking-[0.2em] uppercase">Telemetry // EXP_LOG</span>
                        <h3 class="text-xl font-bold text-primary mt-1">Focus Points Progression</h3>
                    </div>
                    <span class="text-xs font-mono text-secondary">LVL_${currentLevel.toString().padStart(2, '0')} // ${escapeHtml(stats.levelName.toUpperCase())}</span>
                </div>
                <div class="grid grid-cols-1 md:grid-cols-3 gap-6 items-center">
                    <div class="md:col-span-2 space-y-4">
                        <div class="flex justify-between items-end text-xs font-mono">
                            <span class="text-secondary">${xpSummary}</span>
                            <span class="text-accent">${progressText}</span>
                        </div>
                        <div class="w-full h-3 bg-primary/20 border border-primary/50 rounded-full overflow-hidden">
                            <div class="bg-accent h-full rounded-full transition-all duration-1000" style="width: ${progressPercentage}%"></div>
                        </div>
                        <p class="text-xs text-secondary leading-relaxed">
                            Continue completing Focus Quests to gain experience points. As you level up, you'll unlock newer neural commended badges and higher multiplier status metrics.
                        </p>
                    </div>
                    <div class="p-4 bg-primary/10 border border-primary/30 rounded-lg text-center">
                        <div class="text-[10px] tracking-widest text-secondary uppercase mb-1">Total Points</div>
                        <div class="text-4xl font-black text-accent">${currentPoints}</div>
                        <div class="text-[9px] tracking-tighter text-secondary mt-1">REWARDS_NODE_ACTIVE</div>
                    </div>
                </div>
                <div class="mt-6 pt-6 border-t border-primary/20">
                    <h4 class="text-xs font-bold text-primary uppercase tracking-wider mb-4">Commendation Medals Preview</h4>
                    <div id="tab-badges-container" class="grid grid-cols-3 sm:grid-cols-6 lg:grid-cols-12 gap-2 mobile-carousel">
                        <div class="text-xs text-secondary col-span-full">Syncing badges...</div>
                    </div>
                </div>
            </div>
        `;
        panel.innerHTML = html;
        setTimeout(() => renderBadgesInTabPanel(statsState.userId), 50);

    } else if (activeTab === 'focus-sessions') {
        const sessions = statsState.focusSessions.filter(s => s.completed);
        const totalMinutes = sessions.reduce((sum, s) => sum + (s.duration_minutes || 0), 0);
        const totalHours = (totalMinutes / 60).toFixed(1);
        const longestSession = sessions.reduce((max, s) => s.duration_minutes > max ? s.duration_minutes : max, 0);

        html = `
            <div class="reveal-on-scroll">
                <div class="flex items-center justify-between mb-4">
                    <div>
                        <span class="text-xs font-bold text-accent tracking-[0.2em] uppercase">Telemetry // FOCUS_LOG</span>
                        <h3 class="text-xl font-bold text-primary mt-1">Focus Sessions Analytics</h3>
                    </div>
                    <span class="text-xs font-mono text-secondary">TOTAL_SESSIONS: ${sessions.length}</span>
                </div>
                <div class="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6">
                    <div class="p-4 bg-primary/10 border border-primary/30 rounded-lg">
                        <div class="text-[9px] tracking-widest text-secondary uppercase mb-1">Focus Completed</div>
                        <div class="text-2xl font-black text-accent">${sessions.length}</div>
                    </div>
                    <div class="p-4 bg-primary/10 border border-primary/30 rounded-lg">
                        <div class="text-[9px] tracking-widest text-secondary uppercase mb-1">Total Time Focused</div>
                        <div class="text-2xl font-black text-accent">${totalHours}h <span class="text-xs font-normal text-secondary">${totalMinutes}m</span></div>
                    </div>
                    <div class="p-4 bg-primary/10 border border-primary/30 rounded-lg">
                        <div class="text-[9px] tracking-widest text-secondary uppercase mb-1">Longest Session</div>
                        <div class="text-2xl font-black text-accent">${longestSession}m</div>
                    </div>
                    <div class="p-4 bg-primary/10 border border-primary/30 rounded-lg">
                        <div class="text-[9px] tracking-widest text-secondary uppercase mb-1">Avg Session Length</div>
                        <div class="text-2xl font-black text-accent">${sessions.length ? Math.round(totalMinutes / sessions.length) : 0}m</div>
                    </div>
                </div>
                <div>
                    <h4 class="text-xs font-bold text-primary uppercase tracking-wider mb-3">Recent Focus History</h4>
                    <div class="max-h-[150px] overflow-y-auto space-y-2 pr-2 custom-scrollbar">
                        ${sessions.length === 0 ? `
                            <p class="text-xs text-secondary py-2 text-center border border-dashed border-primary/30 rounded-lg">No completed focus sessions recorded yet. Start a session above!</p>
                        ` : sessions.slice(0, 10).map(s => {
                            const dateStr = new Date(s.start_time).toLocaleDateString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
                            return `
                                <div class="flex justify-between items-center p-2.5 bg-primary/10 border border-primary/20 rounded-lg hover:border-accent/30 transition-colors">
                                    <div class="flex items-center gap-2">
                                        <span class="material-symbols-outlined text-accent text-sm">check_circle</span>
                                        <span class="text-xs font-medium text-primary">Channeling: ${s.duration_minutes} Minutes</span>
                                    </div>
                                    <span class="text-[10px] font-mono text-secondary">${escapeHtml(dateStr)}</span>
                                </div>
                            `;
                        }).join('')}
                    </div>
                </div>
            </div>
        `;
        panel.innerHTML = html;

    } else if (activeTab === 'today-sessions') {
        const sessions = statsState.focusSessions.filter(s => s.completed);
        const today = new Date().toDateString();
        const todaySessions = sessions.filter(s => s.start_time && new Date(s.start_time).toDateString() === today);
        const todayMinutes = todaySessions.reduce((sum, s) => sum + (s.duration_minutes || 0), 0);

        const DAILY_TARGET_MINS = 60;
        const progressPercentage = Math.round((todayMinutes / DAILY_TARGET_MINS) * 100);

        html = `
            <div class="reveal-on-scroll">
                <div class="flex items-center justify-between mb-4">
                    <div>
                        <span class="text-xs font-bold text-accent tracking-[0.2em] uppercase">Telemetry // DAILY_PULSE</span>
                        <h3 class="text-xl font-bold text-primary mt-1">Today's Focus Status</h3>
                    </div>
                    <span class="text-xs font-mono text-secondary">TARGET: ${DAILY_TARGET_MINS} MINS</span>
                </div>
                <div class="grid grid-cols-1 md:grid-cols-3 gap-6 items-center">
                    <div class="md:col-span-2 space-y-4">
                        <div class="flex justify-between items-end text-xs font-mono">
                            <span class="text-secondary">${todayMinutes} mins / ${DAILY_TARGET_MINS} mins</span>
                            <span class="text-accent">${progressPercentage}% Achieved</span>
                        </div>
                        <div class="w-full h-3 bg-primary/20 border border-primary/50 rounded-full overflow-hidden">
                            <div class="bg-accent h-full rounded-full transition-all duration-1000" style="width: ${Math.min(progressPercentage, 100)}%"></div>
                        </div>
                        <p class="text-xs text-secondary leading-relaxed">
                            Today's Target is to maintain a sustained 60 minutes of cognitive focus. You've logged ${todaySessions.length} session${todaySessions.length === 1 ? '' : 's'} so far today. Keep up the high bandwidth sync!
                        </p>
                    </div>
                    <div class="p-4 bg-primary/10 border border-primary/30 rounded-lg text-center">
                        <div class="text-[10px] tracking-widest text-secondary uppercase mb-1">Today's Focus Time</div>
                        <div class="text-3xl font-black text-accent">${todayMinutes} <span class="text-sm font-normal text-secondary">mins</span></div>
                        <div class="text-[9px] tracking-tighter text-secondary mt-1">DAILY_PROGRESS_LINK</div>
                    </div>
                </div>
                <div class="mt-6">
                    <h4 class="text-xs font-bold text-primary uppercase tracking-wider mb-3">Today's Timeline</h4>
                    <div class="space-y-2 max-h-[100px] overflow-y-auto pr-2 custom-scrollbar">
                        ${todaySessions.length === 0 ? `
                            <p class="text-xs text-secondary py-2 text-center border border-dashed border-primary/30 rounded-lg">No focus sessions recorded yet today. Complete a quest to start your day!</p>
                        ` : todaySessions.map(s => {
                            const timeStr = new Date(s.start_time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                            return `
                                <div class="flex justify-between items-center p-2.5 bg-primary/10 border border-primary/20 rounded-lg">
                                    <div class="flex items-center gap-2">
                                        <span class="material-symbols-outlined text-accent text-sm">schedule</span>
                                        <span class="text-xs font-medium text-primary">Channel Session: ${s.duration_minutes}m</span>
                                    </div>
                                    <span class="text-[10px] font-mono text-secondary">Logged at ${escapeHtml(timeStr)}</span>
                                </div>
                            `;
                        }).join('')}
                    </div>
                </div>
            </div>
        `;
        panel.innerHTML = html;

    } else if (activeTab === 'mood-average') {
        const moods = statsState.moods;
        let dominantMood = '😐 Neutral';
        let moodBreakdownHtml = '';

        if (moods.length > 0) {
            const moodCounts = {};
            moods.forEach(m => {
                moodCounts[m.mood] = (moodCounts[m.mood] || 0) + 1;
            });

            let maxCount = 0;
            for (const [moodName, count] of Object.entries(moodCounts)) {
                if (count > maxCount) {
                    maxCount = count;
                    dominantMood = `${getMoodEmoji(moodName)} ${escapeHtml(moodName)}`;
                }
            }

            moodBreakdownHtml = Object.entries(moodCounts).map(([moodName, count]) => {
                const pct = Math.round((count / moods.length) * 100);
                return `
                    <div class="space-y-1">
                        <div class="flex justify-between text-[10px] font-mono">
                            <span class="text-primary">${getMoodEmoji(moodName)} ${escapeHtml(moodName)}</span>
                            <span class="text-secondary">${count} logs (${pct}%)</span>
                        </div>
                        <div class="w-full h-1.5 bg-primary/25 rounded-full overflow-hidden">
                            <div class="bg-accent h-full rounded-full" style="width: ${pct}%"></div>
                        </div>
                    </div>
                `;
            }).join('');
        } else {
            moodBreakdownHtml = `<p class="text-xs text-secondary py-2 text-center border border-dashed border-primary/30 rounded-lg">No moods logged yet. Record a mood to see metrics.</p>`;
        }

        html = `
            <div class="reveal-on-scroll">
                <div class="flex items-center justify-between mb-4">
                    <div>
                        <span class="text-xs font-bold text-accent tracking-[0.2em] uppercase">Telemetry // BIO_HARMONY</span>
                        <h3 class="text-xl font-bold text-primary mt-1">Bio-telemetry Mood Insights</h3>
                    </div>
                    <span class="text-xs font-mono text-secondary">LOGS_COUNT: ${moods.length}</span>
                </div>
                <div class="grid grid-cols-1 md:grid-cols-3 gap-6 items-center">
                    <div class="md:col-span-2 space-y-4">
                        <h4 class="text-xs font-bold text-primary uppercase tracking-wider mb-2">Mood Distribution Breakdown</h4>
                        <div class="space-y-3 max-h-[150px] overflow-y-auto pr-2 custom-scrollbar">
                            ${moodBreakdownHtml}
                        </div>
                    </div>
                    <div class="p-4 bg-primary/10 border border-primary/30 rounded-lg text-center">
                        <div class="text-[10px] tracking-widest text-secondary uppercase mb-1">Dominant Mood</div>
                        <div class="text-2xl font-black text-accent uppercase tracking-tighter">${dominantMood}</div>
                        <div class="text-[9px] tracking-tighter text-secondary mt-1">BIO_RESONANCE_OK</div>
                    </div>
                </div>
                <div class="mt-6 border-t border-primary/20 pt-4">
                    <h4 class="text-xs font-bold text-primary uppercase tracking-wider mb-3">Recent Mood Logs</h4>
                    <div class="flex flex-wrap gap-2 max-h-[100px] overflow-y-auto pr-2 custom-scrollbar">
                        ${moods.length === 0 ? `
                            <p class="text-xs text-secondary py-2 text-center w-full">No moods logged recently.</p>
                        ` : moods.slice(0, 10).map(m => {
                            const timeStr = new Date(m.timestamp).toLocaleDateString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
                            return `
                                <div class="flex items-center gap-2 px-3 py-1.5 bg-primary/10 border border-primary/20 rounded-full text-xs hover:border-accent/40 transition-colors">
                                    <span class="text-lg">${getMoodEmoji(m.mood)}</span>
                                    <span class="font-medium text-primary">${escapeHtml(m.mood)}</span>
                                    <span class="text-[8px] font-mono text-secondary border-l border-primary/30 pl-2">${escapeHtml(timeStr)}</span>
                                </div>
                            `;
                        }).join('')}
                    </div>
                </div>
            </div>
        `;
        panel.innerHTML = html;
    }

    panel.classList.remove('opacity-0', 'translate-y-4');
    panel.classList.add('opacity-100', 'translate-y-0');
}

async function renderBadgesInTabPanel(userId) {
    const badgesSubContainer = document.getElementById('tab-badges-container');
    if (!badgesSubContainer) return;

    try {
        const { data: earnedBadges, error } = await supabase
            .from('badges')
            .select('*')
            .eq('user_id', userId);

        if (error) throw error;

        badgesSubContainer.innerHTML = '';
        const earnedTypes = new Set(earnedBadges?.map(b => b.type) || []);

        ALL_BADGES.forEach(badge => {
            const isEarned = earnedTypes.has(badge.type);
            const badgeDiv = document.createElement('div');

            if (isEarned) {
                badgeDiv.className = 'w-9 h-9 border border-accent/45 rounded-lg flex items-center justify-center bg-accent/5 relative group cursor-default transition-all hover:bg-accent/15';
                badgeDiv.setAttribute('title', `${badge.name}: ${badge.description}`);
                badgeDiv.innerHTML = `<span class="text-lg">${badge.icon}</span>`;
            } else {
                badgeDiv.className = 'w-9 h-9 border border-white/5 rounded-lg flex items-center justify-center bg-white/5 relative opacity-30 grayscale cursor-not-allowed';
                badgeDiv.setAttribute('title', `${badge.name} (Locked): ${badge.description}`);
                badgeDiv.innerHTML = `<span class="text-xs">🔒</span>`;
            }
            badgesSubContainer.appendChild(badgeDiv);
        });
    } catch (error) {
        console.error('Error loading tab badges:', error);
        badgesSubContainer.innerHTML = '<div class="text-xs text-red-500">Failed to load badges.</div>';
    }
}

async function loadStudyMaterials(userId) {
    try {
        const { data: likes } = await supabase
            .from('likes')
            .select('post_id')
            .eq('user_id', userId)
            .limit(5);

        const container = document.getElementById('recent-materials');
        if (container) {
            container.innerHTML = '';
            if (!likes || likes.length === 0) {
                container.innerHTML = '<p class="text-sm text-secondary text-center py-4">No synchronized materials found.</p>';
                return;
            }
            likes.forEach(like => {
                const div = document.createElement('div');
                div.className = 'flex items-center justify-between p-3 bg-primary/20 rounded-lg border border-primary/30';

                const left = document.createElement('div');
                left.className = 'flex items-center gap-3';
                const icon = document.createElement('span');
                icon.className = 'material-symbols-outlined text-accent';
                icon.textContent = 'description';
                const label = document.createElement('span');
                label.className = 'text-sm font-medium text-primary';
                label.textContent = String(like.post_id || '').split('-').pop() || 'Material';
                left.append(icon, label);

                const viewBtn = document.createElement('button');
                viewBtn.type = 'button';
                viewBtn.className = 'text-xs text-accent underline';
                viewBtn.textContent = 'View';
                viewBtn.addEventListener('click', () => {
                    window.location.href = '/html/study-library.html';
                });

                div.append(left, viewBtn);
                container.appendChild(div);
            });
        }
    } catch (e) { console.error(e); }
}

function getMoodEmoji(mood) {
    const emojiMap = {
        'Happy': '😄', 'Neutral': '😐', 'Sad': '😔', 'Anxious': '😟', 'Excited': '🤩',
        'Calm': '😌', 'Focused': '🎯', 'Curious': '🤔', 'Confident': '😎', 'Angry': '😠',
        'Stressed': '😰', 'Tired': '😴', 'Lonely': '🥺', 'Bored': '😑'
    };
    return emojiMap[mood] || '😐';
}

function checkProfileCompletion() {
    if (!isProfileComplete(userProfile)) {
        ['start-btn', 'pause-btn', 'reset-btn'].forEach(id => {
            const btn = document.getElementById(id);
            if (btn) btn.disabled = true;
        });

        document.querySelectorAll('#time-15, #time-25, #time-30, #time-45').forEach(btn => {
            btn.disabled = true;
            btn.style.opacity = '0.5';
            btn.style.cursor = 'not-allowed';
        });

        document.querySelectorAll('.translucent-button[data-nav*="mood-selection.html"], .translucent-button[data-nav*="study-library.html"]').forEach(btn => {
            btn.disabled = true;
            btn.style.opacity = '0.5';
            btn.style.cursor = 'not-allowed';
            btn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopImmediatePropagation();
                window.location.href = '/html/profile.html';
            }, true);
        });

        const welcomeSection = document.getElementById('welcome-message')?.parentElement;
        if (!welcomeSection) return;
        if (welcomeSection.querySelector('.profile-warning')) return;

        const completionMessage = document.createElement('div');
        completionMessage.className = 'profile-warning bg-yellow-500/20 border border-yellow-500/50 rounded-lg p-4 mb-4';
        completionMessage.innerHTML = `
            <div class="flex items-center gap-3">
                <span class="material-symbols-outlined text-yellow-400">warning</span>
                <div>
                    <p class="text-yellow-400 font-medium">Profile Incomplete</p>
                    <p class="text-yellow-200 text-sm">Please complete your profile (firstname, lastname, age, and class) to access all features.</p>
                    <a href="/html/profile.html" class="text-yellow-300 underline hover:text-yellow-100">Complete Profile</a>
                </div>
            </div>
        `;
        welcomeSection.insertBefore(completionMessage, welcomeSection.firstChild);
    }
}

async function loadActiveChallengeBanner(userId, containerId) {
    const container = document.getElementById(containerId);
    if (!container) return;

    try {
        const { data: challenges, error } = await supabase
            .from('challenges')
            .select('*')
            .eq('status', 'active')
            .or(`creator_id.eq.${userId},competitor_id.eq.${userId}`)
            .limit(1);

        if (error) throw error;

        if (!challenges || challenges.length === 0) {
            statsState.activeChallenge = null;
            container.classList.add('hidden');
            container.innerHTML = '';
            return;
        }

        const c = challenges[0];

        const { data: profiles, error: profErr } = await supabase
            .from('public_profiles')
            .select('id, first_name, last_name, username')
            .in('id', [c.creator_id, c.competitor_id]);

        if (profErr) throw profErr;

        const p1 = profiles?.find(p => p.id === c.creator_id) || { first_name: 'Unknown', last_name: 'User', username: 'user' };
        const p2 = profiles?.find(p => p.id === c.competitor_id) || { first_name: 'Unknown', last_name: 'User', username: 'user' };

        const isCreator = c.creator_id === userId;
        const opponent = isCreator ? p2 : p1;
        const myPoints = isCreator ? c.creator_points : c.competitor_points;
        const oppPoints = isCreator ? c.competitor_points : c.creator_points;

        const start = new Date(c.start_date || c.created_at);
        const end = new Date(c.end_date);
        const now = new Date();
        const diffMs = end - now;
        const elapsedDays = Math.max(0.25, (now - start) / (1000 * 60 * 60 * 24));
        const remainingDays = Math.max(0, diffMs / (1000 * 60 * 60 * 24));

        let timeLeftText = 'EXPIRED';
        if (diffMs > 0) {
            const days = Math.floor(diffMs / (1000 * 60 * 60 * 24));
            const hours = Math.floor((diffMs % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
            const mins = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
            timeLeftText = days > 0 ? `${days}d ${hours}h left` : `${hours}h ${mins}m left`;
        }

        const maxPoints = Math.max(myPoints, oppPoints, 10);
        const myPercent = (myPoints / maxPoints) * 100;
        const oppPercent = (oppPoints / maxPoints) * 100;

        const challengeTypesNames = {
            highest_focus_time: 'Highest Focus Time',
            most_focus_sessions: 'Most Focus Sessions',
            longest_single_session: 'Longest Focus Session'
        };

        const oppRawName = `${opponent.first_name || ''} ${opponent.last_name || ''}`.trim() || 'User';
        const oppFull = escapeHtml(oppRawName);
        const oppShort = escapeHtml(opponent.first_name ? opponent.first_name.toUpperCase() : 'OPP');

        statsState.activeChallenge = {
            myPoints,
            oppPoints,
            elapsedDays,
            remainingDays,
            opponentName: oppRawName
        };

        const winForecast = computeChallengeWinModel(statsState.activeChallenge);
        const winBadgeClass = winForecast.winProbPct >= 55
            ? 'border-emerald-500/60 text-emerald-400 bg-emerald-500/10'
            : (winForecast.winProbPct >= 40
                ? 'border-amber-500/60 text-amber-400 bg-amber-500/10'
                : 'border-red-500/60 text-red-400 bg-red-500/10');

        container.innerHTML = `
            <div class="border border-accent/40 bg-accent/5 p-4 flex flex-col md:flex-row justify-between items-center gap-6 shadow-[0_0_15px_rgba(249,115,22,0.05)] rounded-none">
                <div class="flex-grow w-full md:w-auto">
                    <div class="flex flex-wrap items-center gap-3 mb-1">
                        <span class="text-[9px] font-black uppercase tracking-[0.2em] text-accent animate-pulse">COGNITIVE SYNC CHALLENGE // ACTIVE_RELAY</span>
                        <span class="text-[8px] font-mono text-zinc-500 uppercase">${escapeHtml(timeLeftText)}</span>
                        <span class="text-[9px] font-mono font-bold px-2 py-0.5 border ${winBadgeClass}">
                            WIN CHANCE: ${winForecast.winProbPct.toFixed(0)}% (+1 session → ${winForecast.whatIfPlusOnePct.toFixed(0)}%)
                        </span>
                    </div>
                    <h4 class="text-xs font-bold text-primary uppercase">VS ${oppFull} // ${escapeHtml(challengeTypesNames[c.challenge_type] || 'Focus')}</h4>
                    
                    <div class="mt-3 flex items-center gap-3 w-full max-w-md">
                        <span class="text-[9px] font-mono font-bold text-accent min-w-[30px]">YOU (${myPoints})</span>
                        <div class="flex-grow h-2 bg-primary/20 border border-primary/40 flex">
                            <div class="bg-accent h-full text-right" style="width: ${myPercent}%"></div>
                        </div>
                        <div class="flex-grow h-2 bg-primary/20 border border-primary/40 flex justify-end">
                            <div class="bg-zinc-600 h-full" style="width: ${oppPercent}%"></div>
                        </div>
                        <span class="text-[9px] font-mono text-secondary min-w-[30px] text-right">${oppShort} (${oppPoints})</span>
                    </div>
                </div>
                
                <div class="w-full md:w-auto flex justify-end">
                    <a href="/html/social.html" class="border border-accent text-accent hover:bg-accent hover:text-black py-2 px-5 text-[9px] font-bold uppercase tracking-widest transition-all">
                        Open Social Sync
                    </a>
                </div>
            </div>
        `;
        container.classList.remove('hidden');
        mathCarousel.render();
    } catch (err) {
        console.error('Error loading active challenge banner:', err);
    }
}
