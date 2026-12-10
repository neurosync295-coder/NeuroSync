# NeuroSync — RBVP Mathematical Modelling Plan & Session Log

**Target Exhibition:** Rashtriya Bal Vaigyanik Pradarshani (RBVP), NCERT (2026–27 Cycle)  
**Main Theme:** *Science, Technology, and Innovation for a Sustainable and Viksit Bharat*  
**Target Sub-Theme:** *Mathematical Modelling and Computational Thinking*  
**Active Production Dashboard:** [`html/dashboard.html`](html/dashboard.html)  
**Active Sandbox Page:** [`html/dashboard-lab.html`](html/dashboard-lab.html)  
**Last Updated:** 2026-12-10 (Phase 6 Exemplar Supabase Users Complete)

---

## 1. Exhibition Context & Project Assessment

### RBVP Structure & Requirements
- **Selection Tiers:** School Level → District / Zonal Level → State Level (RSBVP, includes One-Day Seminar) → National Level (RBVP).
- **Eligibility & Rules:** Original student-built models or software innovations from recognized schools (SCERTs, KVS, NVS, CBSE, AECS, CTSA, RIEs). Commercial/ready-made models are disqualified.
- **Judging Focus for *Mathematical Modelling and Computational Thinking*:**
  - Translating a real-world problem into an explicit mathematical formulation (equations, calculus, probability, optimization, or statistics).
  - Computational implementation (algorithms, interactive simulations, live visualizations) that tests variables and predicts outcomes.
  - Clear project write-up (Title, Sub-theme, Mathematical Principle, Working, Real-life Applications) and live explanation.

### Baseline Audit of Existing NeuroSync Codebase
Reviewed [`README.md`](README.md), [`html/dashboard.html`](html/dashboard.html), [`js/dashboard-page.js`](js/dashboard-page.js), [`js/focus.js`](js/focus.js), [`js/mood.js`](js/mood.js), [`js/rewards.js`](js/rewards.js), [`js/auth-guard.js`](js/auth-guard.js), [`supabase/functions/chat/index.ts`](supabase/functions/chat/index.ts), and [`_headers`](_headers):
- **Computational Thinking (Already Strong):** Modular ES6+ architecture, state-driven focus timer (`js/focus.js`), sliding-window rate limiting, streak computation (`computeStreak()` in `js/mood.js`), Gemini-backed assistant (`supabase/functions/chat/index.ts`) dispatching interactive coping widgets (`[WIDGET:BREATHING]`, `[WIDGET:ANXIETY_COPING]`, `[WIDGET:STRESS_COPING]`, `[WIDGET:ANGER_COPING]`), and strict Content Security Policy (`script-src 'self'`).
- **Mathematical Modelling Gap Identified:** Existing dashboard calculations rely on descriptive arithmetic and fixed thresholds:
  - Total/daily minutes and percentage of a fixed 60-minute daily target (`js/dashboard-page.js`).
  - Mood frequency mode (`moodCounts`) for dominant mood (`js/dashboard-page.js`).
  - Fixed 7-tier XP thresholds `[0, 50, 150, 350, 600, 1000, 1500]` (`getThresholdForLevel()` in `js/rewards.js`).
- **Conclusion:** As-is, NeuroSync fits *Artificial Intelligence (AI) for Better Life* or *Health, Hygiene, and Sanitation* better than *Mathematical Modelling and Computational Thinking*. Adding explicit, interactive mathematical models directly on top of `focusSessions`, `moods`, and `materials` bridges that gap.

---

## 2. Executed Plans (Completed)

### Phase 1: Ephemeral Experimental Dashboard Sandbox
- **Plan File Created:** [`experimental-dashboard.md`](experimental-dashboard.md)
- **Goal:** Mirror the original dashboard without authentication or database persistence so mathematical models can be prototyped and tested safely in any browser tab.

#### Changes Shipped
1. **[`html/dashboard-lab.html`](html/dashboard-lab.html)**
   - Exact layout copy of `html/dashboard.html` using the Obsidian Stream design system (`bg-primary`, `bg-secondary`, `#F97316` Signal Orange accents, zero purple/violet tones).
   - Removed `auth-guard.js` so no login is required.
   - Fixed missing grid wrapper (`grid grid-cols-1 lg:grid-cols-3 gap-8`) around `#focus-timer` and Quick Actions, and closed `<head>` cleanly.
   - Added Sandbox Control Banner with **Simulate Complete Session** (`#lab-simulate-complete`) and **Reset Tab State** (`#lab-reset-session`).
   - Added reserved mount point `#lab-experiment-slot` for upcoming mathematical modelling panels.
   - Replaced page-navigating mood/resource links with in-page sandbox actions and added `#lab-mood-modal` (all moods selectable without leaving the tab).
   - Strict CSP compliant (`script-src 'self'`, zero inline scripts or inline event handlers).

2. **[`js/dashboard-lab.js`](js/dashboard-lab.js)**
   - Pure in-memory `labState` (`points`, `focusSessions`, `moods`, `earnedBadges`, `materials`, `activeTab`, `materialCursor`). Zero Supabase DB/Auth calls, zero `localStorage`, zero `sessionStorage`—refreshing the browser tab resets all progress to zero.
   - Reuses `getLevelProgress` and `ALL_BADGES` from `js/rewards.js` and `escapeHtml` from `js/utils.js`.
   - Implements full Flip Clock timer (15/25/30/45 presets, custom minutes 1–1440, subject selector, Start/Pause/Reset, Web Audio chimes, ambient background video, Victory Banner, live UTC/local clocks).
   - Implements instant **Simulate Complete Session**, in-memory badge evaluation (`evaluateLabBadges()`), and sample study material insertion (`Add Sample Study Topic`).

#### Verification Run
- `node --check js/dashboard-lab.js` → exited `0`.
- `npm.cmd run build` → rebuilt `css/tailwind.css` (1475ms) and copied assets to `dist/`, producing `dist/html/dashboard-lab.html` and `dist/js/dashboard-lab.js`.

---

## 3. Candidate Mathematical Models (Under Discussion)

All six candidate models operate directly on NeuroSync's data (`focusSessions`, `moods`, `materials`, `points`):

| # | Model Name | Mathematical Domain | Core Equations | Lab UI Concept |
|---|---|---|---|---|
| **1** | **Attention Decay & Optimal Duration** | Calculus & Optimization | $E(t) = (1 - e^{-k_1 t})e^{-k_2 t}$, peak $T^* = \frac{1}{k_1}\ln\left(1 + \frac{k_1}{k_2}\right)$ | Live efficiency curve + "Set Optimal ($T^*$ min)" timer button |
| **2** | **Ebbinghaus Forgetting Curve Scheduler** | Exponential & Logarithmic Decay | $R(t) = e^{-t/S}$, $S_{n+1} = S_n(1 + \beta Q)$, $t_{\text{rev}} = -S\ln(0.80)$ | Per-topic retention bars + decay graph + Time-Warp slider (+6h/+1d/+3d) |
| **3** | **Mood–Productivity Regression & Circumplex** | Statistics & Linear Algebra | Valence–Arousal $(V, A) \in [-1, 1]^2$, Pearson $r$, $\hat{y} = mx + b$ | Scatter plot + best-fit regression line + 30-day sample data seeder |
| **4** | **Cognitive Burnout Risk Index** | Logistic / Multivariable Modelling | $z = w_1 D + w_2 S_{\text{neg}} + w_3 L - b$, $P(\text{Burnout}) = \frac{1}{1 + e^{-z}}$ | Live S-curve plot + burnout probability gauge |
| **5** | **Mood State Transition Predictor** | Markov Chains & Matrices | $P_{ij} = P(\text{Mood}_{t+1}=j \mid \text{Mood}_t=i)$, $\vec{\pi}_{t+1} = \vec{\pi}_t P$ | Live transition probability heatmap + next-state forecast |
| **6** | **Study Balance Entropy Index** | Information Theory | $H_{\text{norm}} = -\frac{\sum p_i \ln(p_i)}{\ln(N)} \in [0, 1]$ | Subject distribution balance meter |

### Recommended RBVP Storyline Combo
**Models #1 + #2 + #3** form an end-to-end mathematical loop:
1. **Before Focus:** Mood Circumplex & Linear Regression (#3) + Attention Curve Optimization (#1) compute optimal session length $T^*$.
2. **After Focus:** Ebbinghaus Retention & Stability Update (#2) computes when to revise each topic ($t_{\text{rev}}$).

---

## 4. Idea Shaping & Active Design Discussions

### User Proposal #1: Multi-Slide Analytics & Modelling Carousel
**Raw User Idea:** Add a multi-slide chart section inside `dashboard-lab.html` featuring bar graphs, pie charts, statistics graphs, and line graphs covering:
1. **Month × Dates vs. Number of Focus Sessions** (bar / line graph).
2. **Short vs. Long Focus Sessions Ratio** (next slide, pie chart).
3. **Study Library Contributions** (graph of uploaded/added study materials).
4. **Website Access Frequency** (graph of how many times the user accesses NeuroSync).

**RBVP Mathematical Reshaping (Moving from Pure Analytics → Mathematical Modelling):**
Raw counts alone are *descriptive statistics*, which risk weak scoring under *Mathematical Modelling and Computational Thinking*. Each chart slide can be paired with an explicit mathematical formulation:
- **Slide 1 — Month × Dates Focus Sessions (Bar + Overlaid Line Graph):**
  - *Visual:* Daily session count bars across calendar dates (`1..30/31`).
  - *Math Layer:* Overlaid **7-Day Moving Average / Exponential Moving Average (EMA)** + **Linear Regression Trend ($\hat{y} = mt + b$)** + consistency standard deviation ($\sigma$) to forecast focus momentum.
- **Slide 2 — Short vs. Long Focus Ratio (Pie / Donut Chart):**
  - *Visual:* Proportions of session duration buckets (e.g., Short vs. Optimal vs. Extended).
  - *Math Layer:* Empirical probabilities $P(C_i) = n_i / N$ paired with an **Attention-Efficiency Score** comparing actual session lengths against an optimal focus curve $T^*$.
- **Slide 3 — Study Library Contributions (Bar / Area Graph):**
  - *Visual:* Contributions broken down by subject or date.
  - *Math Layer:* **Normalized Shannon Entropy ($H_{\text{norm}} = -\frac{\sum p_i \ln p_i}{\ln N}$)** measuring subject balance (0 = single-subject skew, 1 = balanced) and optional retention coverage.
- **Slide 4 — Website Access Frequency (Line / Bar Graph):**
  - *Visual:* Daily user access count over a 14–30 day window.
  - *Math Layer:* **Poisson Arrival Rate ($\lambda = \text{mean visits/day}$)** computing daily habit probability $P(k \ge 1) = 1 - e^{-\lambda}$ and correlation ($r$) between access frequency and focus output.

**Locked Decisions (2026-12-08):**
1. **Chart Engine:** Custom zero-dependency SVG charts in pure JS (`js/lab-charts.js`), 100% CSP-safe (`script-src 'self'`) in Obsidian Stream HUD styling (zero purple/indigo).
2. **Short vs. Optimal vs. Extended Cutoffs (Slide 2):** 3-way split — **Short** ($< 20$ min), **Optimal** ($20\text{–}45$ min), **Extended** ($> 45$ min), paired with the warm-up/fatigue attention efficiency curve $E(t) = (1 - e^{-k_1 t})e^{-k_2 t}$.
3. **Demo Data:** 1-click **"Load 30-Day Demo Data"** generator (`generateDemoDataset()`) seeding realistic focus sessions, matching XP/levels/badges, moods, study materials, and website access logs, plus a **"+ Log Site Visit"** button for live Slide 4 testing (still resetting completely on tab refresh).
4. **Formula Transparency:** A **"How do we calculate??"** button opening an in-page modal detailing how NeuroSync gathers raw counts and computes **XP & Levels** plus all four slide models.

---

## 5. Executed & Upcoming Implementation Phases

### Phase 2: Mathematical Modelling & Multi-Slide Chart Engine in Lab (Completed)
- [x] **Pure Math Engine ([`js/math-models.js`](js/math-models.js)):** Implemented 30-day calendar time series, 7-day SMA, linear regression ($\hat{y} = mx + b$, Pearson $r$, $\sigma$), 3-way duration classification (`<20m`, `20–45m`, `>45m`) + attention-efficiency curve ($E(t) = (1 - e^{-0.06t})e^{-0.015t}$ peaking at $T^* \approx 26.82$ min), Normalized Shannon Entropy ($H_{\text{norm}}$), Poisson access rate ($\lambda$, $P(k \ge 1) = 1 - e^{-\lambda}$), and `generateDemoDataset()` producing 48 sessions, 24 moods, 11 materials, 64 access logs, and 1,568 matching XP.
- [x] **Custom SVG Chart Renderer ([`js/lab-charts.js`](js/lab-charts.js)):** Implemented zero-dependency Obsidian Stream SVG renderers for all 4 slides (Bar+SMA+Trend, 3-Way Donut, Subject Contributions Bar, Access Area+Poisson $\lambda$ Line) with zero purple tones and full `escapeHtml()` sanitization.
- [x] **Carousel & Formula Modal ([`html/dashboard-lab.html`](html/dashboard-lab.html), [`js/dashboard-lab.js`](js/dashboard-lab.js)):** Wired 4-slide carousel into `#lab-experiment-slot`, added **Load 30-Day Demo Data** and **+ Log Site Visit** buttons, and built **"How do we calculate??"** popup modal (`#lab-calc-modal`) documenting telemetry capture, XP/Level formulas, and all 4 slide equations with live session numbers (subsequently refactored into shared [`js/math-carousel.js`](js/math-carousel.js) in Phase 3).
- [x] **Verification:** `node --check` passed on `math-models.js`, `lab-charts.js`, and `dashboard-lab.js`; Node ESM math sanity test verified all outputs (`optimalMin: 26.82`, `demoSessions: 48`, `demoPoints: 1568`, `libEntropy: 0.961`, `accessCorr: 0.84`); `npm.cmd run build` rebuilt `css/tailwind.css` (2189ms) and generated `dist/js/math-models.js`, `dist/js/lab-charts.js`, `dist/js/dashboard-lab.js`, and `dist/html/dashboard-lab.html`.

### Phase 3: Production Integration & Website Wiring (Completed)
**Locked Production Decisions (2026-12-08):**
1. **Slide 4 Visit Tracking (Option A):** New Supabase table [`supabase/site_access_logs.sql`](supabase/site_access_logs.sql) with strict RLS (`auth.uid() = user_id`), logged via [`js/navbar-component.js`](js/navbar-component.js) (`logSiteAccess` with 30-minute `sessionStorage` cooldown; skipped on `dashboard-lab.html`).
2. **Slide 3 Library Scope (Option A):** Queries both user's own uploads (`uploader_id = userId`) and all approved Vault materials (`status = 'approved'`), defaulting to **My Uploads** with an interactive **My Uploads / Full Vault** toggle.
3. **Demo Preview on Main Dashboard:** Added a read-only **Preview 30-Day Demo** button (`#math-demo-preview-btn`) in [`html/dashboard.html`](html/dashboard.html) (in-memory only, zero DB writes).
4. **HTML Layout Fix:** Closed `</head>` and added the missing `<div class="grid grid-cols-1 lg:grid-cols-3 gap-8">` wrapper around `#focus-timer` and Quick Actions in [`html/dashboard.html`](html/dashboard.html).

#### Changes Shipped
- [x] **[`supabase/site_access_logs.sql`](supabase/site_access_logs.sql):** Idempotent SQL migration creating `public.site_access_logs`, `(user_id, accessed_at DESC)` index, and authenticated-only `SELECT`/`INSERT` RLS policies. *(Action required by user: run this SQL script once in Supabase SQL Editor.)*
- [x] **[`js/navbar-component.js`](js/navbar-component.js):** Added `logSiteAccess(supabase, user)` with 30-minute cooldown guard and `neurosync:access-logged` event dispatch.
- [x] **[`js/math-carousel.js`](js/math-carousel.js):** Extracted shared 4-slide carousel + Slide 3 scope toggle + Demo Preview toggle + **"How do we calculate??"** modal controller reused by both [`js/dashboard-page.js`](js/dashboard-page.js) and [`js/dashboard-lab.js`](js/dashboard-lab.js).
- [x] **[`html/dashboard.html`](html/dashboard.html) & [`js/dashboard-page.js`](js/dashboard-page.js):** Integrated `#math-carousel-section`, `#lab-calc-modal`, live Supabase fetches (`fetchUserStudyMaterials`, `fetchVaultStudyMaterials`, `fetchAccessLogs` with graceful fallback if migration not yet applied), and layout fixes.
- [x] **Verification:** `node --check` passed on all 6 JS files (`math-models.js`, `lab-charts.js`, `math-carousel.js`, `dashboard-lab.js`, `dashboard-page.js`, `navbar-component.js`); purple-ban check clean; `npm.cmd run build` rebuilt `css/tailwind.css` (1348ms) and updated `dist/`.

### Phase 4: Mathematical Proof, Validation & Interactive Simulators (Completed)
All five mathematical-modelling proof upgrades shipped across [`js/math-models.js`](js/math-models.js), [`js/lab-charts.js`](js/lab-charts.js), [`js/math-carousel.js`](js/math-carousel.js), [`html/dashboard.html`](html/dashboard.html), [`html/dashboard-lab.html`](html/dashboard-lab.html), [`js/dashboard-page.js`](js/dashboard-page.js), and [`js/dashboard-lab.js`](js/dashboard-lab.js):
- [x] **1. Model Validation & Error Metrics ($R^2$, RMSE, MAE):** Added `rSquared`, `rmse`, and `mae` to `computeLinearRegression()` and surfaced them on Slides 1, 4, and 6.
- [x] **2. Slide 5 — Interactive Attention Simulator + Closed-Loop Timer:** Added `computeAttentionSimulatorModel()` and `renderAttentionSimulatorSvg()` with live sliders for $k_1$, $k_2$, and mood stress multiplier, dynamically solving $T^*$ and wiring **"Apply Optimal (T*m) to Timer"** directly to `setSessionDuration()` on both production (`js/focus.js`) and sandbox (`js/dashboard-lab.js`).
- [x] **3. Slide 6 — 2D Mood Valence–Arousal Regression:** Mapped all 26 moods (`MOOD_CIRCUMPLEX_MAP`) to Readiness $[0, 100]$, paired moods with sessions (`computeMoodProductivityModel()`), and rendered a live scatter + regression plot (`renderMoodScatterSvg()`).
- [x] **4. Slide 7 — Ebbinghaus Forgetting-Curve Time-Warp:** Added `computeEbbinghausModel()` and `renderEbbinghausSvg()` with interactive `0–168h` Time-Warp slider and `+ Log Revision (Boost S)` / `Reset` controls solving $R(t) = 100e^{-t/S}$ and $t_{\text{rev}} = -S\ln(0.80)$.
- [x] **5. Slide 8 — Logistic Burnout Risk Sigmoid:** Added `computeBurnoutRiskModel()` and `renderBurnoutSigmoidSvg()` evaluating $P(\text{Burnout}) = \frac{1}{1 + e^{-z}}$ from daily load $D$, negative-mood ratio $S_{\text{neg}}$, and extended-session ratio $L$.
- [x] **Verification:** `node --check` passed on all 5 modified JS files; Node ESM verification run confirmed all outputs (`trendR2: 0.409`, `trendRMSE: 0.676`, `simPeak: 24.44`, `moodPairs: 48`, `moodR: 0.421`, `eb0Ret: 36.8%`, `eb1Ret: 58.2%`, `burnPct: 48.5%`, `emptyBurnPct: 9.1%`); purple-ban scan clean; `npm.cmd run build` rebuilt `css/tailwind.css` (1486ms) and `dist/`.

### Phase 5: Golden Focus Window & 1v1 Challenge Win Meter (Completed)
Added Slides 9 & 10 across [`js/math-models.js`](js/math-models.js), [`js/lab-charts.js`](js/lab-charts.js), [`js/math-carousel.js`](js/math-carousel.js), [`html/dashboard.html`](html/dashboard.html), [`html/dashboard-lab.html`](html/dashboard-lab.html), [`js/dashboard-page.js`](js/dashboard-page.js), and [`js/dashboard-lab.js`](js/dashboard-lab.js):
- [x] **Slide 9 — Circadian "Golden Focus Window" Optimizer:** Implemented `computeCircadianModel()` (Laplace-smoothed hourly completion probability $P(\text{Complete}\mid h) = (c_h + 1)/(n_h + 2)$ + trigonometric circular mean peak $\bar{\theta} = \operatorname{atan2}(\sum w_i\sin\theta_i, \sum w_i\cos\theta_i)$) and `renderCircadianSvg()`, highlighting Golden Hour vs. Weakest Risk Hour.
- [x] **Slide 10 + Live Banner — 1v1 Challenge Win Meter:** Implemented `computeChallengeWinModel()` (Normal CDF $\Phi(\mu_\Delta / \sigma_\Delta)$ using Abramowitz–Stegun `erf(x)`, matching `create_social_system.sql`'s `+10` challenge points per qualifying session) and `renderChallengeWinSvg()` with interactive sliders + `+1 Qualifying Session` simulator; wired live **WIN CHANCE** pill directly into `#active-challenge-banner-container` in `js/dashboard-page.js`.
- [x] **Verification:** `node --check` passed on all 5 JS files; Node ESM verification verified midnight circular-mean wrap (`midnightMean: 24`), demo Golden Hour (`18:00` at `92.3%` vs `23:00` at `26.7%`), and Challenge Win probabilities (`tieWinPct: 50`, `demoWinPct: 23.7` → `demoPlus1Pct: 30.5`, `endWinPct: 100`); purple-ban scan clean; `npm.cmd run build` rebuilt `css/tailwind.css` (2308ms) and `dist/`.

### Phase 6: Seeded Supabase Exemplar Users Across Entire Website (Completed)
**Exemplar Demo Login Credentials (Active on `/html/auth.html`):**

| User | Full Name | Username | Class & Age | Login Email | Password |
|---|---|---|---|---|---|
| **User 1** | Aditya Saha | `Aditya_4` | Class 10, Age 16 | `aditya4.demo@neurosync.app` | `NeuroSyncDemo!2026` |
| **User 2** | Aryan Rawat | `Aryan_11` | Class 10, Age 16 | `aryan11.demo@neurosync.app` | `NeuroSyncDemo!2026` |

- **One-Click Access:** Open [`html/auth.html`](html/auth.html) and click **`Aditya_4`** or **`Aryan_11`** under *Exemplar Student Access (Demo)* (or sign in manually on the Sign In tab using the email & password above).
- **Side-by-Side Testing Tip:** Open `Aditya_4` in a regular browser window and `Aryan_11` in an Incognito/Private window to test live chat, 1v1 challenge updates, and Focus Shield simultaneously.

- [x] **[`supabase/seed_exemplar_users.sql`](supabase/seed_exemplar_users.sql):** Idempotent, schema-adaptive SQL script (495 lines; checks `information_schema.columns` for optional columns across `focus_sessions`, `rewards`, `badges`, `profiles`, `study_materials`, and `feedback`) creating/updating both accounts in `auth.users` + `auth.identities` and seeding 30 days of `focus_sessions` (including `goal` + late-night incomplete attempts for Golden Hour contrast), `moods`, `site_access_logs`, matching `rewards` + `badges` (with 3 featured each), Class 10 `study_materials` + `likes`, accepted `friendships`, 1 active + 1 completed `challenges`, `chat_messages`, live 15-min `user_focus_status` (Focus Shield on Aryan), `notifications`, and `feedback`.
- [x] **[`html/auth.html`](html/auth.html) & [`js/auth.js`](js/auth.js):** Added **Exemplar Student Access (Demo)** quick-login buttons for `Aditya_4` and `Aryan_11` using `supabase.auth.signInWithPassword()`.
- [x] **Verification:** `node --check js/auth.js` exited `0`; purple-ban scan clean; `npm.cmd run build` rebuilt `css/tailwind.css` (2531ms) and updated `dist/html/auth.html` and `dist/js/auth.js`.

### Phase 7: Remaining Actions & Optional Extensions (Next)
- [ ] Run [`supabase/site_access_logs.sql`](supabase/site_access_logs.sql), [`supabase/focus_shield.sql`](supabase/focus_shield.sql), and [`supabase/public_platform_stats.sql`](supabase/public_platform_stats.sql) in the Supabase SQL Editor if not already applied.
- [ ] Optional next additions: **Focus Shield Conditional Lift** (from `focus_shield.sql`), **Markov Chain Mood Transition Matrix**, and **One-Click Printable RBVP Math Report**.
- [ ] Prepare official RBVP Project Write-up (Title, Sub-theme, Mathematical Principles, Algorithm Flowchart, Construction/Working, Real-Life Applications).

---

## 6. Session File Inventory

| File | Status | Role |
|---|---|---|
| [`experimental-dashboard.md`](experimental-dashboard.md) | Created | Phase 1 sandbox task checklist |
| [`rbvp-math-plan.md`](rbvp-math-plan.md) | Created & Updated | Master RBVP session log, equations, decisions, and roadmap |
| [`html/dashboard-lab.html`](html/dashboard-lab.html) | Created | Login-free, ephemeral experimental dashboard copy |
| [`js/dashboard-lab.js`](js/dashboard-lab.js) | Created & Refactored | In-memory session state, flip-clock timer, mood/material sandbox |
| [`js/math-models.js`](js/math-models.js) | Created | Pure JS math models + 30-day synthetic demo dataset generator |
| [`js/lab-charts.js`](js/lab-charts.js) | Created | Zero-dependency CSP-safe SVG chart renderers (Slides 1–10) |
| [`js/math-carousel.js`](js/math-carousel.js) | Created | Shared 10-slide carousel + Scope/Demo toggles + Simulators + Formula modal |
| [`supabase/site_access_logs.sql`](supabase/site_access_logs.sql) | Created | Supabase table, index, and RLS policies for Slide 4 access logs |
| [`supabase/seed_exemplar_users.sql`](supabase/seed_exemplar_users.sql) | Created | Idempotent full-app seed script for `Aditya_4` and `Aryan_11` |
| [`js/navbar-component.js`](js/navbar-component.js) | Modified | Cooldown-guarded `logSiteAccess()` telemetry hook |
| [`html/dashboard.html`](html/dashboard.html) | Modified | Added `#math-carousel-section` (10 slides), `#lab-calc-modal`, `</head>` & grid fix |
| [`js/dashboard-page.js`](js/dashboard-page.js) | Modified | Wired live `study_materials`, `site_access_logs`, Win Meter banner & carousel |
| [`html/auth.html`](html/auth.html) | Modified | Added Exemplar Student Access (`Aditya_4` & `Aryan_11`) demo login card |
| [`js/auth.js`](js/auth.js) | Modified | Added one-click `DEMO_ACCOUNTS` sign-in handler |
