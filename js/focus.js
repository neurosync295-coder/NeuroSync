/**
 * NeuroSync Focus Timer & Zen Mode Controller
 * Included on: html/dashboard.html (via ES module import).
 * Coordinates cleanly with js/fullscreen.js (#89) — fullscreen.js handles
 * the card-level #fullscreen-toggle button on #focus-timer, while focus.js
 * manages session timing, zen mode (#focus-mode-toggle), and database sync.
 */

import { supabase } from './supabase.js';
import { updateRewards, awardBadgeDirect } from './rewards.js';

// Focus session variables
let currentSessionId = null;
let sessionDurationSeconds = 25 * 60;
let remainingSeconds = sessionDurationSeconds;
let isSessionRunning = false;
let isCompleting = false; // Guard against duplicate completion (#16, #37)
let sessionInterval = null;
let sessionStartTime = null;
let presentTimeInterval = null;

// Initialize focus functionality
export function initFocusTimer() {
  const startBtn = document.getElementById('start-btn');
  const pauseBtn = document.getElementById('pause-btn');
  const resetBtn = document.getElementById('reset-btn');
  const focusModeBtn = document.getElementById('focus-mode-toggle');
  const exitFocusBtn = document.getElementById('exit-focus-btn');

  if (!startBtn || !pauseBtn || !resetBtn) {
    console.warn('Timer buttons not found');
    return;
  }

  // Bind controls
  startBtn.addEventListener('click', startFocusSession);
  pauseBtn.addEventListener('click', pauseFocusSession);
  resetBtn.addEventListener('click', resetFocusSession);
  
  if (focusModeBtn) focusModeBtn.addEventListener('click', toggleFocusMode);
  if (exitFocusBtn) exitFocusBtn.addEventListener('click', toggleFocusMode);

  // Time preset buttons
  document.querySelectorAll('#time-15, #time-25, #time-30, #time-45').forEach(btn => {
    btn.addEventListener('click', () => {
      const mins = parseInt(btn.id.split('-')[1]);
      setSessionDuration(mins);

      // UI update for scroll buttons
      document.querySelectorAll('#time-15, #time-25, #time-30, #time-45').forEach(b => {
        b.classList.remove('active-scroll', 'active-preset');
      });
      btn.classList.add('active-scroll', 'active-preset');
    });
  });

  // Custom duration inputs
  const customDurationSubmit = document.getElementById('custom-duration-submit');
  const customDurationInput = document.getElementById('custom-duration-input');
  if (customDurationSubmit && customDurationInput) {
    customDurationSubmit.addEventListener('click', () => {
      const mins = parseInt(customDurationInput.value, 10);
      if (!isNaN(mins) && mins > 0 && mins <= 1440) {
        setSessionDuration(mins);
        // Remove active highlights from presets
        document.querySelectorAll('#time-15, #time-25, #time-30, #time-45').forEach(btn => {
          btn.classList.remove('active-scroll', 'active-preset');
        });
      } else {
        alert('Please enter a valid duration between 1 and 1440 minutes.');
      }
    });

    customDurationInput.addEventListener('keypress', (e) => {
      if (e.key === 'Enter') {
        customDurationSubmit.click();
      }
    });
  }

  updateTimerDisplay();
  updateProgress();

  // Start present time clock immediately
  startPresentTimeClock();

  // Sync present-time clock visibility with fullscreen state
  document.addEventListener('fullscreenchange', () => {
    try {
      // Present time display stays visible and running in both states.
    } catch (e) {
      console.error('Error in fullscreenchange listener:', e);
    }
  });
}

export function setSessionDuration(minutes) {
  if (isSessionRunning) {
    showNotification('Pause the session before changing duration.', 'info');
    return;
  }
  sessionDurationSeconds = minutes * 60;
  remainingSeconds = sessionDurationSeconds;
  updateTimerDisplay();
  updateProgress();
}

function toggleFocusMode() {
  const isZen = document.body.classList.toggle('focus-mode');
  const exitBtn = document.getElementById('exit-focus-btn');
  const enterBtn = document.getElementById('focus-mode-toggle');
  
  if (isZen) {
    if (enterBtn) enterBtn.classList.add('hidden');
    if (exitBtn) exitBtn.classList.remove('hidden');
    if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen().catch(e => console.log(e));
    }
  } else {
    if (enterBtn) enterBtn.classList.remove('hidden');
    if (exitBtn) exitBtn.classList.add('hidden');
    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(e => console.log(e));
    }
  }
}

/**
 * Sets the active timer state: toggles visibility of non-timer elements,
 * manages video playback, preset locking (#35), and start/pause button visibility.
 */
function setTimerActiveState(active) {
  const focusTimerSec = document.getElementById('focus-timer');
  const startBtn = document.getElementById('start-btn');
  const pauseBtn = document.getElementById('pause-btn');
  const bgVideo = document.getElementById('timer-bg-video');
  const presetBtns = document.querySelectorAll('#time-15, #time-25, #time-30, #time-45, #custom-duration-submit, #focus-subject-select');

  presetBtns.forEach(btn => {
    btn.disabled = active;
    btn.classList.toggle('opacity-50', active);
    btn.classList.toggle('cursor-not-allowed', active);
  });

  if (active) {
    if (focusTimerSec) focusTimerSec.classList.add('timer-active');
    if (startBtn) startBtn.style.display = 'none';
    if (pauseBtn) pauseBtn.style.display = 'flex';
    if (bgVideo) {
      bgVideo.classList.remove('opacity-0');
      bgVideo.classList.add('opacity-100');
      bgVideo.play().catch(e => console.log('Video play blocked', e));
    }
  } else {
    if (focusTimerSec) focusTimerSec.classList.remove('timer-active');
    if (startBtn) startBtn.style.display = 'flex';
    if (pauseBtn) pauseBtn.style.display = 'none';
    if (bgVideo) {
      bgVideo.classList.remove('opacity-100');
      bgVideo.classList.add('opacity-0');
      bgVideo.pause();
      if (!isSessionRunning) bgVideo.currentTime = 0;
    }
  }
}

// Synthesized Web Audio API chimes replacing SoundJay MP3s (#30)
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

// Start a focus session
async function startFocusSession() {
  const { data: { session } } = await supabase.auth.getSession();
  const user = session?.user;

  if (!user) {
    if (window.openAuthModal) {
      window.openAuthModal();
    } else {
      window.location.href = '/html/auth.html';
    }
    return;
  }

  if (isSessionRunning) return;

  playFocusChime('start');

  isSessionRunning = true;
  setTimerActiveState(true);

  const selectedSubject = document.getElementById('focus-subject-select')?.value?.trim() || null;

  // If starting a fresh session (not resuming)
  if (!currentSessionId) {
    sessionStartTime = new Date();
    try {
      const payload = {
        user_id: user.id,
        start_time: sessionStartTime.toISOString(),
        duration_minutes: 0,
        target_duration_minutes: sessionDurationSeconds / 60,
        completed: false,
        session_type: 'Focus',
        subject: selectedSubject, // Saved for subject specialization badges (R2)
      };

      let { data, error } = await supabase
        .from('focus_sessions')
        .insert(payload)
        .select()
        .single();

      // Graceful fallback if focus_sessions.subject column has not been migrated yet
      if (error && /subject/i.test(error.message || '')) {
        delete payload.subject;
        ({ data, error } = await supabase
          .from('focus_sessions')
          .insert(payload)
          .select()
          .single());
      }

      if (error) throw error;
      currentSessionId = data.id;
    } catch (error) {
      console.error('Error starting session:', error);
      showNotification('Failed to sync session.', 'error');
    }
  }

  sessionInterval = setInterval(updateSessionProgress, 1000);
  showNotification(currentSessionId ? 'Resuming focus...' : 'Focus session started!', 'success');
}

// Pause session
function pauseFocusSession() {
  if (!isSessionRunning) return;
  clearInterval(sessionInterval);
  isSessionRunning = false;
  setTimerActiveState(false);
  showNotification('Session paused.', 'info');
  window.sessionWasPaused = true;
}

// Reset session (#37)
async function resetFocusSession() {
  if (isCompleting) {
    showNotification('Session is completing — please wait.', 'info');
    return;
  }

  if (currentSessionId) {
    try {
      await supabase.from('focus_sessions').delete().eq('id', currentSessionId);
    } catch (error) {
      console.error('Error deleting session:', error);
    }
  }
  
  clearInterval(sessionInterval);
  sessionInterval = null;
  isSessionRunning = false;
  currentSessionId = null;
  sessionStartTime = null;
  remainingSeconds = sessionDurationSeconds;
  setTimerActiveState(false);
  updateTimerDisplay();
  updateProgress();
  showNotification('Session reset.', 'info');
}

// Complete session (Secure RPC version) (#15, #16, #99)
async function completeFocusSession() {
  if (!currentSessionId) return;

  try {
    const { data: { session: authSession } } = await supabase.auth.getSession();
    const user = authSession?.user;
    if (!user) return;

    // Call secure RPC to verify and complete
    const { data, error } = await supabase.rpc('complete_focus_session', {
      session_id: currentSessionId
    });

    if (error) throw error;

    if (data && !data.success) {
      showNotification(data.message, 'error');
      return;
    }

    clearInterval(sessionInterval);
    sessionInterval = null;
    isSessionRunning = false;
    currentSessionId = null;
    sessionStartTime = null;
    setTimerActiveState(false);

    showNotification('Session completed! Points earned.', 'success');

    // Compute numeric XP based on session duration (1 XP per minute, capped at 120) (#15, #99)
    const sessionMinutes = Math.round(sessionDurationSeconds / 60);
    const xpEarned = Math.min(Math.max(sessionMinutes, 1), 120);
    const result = await updateRewards(user.id, xpEarned, 'focus').catch(err => {
      console.error('Reward update failed:', err);
      return null;
    });

    // Award special focus badges
    try {
      if (document.body.classList.contains('focus-mode')) {
        awardBadgeDirect(user.id, 'secret_agent');
      }
      if (window.sessionWasPaused) {
        awardBadgeDirect(user.id, 'persistence');
        window.sessionWasPaused = false;
      }
      if (window.ambientSoundPlaying) {
        awardBadgeDirect(user.id, 'sound_sync');
        if (window.ambientSoundPlaying === 'rain-sound') {
          awardBadgeDirect(user.id, 'rain_lover');
        } else if (window.ambientSoundPlaying === 'nature-sound') {
          awardBadgeDirect(user.id, 'forest_dweller');
        } else if (window.ambientSoundPlaying === 'white-noise-sound') {
          awardBadgeDirect(user.id, 'noise_reducer');
        }
      }
    } catch (e) {
      console.error('Focus special badge award failed:', e);
    }

    // Trigger victory animations
    const pointsEarned = (result && result.success) ? result.pointsAdded : xpEarned;
    triggerVictory(pointsEarned);

    // Dispatch custom event to refresh stats on dashboard
    document.dispatchEvent(new CustomEvent('neurosync:focus-complete', {
      detail: { userId: user.id }
    }));

  } catch (error) {
    console.error('Error completing session:', error);
    showNotification('Error finalizing session.', 'error');
  }
}

function updateSessionProgress() {
  if (!isSessionRunning || isCompleting) return;
  
  remainingSeconds--;

  if (remainingSeconds <= 0) {
    isCompleting = true;
    clearInterval(sessionInterval);
    sessionInterval = null;
    const resetBtn = document.getElementById('reset-btn');
    if (resetBtn) resetBtn.disabled = true;

    completeFocusSession().finally(() => {
      isCompleting = false;
      if (resetBtn) resetBtn.disabled = false;
    });
    return;
  }
  updateTimerDisplay();
  updateProgress();
}

function updateTimerDisplay() {
  const m = Math.floor(remainingSeconds / 60);
  const s = remainingSeconds % 60;

  // Update any legacy text timer-display (graceful fallback)
  const display = document.getElementById('timer-display');
  if (display) display.textContent = `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;

  // Update Flip Clock digits
  updateFlipClock(m, s);
}

function updateProgress() {
  const bar = document.getElementById('progress-bar');
  const text = document.getElementById('progress-text');
  if (!bar || !text) return;
  
  const elapsed = sessionDurationSeconds - remainingSeconds;
  const p = Math.min((elapsed / sessionDurationSeconds) * 100, 100);
  
  bar.style.width = `${p}%`;
  text.textContent = `${Math.round(p)}%`;
}

function showNotification(msg, type) {
  const palette = type === 'success'
    ? 'border-green-500 text-green-400 bg-black'
    : type === 'error'
      ? 'border-red-500 text-red-400 bg-black'
      : 'border-blue-500 text-blue-400 bg-black';
  const n = document.createElement('div');
  n.className = `fixed top-4 right-4 p-4 border shadow-lg z-50 font-mono text-sm uppercase tracking-wider ${palette}`;
  n.textContent = msg;
  document.body.appendChild(n);
  setTimeout(() => n.remove(), 3000);
}

function triggerVictory(earnedPoints) {
  const victoryParticles = document.getElementById('victory-particles');
  const victoryBanner = document.getElementById('victory-banner');
  const victoryBannerContent = document.getElementById('victory-banner-content');
  const earnedXpDisplay = document.getElementById('earned-xp');

  playFocusChime('complete');

  // Particles burst
  if (victoryParticles) {
    victoryParticles.classList.remove('hidden');
    victoryParticles.innerHTML = '';
    for (let i = 0; i < 50; i++) {
      const particle = document.createElement('div');
      particle.classList.add('golden-particle');
      particle.style.left = '50%';
      particle.style.top = '50%';

      const angle = Math.random() * Math.PI * 2;
      const distance = Math.random() * 200 + 50;
      particle.style.setProperty('--dx', `${Math.cos(angle) * distance}px`);
      particle.style.setProperty('--dy', `${Math.sin(angle) * distance}px`);

      particle.style.animationDuration = `${Math.random() * 1 + 0.5}s`;
      victoryParticles.appendChild(particle);
    }

    // Cleanup particles
    setTimeout(() => {
      victoryParticles.innerHTML = '';
      victoryParticles.classList.add('hidden');
    }, 2000);
  }

  // Show Banner with click-to-dismiss + 10s auto-dismiss timeout (#36)
  if (victoryBanner && victoryBannerContent) {
    if (earnedXpDisplay) earnedXpDisplay.textContent = earnedPoints;
    victoryBanner.classList.remove('opacity-0', 'pointer-events-none');
    victoryBannerContent.classList.remove('scale-90');
    victoryBannerContent.classList.add('scale-100');

    let bannerHidden = false;
    const hideBanner = () => {
      if (bannerHidden) return;
      bannerHidden = true;
      clearTimeout(autoDismissTimer);
      victoryBanner.classList.add('opacity-0', 'pointer-events-none');
      victoryBannerContent.classList.remove('scale-100');
      victoryBannerContent.classList.add('scale-90');
      document.removeEventListener('click', hideBanner);
    };

    const autoDismissTimer = setTimeout(hideBanner, 10000);

    setTimeout(() => {
      if (!bannerHidden) {
        document.addEventListener('click', hideBanner);
      }
    }, 500);
  }
}


function updateFlipClock(minutes, seconds) {
  const mStr = minutes.toString().padStart(2, '0');
  const sStr = seconds.toString().padStart(2, '0');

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

function updatePresentTime() {
    const clockEl = document.getElementById('current-clock');
    if (!clockEl) return;

    const now = new Date();
    let hours = now.getHours();
    const minutes = now.getMinutes().toString().padStart(2, '0');
    const seconds = now.getSeconds().toString().padStart(2, '0');
    const ampm = hours >= 12 ? 'PM' : 'AM';
    
    hours = hours % 12;
    hours = hours ? hours : 12;
    const hoursStr = hours.toString().padStart(2, '0');

    clockEl.textContent = `${hoursStr}:${minutes}:${seconds} ${ampm}`;
}

function startPresentTimeClock() {
    if (presentTimeInterval) return;
    updatePresentTime();
    presentTimeInterval = setInterval(updatePresentTime, 1000);
}
