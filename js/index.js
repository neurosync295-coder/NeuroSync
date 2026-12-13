// NeuroSync Obsidian Stream Interactivity
import { supabase } from './supabase.js';
import { getLevelProgress, ALL_BADGES } from './rewards.js';
import { initFocusTimer, setSessionDuration } from './focus.js';
import { checkRateLimit, checkServerRateLimit } from './rate-limiter.js';
import { validate, firstError, getFriendlyErrorMessage } from './input-validator.js';
import { escapeHtml, isSafeSupabaseUrl, normalizeClassGrade, CLASS_PATH_MAP } from './utils.js';

// ============ GLOBAL ERROR BOUNDARY ============
window.addEventListener('unhandledrejection', (e) => {
  console.error('Unhandled rejection:', e.reason);
  // In production: report to monitoring service (Sentry, etc.)
  // For now: show toast if available
  if (window.showToast) {
    window.showToast('An unexpected error occurred. Please refresh the page.', 'error');
  }
});

window.addEventListener('error', (e) => {
  console.error('Uncaught error:', e.error);
  if (window.showToast) {
    window.showToast('An unexpected error occurred. Please refresh the page.', 'error');
  }
});

const MOOD_TIMER_PRESETS = {
  Stressed: { mins: 15, audioBtnId: 'btn-rain', label: '15m Reset + Rain', reason: 'Keep load light with a 15-minute cycle and rain ambience.' },
  Anxious: { mins: 15, audioBtnId: 'btn-rain', label: '15m Grounding + Rain', reason: 'Short 15-minute session paired with rain audio to settle focus.' },
  Tired: { mins: 15, audioBtnId: 'btn-nature', label: '15m Sprint + Nature', reason: 'Low-friction 15-minute sprint with nature ambience.' },
  Sad: { mins: 15, audioBtnId: 'btn-rain', label: '15m Gentle Sync + Rain', reason: 'Easy 15-minute block to build momentum gently.' },
  Hurt: { mins: 15, audioBtnId: 'btn-rain', label: '15m Gentle Sync + Rain', reason: 'Short, low-pressure 15-minute focus cycle.' },
  Hopeless: { mins: 15, audioBtnId: 'btn-nature', label: '15m Micro-Goal + Nature', reason: 'Start small with one focused 15-minute block.' },
  Angry: { mins: 25, audioBtnId: 'btn-nature', label: '25m Steady + Nature', reason: 'Channel tension into a structured 25-minute block with nature audio.' },
  Annoyed: { mins: 25, audioBtnId: 'btn-nature', label: '25m Steady + Nature', reason: 'Reset rhythm with a 25-minute block and nature soundscape.' },
  Lonely: { mins: 25, audioBtnId: 'btn-rain', label: '25m Sync + Rain', reason: 'Steady 25-minute session with ambient rain backdrop.' },
  Bored: { mins: 25, audioBtnId: 'btn-white-noise', label: '25m Ignition + White Noise', reason: 'Lock in with a crisp 25-minute session and white noise.' },
  Focused: { mins: 45, audioBtnId: 'btn-white-noise', label: '45m Deep Work + White Noise', reason: 'High focus detected: lock into a 45-minute deep-work block.' },
  Ambitious: { mins: 45, audioBtnId: 'btn-white-noise', label: '45m Deep Work + White Noise', reason: 'Use peak drive for a full 45-minute deep-work run.' },
  Excited: { mins: 45, audioBtnId: 'btn-white-noise', label: '45m Deep Work + White Noise', reason: 'Channel momentum into an uninterrupted 45-minute block.' },
  Determined: { mins: 45, audioBtnId: 'btn-white-noise', label: '45m Deep Work + White Noise', reason: 'Sustained 45-minute deep-work sprint recommended.' },
  Confident: { mins: 45, audioBtnId: 'btn-white-noise', label: '45m Deep Work + White Noise', reason: 'High readiness: tackle complex material for 45 minutes.' }
};

const DEFAULT_MOOD_PRESET = {
  mins: 25,
  audioBtnId: null,
  label: '25m Classic Cycle',
  reason: 'Maintain rhythm with a balanced 25-minute Pomodoro block.'
};

const SECTION_ORDER_GUEST = {
  'focus-timer': 'order-4',
  'evolution-section': 'order-5',
  'achievements-section': 'order-6',
  'study-vault-section': 'order-7',
  'activity-relay': 'order-8',
  'social-strip-section': 'order-9',
  'peer-logs-section': 'order-10'
};

const SECTION_ORDER_LOGGED_IN = {
  'focus-timer': 'order-3',
  'activity-relay': 'order-4',
  'social-strip-section': 'order-5',
  'evolution-section': 'order-6',
  'study-vault-section': 'order-7',
  'achievements-section': 'order-8',
  'peer-logs-section': 'order-9'
};

const ALL_ORDER_CLASSES = [
  'order-1', 'order-2', 'order-3', 'order-4', 'order-5',
  'order-6', 'order-7', 'order-8', 'order-9', 'order-10'
];

const SUBJECT_ICONS = {
  Mathematics: '📐',
  Physics: '⚛️',
  Chemistry: '🧪',
  Biology: '🧬',
  History: '🏛️',
  Geography: '🌍',
  Economics: '📊',
  English: '📖',
  'Computer Science': '💻',
  Sociology: '👥',
  Psychology: '🧠'
};

function initIndexPage() {
  // ============ INITIALIZE UNIFIED FOCUS TIMER ============
  initFocusTimer();

  let currentUser = null;
  let lastAppliedAuthKey = null;
  let timerUserCustomized = false;
  let currentFocusStats = null;
  let activeMoodSuggestion = null;
  let reloadCommentsFn = null;
  let badgeShowMoreBound = false;

  // Track manual timer changes so smart defaults never overwrite user input
  document.querySelectorAll('#time-15, #time-25, #time-30, #time-45, #custom-duration-submit').forEach(btn => {
    btn.addEventListener('click', () => { timerUserCustomized = true; });
  });
  const subjectSelectEl = document.getElementById('focus-subject-select');
  if (subjectSelectEl) {
    subjectSelectEl.addEventListener('change', () => {
      timerUserCustomized = true;
      updateSubjectWeeklyStat(subjectSelectEl.value, currentFocusStats);
    });
  }

  const applyMoodBtn = document.getElementById('apply-mood-suggestion-btn');
  if (applyMoodBtn) {
    applyMoodBtn.addEventListener('click', () => {
      if (!activeMoodSuggestion) return;
      applyDurationPreset(activeMoodSuggestion.mins);
      if (activeMoodSuggestion.audioBtnId) {
        const audioBtn = document.getElementById(activeMoodSuggestion.audioBtnId);
        if (audioBtn && window.ambientSoundPlaying !== getAudioIdForButton(activeMoodSuggestion.audioBtnId)) {
          audioBtn.click();
        }
      }
      timerUserCustomized = true;
      applyMoodBtn.textContent = 'Applied';
      setTimeout(() => { applyMoodBtn.textContent = 'Apply Preset'; }, 1800);
    });
  }

  // ============ AMBIENT SOUND CONTROLS ============
  const btnRain = document.getElementById('btn-rain');
  const btnNature = document.getElementById('btn-nature');
  const btnWhiteNoise = document.getElementById('btn-white-noise');
  const rainSound = document.getElementById('rain-sound');
  const natureSound = document.getElementById('nature-sound');
  const whiteNoiseSound = document.getElementById('white-noise-sound');
  const audioActiveIndicator = document.getElementById('audio-active-indicator');

  function getAudioIdForButton(btnId) {
    if (btnId === 'btn-rain') return 'rain-sound';
    if (btnId === 'btn-nature') return 'nature-sound';
    if (btnId === 'btn-white-noise') return 'white-noise-sound';
    return null;
  }

  function toggleAmbientSound(audioEl, btnEl) {
    if (!audioEl || !btnEl) return;
    const audios = [rainSound, natureSound, whiteNoiseSound];
    const buttons = [btnRain, btnNature, btnWhiteNoise];
    const wasPlaying = !audioEl.paused;

    audios.forEach(a => { if (a) a.pause(); });
    buttons.forEach(b => {
      if (b) {
        b.classList.remove('border-accent', 'text-accent');
        b.classList.add('border-primary', 'text-secondary');
      }
    });
    if (audioActiveIndicator) audioActiveIndicator.classList.add('hidden');

    if (!wasPlaying) {
      audioEl.play().catch(err => console.log('Audio playback blocked by browser:', err));
      btnEl.classList.remove('border-primary', 'text-secondary');
      btnEl.classList.add('border-accent', 'text-accent');
      if (audioActiveIndicator) audioActiveIndicator.classList.remove('hidden');
      window.ambientSoundPlaying = audioEl.id;
    } else {
      window.ambientSoundPlaying = null;
    }
  }

  if (btnRain && rainSound) btnRain.addEventListener('click', () => toggleAmbientSound(rainSound, btnRain));
  if (btnNature && natureSound) btnNature.addEventListener('click', () => toggleAmbientSound(natureSound, btnNature));
  if (btnWhiteNoise && whiteNoiseSound) btnWhiteNoise.addEventListener('click', () => toggleAmbientSound(whiteNoiseSound, btnWhiteNoise));

  document.querySelectorAll('[data-action="open-auth"]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (window.openAuthModal) window.openAuthModal();
      else window.location.href = '/html/auth.html';
    });
  });

  document.querySelectorAll('[data-action="scroll-target"]').forEach(btn => {
    btn.addEventListener('click', () => {
      const targetId = btn.getAttribute('data-target');
      const target = targetId ? document.getElementById(targetId) : null;
      if (target) target.scrollIntoView({ behavior: 'smooth' });
    });
  });

  // ============ LAYOUT & AUTH PERSONALIZATION ============
  function applyLoggedInLayout(isLoggedIn) {
    const orderMap = isLoggedIn ? SECTION_ORDER_LOGGED_IN : SECTION_ORDER_GUEST;
    Object.entries(orderMap).forEach(([id, orderClass]) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.classList.remove(...ALL_ORDER_CLASSES);
      el.classList.add(orderClass);
    });

    toggleVisibility('logged-out-hero-copy', !isLoggedIn);
    toggleVisibility('logged-out-actions', !isLoggedIn);
    toggleVisibility('features-stream', !isLoggedIn);
    toggleVisibility('guest-vault-grid', !isLoggedIn);

    const loggedInGreeting = document.getElementById('logged-in-greeting');
    if (loggedInGreeting) {
      loggedInGreeting.classList.toggle('hidden', !isLoggedIn);
      loggedInGreeting.classList.toggle('flex', isLoggedIn);
    }

    toggleVisibility('evolution-section', isLoggedIn);
    toggleVisibility('activity-relay', isLoggedIn);
    toggleVisibility('social-strip-section', isLoggedIn);
    toggleVisibility('xp-tracking-container', isLoggedIn);
    toggleVisibility('badges-progress-pill', isLoggedIn);
    const personalVault = document.getElementById('personal-vault-grid');
    if (personalVault) {
      personalVault.classList.toggle('hidden', !isLoggedIn);
      personalVault.classList.toggle('grid', isLoggedIn);
    }
    toggleVisibility('study-vault-subtitle', isLoggedIn);
    if (!isLoggedIn) {
      toggleVisibility('vault-upload-status', false);
      const challengeBanner = document.getElementById('active-challenge-banner-container');
      if (challengeBanner) {
        challengeBanner.classList.add('hidden');
        challengeBanner.innerHTML = '';
      }
    }

    const connectBtn = document.getElementById('footer-auth-link');
    if (connectBtn) {
      connectBtn.textContent = isLoggedIn ? 'Dashboard' : 'Connect';
      connectBtn.href = isLoggedIn ? '/html/dashboard.html' : '/html/auth.html';
    }
  }

  function toggleVisibility(id, visible) {
    const el = document.getElementById(id);
    if (el) el.classList.toggle('hidden', !visible);
  }

  function getTimeAwareGreeting(name) {
    const hour = new Date().getHours();
    let prefix = 'Welcome back';
    if (hour >= 5 && hour < 12) prefix = 'Good morning';
    else if (hour >= 12 && hour < 17) prefix = 'Good afternoon';
    else if (hour >= 17 && hour < 22) prefix = 'Good evening';
    else prefix = 'Late-night sync';
    return `${prefix}, ${name}`;
  }

  function toLocalDateKey(dateInput) {
    const d = new Date(dateInput);
    if (isNaN(d.getTime())) return null;
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function computeFocusStats(sessions) {
    const list = Array.isArray(sessions) ? sessions : [];
    const completed = list.filter(s => s.completed);
    const todayKey = toLocalDateKey(new Date());

    let todayMinutes = 0;
    const completedDayKeys = new Set();
    const weeklyBySubject = {};
    const allTimeSubjects = {};
    const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;

    completed.forEach(s => {
      const mins = Number(s.duration_minutes) || 0;
      const dayKey = toLocalDateKey(s.start_time);
      if (dayKey) completedDayKeys.add(dayKey);
      if (dayKey === todayKey) todayMinutes += mins;

      const subj = (s.subject || '').trim();
      if (subj) {
        allTimeSubjects[subj] = (allTimeSubjects[subj] || 0) + mins;
        if (new Date(s.start_time).getTime() >= weekAgo) {
          if (!weeklyBySubject[subj]) weeklyBySubject[subj] = { minutes: 0, sessions: 0 };
          weeklyBySubject[subj].minutes += mins;
          weeklyBySubject[subj].sessions += 1;
        }
      }
    });

    // Calculate consecutive day streak (counting from today, or yesterday if today not logged yet)
    let streakDays = 0;
    const cursor = new Date();
    cursor.setHours(0, 0, 0, 0);
    if (!completedDayKeys.has(toLocalDateKey(cursor))) {
      cursor.setDate(cursor.getDate() - 1);
    }
    while (completedDayKeys.has(toLocalDateKey(cursor))) {
      streakDays += 1;
      cursor.setDate(cursor.getDate() - 1);
    }

    const lastWithSubject = list.find(s => (s.subject || '').trim() || (s.target_duration_minutes || s.duration_minutes));
    const lastSession = lastWithSubject
      ? {
          subject: (lastWithSubject.subject || '').trim(),
          minutes: Number(lastWithSubject.target_duration_minutes || lastWithSubject.duration_minutes) || 25
        }
      : null;

    const topSubjects = Object.entries(allTimeSubjects)
      .sort((a, b) => b[1] - a[1])
      .map(([subj]) => subj);

    return { todayMinutes, streakDays, lastSession, weeklyBySubject, topSubjects };
  }

  function applyDurationPreset(mins) {
    const validMins = Math.min(1440, Math.max(1, Number(mins) || 25));
    setSessionDuration(validMins);
    const presets = [15, 25, 30, 45];
    document.querySelectorAll('#time-15, #time-25, #time-30, #time-45').forEach(btn => {
      const btnMins = parseInt(btn.id.split('-')[1], 10);
      const match = btnMins === validMins;
      btn.classList.toggle('active-preset', match);
      btn.classList.toggle('active-scroll', match);
    });
    const customInput = document.getElementById('custom-duration-input');
    if (customInput && !presets.includes(validMins)) {
      customInput.value = String(validMins);
    }
  }

  function updateSubjectWeeklyStat(selectedSubject, focusStats) {
    const statEl = document.getElementById('subject-weekly-stat');
    if (!statEl) return;
    if (!currentUser || !focusStats) {
      statEl.classList.add('hidden');
      return;
    }
    const subj = (selectedSubject || '').trim();
    if (!subj) {
      const totalWeekMins = Object.values(focusStats.weeklyBySubject).reduce((sum, item) => sum + item.minutes, 0);
      statEl.textContent = `This week across subjects: ${totalWeekMins}m logged`;
    } else {
      const info = focusStats.weeklyBySubject[subj] || { minutes: 0, sessions: 0 };
      statEl.textContent = `${subj} this week: ${info.minutes}m (${info.sessions} ${info.sessions === 1 ? 'session' : 'sessions'})`;
    }
    statEl.classList.remove('hidden');
  }

  function updateXpAndEvolutionUI(points) {
    const stats = getLevelProgress(points || 0);

    const evolutionProgress = document.getElementById('index-evolution-progress');
    const levelDisplay = document.getElementById('index-level-display');
    const nextLevelName = document.getElementById('index-next-level-name');
    if (levelDisplay) levelDisplay.textContent = `LVL_${stats.level.toString().padStart(2, '0')}`;
    if (nextLevelName) nextLevelName.textContent = stats.nextLevelName;
    if (evolutionProgress) evolutionProgress.style.width = `${stats.percentage}%`;

    const currentLevelDisplay = document.getElementById('current-level-display');
    const currentXpDisplay = document.getElementById('current-xp-display');
    const nextLevelXpDisplay = document.getElementById('next-level-xp-display');
    const xpProgressBar = document.getElementById('xp-progress-bar');
    if (currentLevelDisplay) currentLevelDisplay.textContent = stats.level;
    if (currentXpDisplay) currentXpDisplay.textContent = stats.points;
    if (nextLevelXpDisplay) nextLevelXpDisplay.textContent = stats.isMaxLevel ? 'MAX' : stats.nextThreshold;
    if (xpProgressBar) xpProgressBar.style.width = `${stats.percentage}%`;

    const syncLvlEl = document.getElementById('hero-sync-level');
    if (syncLvlEl) syncLvlEl.textContent = `LVL_${stats.level.toString().padStart(2, '0')}`;
  }

  function updateHeroPersonalization({ user, profile, rewards, focusStats, unreadAlerts, pendingReviews }) {
    const friendly = profile?.first_name || profile?.username || user.email?.split('@')[0] || 'Traveler';
    const userGreetingName = document.getElementById('user-greeting-name');
    if (userGreetingName) userGreetingName.textContent = getTimeAwareGreeting(friendly);

    const subtitleEl = document.getElementById('hero-personal-subtitle');
    if (subtitleEl) {
      const stats = getLevelProgress(rewards?.total_points || 0);
      subtitleEl.textContent = `Tier ${stats.level} (${stats.levelName}) · ${stats.points} Focus XP synchronized.`;
    }

    const todayEl = document.getElementById('hero-today-focus');
    const streakEl = document.getElementById('hero-streak-days');
    const alertsEl = document.getElementById('hero-unread-alerts');
    if (todayEl) todayEl.textContent = `${focusStats.todayMinutes}m`;
    if (streakEl) streakEl.textContent = `${focusStats.streakDays}d`;
    if (alertsEl) alertsEl.textContent = `${unreadAlerts}`;

    const role = (profile?.role || 'Student').trim();
    const roleBadge = document.getElementById('hero-role-badge');
    if (roleBadge) {
      roleBadge.textContent = role.toUpperCase();
      roleBadge.classList.remove('hidden');
    }

    const sectorEl = document.getElementById('hero-sector-value');
    if (sectorEl) sectorEl.textContent = profile?.class_grade || 'Primary_Node';

    const roleCta = document.getElementById('hero-role-cta');
    if (roleCta) {
      if (/admin/i.test(role)) {
        roleCta.href = '/html/admin-dashboard.html';
        roleCta.textContent = pendingReviews > 0 ? `Admin Review (${pendingReviews})` : 'Admin Console';
      } else if (/teacher/i.test(role)) {
        roleCta.href = '/html/teacher-dashboard.html';
        roleCta.textContent = pendingReviews > 0 ? `Review Vault (${pendingReviews})` : 'Teacher Portal';
      } else {
        roleCta.href = '/html/mood-selection.html';
        roleCta.textContent = 'Log Mood';
      }
    }

    const resumeBtn = document.getElementById('hero-resume-btn');
    if (resumeBtn) {
      if (focusStats.lastSession) {
        const labelSubj = focusStats.lastSession.subject || 'Focus';
        resumeBtn.textContent = `Resume ${labelSubj} · ${focusStats.lastSession.minutes}m`;
        resumeBtn.classList.remove('hidden');
        resumeBtn.onclick = () => {
          const select = document.getElementById('focus-subject-select');
          if (select && focusStats.lastSession.subject) {
            const exists = Array.from(select.options).some(o => o.value === focusStats.lastSession.subject);
            if (exists) select.value = focusStats.lastSession.subject;
          }
          applyDurationPreset(focusStats.lastSession.minutes);
          updateSubjectWeeklyStat(select?.value || '', currentFocusStats);
          document.getElementById('focus-timer')?.scrollIntoView({ behavior: 'smooth' });
        };
      } else {
        resumeBtn.classList.add('hidden');
      }
    }

    updateHeroSprite(profile, rewards, friendly);
  }

  function updateHeroSprite(profile, rewards, friendly) {
    const contentEl = document.getElementById('hero-sprite-content');
    const labelEl = document.getElementById('hero-sprite-label');
    if (!contentEl || !labelEl) return;

    contentEl.innerHTML = '';
    if (profile && isSafeSupabaseUrl(profile.photo_url)) {
      const img = document.createElement('img');
      img.src = profile.photo_url;
      img.alt = `${friendly} avatar`;
      img.className = 'w-full h-full object-cover';
      contentEl.appendChild(img);
    } else if (profile || friendly) {
      const initial = (friendly || 'N').charAt(0).toUpperCase();
      const mono = document.createElement('div');
      mono.className = 'flex flex-col items-center justify-center gap-2';
      mono.innerHTML = `
        <span class="text-7xl font-black text-accent tracking-tighter">${escapeHtml(initial)}</span>
        <span class="text-[10px] font-mono uppercase tracking-[0.3em] text-secondary">NEURAL_AVATAR</span>
      `;
      contentEl.appendChild(mono);
    }

    const stats = getLevelProgress(rewards?.total_points || 0);
    const handle = profile?.username ? `@${profile.username}` : friendly;
    labelEl.innerHTML = `
      <span>${escapeHtml(handle)}</span>
      <span class="text-accent font-mono">LVL_${String(stats.level).padStart(2, '0')} // ${escapeHtml(stats.levelName)}</span>
    `;
  }

  function resetHeroToGuest() {
    const contentEl = document.getElementById('hero-sprite-content');
    const labelEl = document.getElementById('hero-sprite-label');
    if (contentEl) {
      contentEl.innerHTML = '<span class="text-8xl">🧠</span>';
    }
    if (labelEl) {
      labelEl.innerHTML = '<span>Focus Sprite // Localized</span>';
    }
    const sectorEl = document.getElementById('hero-sector-value');
    if (sectorEl) sectorEl.textContent = 'Primary_Node';
    const syncLvlEl = document.getElementById('hero-sync-level');
    if (syncLvlEl) syncLvlEl.textContent = '0.982';
    const roleBadge = document.getElementById('hero-role-badge');
    if (roleBadge) roleBadge.classList.add('hidden');
    const resumeBtn = document.getElementById('hero-resume-btn');
    if (resumeBtn) resumeBtn.classList.add('hidden');
    const moodBanner = document.getElementById('mood-timer-suggestion');
    if (moodBanner) {
      moodBanner.classList.add('hidden');
      moodBanner.classList.remove('flex');
    }
    toggleVisibility('subject-weekly-stat', false);
  }

  function applySmartTimerPersonalization(focusStats, latestMood) {
    const select = document.getElementById('focus-subject-select');
    if (!timerUserCustomized && focusStats?.lastSession) {
      if (select && focusStats.lastSession.subject) {
        const hasOpt = Array.from(select.options).some(o => o.value === focusStats.lastSession.subject);
        if (hasOpt) select.value = focusStats.lastSession.subject;
      }
      applyDurationPreset(focusStats.lastSession.minutes);
    }

    updateSubjectWeeklyStat(select?.value || '', focusStats);

    const banner = document.getElementById('mood-timer-suggestion');
    const tagEl = document.getElementById('mood-suggestion-tag');
    const textEl = document.getElementById('mood-suggestion-text');
    if (!banner || !tagEl || !textEl) return;

    if (!latestMood?.mood) {
      activeMoodSuggestion = null;
      banner.classList.add('hidden');
      banner.classList.remove('flex');
      return;
    }

    const preset = MOOD_TIMER_PRESETS[latestMood.mood] || DEFAULT_MOOD_PRESET;
    activeMoodSuggestion = preset;
    tagEl.textContent = `MOOD_SYNC // ${latestMood.mood.toUpperCase()} -> ${preset.label.toUpperCase()}`;
    textEl.textContent = preset.reason;
    banner.classList.remove('hidden');
    banner.classList.add('flex');
  }

  async function fetchUserFocusSessions(userId, client) {
    let { data, error } = await client
      .from('focus_sessions')
      .select('duration_minutes, target_duration_minutes, completed, start_time, subject')
      .eq('user_id', userId)
      .order('start_time', { ascending: false })
      .limit(120);

    if (error && /subject/i.test(error.message || '')) {
      ({ data, error } = await client
        .from('focus_sessions')
        .select('duration_minutes, target_duration_minutes, completed, start_time')
        .eq('user_id', userId)
        .order('start_time', { ascending: false })
        .limit(120));
    }

    if (error) {
      console.warn('Focus sessions fetch error:', error.message);
      return [];
    }
    return data || [];
  }

  async function loadRecentActivityRelay(userId, client, cachedSessions = null, cachedMoods = null) {
    const container = document.getElementById('activity-logs-container');
    if (!container) return;

    try {
      const [moodsData, sessionsData] = await Promise.all([
        cachedMoods
          ? Promise.resolve(cachedMoods.slice(0, 3))
          : client.from('moods').select('mood, timestamp').eq('user_id', userId).order('timestamp', { ascending: false }).limit(3).then(r => r.data || []),
        cachedSessions
          ? Promise.resolve(cachedSessions.slice(0, 3))
          : client.from('focus_sessions').select('duration_minutes, completed, start_time, subject').eq('user_id', userId).order('start_time', { ascending: false }).limit(3).then(r => r.data || [])
      ]);

      const items = [
        ...(moodsData || []).map(m => ({ label: `MOOD // ${m.mood}`, detail: 'Bio-telemetry state logged', ts: m.timestamp })),
        ...(sessionsData || []).map(s => ({
          label: s.completed ? `FOCUS // ${s.duration_minutes}M` : 'FOCUS // PAUSED',
          detail: s.subject ? `${s.subject} · ${s.completed ? 'Completed' : 'Paused'}` : (s.completed ? 'Cognitive session completed' : 'Incomplete focus quest'),
          ts: s.start_time
        }))
      ].sort((a, b) => new Date(b.ts) - new Date(a.ts)).slice(0, 6);

      container.innerHTML = '';
      if (items.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'p-6 bg-[#161618] text-secondary text-xs font-mono uppercase col-span-full';
        empty.textContent = 'No telemetry activity recorded yet.';
        container.appendChild(empty);
        return;
      }

      items.forEach(item => {
        const card = document.createElement('div');
        card.className = 'p-6 bg-[#161618] flex flex-col gap-2';
        const title = document.createElement('div');
        title.className = 'text-[10px] font-mono font-bold text-accent uppercase tracking-widest';
        title.textContent = item.label;
        const body = document.createElement('p');
        body.className = 'text-xs text-primary font-medium';
        body.textContent = item.detail;
        const tsEl = document.createElement('span');
        tsEl.className = 'text-[9px] font-mono text-secondary opacity-70';
        tsEl.textContent = new Date(item.ts).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
        card.append(title, body, tsEl);
        container.appendChild(card);
      });
    } catch (err) {
      console.warn('Activity relay load error:', err);
    }
  }

  async function renderPersonalVault(userId, profile, focusStats, client) {
    const grid = document.getElementById('personal-vault-grid');
    const statusPill = document.getElementById('vault-upload-status');
    const subtitle = document.getElementById('study-vault-subtitle');
    if (!grid) return;

    try {
      const [{ data: myUploads }, { data: approvedMaterials }] = await Promise.all([
        client.from('study_materials').select('status').eq('uploader_id', userId),
        client
          .from('study_materials')
          .select('id, title, subject, class_level, chapter_name, description, credit_author, created_at')
          .eq('status', 'approved')
          .order('created_at', { ascending: false })
          .limit(30)
      ]);

      if (statusPill) {
        const uploads = myUploads || [];
        if (uploads.length > 0) {
          const approvedCount = uploads.filter(u => u.status === 'approved').length;
          const pendingCount = uploads.filter(u => u.status === 'pending').length;
          statusPill.textContent = `Your Uploads: ${approvedCount} Approved · ${pendingCount} Pending`;
          statusPill.classList.remove('hidden');
        } else {
          statusPill.classList.add('hidden');
        }
      }

      const normalizedClass = profile?.class_grade ? normalizeClassGrade(profile.class_grade) : '';
      const shortClass = CLASS_PATH_MAP[normalizedClass] || '';
      const topSubjects = focusStats?.topSubjects || [];

      if (subtitle) {
        if (topSubjects.length > 0) {
          subtitle.textContent = `Curated around your top subjects (${topSubjects.slice(0, 2).join(', ')}) and ${normalizedClass || 'active grade'}.`;
        } else {
          subtitle.textContent = `Latest verified study assets${normalizedClass ? ` for ${normalizedClass}` : ''}.`;
        }
      }

      const ranked = (approvedMaterials || []).map(item => {
        let score = 0;
        const subjIdx = topSubjects.indexOf(item.subject);
        if (subjIdx !== -1) score += (10 - subjIdx) * 10;
        if (normalizedClass && (item.class_level === normalizedClass || item.class_level === shortClass)) {
          score += 5;
        }
        return { item, score };
      }).sort((a, b) => b.score - a.score).slice(0, 3).map(entry => entry.item);

      grid.innerHTML = '';
      if (ranked.length === 0) {
        grid.innerHTML = `
          <div class="fragment-card col-span-full flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
            <div>
              <div class="telemetry-label mb-2">Vault_Status // EMPTY</div>
              <h3 class="text-lg font-bold mb-1">No Approved Vault Assets Yet</h3>
              <p class="text-secondary text-sm">Browse the Study Library or contribute notes to unlock personalized recommendations.</p>
            </div>
            <a href="/html/upload-material.html" class="obsidian-button obsidian-button-primary shrink-0">Upload Material</a>
          </div>
        `;
        return;
      }

      ranked.forEach((mat, idx) => {
        const icon = SUBJECT_ICONS[mat.subject] || '📄';
        const card = document.createElement('a');
        card.href = '/html/study-library.html';
        card.className = 'fragment-card block hover:border-accent transition-colors';
        card.style.animationDelay = `${idx * 0.1}s`;
        const meta = [mat.subject, mat.class_level].filter(Boolean).join(' // ') || 'STUDY_ASSET';
        const desc = mat.description || mat.chapter_name || 'Verified peer-reviewed study asset ready for your next focus session.';
        card.innerHTML = `
          <div class="telemetry-label mb-4">${escapeHtml(meta)}</div>
          <div class="h-44 bg-[#161618] border-b border-[var(--bg-graphite)] flex items-center justify-center mb-6">
            <span class="text-6xl">${icon}</span>
          </div>
          <h3 class="text-lg font-bold mb-2 text-primary line-clamp-1">${escapeHtml(mat.title || 'Untitled Asset')}</h3>
          <p class="text-secondary text-sm line-clamp-2">${escapeHtml(desc)}</p>
        `;
        grid.appendChild(card);
      });
    } catch (err) {
      console.warn('Personal vault render error:', err);
    }
  }

  async function renderSocialStrip(userId, client) {
    const friendsEl = document.getElementById('social-friends-count');
    const reqPill = document.getElementById('social-requests-pill');
    const chatsEl = document.getElementById('social-unread-chats');
    const challengesEl = document.getElementById('social-active-challenges');
    if (!friendsEl || !chatsEl || !challengesEl) return;

    try {
      const [friendsRes, pendingReqRes, chatsRes, challengesRes] = await Promise.all([
        client
          .from('friendships')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'accepted')
          .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`),
        client
          .from('friendships')
          .select('id', { count: 'exact', head: true })
          .eq('receiver_id', userId)
          .eq('status', 'pending'),
        client
          .from('chat_messages')
          .select('id', { count: 'exact', head: true })
          .eq('receiver_id', userId)
          .eq('is_read', false),
        client
          .from('challenges')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'active')
          .or(`creator_id.eq.${userId},competitor_id.eq.${userId}`)
      ]);

      const friendCount = friendsRes.count || 0;
      const pendingCount = pendingReqRes.count || 0;
      const unreadChats = chatsRes.count || 0;
      const activeChallenges = challengesRes.count || 0;

      friendsEl.textContent = `${friendCount} ${friendCount === 1 ? 'Friend' : 'Friends'}`;
      chatsEl.textContent = `${unreadChats} Unread`;
      challengesEl.textContent = `${activeChallenges} Active`;

      if (reqPill) {
        if (pendingCount > 0) {
          reqPill.textContent = `${pendingCount} Pending`;
          reqPill.classList.remove('hidden');
        } else {
          reqPill.classList.add('hidden');
        }
      }
    } catch (err) {
      console.warn('Social strip load error:', err);
    }
  }

  // ============ BADGE SHOWCASE ============
  function createBadgeCard(badge, isEarned, isFeatured) {
    const badgeEl = document.createElement('div');
    if (isEarned) {
      badgeEl.className = `p-6 bg-accent/5 border border-accent/40 flex flex-col items-center justify-center text-center group hover:bg-accent/10 transition-colors relative`;
      badgeEl.innerHTML = `
        ${isFeatured ? '<span class="absolute top-2 right-2 text-[10px] text-accent font-black">★</span>' : ''}
        <span class="absolute top-2 left-2 text-[8px] font-mono uppercase tracking-widest text-accent">UNLOCKED</span>
        <div class="text-4xl mb-4 mt-2">${badge.icon}</div>
        <h3 class="text-[10px] font-black uppercase tracking-[0.2em] text-primary mb-1">${escapeHtml(badge.name)}</h3>
        <p class="text-[8px] text-secondary uppercase tracking-tighter">${escapeHtml(badge.description)}</p>
      `;
    } else {
      badgeEl.className = 'p-6 bg-[#161618] flex flex-col items-center justify-center text-center group hover:bg-[#1D1D20] transition-colors';
      badgeEl.innerHTML = `
        <div class="text-4xl mb-4 grayscale group-hover:grayscale-0">${badge.icon}</div>
        <h3 class="text-[10px] font-black uppercase tracking-[0.2em] text-primary mb-1">${escapeHtml(badge.name)}</h3>
        <p class="text-[8px] text-secondary uppercase tracking-tighter opacity-0 group-hover:opacity-100 transition-opacity duration-300">${escapeHtml(badge.description)}</p>
      `;
    }
    return badgeEl;
  }

  async function renderBadgeShowcase(userId, client) {
    const container = document.getElementById('index-badges-container');
    const extraContainer = document.getElementById('extra-badges-container');
    const showMoreBtn = document.getElementById('show-more-badges-btn');
    const showMoreIcon = document.getElementById('show-more-icon');
    const progressPill = document.getElementById('badges-progress-pill');
    if (!container || !extraContainer || !showMoreBtn) return;

    try {
      let earnedSet = new Set();
      let featuredSet = new Set();

      if (userId && client) {
        const { data: earnedBadges } = await client
          .from('badges')
          .select('type, is_featured')
          .eq('user_id', userId);

        earnedSet = new Set((earnedBadges || []).map(b => b.type));
        featuredSet = new Set((earnedBadges || []).filter(b => b.is_featured).map(b => b.type));
      }

      if (progressPill && userId) {
        progressPill.textContent = `${earnedSet.size} / ${ALL_BADGES.length} Unlocked`;
      }

      const orderedBadges = userId
        ? [...ALL_BADGES].sort((a, b) => Number(earnedSet.has(b.type)) - Number(earnedSet.has(a.type)))
        : ALL_BADGES;

      container.innerHTML = '';
      extraContainer.innerHTML = '';

      orderedBadges.slice(0, 24).forEach(badge => {
        container.appendChild(createBadgeCard(badge, earnedSet.has(badge.type), featuredSet.has(badge.type)));
      });
      orderedBadges.slice(24).forEach(badge => {
        extraContainer.appendChild(createBadgeCard(badge, earnedSet.has(badge.type), featuredSet.has(badge.type)));
      });

      if (!badgeShowMoreBound) {
        badgeShowMoreBound = true;
        showMoreBtn.addEventListener('click', () => {
          const isHidden = extraContainer.classList.contains('hidden');
          if (isHidden) {
            extraContainer.classList.remove('hidden');
            extraContainer.offsetHeight;
            extraContainer.classList.add('opacity-100');
            if (showMoreBtn.childNodes[0]) showMoreBtn.childNodes[0].nodeValue = 'Show Less ';
            if (showMoreIcon) showMoreIcon.classList.add('rotate-180');
          } else {
            extraContainer.classList.add('hidden');
            extraContainer.classList.remove('opacity-100');
            if (showMoreBtn.childNodes[0]) showMoreBtn.childNodes[0].nodeValue = 'Show More ';
            if (showMoreIcon) showMoreIcon.classList.remove('rotate-180');
          }
        });
      }
    } catch (e) {
      console.warn('Badge showcase init failed:', e);
    }
  }

  // ============ MASTER AUTH HYDRATION ============
  async function applyAuthState(session, client, forceRefresh = false) {
    const user = session?.user || null;
    const authKey = user ? user.id : 'guest';
    if (!forceRefresh && authKey === lastAppliedAuthKey) return;
    lastAppliedAuthKey = authKey;
    currentUser = user;

    applyLoggedInLayout(Boolean(user));

    if (!user) {
      timerUserCustomized = false;
      currentFocusStats = null;
      activeMoodSuggestion = null;
      resetHeroToGuest();
      renderBadgeShowcase(null, null);
      if (reloadCommentsFn) reloadCommentsFn();
      const nameInput = document.getElementById('name-input');
      if (nameInput && nameInput.dataset.autofilled === 'true') {
        nameInput.value = '';
        delete nameInput.dataset.autofilled;
      }
      return;
    }

    try {
      const [rewardsRes, profileRes, moodsRes, notifRes, sessionsList] = await Promise.all([
        client.from('rewards').select('total_points, avatar_level').eq('user_id', user.id).maybeSingle(),
        client.from('profiles').select('first_name, last_name, username, role, photo_url, class_grade').eq('id', user.id).maybeSingle(),
        client.from('moods').select('mood, timestamp').eq('user_id', user.id).order('timestamp', { ascending: false }).limit(5),
        client.from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', user.id).eq('is_read', false),
        fetchUserFocusSessions(user.id, client)
      ]);

      const rewards = rewardsRes.data || { total_points: 0, avatar_level: 1 };
      const profile = profileRes.data || {};
      const moods = moodsRes.data || [];
      const unreadAlerts = notifRes.count || 0;
      const focusStats = computeFocusStats(sessionsList);
      currentFocusStats = focusStats;

      let pendingReviews = 0;
      if (/teacher|admin/i.test(profile.role || '')) {
        const { count } = await client
          .from('study_materials')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'pending');
        pendingReviews = count || 0;
      }

      updateXpAndEvolutionUI(rewards.total_points);
      updateHeroPersonalization({ user, profile, rewards, focusStats, unreadAlerts, pendingReviews });
      applySmartTimerPersonalization(focusStats, moods[0] || null);

      const nameInput = document.getElementById('name-input');
      const preferredIdent = profile.username || profile.first_name || user.email?.split('@')[0] || '';
      if (nameInput && preferredIdent && (!nameInput.value.trim() || nameInput.dataset.autofilled === 'true')) {
        nameInput.value = preferredIdent;
        nameInput.dataset.autofilled = 'true';
      }

      if (reloadCommentsFn) reloadCommentsFn();

      await Promise.all([
        loadRecentActivityRelay(user.id, client, sessionsList, moods),
        loadActiveChallengeBanner(user.id, 'active-challenge-banner-container', client),
        renderPersonalVault(user.id, profile, focusStats, client),
        renderBadgeShowcase(user.id, client),
        renderSocialStrip(user.id, client)
      ]);
    } catch (err) {
      console.warn('NeuroSync personalization error:', err);
    }
  }

  document.addEventListener('neurosync:auth-update', (e) => {
    const { session, supabase: supabaseClient } = e.detail;
    applyAuthState(session, supabaseClient || supabase);
  });

  document.addEventListener('neurosync:focus-complete', (e) => {
    const { userId } = e.detail || {};
    if (userId && currentUser && userId === currentUser.id) {
      applyAuthState({ user: currentUser }, supabase, true);
    }
  });

  // ============ COMMENT SYSTEM (SUPABASE) ============
  const commentForm = document.getElementById('comment-form');
  const commentsDisplay = document.getElementById('comments-display');
  const nameInput = document.getElementById('name-input');
  const commentInput = document.getElementById('comment-input');
  const postIdInput = document.getElementById('postId-input');

  async function initComments() {
    const { addComment, getComments } = await import('./comment.js');

    async function loadHomepageComments() {
      const postId = postIdInput?.value || 'homepage';
      const { success, data, error } = await getComments(postId);

      if (success) {
        commentsDisplay.innerHTML = '';
        if (data.length === 0) {
          commentsDisplay.innerHTML = '<p class="text-secondary text-center italic">No logs found in this sector.</p>';
        } else {
          data.forEach(comment => {
            const isOwnComment = Boolean(currentUser && comment.user_id === currentUser.id);
            const date = new Date(comment.created_at).toLocaleDateString();
            const commentEl = document.createElement('div');
            commentEl.className = isOwnComment
              ? 'bg-[#161618] border border-accent/50 p-6'
              : 'bg-[#161618] border border-[var(--border-raw)] p-6';

            const headerEl = document.createElement('div');
            headerEl.className = 'flex justify-between items-start mb-4 gap-3';

            const nameWrap = document.createElement('div');
            nameWrap.className = 'flex items-center gap-2';

            const nameSpan = document.createElement('span');
            nameSpan.className = 'text-[var(--accent-signal)] font-bold tracking-widest text-[10px] uppercase';
            nameSpan.textContent = `Log Entry: ${comment.user_name}`;
            nameWrap.appendChild(nameSpan);

            if (isOwnComment) {
              const youTag = document.createElement('span');
              youTag.className = 'text-[8px] font-mono font-bold uppercase tracking-widest px-1.5 py-0.5 border border-accent/40 text-accent';
              youTag.textContent = 'YOU';
              nameWrap.appendChild(youTag);
            }

            const dateSpan = document.createElement('span');
            dateSpan.className = 'text-secondary text-[10px] font-mono';
            dateSpan.textContent = date;

            headerEl.appendChild(nameWrap);
            headerEl.appendChild(dateSpan);

            const contentP = document.createElement('p');
            contentP.className = 'text-primary text-sm leading-relaxed';
            contentP.textContent = comment.content;

            commentEl.appendChild(headerEl);
            commentEl.appendChild(contentP);
            commentsDisplay.appendChild(commentEl);
          });
        }
      } else {
        console.error('Failed to load comments:', error);
      }
    }

    reloadCommentsFn = loadHomepageComments;

    if (nameInput) {
      nameInput.addEventListener('input', () => {
        delete nameInput.dataset.autofilled;
      });
    }

    if (commentForm) {
      commentForm.addEventListener('submit', async (e) => {
        e.preventDefault();

        if (!currentUser) {
          if (window.openAuthModal) window.openAuthModal();
          else window.location.href = '/html/auth.html';
          return;
        }

        const name = nameInput.value.trim();
        const text = commentInput.value.trim();
        const postId = postIdInput.value;
        const userId = currentUser.id;

        const vResult = validate('COMMENT', { name, text, postId });
        if (!vResult.valid) {
          alert(firstError(vResult));
          return;
        }

        const rlCheck = checkRateLimit('AUTHENTICATED', userId, true);
        if (!rlCheck.allowed) {
          alert(rlCheck.message);
          return;
        }
        const srvCheck = await checkServerRateLimit('authenticated', userId);
        if (!srvCheck.allowed) {
          alert(srvCheck.message);
          return;
        }

        const submitBtn = commentForm.querySelector('button');
        const originalText = submitBtn.textContent;
        submitBtn.disabled = true;
        submitBtn.textContent = 'Transmitting...';

        const { success, error } = await addComment(postId, userId, name, text);

        submitBtn.disabled = false;
        submitBtn.textContent = originalText;

        if (success) {
          commentInput.value = '';
          loadHomepageComments();
        } else {
          alert(getFriendlyErrorMessage(error, 'Transmission failure. Please try again.'));
        }
      });
    }

    loadHomepageComments();
  }

  initComments();
  renderBadgeShowcase(null, null);

  // Hydrate immediately if navbar-component already dispatched auth state before this listener attached
  if (window.__neurosync_auth) {
    applyAuthState(window.__neurosync_auth.session, window.__neurosync_auth.supabase || supabase);
  } else {
    const rlCheck = checkRateLimit('PUBLIC');
    if (rlCheck.allowed) {
      supabase.auth.getSession().then(({ data }) => {
        applyAuthState(data?.session || null, supabase);
      }).catch(err => console.warn('NeuroSync init: Session check failed:', err.message));
    }
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initIndexPage);
} else {
  initIndexPage();
}

async function loadActiveChallengeBanner(userId, containerId, supabaseClient) {
  const container = document.getElementById(containerId);
  if (!container) return;

  try {
    const { data: challenges, error } = await supabaseClient
      .from('challenges')
      .select('*')
      .eq('status', 'active')
      .or(`creator_id.eq.${userId},competitor_id.eq.${userId}`)
      .limit(1);

    if (error) throw error;

    if (!challenges || challenges.length === 0) {
      container.classList.add('hidden');
      container.innerHTML = '';
      return;
    }

    const c = challenges[0];

    const { data: profiles, error: profErr } = await supabaseClient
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

    const end = new Date(c.end_date);
    const now = new Date();
    const diffMs = end - now;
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

    const oppFull = escapeHtml(`${opponent.first_name || ''} ${opponent.last_name || ''}`.trim() || 'User');
    const oppShort = escapeHtml(opponent.first_name ? opponent.first_name.toUpperCase() : 'OPP');

    container.innerHTML = `
      <div class="border border-accent/40 bg-accent/5 p-4 flex flex-col md:flex-row justify-between items-center gap-6 shadow-[0_0_15px_rgba(249,115,22,0.05)] rounded-none">
        <div class="flex-grow w-full md:w-auto">
          <div class="flex items-center gap-3 mb-1">
            <span class="text-[9px] font-black uppercase tracking-[0.2em] text-accent">COGNITIVE SYNC CHALLENGE // ACTIVE_RELAY</span>
            <span class="text-[8px] font-mono text-zinc-500 uppercase">${escapeHtml(timeLeftText)}</span>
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
  } catch (err) {
    console.error('Error loading active challenge banner:', err);
  }
}
