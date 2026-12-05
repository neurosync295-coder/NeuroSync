/**
 * Fullscreen API utility for NeuroSync Focus Timer Card
 * Included on: html/dashboard.html (handles #fullscreen-toggle on #focus-timer).
 * Coordinates with js/focus.js (#89) — if Zen Mode has fullscreened documentElement,
 * #fullscreen-toggle safely exits that fullscreen cleanly instead of throwing.
 */

export function toggleTimerFullscreen() {
  const element = document.getElementById('focus-timer');
  if (!element) return;

  if (!document.fullscreenElement) {
    element.requestFullscreen().catch((err) => {
      console.error(`Error attempting to enable full-screen mode: ${err.message} (${err.name})`);
    });
  } else if (document.exitFullscreen) {
    document.exitFullscreen().catch((err) => {
      console.error(`Error attempting to exit full-screen mode: ${err.message}`);
    });
  }
}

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

document.addEventListener('DOMContentLoaded', () => {
  const button = document.getElementById('fullscreen-toggle');
  if (button && !button.hasAttribute('data-fs-bound')) {
    button.addEventListener('click', toggleTimerFullscreen);
    button.setAttribute('data-fs-bound', 'true');
  }
});
