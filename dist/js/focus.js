import { supabase } from './supabase.js';
import { updateRewards } from './rewards.js';

// Focus session variables
let currentSessionId = null;
let sessionDurationSeconds = 25 * 60;
let remainingSeconds = sessionDurationSeconds;
let isSessionRunning = false;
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
  if (isSessionRunning) return;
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
    if (document.documentElement.requestFullscreen) {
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
 * manages video playback and start/pause button visibility.
 */
function setTimerActiveState(active) {
  const focusTimerSec = document.getElementById('focus-timer');
  const startBtn = document.getElementById('start-btn');
  const pauseBtn = document.getElementById('pause-btn');
  const bgVideo = document.getElementById('timer-bg-video');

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

  const spellCastSound = document.getElementById('spell-cast-sound');
  if (spellCastSound) {
    spellCastSound.volume = 0.3;
    spellCastSound.play().catch(e => console.log('Audio play blocked', e));
  }

  isSessionRunning = true;
  setTimerActiveState(true);

  // If starting a fresh session (not resuming)
  if (!currentSessionId) {
    sessionStartTime = new Date();
    try {
      const { data, error } = await supabase
        .from('focus_sessions')
        .insert({
          user_id: user.id,
          start_time: sessionStartTime.toISOString(),
          duration_minutes: 0,
          target_duration_minutes: sessionDurationSeconds / 60,
          completed: false,
          session_type: 'Focus'
        })
        .select()
        .single();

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

// Reset session
async function resetFocusSession() {
  if (currentSessionId) {
    try {
      await supabase.from('focus_sessions').delete().eq('id', currentSessionId);
    } catch (error) {
      console.error('Error deleting session:', error);
    }
  }
  
  clearInterval(sessionInterval);
  isSessionRunning = false;
  currentSessionId = null;
  sessionStartTime = null;
  remainingSeconds = sessionDurationSeconds;
  setTimerActiveState(false);
  updateTimerDisplay();
  updateProgress();
  showNotification('Session reset.', 'info');
}

// Complete session (Secure RPC version)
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
    isSessionRunning = false;
    currentSessionId = null;
    sessionStartTime = null;
    setTimerActiveState(false);

    showNotification(`Session completed! Points earned.`, 'success');

    // Update rewards and check for badges
    const result = await updateRewards(user.id, `focus_${sessionDurationSeconds / 60}`).catch(err => console.error('Reward update failed:', err));

    // Award special focus badges
    import('/js/rewards.js').then(({ awardBadgeDirect }) => {
      // 1. Focus / Zen Mode Check
      if (document.body.classList.contains('focus-mode')) {
        awardBadgeDirect(user.id, 'secret_agent');
      }
      
      // 2. Persistence Check
      if (window.sessionWasPaused) {
        awardBadgeDirect(user.id, 'persistence');
        window.sessionWasPaused = false;
      }
      
      // 3. Ambient Audio Check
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
    }).catch(e => console.error('Focus special badge award failed:', e));

    // Trigger victory animations
    const pointsEarned = (result && result.success) ? result.pointsAdded : (sessionDurationSeconds / 60) * 10;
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
  if (!isSessionRunning) return;
  
  remainingSeconds--;

  if (remainingSeconds <= 0) {
    completeFocusSession();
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
  const n = document.createElement('div');
  n.className = `fixed top-4 right-4 p-4 rounded-lg shadow-lg z-50 text-white ${type === 'success' ? 'bg-green-600' : type === 'error' ? 'bg-red-600' : 'bg-blue-600'
    }`;
  n.textContent = msg;
  document.body.appendChild(n);
  setTimeout(() => n.remove(), 3000);
}

function triggerVictory(earnedPoints) {
  const victoryParticles = document.getElementById('victory-particles');
  const victoryBanner = document.getElementById('victory-banner');
  const victoryBannerContent = document.getElementById('victory-banner-content');
  const earnedXpDisplay = document.getElementById('earned-xp');
  const questCompleteSound = document.getElementById('quest-complete-sound');

  if (questCompleteSound) {
    questCompleteSound.volume = 0.3;
    questCompleteSound.play().catch(e => console.log('Audio play blocked', e));
  }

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

  // Show Banner
  if (victoryBanner && victoryBannerContent) {
    if (earnedXpDisplay) earnedXpDisplay.textContent = earnedPoints;
    victoryBanner.classList.remove('opacity-0', 'pointer-events-none');
    victoryBannerContent.classList.remove('scale-90');
    victoryBannerContent.classList.add('scale-100');

    // Hide banner on click anywhere
    const hideBanner = () => {
      victoryBanner.classList.add('opacity-0', 'pointer-events-none');
      victoryBannerContent.classList.remove('scale-100');
      victoryBannerContent.classList.add('scale-90');
      document.removeEventListener('click', hideBanner);
    };

    setTimeout(() => {
      document.addEventListener('click', hideBanner);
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
