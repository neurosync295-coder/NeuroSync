/**
 * Fullscreen API utility for NeuroSync Focus Timers
 */

export function toggleTimerFullscreen() {
  const element = document.getElementById('focus-timer');
  if (!element) return;

  if (!document.fullscreenElement) {
    element.requestFullscreen().catch((err) => {
      console.error(`Error attempting to enable full-screen mode: ${err.message} (${err.name})`);
    });
  } else {
    document.exitFullscreen();
  }
}

// Function to update icon state
function updateFullscreenIcon() {
  const button = document.getElementById('fullscreen-toggle');
  if (!button) return;
  const icon = button.querySelector('.material-symbols-outlined');
  if (!icon) return;

  if (document.fullscreenElement) {
    icon.textContent = 'close_fullscreen';
    button.title = 'Exit Fullscreen';
  } else {
    icon.textContent = 'open_in_full';
    button.title = 'Enter Fullscreen';
  }
}

document.addEventListener('fullscreenchange', updateFullscreenIcon);

// Auto-init
document.addEventListener('DOMContentLoaded', () => {
  const button = document.getElementById('fullscreen-toggle');
  if (button) {
    button.addEventListener('click', toggleTimerFullscreen);
  }
});
