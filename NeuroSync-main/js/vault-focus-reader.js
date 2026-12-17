import { supabase } from './supabase.js';
import { updateRewards } from './rewards.js';
import {
  getServerNow,
  getServerNowMs,
  isSafeSupabaseUrl,
  normalizeSupabaseStorageUrl,
  syncServerClock,
} from './utils.js';

const PILL_STORAGE_KEY = 'ns-vault-focus-pill-pos';
const AUTO_COLLAPSE_MS = 30_000;
const VIEWPORT_PAD = 12;

let activeReaderCleanup = null;

function formatTimeMMSS(totalSeconds) {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function playReaderChime(kind) {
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
      gain.gain.exponentialRampToValueAtTime(0.09, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.32);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.34);
    });
  } catch {
    // Ignore Web Audio errors when autoplay is blocked
  }
}

function clampPosition(x, y, width, height) {
  const maxX = Math.max(VIEWPORT_PAD, window.innerWidth - width - VIEWPORT_PAD);
  const maxY = Math.max(VIEWPORT_PAD, window.innerHeight - height - VIEWPORT_PAD);
  return {
    x: Math.min(Math.max(VIEWPORT_PAD, x), maxX),
    y: Math.min(Math.max(VIEWPORT_PAD, y), maxY),
  };
}

function loadSavedPillPosition(pillW, pillH) {
  try {
    const raw = localStorage.getItem(PILL_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (typeof parsed?.x === 'number' && typeof parsed?.y === 'number') {
        return clampPosition(parsed.x, parsed.y, pillW, pillH);
      }
    }
  } catch {
    // Ignore invalid stored coordinates
  }
  return clampPosition(window.innerWidth - pillW - 24, window.innerHeight - pillH - 24, pillW, pillH);
}

function showReaderToast(message, tone = 'info') {
  const palette =
    tone === 'success'
      ? 'border-emerald-500 text-emerald-400'
      : tone === 'error'
        ? 'border-red-500 text-red-400'
        : 'border-accent text-accent';

  const toast = document.createElement('div');
  toast.className = `fixed bottom-6 left-6 z-[120] px-5 py-3 bg-secondary border-2 ${palette} font-mono text-xs uppercase tracking-wider shadow-2xl`;
  toast.textContent = message;
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), 3500);
}

async function upsertFocusShield(userId, payload) {
  if (!userId || !payload.goal) return;
  try {
    await supabase
      .from('user_focus_status')
      .upsert(
        {
          user_id: userId,
          session_id: payload.sessionId || null,
          goal: payload.goal,
          is_active: true,
          is_paused: Boolean(payload.isPaused),
          planned_end_at: new Date(getServerNowMs() + Math.max(0, payload.remainingSec) * 1000).toISOString(),
          remaining_seconds: payload.isPaused ? Math.max(0, Math.round(payload.remainingSec)) : null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' }
      );
  } catch (err) {
    console.warn('Focus Shield status sync skipped:', err?.message || err);
  }
}

async function clearFocusShield(userId) {
  if (!userId) return;
  try {
    await supabase.from('user_focus_status').delete().eq('user_id', userId);
  } catch (err) {
    console.warn('Focus Shield status clear skipped:', err?.message || err);
  }
}

export function closePdfFocusReader() {
  if (typeof activeReaderCleanup === 'function') {
    activeReaderCleanup();
    activeReaderCleanup = null;
  }
}

/**
 * Open full-screen Focus PDF Reader with a draggable floating timer pill and
 * auto-collapsing (30s inactivity) pop-out settings window.
 */
export function openPdfFocusReader(material, callbacks = {}) {
  const safeUrl = normalizeSupabaseStorageUrl(material?.fileUrl || material?.file_url || '');
  if (!isSafeSupabaseUrl(safeUrl)) {
    showReaderToast('Blocked unsafe PDF URL.', 'error');
    return;
  }

  closePdfFocusReader();

  const title = material?.title || 'Study Document';
  const subject = material?.subject || '';
  const defaultGoal = (subject ? `Study ${subject}: ${title}` : `Study: ${title}`).slice(0, 120);

  // Timer State
  let durationSeconds = 25 * 60;
  let remainingSeconds = durationSeconds;
  let isRunning = false;
  let isCompleting = false;
  let soundEnabled = true;
  let sessionId = null;
  let activeGoal = defaultGoal;
  let tickInterval = null;
  let isPopoutOpen = false;
  let idleTimeout = null;
  let idleCountdownInterval = null;
  let idleRemainingSec = Math.round(AUTO_COLLAPSE_MS / 1000);
  let isRevised = Boolean(callbacks.isRevised);

  // Root Overlay
  const overlay = document.createElement('div');
  overlay.id = 'vault-focus-reader';
  overlay.className = 'fixed inset-0 z-[95] flex flex-col bg-primary text-primary';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');

  // Top Bar
  const topBar = document.createElement('header');
  topBar.className = 'flex flex-wrap items-center justify-between gap-3 px-4 lg:px-6 py-3 border-b-2 border-primary bg-secondary shrink-0';

  const titleWrap = document.createElement('div');
  titleWrap.className = 'flex items-center gap-3 min-w-0 flex-1';

  const badge = document.createElement('span');
  badge.className = 'text-[9px] font-black font-mono uppercase tracking-[0.25em] px-2.5 py-1 border border-accent text-accent shrink-0';
  badge.textContent = subject ? `${subject.toUpperCase()} // READER` : 'FOCUS_READER';

  const titleHeading = document.createElement('h3');
  titleHeading.className = 'text-base lg:text-lg font-bold truncate text-primary';
  titleHeading.textContent = title;
  titleHeading.title = title;

  titleWrap.appendChild(badge);
  titleWrap.appendChild(titleHeading);

  const barActions = document.createElement('div');
  barActions.className = 'flex flex-wrap items-center gap-2 shrink-0';

  const reviseBtn = document.createElement('button');
  reviseBtn.type = 'button';
  reviseBtn.className = `px-3 py-1.5 border text-[10px] font-black font-mono uppercase tracking-widest transition-all cursor-pointer ${
    isRevised
      ? 'bg-emerald-500 text-slate-950 border-emerald-500'
      : 'border-primary text-primary hover:border-emerald-500'
  }`;
  reviseBtn.textContent = isRevised ? 'REVISED ✓' : 'MARK REVISED';
  if (typeof callbacks.onToggleRevised === 'function') {
    reviseBtn.addEventListener('click', async () => {
      const next = await callbacks.onToggleRevised();
      if (typeof next === 'boolean') {
        isRevised = next;
        reviseBtn.textContent = isRevised ? 'REVISED ✓' : 'MARK REVISED';
        reviseBtn.className = `px-3 py-1.5 border text-[10px] font-black font-mono uppercase tracking-widest transition-all cursor-pointer ${
          isRevised
            ? 'bg-emerald-500 text-slate-950 border-emerald-500'
            : 'border-primary text-primary hover:border-emerald-500'
        }`;
      }
    });
    barActions.appendChild(reviseBtn);
  }

  const openTabLink = document.createElement('a');
  openTabLink.href = safeUrl;
  openTabLink.target = '_blank';
  openTabLink.rel = 'noopener noreferrer';
  openTabLink.className = 'px-3 py-1.5 border border-primary text-secondary hover:border-accent hover:text-primary text-[10px] font-black font-mono uppercase tracking-widest transition-all';
  openTabLink.textContent = 'NEW TAB';

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'px-3 py-1.5 border-2 border-primary text-primary hover:border-accent hover:bg-accent hover:text-slate-950 text-[10px] font-black font-mono uppercase tracking-widest transition-all cursor-pointer';
  closeBtn.textContent = 'EXIT READER [ESC]';

  barActions.appendChild(openTabLink);
  barActions.appendChild(closeBtn);
  topBar.appendChild(titleWrap);
  topBar.appendChild(barActions);

  // Embedded PDF Frame
  const frameWrap = document.createElement('div');
  frameWrap.className = 'relative flex-1 w-full bg-black overflow-hidden';

  const iframe = document.createElement('iframe');
  iframe.src = safeUrl;
  iframe.title = title;
  iframe.className = 'w-full h-full border-0';
  frameWrap.appendChild(iframe);

  // Draggable Floating Pill Button
  const pill = document.createElement('button');
  pill.type = 'button';
  pill.id = 'vault-focus-pill';
  pill.title = 'Drag anywhere or click to open Focus Timer';
  pill.className =
    'fixed z-[105] flex items-center gap-2.5 px-4 py-2.5 bg-secondary border-2 border-accent text-primary shadow-2xl select-none touch-none cursor-grab active:cursor-grabbing hover:bg-accent hover:text-slate-950 transition-colors';
  pill.innerHTML = `
    <span class="w-2 h-2 rounded-full bg-accent shrink-0" data-role="pill-dot"></span>
    <span class="material-symbols-outlined text-base leading-none">timer</span>
    <span class="font-mono text-xs font-black tracking-wider" data-role="pill-time">${formatTimeMMSS(remainingSeconds)}</span>
    <span class="material-symbols-outlined text-sm opacity-60 leading-none">drag_indicator</span>
  `;

  // Floating Pop-out Timer Window
  const popout = document.createElement('div');
  popout.id = 'vault-focus-popout';
  popout.className =
    'hidden fixed z-[106] w-[min(360px,calc(100vw-24px))] bg-secondary border-2 border-accent text-primary shadow-2xl p-5 space-y-4';
  popout.innerHTML = `
    <div class="flex items-start justify-between gap-3 border-b border-primary pb-3">
      <div>
        <div class="text-[9px] font-black font-mono uppercase tracking-[0.3em] text-accent">FOCUS_SHIELD_POPOUT</div>
        <div class="text-[10px] font-mono text-secondary mt-0.5" data-role="popout-status">READY // SHIELD STANDBY</div>
      </div>
      <div class="flex items-center gap-1.5">
        <button type="button" data-action="toggle-fullscreen" title="Toggle Fullscreen"
                class="p-1.5 border border-primary text-secondary hover:border-accent hover:text-primary transition-colors cursor-pointer">
          <span class="material-symbols-outlined text-sm block">fullscreen</span>
        </button>
        <button type="button" data-action="collapse" title="Collapse to Pill"
                class="px-2 py-1 border border-primary text-[9px] font-black font-mono uppercase text-secondary hover:border-accent hover:text-primary transition-colors cursor-pointer">
          MINIMIZE
        </button>
      </div>
    </div>

    <div class="bg-primary border border-primary p-4 space-y-2">
      <div class="flex items-baseline justify-between">
        <span class="text-4xl font-black font-mono tracking-wider text-primary" data-role="popout-time">${formatTimeMMSS(remainingSeconds)}</span>
        <span class="text-[10px] font-mono text-accent" data-role="popout-pct">0%</span>
      </div>
      <div class="w-full h-1.5 bg-secondary overflow-hidden">
        <div class="h-full bg-accent transition-all duration-300" data-role="popout-bar" style="width: 0%"></div>
      </div>
    </div>

    <div class="space-y-1.5">
      <label class="block text-[9px] font-black font-mono uppercase tracking-widest text-secondary">SESSION_GOAL</label>
      <input type="text" maxlength="120" data-role="goal-input"
             class="w-full px-3 py-2 bg-primary border border-primary focus:border-accent outline-none text-xs text-primary font-mono" />
    </div>

    <div class="space-y-2">
      <div class="flex items-center justify-between">
        <span class="text-[9px] font-black font-mono uppercase tracking-widest text-secondary">DURATION_MIN</span>
        <button type="button" data-action="toggle-sound"
                class="text-[9px] font-mono uppercase px-2 py-0.5 border border-accent text-accent cursor-pointer">
          CHIME: ON
        </button>
      </div>
      <div class="grid grid-cols-4 gap-2" data-role="presets">
        <button type="button" data-mins="15" class="py-1.5 border border-primary text-[10px] font-mono font-bold hover:border-accent cursor-pointer">15M</button>
        <button type="button" data-mins="25" class="py-1.5 border-2 border-accent bg-accent text-slate-950 text-[10px] font-mono font-black cursor-pointer">25M</button>
        <button type="button" data-mins="30" class="py-1.5 border border-primary text-[10px] font-mono font-bold hover:border-accent cursor-pointer">30M</button>
        <button type="button" data-mins="45" class="py-1.5 border border-primary text-[10px] font-mono font-bold hover:border-accent cursor-pointer">45M</button>
      </div>
      <div class="flex gap-2">
        <input type="number" min="1" max="1440" placeholder="Custom mins..." data-role="custom-mins"
               class="flex-1 px-3 py-1.5 bg-primary border border-primary focus:border-accent outline-none text-xs text-primary font-mono" />
        <button type="button" data-action="apply-custom"
                class="px-3 py-1.5 border border-primary hover:border-accent text-[10px] font-black font-mono uppercase cursor-pointer">
          SET
        </button>
      </div>
    </div>

    <div class="flex gap-2 pt-1">
      <button type="button" data-action="start-pause"
              class="flex-1 py-2.5 bg-accent text-slate-950 border-2 border-accent hover:bg-primary hover:text-accent text-[10px] font-black font-mono uppercase tracking-widest transition-all cursor-pointer">
        START FOCUS
      </button>
      <button type="button" data-action="reset"
              class="px-4 py-2.5 border-2 border-primary text-primary hover:border-red-500 hover:text-red-400 text-[10px] font-black font-mono uppercase tracking-widest transition-all cursor-pointer">
        RESET
      </button>
    </div>

    <div class="flex items-center justify-between text-[9px] font-mono text-secondary pt-1 border-t border-primary">
      <span>SHIELD BLOCKS CHAT WHILE ACTIVE</span>
      <span data-role="idle-label">IDLE COLLAPSE: 30S</span>
    </div>
  `;

  overlay.appendChild(topBar);
  overlay.appendChild(frameWrap);
  overlay.appendChild(pill);
  overlay.appendChild(popout);
  document.body.appendChild(overlay);
  document.body.classList.add('overflow-hidden');

  // Query Pop-out & Pill Elements
  const pillDot = pill.querySelector('[data-role="pill-dot"]');
  const pillTimeEl = pill.querySelector('[data-role="pill-time"]');
  const popoutTimeEl = popout.querySelector('[data-role="popout-time"]');
  const popoutPctEl = popout.querySelector('[data-role="popout-pct"]');
  const popoutBarEl = popout.querySelector('[data-role="popout-bar"]');
  const popoutStatusEl = popout.querySelector('[data-role="popout-status"]');
  const goalInput = popout.querySelector('[data-role="goal-input"]');
  const customMinsInput = popout.querySelector('[data-role="custom-mins"]');
  const applyCustomBtn = popout.querySelector('[data-action="apply-custom"]');
  const startPauseBtn = popout.querySelector('[data-action="start-pause"]');
  const resetBtn = popout.querySelector('[data-action="reset"]');
  const soundBtn = popout.querySelector('[data-action="toggle-sound"]');
  const fullscreenBtn = popout.querySelector('[data-action="toggle-fullscreen"]');
  const collapseBtn = popout.querySelector('[data-action="collapse"]');
  const idleLabelEl = popout.querySelector('[data-role="idle-label"]');
  const presetBtns = Array.from(popout.querySelectorAll('[data-mins]'));

  goalInput.value = defaultGoal;

  const positionPill = (x, y) => {
    const rect = pill.getBoundingClientRect();
    const clamped = clampPosition(x, y, rect.width || 120, rect.height || 42);
    pill.style.left = `${clamped.x}px`;
    pill.style.top = `${clamped.y}px`;
    return clamped;
  };

  const positionPopoutNearPill = () => {
    const pRect = pill.getBoundingClientRect();
    const popW = Math.min(360, window.innerWidth - VIEWPORT_PAD * 2);
    const popH = popout.offsetHeight || 390;

    let x = pRect.right - popW;
    if (x < VIEWPORT_PAD) x = pRect.left;

    let y = pRect.top - popH - 10;
    if (y < VIEWPORT_PAD) y = pRect.bottom + 10;

    const clamped = clampPosition(x, y, popW, popH);
    popout.style.left = `${clamped.x}px`;
    popout.style.top = `${clamped.y}px`;
  };

  const initialPos = loadSavedPillPosition(pill.offsetWidth || 130, pill.offsetHeight || 44);
  positionPill(initialPos.x, initialPos.y);

  const syncTimerUI = () => {
    const formatted = formatTimeMMSS(remainingSeconds);
    pillTimeEl.textContent = formatted;
    popoutTimeEl.textContent = formatted;

    const elapsed = Math.max(0, durationSeconds - remainingSeconds);
    const pct = durationSeconds > 0 ? Math.min(100, Math.round((elapsed / durationSeconds) * 100)) : 0;
    popoutPctEl.textContent = `${pct}%`;
    popoutBarEl.style.width = `${pct}%`;

    if (isRunning) {
      pillDot.className = 'w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0';
      popoutStatusEl.textContent = 'ACTIVE // FOCUS SHIELD LOCKED';
      startPauseBtn.textContent = 'PAUSE FOCUS';
    } else if (sessionId) {
      pillDot.className = 'w-2 h-2 rounded-full bg-amber-400 shrink-0';
      popoutStatusEl.textContent = 'PAUSED // SHIELD STILL LOCKED';
      startPauseBtn.textContent = 'RESUME FOCUS';
    } else {
      pillDot.className = 'w-2 h-2 rounded-full bg-accent shrink-0';
      popoutStatusEl.textContent = 'READY // SHIELD STANDBY';
      startPauseBtn.textContent = 'START FOCUS';
    }

    const lockDuration = isRunning || Boolean(sessionId);
    presetBtns.forEach((b) => {
      b.disabled = lockDuration;
      b.classList.toggle('opacity-40', lockDuration);
    });
    customMinsInput.disabled = lockDuration;
    applyCustomBtn.disabled = lockDuration;
    applyCustomBtn.classList.toggle('opacity-40', lockDuration);
  };

  // 30-second Inactivity Auto-Collapse
  const stopIdleWatch = () => {
    if (idleTimeout) {
      clearTimeout(idleTimeout);
      idleTimeout = null;
    }
    if (idleCountdownInterval) {
      clearInterval(idleCountdownInterval);
      idleCountdownInterval = null;
    }
  };

  const collapsePopout = () => {
    isPopoutOpen = false;
    stopIdleWatch();
    popout.classList.add('hidden');
  };

  const resetIdleWatch = () => {
    if (!isPopoutOpen) return;
    stopIdleWatch();
    idleRemainingSec = Math.round(AUTO_COLLAPSE_MS / 1000);
    idleLabelEl.textContent = `IDLE COLLAPSE: ${idleRemainingSec}S`;
    idleTimeout = setTimeout(collapsePopout, AUTO_COLLAPSE_MS);
    idleCountdownInterval = setInterval(() => {
      idleRemainingSec = Math.max(0, idleRemainingSec - 1);
      idleLabelEl.textContent = `IDLE COLLAPSE: ${idleRemainingSec}S`;
    }, 1000);
  };

  const openPopout = () => {
    isPopoutOpen = true;
    popout.classList.remove('hidden');
    positionPopoutNearPill();
    resetIdleWatch();
  };

  const togglePopout = () => {
    if (isPopoutOpen) {
      collapsePopout();
    } else {
      openPopout();
    }
  };

  const setDurationMinutes = (mins) => {
    if (isRunning || sessionId) {
      showReaderToast('Reset timer before changing duration.', 'info');
      return;
    }
    durationSeconds = mins * 60;
    remainingSeconds = durationSeconds;
    presetBtns.forEach((b) => {
      const match = Number(b.dataset.mins) === mins;
      b.classList.toggle('border-2', match);
      b.classList.toggle('border-accent', match);
      b.classList.toggle('bg-accent', match);
      b.classList.toggle('text-slate-950', match);
      b.classList.toggle('font-black', match);
      b.classList.toggle('border', !match);
      b.classList.toggle('border-primary', !match);
    });
    syncTimerUI();
  };

  const startOrResumeTimer = async () => {
    if (isRunning || isCompleting) return;
    const { data: { session } } = await supabase.auth.getSession();
    const user = session?.user;
    if (!user) {
      showReaderToast('Sign in required to start Focus Shield.', 'error');
      return;
    }

    await syncServerClock();
    activeGoal = (goalInput.value || defaultGoal).trim().slice(0, 120) || 'Deep Focus';
    goalInput.value = activeGoal;

    if (!sessionId) {
      const startedAt = getServerNow();
      try {
        const payload = {
          user_id: user.id,
          start_time: startedAt.toISOString(),
          duration_minutes: 0,
          target_duration_minutes: durationSeconds / 60,
          completed: false,
          session_type: 'Focus',
          subject: subject || null,
          goal: activeGoal,
        };
        let { data, error } = await supabase.from('focus_sessions').insert(payload).select().single();
        if (error && /(subject|goal)/i.test(error.message || '')) {
          if (/goal/i.test(error.message || '')) delete payload.goal;
          if (/subject/i.test(error.message || '')) delete payload.subject;
          ({ data, error } = await supabase.from('focus_sessions').insert(payload).select().single());
        }
        if (error) throw error;
        sessionId = data.id;
      } catch (err) {
        console.error('Reader focus session insert failed:', err);
        showReaderToast('Timer started locally (Supabase sync failed).', 'error');
      }
    }

    if (soundEnabled) playReaderChime('start');
    isRunning = true;
    syncTimerUI();

    await upsertFocusShield(user.id, {
      sessionId,
      goal: activeGoal,
      isPaused: false,
      remainingSec: remainingSeconds,
    });

    tickInterval = setInterval(async () => {
      if (!isRunning || isCompleting) return;
      remainingSeconds -= 1;
      if (remainingSeconds <= 0) {
        remainingSeconds = 0;
        isCompleting = true;
        clearInterval(tickInterval);
        tickInterval = null;
        await completeTimer();
        isCompleting = false;
        return;
      }
      syncTimerUI();
    }, 1000);
  };

  const pauseTimer = async () => {
    if (!isRunning) return;
    clearInterval(tickInterval);
    tickInterval = null;
    isRunning = false;
    syncTimerUI();

    const { data: { session } } = await supabase.auth.getSession();
    if (session?.user) {
      await upsertFocusShield(session.user.id, {
        sessionId,
        goal: activeGoal,
        isPaused: true,
        remainingSec: remainingSeconds,
      });
    }
    showReaderToast('Timer paused. Focus Shield stays locked.', 'info');
  };

  const resetTimer = async (silent = false) => {
    if (isCompleting) return;
    clearInterval(tickInterval);
    tickInterval = null;
    isRunning = false;

    const { data: { session } } = await supabase.auth.getSession();
    if (session?.user) {
      await clearFocusShield(session.user.id);
    }
    if (sessionId) {
      try {
        await supabase.from('focus_sessions').delete().eq('id', sessionId);
      } catch (err) {
        console.warn('Session cleanup failed:', err);
      }
    }

    sessionId = null;
    remainingSeconds = durationSeconds;
    syncTimerUI();
    if (!silent) showReaderToast('Focus session reset. Shield lifted.', 'info');
  };

  const completeTimer = async () => {
    const { data: { session } } = await supabase.auth.getSession();
    const user = session?.user;
    if (user && sessionId) {
      try {
        await supabase.rpc('complete_focus_session', { session_id: sessionId });
      } catch (err) {
        console.error('complete_focus_session failed:', err);
      }
      await clearFocusShield(user.id);
      const mins = Math.round(durationSeconds / 60);
      const xpEarned = Math.min(Math.max(mins, 1), 120);
      await updateRewards(user.id, xpEarned, 'focus').catch(() => null);
      document.dispatchEvent(new CustomEvent('neurosync:focus-complete', { detail: { userId: user.id } }));
    }

    if (soundEnabled) playReaderChime('complete');
    isRunning = false;
    sessionId = null;
    remainingSeconds = durationSeconds;
    syncTimerUI();
    showReaderToast('Focus session completed! XP awarded.', 'success');
  };

  // Drag Handling on Floating Pill (with iframe pointer-event isolation)
  let dragState = null;
  pill.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const rect = pill.getBoundingClientRect();
    dragState = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: rect.left,
      originY: rect.top,
      moved: false,
    };
    pill.setPointerCapture?.(e.pointerId);
    iframe.style.pointerEvents = 'none';
  });

  pill.addEventListener('pointermove', (e) => {
    if (!dragState || e.pointerId !== dragState.pointerId) return;
    const dx = e.clientX - dragState.startX;
    const dy = e.clientY - dragState.startY;
    if (!dragState.moved && Math.hypot(dx, dy) > 6) {
      dragState.moved = true;
    }
    if (dragState.moved) {
      const next = positionPill(dragState.originX + dx, dragState.originY + dy);
      if (isPopoutOpen) positionPopoutNearPill();
      try {
        localStorage.setItem(PILL_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
    }
  });

  const endDrag = (e) => {
    if (!dragState || e.pointerId !== dragState.pointerId) return;
    const wasDragged = dragState.moved;
    dragState = null;
    iframe.style.pointerEvents = '';
    pill.releasePointerCapture?.(e.pointerId);
    if (!wasDragged) {
      togglePopout();
    }
  };
  pill.addEventListener('pointerup', endDrag);
  pill.addEventListener('pointercancel', endDrag);

  // Pop-out Controls & Activity Listeners (resetting 30s auto-collapse)
  ['pointerdown', 'pointermove', 'keydown', 'input', 'change', 'click', 'focusin', 'wheel'].forEach((evt) => {
    popout.addEventListener(evt, resetIdleWatch);
  });

  presetBtns.forEach((btn) => {
    btn.addEventListener('click', () => setDurationMinutes(Number(btn.dataset.mins)));
  });

  applyCustomBtn.addEventListener('click', () => {
    const mins = parseInt(customMinsInput.value, 10);
    if (isNaN(mins) || mins < 1 || mins > 1440) {
      showReaderToast('Enter custom minutes between 1 and 1440.', 'error');
      return;
    }
    setDurationMinutes(mins);
  });

  soundBtn.addEventListener('click', () => {
    soundEnabled = !soundEnabled;
    soundBtn.textContent = `CHIME: ${soundEnabled ? 'ON' : 'OFF'}`;
  });

  fullscreenBtn.addEventListener('click', () => {
    if (!document.fullscreenElement) {
      overlay.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  });

  collapseBtn.addEventListener('click', collapsePopout);

  startPauseBtn.addEventListener('click', () => {
    if (isRunning) {
      pauseTimer();
    } else {
      startOrResumeTimer();
    }
  });

  resetBtn.addEventListener('click', () => resetTimer(false));

  const onResize = () => {
    const rect = pill.getBoundingClientRect();
    positionPill(rect.left, rect.top);
    if (isPopoutOpen) positionPopoutNearPill();
  };
  window.addEventListener('resize', onResize);

  const attemptClose = async () => {
    if (isRunning || sessionId) {
      const confirmed = window.confirm('A Focus Shield session is active. Exit reader and reset the focus timer?');
      if (!confirmed) return;
      await resetTimer(true);
    }
    closePdfFocusReader();
  };

  closeBtn.addEventListener('click', attemptClose);

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      if (isPopoutOpen) {
        collapsePopout();
      } else {
        attemptClose();
      }
    }
  };
  document.addEventListener('keydown', onKeyDown);

  activeReaderCleanup = () => {
    clearInterval(tickInterval);
    stopIdleWatch();
    window.removeEventListener('resize', onResize);
    document.removeEventListener('keydown', onKeyDown);
    if (document.fullscreenElement === overlay) {
      document.exitFullscreen?.().catch(() => {});
    }
    overlay.remove();
    document.body.classList.remove('overflow-hidden');
  };

  syncTimerUI();
}
