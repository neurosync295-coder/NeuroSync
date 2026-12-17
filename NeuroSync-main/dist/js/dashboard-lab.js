import { getLevelProgress, ALL_BADGES } from '/js/rewards.js';
import { escapeHtml } from '/js/utils.js';
import { generateDemoDataset } from '/js/math-models.js';
import { createMathCarouselController } from '/js/math-carousel.js';

const MOOD_EMOJI_MAP = {
    Happy: '😄', Neutral: '😐', Sad: '😔', Anxious: '😟', Excited: '🤩',
    Calm: '😌', Focused: '🎯', Curious: '🤔', Confident: '😎', Angry: '😠',
    Stressed: '😰', Tired: '😴', Lonely: '🥺', Bored: '😑', Ambitious: '💪',
    Determined: '🔥', Grateful: '🙏', Proud: '🏆', Confused: '🤷'
};

const SAMPLE_MATERIALS = [
    { title: 'Differential Calculus — Chain Rule Notes', subject: 'Mathematics' },
    { title: 'Electromagnetic Induction Summary', subject: 'Physics' },
    { title: 'Reaction Mechanisms & Equilibrium', subject: 'Chemistry' },
    { title: 'Dynamic Programming & Graph Traversal', subject: 'Computer Science' },
    { title: 'Cellular Respiration Pathways', subject: 'Biology' }
];

const SUBJECT_BADGE_MAP = {
    Mathematics: 'subj_math',
    Physics: 'subj_phys',
    Chemistry: 'subj_chem',
    Biology: 'subj_bio',
    History: 'subj_hist',
    Geography: 'subj_geo',
    Economics: 'subj_econ',
    English: 'subj_eng',
    'Computer Science': 'subj_comp',
    Sociology: 'subj_socio',
    Psychology: 'subj_psych'
};

function createInitialLabState() {
    return {
        points: 0,
        focusSessions: [],
        moods: [],
        earnedBadges: new Set(),
        materials: [],
        accessLogs: [new Date().toISOString()],
        challenge: null,
        activeTab: 'focus-points',
        materialCursor: 0
    };
}

// Pure in-memory session state: resets completely when the tab is refreshed.
let labState = createInitialLabState();

const carousel = createMathCarouselController({
    isProduction: false,
    onApplyDuration: (mins) => {
        setSessionDuration(mins);
        document.querySelectorAll('#time-15, #time-25, #time-30, #time-45').forEach(b => {
            b.classList.remove('active-scroll', 'active-preset');
        });
        document.getElementById('focus-timer')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        showNotification(`Applied optimal T* = ${mins}m to Focus Timer!`, 'success');
    },
    getData: () => ({
        points: labState.points,
        focusSessions: labState.focusSessions,
        moods: labState.moods,
        userMaterials: labState.materials,
        vaultMaterials: null,
        accessLogs: labState.accessLogs,
        challenge: labState.challenge,
        accessTrackingMissing: false
    })
});

const timerState = {
    durationSeconds: 25 * 60,
    remainingSeconds: 25 * 60,
    isRunning: false,
    isCompleting: false,
    intervalId: null,
    clockIntervalId: null,
    hasActiveRun: false
};

function initDashboardLab() {
    initLabIdentityLabels();
    initLabControls();
    carousel.init();
    initTabListeners();
    initFocusTimer();
    initMoodModal();
    renderAll();
}

// Run immediately if DOMContentLoaded already fired while top-level-await modules resolved
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initDashboardLab);
} else {
    initDashboardLab();
}

function initLabIdentityLabels() {
    const applyGuestLabels = () => {
        const navName = document.getElementById('nav-user-name');
        const navClass = document.getElementById('nav-user-class');
        const sideName = document.getElementById('side-name');
        const sideRole = document.getElementById('side-class-role');
        if (navName && navName.textContent.trim() === '--') navName.textContent = 'Lab Guest';
        if (navClass && navClass.textContent.trim() === '--') navClass.textContent = 'Tab Session';
        if (sideName && sideName.textContent.trim() === 'Loading...') sideName.textContent = 'Lab Guest';
        if (sideRole) sideRole.textContent = 'Sandbox Mode';
    };
    applyGuestLabels();
    document.addEventListener('neurosync:auth-update', applyGuestLabels);
}

function initLabControls() {
    document.getElementById('lab-load-demo')?.addEventListener('click', () => {
        loadDemoDatasetIntoLab();
    });

    document.getElementById('lab-simulate-complete')?.addEventListener('click', () => {
        simulateCompletedSession();
    });

    document.getElementById('lab-log-visit')?.addEventListener('click', () => {
        labState.accessLogs.unshift(new Date().toISOString());
        carousel.render();
        showNotification(`Site access logged (${labState.accessLogs.length} total).`, 'success');
    });

    document.getElementById('lab-reset-session')?.addEventListener('click', () => {
        resetEntireLabSession();
    });

    document.querySelectorAll('[data-lab-mood]').forEach(btn => {
        btn.addEventListener('click', () => {
            logLabMood(btn.getAttribute('data-lab-mood'));
        });
    });

    document.getElementById('lab-add-material-btn')?.addEventListener('click', () => {
        addSampleStudyMaterial();
    });

    document.getElementById('lab-focus-rewards-tab')?.addEventListener('click', () => {
        selectStatTab('focus-points');
        document.getElementById('stats-detail-panel')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });

    document.querySelectorAll('[data-lab-info]').forEach(btn => {
        btn.addEventListener('click', () => {
            showNotification(btn.getAttribute('data-lab-info'), 'info');
        });
    });
}

function initMoodModal() {
    const modal = document.getElementById('lab-mood-modal');
    const grid = document.getElementById('lab-mood-grid');
    const openBtn = document.getElementById('lab-view-all-moods');
    const closeBtn = document.getElementById('lab-mood-modal-close');

    if (!modal || !grid) return;

    grid.innerHTML = Object.entries(MOOD_EMOJI_MAP).map(([mood, emoji]) => `
        <button type="button" data-modal-mood="${escapeHtml(mood)}"
            class="translucent-button p-3 rounded-lg text-center hover:border-accent transition-all">
            <span class="text-2xl block mb-1">${emoji}</span>
            <span class="text-xs text-primary">${escapeHtml(mood)}</span>
        </button>
    `).join('');

    grid.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-modal-mood]');
        if (!btn) return;
        logLabMood(btn.getAttribute('data-modal-mood'));
        modal.classList.add('hidden');
    });

    openBtn?.addEventListener('click', () => modal.classList.remove('hidden'));
    closeBtn?.addEventListener('click', () => modal.classList.add('hidden'));
    modal.addEventListener('click', (e) => {
        if (e.target === modal) modal.classList.add('hidden');
    });
}

function logLabMood(mood) {
    if (!mood || !MOOD_EMOJI_MAP[mood]) return;
    labState.moods.unshift({
        mood,
        timestamp: new Date().toISOString()
    });
    labState.points += 2;
    evaluateLabBadges();
    renderAll();
    showNotification(`Mood logged: ${mood} (+2 XP)`, 'success');
}

function addSampleStudyMaterial() {
    const sample = SAMPLE_MATERIALS[labState.materialCursor % SAMPLE_MATERIALS.length];
    labState.materialCursor += 1;
    labState.materials.unshift({
        id: `lab-mat-${Date.now()}-${labState.materialCursor}`,
        title: sample.title,
        subject: sample.subject,
        addedAt: new Date().toISOString()
    });
    renderAll();
    showNotification(`Added "${sample.title}" to session library.`, 'success');
}

function loadDemoDatasetIntoLab() {
    const demo = generateDemoDataset();
    labState.points = demo.points;
    labState.focusSessions = demo.focusSessions;
    labState.moods = demo.moods;
    labState.materials = demo.materials;
    labState.accessLogs = demo.accessLogs;
    labState.challenge = demo.challenge || null;
    labState.earnedBadges = new Set();
    evaluateLabBadges();
    renderAll();
    showNotification(`Loaded 30-day demo: ${demo.focusSessions.length} sessions, ${demo.points} XP.`, 'success');
}

function resetEntireLabSession() {
    clearTimerInterval();
    timerState.isRunning = false;
    timerState.isCompleting = false;
    timerState.hasActiveRun = false;
    timerState.durationSeconds = 25 * 60;
    timerState.remainingSeconds = timerState.durationSeconds;
    setTimerActiveState(false);

    document.querySelectorAll('#time-15, #time-25, #time-30, #time-45').forEach(b => {
        b.classList.remove('active-scroll', 'active-preset');
    });
    document.getElementById('time-25')?.classList.add('active-preset');

    const activeTab = labState.activeTab;
    labState = createInitialLabState();
    labState.activeTab = activeTab;

    updateTimerDisplay();
    updateTimerProgressBar();
    renderAll();
    showNotification('Tab session reset to zero.', 'info');
}

// ---- Dashboard Stats & Tabs ----

function initTabListeners() {
    const tabs = document.querySelectorAll('.stat-tab-btn');
    tabs.forEach(tab => {
        tab.addEventListener('click', () => {
            selectStatTab(tab.getAttribute('data-tab'));
        });
    });
}

function selectStatTab(selectedTab) {
    if (!selectedTab) return;
    labState.activeTab = selectedTab;
    document.querySelectorAll('.stat-tab-btn').forEach(t => {
        const isMatch = t.getAttribute('data-tab') === selectedTab;
        t.classList.toggle('border-accent', isMatch);
        t.classList.toggle('ring-1', isMatch);
        t.classList.toggle('ring-accent/30', isMatch);
        t.classList.toggle('shadow-[0_0_15px_rgba(249,115,22,0.15)]', isMatch);
        t.classList.toggle('bg-secondary/85', isMatch);
        t.classList.toggle('bg-secondary/50', !isMatch);
        t.classList.toggle('backdrop-blur-sm', !isMatch);
        t.classList.toggle('border-primary', !isMatch);
    });
    renderActiveTabDetail();
}

function renderAll() {
    renderStatsOverview();
    renderActiveTabDetail();
    renderStudyMaterials();
    carousel.render();
}

function renderStatsOverview() {
    const stats = getLevelProgress(labState.points);
    const pointsEl = document.getElementById('focus-points');
    const levelEl = document.getElementById('avatar-level');
    const progressEl = document.getElementById('level-progress');

    if (pointsEl) pointsEl.textContent = stats.points;
    if (levelEl) levelEl.textContent = `Lvl ${stats.level}`;
    if (progressEl) progressEl.style.width = `${stats.percentage}%`;

    const completed = labState.focusSessions.filter(s => s.completed);
    const totalMinutes = completed.reduce((sum, s) => sum + s.duration_minutes, 0);
    const today = new Date().toDateString();
    const todaySessions = completed.filter(s => new Date(s.start_time).toDateString() === today);
    const todayMinutes = todaySessions.reduce((sum, s) => sum + s.duration_minutes, 0);

    setText('total-sessions', completed.length);
    setText('total-minutes', totalMinutes);
    setText('today-sessions', todaySessions.length);
    setText('today-minutes', todayMinutes);

    renderRecentMoods();
    renderMoodSummaryCard();
    renderRecentActivity(completed);
}

function renderMoodSummaryCard() {
    const avgMoodEl = document.getElementById('avg-mood');
    const moodTrendEl = document.getElementById('mood-trend');
    if (!avgMoodEl) return;

    if (labState.moods.length === 0) {
        avgMoodEl.textContent = '😐';
        if (moodTrendEl) moodTrendEl.textContent = 'No logs yet';
        return;
    }

    const dominant = getDominantMood(labState.moods);
    avgMoodEl.textContent = getMoodEmoji(dominant);
    if (moodTrendEl) {
        moodTrendEl.textContent = `Dominant: ${dominant} (Recent: ${labState.moods[0].mood})`;
    }
}

function renderRecentMoods() {
    const container = document.getElementById('recent-moods');
    if (!container) return;
    container.innerHTML = '';

    if (labState.moods.length === 0) {
        container.innerHTML = '<p class="text-sm text-secondary text-center py-4">No moods logged in this tab session yet.</p>';
        return;
    }

    labState.moods.slice(0, 5).forEach(m => {
        const time = new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        const div = document.createElement('div');
        div.className = 'flex items-center justify-between p-3 bg-primary/20 rounded-lg border border-primary/30';
        div.innerHTML = `
            <div class="flex items-center gap-3">
                <span class="text-2xl">${getMoodEmoji(m.mood)}</span>
                <span class="text-sm font-medium text-primary">${escapeHtml(m.mood)}</span>
            </div>
            <span class="text-xs text-secondary">${escapeHtml(time)}</span>
        `;
        container.appendChild(div);
    });
}

function renderRecentActivity(completedSessions) {
    const container = document.getElementById('recent-activity');
    if (!container) return;

    const activities = [
        ...labState.moods.map(m => ({ type: 'mood', text: `Feeling ${m.mood}`, ts: m.timestamp, icon: 'mood' })),
        ...completedSessions.map(f => ({
            type: 'focus',
            text: f.subject ? `Focused ${f.duration_minutes}m (${f.subject})` : `Focused for ${f.duration_minutes}m`,
            ts: f.start_time,
            icon: 'timer'
        }))
    ].sort((a, b) => new Date(b.ts) - new Date(a.ts)).slice(0, 5);

    container.innerHTML = '';
    if (activities.length === 0) {
        container.innerHTML = '<p class="text-sm text-secondary text-center py-4">Complete a timer or log a mood to see session activity.</p>';
        return;
    }

    activities.forEach(act => {
        const date = new Date(act.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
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

function renderStudyMaterials() {
    const container = document.getElementById('recent-materials');
    if (!container) return;
    container.innerHTML = '';

    if (labState.materials.length === 0) {
        container.innerHTML = '<p class="text-sm text-secondary text-center py-4">No study materials added in this session. Use "Add Sample Study Topic" to test.</p>';
        return;
    }

    labState.materials.slice(0, 5).forEach(mat => {
        const div = document.createElement('div');
        div.className = 'flex items-center justify-between p-3 bg-primary/20 rounded-lg border border-primary/30';
        div.innerHTML = `
            <div class="flex items-center gap-3">
                <span class="material-symbols-outlined text-accent">description</span>
                <div>
                    <span class="text-sm font-medium text-primary block">${escapeHtml(mat.title)}</span>
                    <span class="text-[10px] font-mono text-secondary uppercase">${escapeHtml(mat.subject)}</span>
                </div>
            </div>
            <span class="text-[10px] font-mono text-accent uppercase">SESSION_ITEM</span>
        `;
        container.appendChild(div);
    });
}

function renderActiveTabDetail() {
    const panel = document.getElementById('stats-detail-panel');
    if (!panel) return;

    const activeTab = labState.activeTab;

    if (activeTab === 'focus-points') {
        panel.innerHTML = buildFocusPointsPanelHtml();
        renderBadgesInTabPanel();
    } else if (activeTab === 'focus-sessions') {
        panel.innerHTML = buildFocusSessionsPanelHtml();
    } else if (activeTab === 'today-sessions') {
        panel.innerHTML = buildTodaySessionsPanelHtml();
    } else if (activeTab === 'mood-average') {
        panel.innerHTML = buildMoodAveragePanelHtml();
    }

    panel.classList.remove('opacity-0', 'translate-y-4');
    panel.classList.add('opacity-100', 'translate-y-0');
}

function buildFocusPointsPanelHtml() {
    const stats = getLevelProgress(labState.points);
    const xpSummary = stats.isMaxLevel
        ? `MAX LEVEL (${stats.points} XP)`
        : `${stats.points} / ${stats.nextThreshold} XP Total`;
    const progressText = stats.isMaxLevel
        ? 'MAX LEVEL ACHIEVED'
        : `${stats.roundedPercentage}% completed (${stats.pointsRemaining} XP to next level)`;

    return `
        <div>
            <div class="flex items-center justify-between mb-4">
                <div>
                    <span class="text-xs font-bold text-accent tracking-[0.2em] uppercase">Telemetry // EXP_LOG</span>
                    <h3 class="text-xl font-bold text-primary mt-1">Focus Points Progression</h3>
                </div>
                <span class="text-xs font-mono text-secondary">LVL_${stats.level.toString().padStart(2, '0')} // ${escapeHtml(stats.levelName.toUpperCase())}</span>
            </div>
            <div class="grid grid-cols-1 md:grid-cols-3 gap-6 items-center">
                <div class="md:col-span-2 space-y-4">
                    <div class="flex justify-between items-end text-xs font-mono">
                        <span class="text-secondary">${xpSummary}</span>
                        <span class="text-accent">${progressText}</span>
                    </div>
                    <div class="w-full h-3 bg-primary/20 border border-primary/50 rounded-full overflow-hidden">
                        <div class="bg-accent h-full rounded-full transition-all duration-700" style="width: ${stats.roundedPercentage}%"></div>
                    </div>
                    <p class="text-xs text-secondary leading-relaxed">
                        Ephemeral session XP updates dynamically as you complete focus sessions or log moods. Refreshing the tab resets progress to Level 1.
                    </p>
                </div>
                <div class="p-4 bg-primary/10 border border-primary/30 rounded-lg text-center">
                    <div class="text-[10px] tracking-widest text-secondary uppercase mb-1">Total Points</div>
                    <div class="text-4xl font-black text-accent">${stats.points}</div>
                    <div class="text-[9px] tracking-tighter text-secondary mt-1">LAB_NODE_ACTIVE</div>
                </div>
            </div>
            <div class="mt-6 pt-6 border-t border-primary/20">
                <h4 class="text-xs font-bold text-primary uppercase tracking-wider mb-4">Commendation Medals Preview</h4>
                <div id="tab-badges-container" class="grid grid-cols-3 sm:grid-cols-6 lg:grid-cols-12 gap-2 mobile-carousel"></div>
            </div>
        </div>
    `;
}

function buildFocusSessionsPanelHtml() {
    const sessions = labState.focusSessions.filter(s => s.completed);
    const totalMinutes = sessions.reduce((sum, s) => sum + s.duration_minutes, 0);
    const totalHours = (totalMinutes / 60).toFixed(1);
    const longestSession = sessions.reduce((max, s) => (s.duration_minutes > max ? s.duration_minutes : max), 0);

    return `
        <div>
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
                        <p class="text-xs text-secondary py-2 text-center border border-dashed border-primary/30 rounded-lg">No completed focus sessions in this tab yet. Start a timer or click "Simulate Complete Session".</p>
                    ` : sessions.slice(0, 10).map(s => {
                        const dateStr = new Date(s.start_time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                        const subjectLabel = s.subject ? ` (${escapeHtml(s.subject)})` : '';
                        return `
                            <div class="flex justify-between items-center p-2.5 bg-primary/10 border border-primary/20 rounded-lg">
                                <div class="flex items-center gap-2">
                                    <span class="material-symbols-outlined text-accent text-sm">check_circle</span>
                                    <span class="text-xs font-medium text-primary">Channeling: ${s.duration_minutes} Minutes${subjectLabel}</span>
                                </div>
                                <span class="text-[10px] font-mono text-secondary">${escapeHtml(dateStr)}</span>
                            </div>
                        `;
                    }).join('')}
                </div>
            </div>
        </div>
    `;
}

function buildTodaySessionsPanelHtml() {
    const sessions = labState.focusSessions.filter(s => s.completed);
    const today = new Date().toDateString();
    const todaySessions = sessions.filter(s => new Date(s.start_time).toDateString() === today);
    const todayMinutes = todaySessions.reduce((sum, s) => sum + s.duration_minutes, 0);
    const DAILY_TARGET_MINS = 60;
    const progressPercentage = Math.round((todayMinutes / DAILY_TARGET_MINS) * 100);

    return `
        <div>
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
                        <div class="bg-accent h-full rounded-full transition-all duration-700" style="width: ${Math.min(progressPercentage, 100)}%"></div>
                    </div>
                    <p class="text-xs text-secondary leading-relaxed">
                        Session target is 60 minutes of focus. You've logged ${todaySessions.length} session${todaySessions.length === 1 ? '' : 's'} in this tab.
                    </p>
                </div>
                <div class="p-4 bg-primary/10 border border-primary/30 rounded-lg text-center">
                    <div class="text-[10px] tracking-widest text-secondary uppercase mb-1">Today's Focus Time</div>
                    <div class="text-3xl font-black text-accent">${todayMinutes} <span class="text-sm font-normal text-secondary">mins</span></div>
                    <div class="text-[9px] tracking-tighter text-secondary mt-1">DAILY_PROGRESS_LINK</div>
                </div>
            </div>
        </div>
    `;
}

function buildMoodAveragePanelHtml() {
    const moods = labState.moods;
    let dominantMoodLabel = '😐 Neutral';
    let moodBreakdownHtml = '<p class="text-xs text-secondary py-2 text-center border border-dashed border-primary/30 rounded-lg">No moods logged yet. Use Quick Mood Check to log one.</p>';

    if (moods.length > 0) {
        const counts = {};
        moods.forEach(m => { counts[m.mood] = (counts[m.mood] || 0) + 1; });
        const dominant = getDominantMood(moods);
        dominantMoodLabel = `${getMoodEmoji(dominant)} ${escapeHtml(dominant)}`;

        moodBreakdownHtml = Object.entries(counts).map(([moodName, count]) => {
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
    }

    return `
        <div>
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
                    <div class="text-2xl font-black text-accent uppercase tracking-tighter">${dominantMoodLabel}</div>
                    <div class="text-[9px] tracking-tighter text-secondary mt-1">BIO_RESONANCE_OK</div>
                </div>
            </div>
        </div>
    `;
}

function renderBadgesInTabPanel() {
    const container = document.getElementById('tab-badges-container');
    if (!container) return;
    container.innerHTML = '';

    ALL_BADGES.forEach(badge => {
        const isEarned = labState.earnedBadges.has(badge.type);
        const div = document.createElement('div');
        if (isEarned) {
            div.className = 'w-9 h-9 border border-accent/45 rounded-lg flex items-center justify-center bg-accent/5 cursor-default';
            div.title = `${badge.name}: ${badge.description}`;
            div.innerHTML = `<span class="text-lg">${badge.icon}</span>`;
        } else {
            div.className = 'w-9 h-9 border border-white/5 rounded-lg flex items-center justify-center bg-white/5 opacity-30 grayscale cursor-not-allowed';
            div.title = `${badge.name} (Locked): ${badge.description}`;
            div.innerHTML = '<span class="text-xs">🔒</span>';
        }
        container.appendChild(div);
    });
}

function evaluateLabBadges() {
    const completed = labState.focusSessions.filter(s => s.completed);
    const totalMinutes = completed.reduce((sum, s) => sum + s.duration_minutes, 0);
    const level = getLevelProgress(labState.points).level;

    if (labState.moods.length >= 1) labState.earnedBadges.add('first_mood');
    if (labState.moods.length >= 5) labState.earnedBadges.add('mood_5');
    if (labState.moods.length >= 25) labState.earnedBadges.add('mood_25');

    if (completed.length >= 1) labState.earnedBadges.add('focus_1');
    if (completed.length >= 5) labState.earnedBadges.add('focus_5');
    if (completed.length >= 10) labState.earnedBadges.add('focus_10');
    if (completed.length >= 10 && labState.moods.length >= 10) labState.earnedBadges.add('zen_10');

    if (completed.some(s => s.duration_minutes >= 15)) labState.earnedBadges.add('marathon_15m');
    if (completed.some(s => s.duration_minutes >= 30)) labState.earnedBadges.add('marathon_30m');
    if (completed.some(s => s.duration_minutes >= 45)) labState.earnedBadges.add('marathon_45m');
    if (completed.some(s => s.duration_minutes >= 60)) labState.earnedBadges.add('marathon_1h');
    if (totalMinutes >= 300) labState.earnedBadges.add('marathon_5h');

    if (labState.points >= 100) labState.earnedBadges.add('point_100');
    if (labState.points >= 500) labState.earnedBadges.add('point_500');
    if (labState.points >= 1000) labState.earnedBadges.add('point_1k');

    for (let lvl = 2; lvl <= level; lvl++) {
        labState.earnedBadges.add(`level_${lvl}`);
    }

    const subjectCounts = {};
    completed.forEach(s => {
        if (s.subject) subjectCounts[s.subject] = (subjectCounts[s.subject] || 0) + 1;
    });
    Object.entries(subjectCounts).forEach(([subject, count]) => {
        if (count >= 10 && SUBJECT_BADGE_MAP[subject]) {
            labState.earnedBadges.add(SUBJECT_BADGE_MAP[subject]);
        }
    });
}

// ---- Ephemeral Focus Timer & Flip Clock ----

function initFocusTimer() {
    const startBtn = document.getElementById('start-btn');
    const pauseBtn = document.getElementById('pause-btn');
    const resetBtn = document.getElementById('reset-btn');
    if (!startBtn || !pauseBtn || !resetBtn) return;

    startBtn.addEventListener('click', startFocusSession);
    pauseBtn.addEventListener('click', pauseFocusSession);
    resetBtn.addEventListener('click', resetFocusSession);

    document.querySelectorAll('#time-15, #time-25, #time-30, #time-45').forEach(btn => {
        btn.addEventListener('click', () => {
            const mins = parseInt(btn.id.split('-')[1], 10);
            setSessionDuration(mins);
            document.querySelectorAll('#time-15, #time-25, #time-30, #time-45').forEach(b => {
                b.classList.remove('active-scroll', 'active-preset');
            });
            btn.classList.add('active-scroll', 'active-preset');
        });
    });

    const customSubmit = document.getElementById('custom-duration-submit');
    const customInput = document.getElementById('custom-duration-input');
    if (customSubmit && customInput) {
        customSubmit.addEventListener('click', () => {
            const mins = parseInt(customInput.value, 10);
            if (!isNaN(mins) && mins > 0 && mins <= 1440) {
                setSessionDuration(mins);
                document.querySelectorAll('#time-15, #time-25, #time-30, #time-45').forEach(b => {
                    b.classList.remove('active-scroll', 'active-preset');
                });
            } else {
                showNotification('Enter a duration between 1 and 1440 minutes.', 'error');
            }
        });
        customInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') customSubmit.click();
        });
    }

    updateTimerDisplay();
    updateTimerProgressBar();
    startPresentTimeClock();
}

function setSessionDuration(minutes) {
    if (timerState.isRunning) {
        showNotification('Pause the session before changing duration.', 'info');
        return;
    }
    timerState.durationSeconds = minutes * 60;
    timerState.remainingSeconds = timerState.durationSeconds;
    updateTimerDisplay();
    updateTimerProgressBar();
}

function startFocusSession() {
    if (timerState.isRunning) return;
    playFocusChime('start');
    const isResuming = timerState.hasActiveRun;
    timerState.isRunning = true;
    timerState.hasActiveRun = true;
    setTimerActiveState(true);
    timerState.intervalId = setInterval(tickFocusTimer, 1000);
    showNotification(isResuming ? 'Resuming lab focus...' : 'Lab focus session started!', 'success');
}

function pauseFocusSession() {
    if (!timerState.isRunning) return;
    clearTimerInterval();
    timerState.isRunning = false;
    setTimerActiveState(false);
    showNotification('Session paused.', 'info');
}

function resetFocusSession() {
    if (timerState.isCompleting) return;
    clearTimerInterval();
    timerState.isRunning = false;
    timerState.hasActiveRun = false;
    timerState.remainingSeconds = timerState.durationSeconds;
    setTimerActiveState(false);
    updateTimerDisplay();
    updateTimerProgressBar();
    showNotification('Timer reset.', 'info');
}

function tickFocusTimer() {
    if (!timerState.isRunning || timerState.isCompleting) return;
    timerState.remainingSeconds -= 1;
    if (timerState.remainingSeconds <= 0) {
        timerState.isCompleting = true;
        clearTimerInterval();
        completeFocusSession();
        timerState.isCompleting = false;
        return;
    }
    updateTimerDisplay();
    updateTimerProgressBar();
}

function simulateCompletedSession() {
    clearTimerInterval();
    timerState.isRunning = false;
    timerState.hasActiveRun = false;
    setTimerActiveState(false);
    completeFocusSession();
}

function completeFocusSession() {
    clearTimerInterval();
    timerState.isRunning = false;
    timerState.hasActiveRun = false;
    setTimerActiveState(false);

    const sessionMinutes = Math.max(Math.round(timerState.durationSeconds / 60), 1);
    const xpEarned = Math.min(sessionMinutes, 120);
    const subject = document.getElementById('focus-subject-select')?.value?.trim() || null;

    labState.focusSessions.unshift({
        id: `lab-session-${Date.now()}`,
        start_time: new Date().toISOString(),
        duration_minutes: sessionMinutes,
        target_duration_minutes: sessionMinutes,
        completed: true,
        subject
    });
    labState.points += xpEarned;

    timerState.remainingSeconds = timerState.durationSeconds;
    updateTimerDisplay();
    updateTimerProgressBar();

    evaluateLabBadges();
    renderAll();
    triggerVictory(xpEarned);
    showNotification(`Session completed! +${xpEarned} XP`, 'success');
}

function clearTimerInterval() {
    if (timerState.intervalId) {
        clearInterval(timerState.intervalId);
        timerState.intervalId = null;
    }
}

function setTimerActiveState(active) {
    const focusTimerSec = document.getElementById('focus-timer');
    const startBtn = document.getElementById('start-btn');
    const pauseBtn = document.getElementById('pause-btn');
    const bgVideo = document.getElementById('timer-bg-video');
    const controls = document.querySelectorAll('#time-15, #time-25, #time-30, #time-45, #custom-duration-submit, #focus-subject-select');

    controls.forEach(btn => {
        btn.disabled = active;
        btn.classList.toggle('opacity-50', active);
        btn.classList.toggle('cursor-not-allowed', active);
    });

    if (focusTimerSec) focusTimerSec.classList.toggle('timer-active', active);
    if (startBtn) startBtn.style.display = active ? 'none' : 'flex';
    if (pauseBtn) pauseBtn.style.display = active ? 'flex' : 'none';

    if (bgVideo) {
        bgVideo.classList.toggle('opacity-100', active);
        bgVideo.classList.toggle('opacity-0', !active);
        if (active) {
            bgVideo.play().catch(() => {});
        } else {
            bgVideo.pause();
            if (!timerState.isRunning) bgVideo.currentTime = 0;
        }
    }
}

function updateTimerDisplay() {
    const m = Math.floor(timerState.remainingSeconds / 60);
    const s = timerState.remainingSeconds % 60;
    const mStr = m.toString().padStart(2, '0');
    const sStr = s.toString().padStart(2, '0');

    updateFlipCard('min-tens', mStr[0]);
    updateFlipCard('min-ones', mStr[1]);
    updateFlipCard('sec-tens', sStr[0]);
    updateFlipCard('sec-ones', sStr[1]);
}

function updateFlipCard(cardId, newValue) {
    const card = document.getElementById(cardId);
    if (!card) return;
    const top = card.querySelector('.flip-card-top span');
    const bottom = card.querySelector('.flip-card-bottom span');
    const leafFront = card.querySelector('.flip-card-leaf-front span');
    const leafBack = card.querySelector('.flip-card-leaf-back span');
    if (!top || !bottom || !leafFront || !leafBack) return;

    const currentValue = top.textContent;
    if (newValue === currentValue) return;

    card.classList.add('flipping');
    leafFront.textContent = currentValue;
    leafBack.textContent = newValue;
    top.textContent = newValue;

    setTimeout(() => {
        bottom.textContent = newValue;
        card.classList.remove('flipping');
    }, 600);
}

function updateTimerProgressBar() {
    const bar = document.getElementById('progress-bar');
    const text = document.getElementById('progress-text');
    if (!bar || !text) return;

    const elapsed = timerState.durationSeconds - timerState.remainingSeconds;
    const pct = Math.min((elapsed / timerState.durationSeconds) * 100, 100);
    bar.style.width = `${pct}%`;
    text.textContent = `${Math.round(pct)}%`;
}

function startPresentTimeClock() {
    if (timerState.clockIntervalId) return;
    const tick = () => {
        const now = new Date();
        const clockEl = document.getElementById('current-clock');
        if (clockEl) {
            let h = now.getHours();
            const m = now.getMinutes().toString().padStart(2, '0');
            const s = now.getSeconds().toString().padStart(2, '0');
            const ampm = h >= 12 ? 'PM' : 'AM';
            h = h % 12 || 12;
            clockEl.textContent = `${h.toString().padStart(2, '0')}:${m}:${s} ${ampm}`;
        }
        const sysEl = document.getElementById('system-time');
        if (sysEl) {
            const utc = now.toISOString().substring(11, 19);
            sysEl.textContent = `${utc} // SYS_UTC`;
        }
    };
    tick();
    timerState.clockIntervalId = setInterval(tick, 1000);
}

// ---- Audio & Visual Helpers ----

function playFocusChime(kind) {
    try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const freqs = kind === 'complete' ? [523.25, 659.25, 783.99, 1046.5] : [440, 554.37];
        freqs.forEach((freq, idx) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.value = freq;
            const start = ctx.currentTime + idx * 0.08;
            gain.gain.setValueAtTime(0.001, start);
            gain.gain.exponentialRampToValueAtTime(0.1, start + 0.02);
            gain.gain.exponentialRampToValueAtTime(0.001, start + 0.35);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(start);
            osc.stop(start + 0.36);
        });
    } catch {
        // Ignore Web Audio errors when autoplay is restricted
    }
}

function triggerVictory(earnedPoints) {
    const victoryBanner = document.getElementById('victory-banner');
    const victoryBannerContent = document.getElementById('victory-banner-content');
    const earnedXpDisplay = document.getElementById('earned-xp');

    playFocusChime('complete');

    if (victoryBanner && victoryBannerContent) {
        if (earnedXpDisplay) earnedXpDisplay.textContent = earnedPoints;
        victoryBanner.classList.remove('opacity-0', 'pointer-events-none');
        victoryBannerContent.classList.remove('scale-90');
        victoryBannerContent.classList.add('scale-100');

        let hidden = false;
        const hideBanner = () => {
            if (hidden) return;
            hidden = true;
            clearTimeout(autoTimer);
            victoryBanner.classList.add('opacity-0', 'pointer-events-none');
            victoryBannerContent.classList.remove('scale-100');
            victoryBannerContent.classList.add('scale-90');
            document.removeEventListener('click', hideBanner);
        };

        const autoTimer = setTimeout(hideBanner, 5000);
        setTimeout(() => {
            if (!hidden) document.addEventListener('click', hideBanner);
        }, 300);
    }
}

function showNotification(msg, type = 'info') {
    const palette = type === 'success'
        ? 'border-green-500 text-green-400 bg-black'
        : type === 'error'
            ? 'border-red-500 text-red-400 bg-black'
            : 'border-accent text-accent bg-black';
    const n = document.createElement('div');
    n.className = `fixed top-20 right-4 p-3 border shadow-lg z-[90] font-mono text-xs uppercase tracking-wider ${palette}`;
    n.textContent = msg;
    document.body.appendChild(n);
    setTimeout(() => n.remove(), 3000);
}

function getMoodEmoji(mood) {
    return MOOD_EMOJI_MAP[mood] || '😐';
}

function getDominantMood(moods) {
    const counts = {};
    let dominant = moods[0].mood;
    let maxCount = 0;
    moods.forEach(m => {
        counts[m.mood] = (counts[m.mood] || 0) + 1;
        if (counts[m.mood] > maxCount) {
            maxCount = counts[m.mood];
            dominant = m.mood;
        }
    });
    return dominant;
}

function setText(id, val) {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
}
