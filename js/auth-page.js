// Auth page UI interactions (loaded before module auth.js)
document.getElementById('back-to-home-btn')?.addEventListener('click', () => {
  window.location.href = '../index.html';
});

(function () {
  const btn = document.getElementById('theme-toggle');
  if (!btn) return;
  const icon = btn.querySelector('span');
  function applyTheme(t) {
    document.body.classList.toggle('dark', t === 'dark');
    document.body.classList.toggle('light', t === 'light');
    if (icon) icon.textContent = t === 'light' ? 'light_mode' : 'dark_mode';
    localStorage.setItem('theme', t);
  }
  applyTheme(localStorage.getItem('theme') || 'dark');
  btn.addEventListener('click', () =>
    applyTheme(document.body.classList.contains('light') ? 'dark' : 'light')
  );
})();

const isSignUp = { val: true };

const tabSignup = document.getElementById('tab-signup');
const tabSignin = document.getElementById('tab-signin');
const nameField = document.getElementById('name-field');
const forgotLink = document.getElementById('forgot-link');
const strengthCtr = document.getElementById('strength-container');
const formTitle = document.getElementById('form-title');
const formSub = document.getElementById('form-subtitle');
const btnText = document.getElementById('btn-text');
const togglePara = document.getElementById('auth-toggle');
const headerSec = document.getElementById('header-section');
const authForm = document.getElementById('auth-form');

function switchTo(signup) {
  isSignUp.val = signup;

  if (tabSignup) {
    tabSignup.style.background = signup ? '#F97316' : '#1E1E20';
    tabSignup.style.color = signup ? '#000' : '#71717A';
  }
  if (tabSignin) {
    tabSignin.style.background = signup ? '#1E1E20' : '#F97316';
    tabSignin.style.color = signup ? '#71717A' : '#000';
  }

  [headerSec, authForm].forEach(el => el?.classList.add('exiting'));
  setTimeout(() => {
    if (formTitle) formTitle.textContent = signup ? 'Create Your Free Account' : 'Welcome Back';
    if (formSub) {
      formSub.textContent = signup
        ? 'Unlock your potential with NeuroSync. It\'s free forever.'
        : 'Sign in to continue your focus journey.';
    }
    if (btnText) btnText.textContent = signup ? 'Create Account' : 'Sign In';
    if (togglePara) {
      togglePara.innerHTML = signup
        ? 'Already have an account? <span class="auth-toggle-link" id="toggle-mode">Sign In</span>'
        : 'New to NeuroSync? <span class="auth-toggle-link" id="toggle-mode">Create Account</span>';
      document.getElementById('toggle-mode')?.addEventListener('click', () => switchTo(!isSignUp.val));
    }

    if (nameField) nameField.style.display = signup ? 'block' : 'none';
    if (strengthCtr) strengthCtr.style.display = signup ? 'block' : 'none';
    if (forgotLink) forgotLink.style.display = signup ? 'none' : 'inline';

    const pwInput = document.getElementById('password');
    pwInput?.setAttribute('autocomplete', signup ? 'new-password' : 'current-password');

    [headerSec, authForm].forEach(el => el?.classList.remove('exiting'));
    clearError();
  }, 250);
}

tabSignup?.addEventListener('click', () => switchTo(true));
tabSignin?.addEventListener('click', () => switchTo(false));
document.getElementById('toggle-mode')?.addEventListener('click', () => switchTo(!isSignUp.val));

const pwInput = document.getElementById('password');
const togglePw = document.getElementById('toggle-password');
const pwIcon = togglePw?.querySelector('span');

togglePw?.addEventListener('click', () => {
  if (!pwInput || !pwIcon) return;
  const show = pwInput.type === 'password';
  pwInput.type = show ? 'text' : 'password';
  pwIcon.textContent = show ? 'visibility_off' : 'visibility';
});

const segments = [
  document.getElementById('seg1'),
  document.getElementById('seg2'),
  document.getElementById('seg3'),
  document.getElementById('seg4'),
];
const strengthLabel = document.getElementById('strength-label');
const levels = [
  { label: '', color: '' },
  { label: 'Weak', color: 'active-1' },
  { label: 'Fair', color: 'active-2' },
  { label: 'Good', color: 'active-3' },
  { label: 'Strong', color: 'active-4' },
];
const labelColors = ['', '#EF4444', '#F97316', '#EAB308', '#22C55E'];

function getStrength(pw) {
  if (!pw) return 0;
  let s = 0;
  if (pw.length >= 8) s++;
  if (pw.length >= 12) s++;
  if (/[^a-zA-Z0-9]/.test(pw)) s++;
  if (/[A-Z]/.test(pw) && /[0-9]/.test(pw)) s++;
  return Math.min(s, 4);
}

pwInput?.addEventListener('input', () => {
  if (!isSignUp.val) return;
  const lvl = getStrength(pwInput.value);
  segments.forEach((seg, i) => {
    if (!seg) return;
    seg.className = 'strength-segment';
    if (i < lvl) seg.classList.add(levels[lvl].color);
  });
  if (strengthLabel) {
    strengthLabel.textContent = pwInput.value ? levels[lvl].label : '';
    strengthLabel.style.color = labelColors[lvl];
  }
});

function showError(msg) {
  const el = document.getElementById('error-message');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('visible');
  el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function clearError() {
  const el = document.getElementById('error-message');
  if (!el) return;
  el.textContent = '';
  el.classList.remove('visible');
}

function setLoading(on) {
  const btn = document.getElementById('submit-button');
  const spinner = document.getElementById('btn-spinner');
  if (btn) {
    btn.classList.toggle('loading', on);
    btn.disabled = on;
  }
  if (btnText) btnText.style.display = on ? 'none' : 'block';
  if (spinner) spinner.style.display = on ? 'block' : 'none';
}

window.authPage = { showError, clearError, setLoading, isSignUp };

document.getElementById('google-signin')?.addEventListener('click', () => {
  if (window.__neurosyncGoogleReady) return;
  if (window.location.protocol === 'file:') {
    showError('Open NeuroSync over HTTP/HTTPS (e.g., Live Server or deployed URL), not file://.');
    return;
  }
  const btn = document.getElementById('google-signin');
  const span = btn?.querySelector('span');
  if (span) span.textContent = 'Loading...';
  setTimeout(() => {
    if (window.__neurosyncGoogleReady && btn) {
      if (span) span.textContent = 'Google';
      btn.click();
    } else {
      if (span) span.textContent = 'Google';
      showError('Authentication module failed to load. Please refresh or redeploy.');
    }
  }, 3000);
});
