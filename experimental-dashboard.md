# Experimental Dashboard Lab

## Goal
Create an unauthenticated, ephemeral-session copy of the NeuroSync dashboard (`html/dashboard-lab.html` + `js/dashboard-lab.js`) whose state lives strictly in memory (resets on tab refresh) so we can prototype and discuss mathematical modeling features without touching production auth or Supabase data.

## Tasks
- [x] Task 1: Create `html/dashboard-lab.html` mirroring `html/dashboard.html` without `auth-guard.js` and with an unobtrusive Lab Sandbox bar (`Simulate Session` and `Reset Session` controls) → Verify: HTML matches original layout and passes CSP (`script-src 'self'`, no inline scripts/handlers).
- [x] Task 2: Create `js/dashboard-lab.js` with pure in-memory `labState`, reusing `getLevelProgress`/`ALL_BADGES` from `/js/rewards.js` and `escapeHtml` from `/js/utils.js`, powering the Focus Timer, Flip Clock, Zen/Fullscreen modes, 4 stat tabs, in-page Quick Mood logging, and badge progression with zero Supabase/`localStorage`/`sessionStorage` persistence → Verify: Completing a timer or logging a mood updates stats/XP/badges live and resets to 0 on refresh.
- [x] Task 3: Run `npm run build` and check for syntax/CSS/CSP issues → Verify: `npm run build` exits 0 and `dist/html/dashboard-lab.html` + `dist/js/dashboard-lab.js` exist.

## Done When
- [x] Opening `/html/dashboard-lab.html` works immediately with no login, tracks focus sessions/moods/XP/badges within the current tab session, and resets completely on tab refresh.
