# NeuroSync — Complete End-to-End Platform Architecture & Master Plan

**Last Updated:** 2026-12-11  
**Scope:** Full, codebase-audited specification covering every NeuroSync feature: Study Vault Versatility, Focus PDF Reader, Focus Shield, Server Clock, Seeding, Gemini AI Review, Badge Fixes, RBVP Mathematical Modelling, Ephemeral Sandbox, Live Telemetry, Exemplar Accounts, Core Auth/Timer/Mood/Themes, Social Chat & Challenges, Rewards/Profiles, Staff Portals, Database Hardening, Rate Limiting, and Cloudflare Deployment.

---

## Table of Contents
1. [Feature 1 — Vault Versatility: Multi-Format Resources & Active Study Tools](#1-feature-1--vault-versatility-multi-format-resources--active-study-tools)
2. [Feature 2 — In-Vault Full-Screen Focus PDF Reader](#2-feature-2--in-vault-full-screen-focus-pdf-reader)
3. [Feature 3 — Focus Shield & Shared Focus Goal (Dashboard + Social Chat)](#3-feature-3--focus-shield--shared-focus-goal-dashboard--social-chat)
4. [Feature 4 — Authoritative Server Clock Synchronization](#4-feature-4--authoritative-server-clock-synchronization)
5. [Feature 5 — Full-Curriculum Study Vault Seeding (Classes 9–12)](#5-feature-5--full-curriculum-study-vault-seeding-classes-912)
6. [Feature 6 — Gemini 3-Way Hybrid PDF Reviewing System (Admins Only)](#6-feature-6--gemini-3-way-hybrid-pdf-reviewing-system-admins-only)
7. [Feature 7 — Achievement & Badge Notification Deduplication Fix](#7-feature-7--achievement--badge-notification-deduplication-fix)
8. [Feature 8 — RBVP 2026–27 Alignment & Ephemeral Math Lab Sandbox](#8-feature-8--rbvp-202627-alignment--ephemeral-math-lab-sandbox)
9. [Feature 9 — 10-Slide Mathematical Modelling Engine & SVG Visualization Suite](#9-feature-9--10-slide-mathematical-modelling-engine--svg-visualization-suite)
10. [Feature 10 — Live Website Access Telemetry & Challenge Win Meter](#10-feature-10--live-website-access-telemetry--challenge-win-meter)
11. [Feature 11 — Real Seeded Supabase Exemplar Accounts (Aditya_4 & Aryan_11)](#11-feature-11--real-seeded-supabase-exemplar-accounts-aditya_4--aryan_11)
12. [Feature 12 — Planned Future Mathematical Extensions](#12-feature-12--planned-future-mathematical-extensions)
13. [Feature 13 — Landing Page, Auth, Google OAuth & Route Guards](#13-feature-13--landing-page-auth-google-oauth--route-guards)
14. [Feature 14 — Core Focus Timer Engine, Ambient Soundscapes, Themes & Navigation](#14-feature-14--core-focus-timer-engine-ambient-soundscapes-themes--navigation)
15. [Feature 15 — Mood Selection, Interactive Coping Widgets & Neural Assistant](#15-feature-15--mood-selection-interactive-coping-widgets--neural-assistant)
16. [Feature 16 — Social Network: Friends, P2P Chat, Challenges & Leaderboards](#16-feature-16--social-network-friends-p2p-chat-challenges--leaderboards)
17. [Feature 17 — Full Gamification Engine, 108-Badge Catalog & User Profiles](#17-feature-17--full-gamification-engine-108-badge-catalog--user-profiles)
18. [Feature 18 — Feedback, Likes/Comments, Staff Portals & About Page](#18-feature-18--feedback-likescomments-staff-portals--about-page)
19. [Feature 19 — Platform Security Hardening, Rate Limiting & Cloudflare Build Pipeline](#19-feature-19--platform-security-hardening-rate-limiting--cloudflare-build-pipeline)
20. [Consolidated File Inventory](#20-consolidated-file-inventory)
21. [Deployment & Activation Checklist](#21-deployment--activation-checklist)

---

## 1. Feature 1 — Vault Versatility: Multi-Format Resources & Active Study Tools

Expands the Study Vault ([html/study-library.html](html/study-library.html), [js/study-library.js](js/study-library.js)) from static PDF browsing into an interactive, multi-format learning workspace.

### Core Capabilities
- **Multi-Format Resource Support (`public.study_materials`):**
  - `resource_type`: `'pdf' | 'quiz' | 'flashcards' | 'sheet' | 'video'` (default `'pdf'`).
  - `interactive_payload` (`JSONB`): stores structured quiz questions (`questions[]` with `q`, `options`, `answer`, `explanation`) or flashcard decks (`cards[]` with `front`, `back`, `hint`).
  - Metadata fields: `external_url`, `tags` (`TEXT[]`, GIN-indexed), `difficulty` (`'foundation' | 'core' | 'hots'`), and `estimated_minutes` (`1..300`).
- **Format & Progress Filter Chips ([html/study-library.html](html/study-library.html)):**
  - Filter Vault views across `ALL`, `PDFS`, `QUIZZES`, `FLASHCARDS`, `BOOKMARKED`, and `REVISED`, paired with live per-user progress counters.
- **Interactive Modals ([js/vault-interactive.js](js/vault-interactive.js)):**
  - **AI Quick Preview Modal:** Displays `ai_summary`, `ai_report` checks/takeaways, `tags`, `difficulty`, and `estimated_minutes` before opening a resource.
  - **Interactive MCQ Quiz Runner:** In-app timed/untimed MCQ practice with instant answer feedback, explanations, and score calculation.
  - **Active-Recall Flashcard Deck Player:** Keyboard-accessible (`ESC` close) card flip deck with optional hints and card progression.
- **Per-User Progress Tracking (`public.user_material_progress`):**
  - Tracks `(user_id, material_id)` PK, `is_bookmarked`, `is_revised`, `last_quiz_score` (`0..100`), `revised_at`, and `updated_at`.
  - Protected by strict owner-only RLS (`auth.uid() = user_id` for `SELECT`, `INSERT`, `UPDATE`, `DELETE`).
- **Focus Shield Deep-Link ([js/study-library.js](js/study-library.js) -> [js/focus.js](js/focus.js)):**
  - Any Vault resource can launch `/html/dashboard.html?focusGoal=...#focus-timer`, which pre-fills and opens `#focus-goal-modal` automatically on dashboard load.
- **Interactive Content Seeder ([scripts/seed_interactive_vault.py](scripts/seed_interactive_vault.py)):**
  - Seeds **11** CBSE/NCERT interactive quizzes and flashcard decks across Classes 9–12 (supports `--dry-run`).

---

## 2. Feature 2 — In-Vault Full-Screen Focus PDF Reader

Allows students to read any Vault PDF in distraction-free full screen without losing Focus Timer, Focus Shield, or XP integration ([js/vault-focus-reader.js](js/vault-focus-reader.js)).

### Core Capabilities
- **Safe Embedded Reader (`openPdfFocusReader`):** Validates PDF URLs via `normalizeSupabaseStorageUrl()` + `isSafeSupabaseUrl()` and mounts a full-screen overlay (`#vault-focus-reader`) with `NEW TAB`, `MARK REVISED`, and close controls.
- **Draggable Floating Timer Pill:** Persists screen coordinates in `localStorage` (`ns-vault-focus-pill-pos`) clamped within viewport bounds (`VIEWPORT_PAD = 12`).
- **Auto-Collapsing Settings Pop-Out:** Collapses automatically after `30s` (`AUTO_COLLAPSE_MS = 30_000`) of inactivity so the PDF stays unobstructed.
- **Live Focus Shield & XP Sync:** Starts/pauses/completes `focus_sessions`, upserts/clears `public.user_focus_status` using `getServerNowMs()`, plays Web Audio chimes, and awards XP via `updateRewards()`.

---

## 3. Feature 3 — Focus Shield & Shared Focus Goal (Dashboard + Social Chat)

Protects deep-work sessions by blocking incoming friend chat messages and chat notifications while sharing the user's current study goal and end time (`HH:MM`). Full specification in [focus-shield-chat.md](focus-shield-chat.md).

### Confirmed Rules & Behavior
- **Mandatory Session Goal (`#focus-goal-modal`):** Starting a fresh focus session requires a 1–120 character goal (with quick-fill chips: `Deep Focus`, `Exam Revision`, `Problem Solving`, `Reading & Notes`).
- **Explicit Shield Warning:** Warns Friend 1 before starting that friends will see their goal and `HH:MM` end time, and incoming friend chats/notifications will be blocked until completion or reset.
- **Always-On Shield & Pause Lock:** No opt-out toggle; pausing sets `is_paused = true` and keeps chat locked (24h stale-pause safety cap), while resuming recalculates `planned_end_at`. Resetting or completing clears `public.user_focus_status` immediately.
- **Strict Server Enforcement ([supabase/focus_shield.sql](supabase/focus_shield.sql)):**
  - `public.user_focus_status` table with accepted-friend-only `SELECT` RLS and owner-only writes, added to `supabase_realtime`.
  - `public.is_user_in_focus_shield(UUID)` helper enforced by `BEFORE INSERT` triggers on `public.chat_messages` (`tr_enforce_chat_focus_shield`) and chat `public.notifications` (`tr_enforce_notification_focus_shield`).
  - `public.complete_focus_session(UUID)` clears `public.user_focus_status` atomically inside the RPC.
- **Friend Chat Live UI ([html/social.html](html/social.html), [js/social.js](js/social.js)):**
  - Sidebar `Focus · HH:MM` / `Focus · Paused` pills in `#chat-friends-list`.
  - `#chat-focus-shield-banner` showing Friend 1's local `HH:MM` end time and sanitized goal (`textContent`), locking composer controls via `setChatControlsEnabled(false)`.
  - Subscribes to Realtime `postgres_changes` on `user_focus_status` + schedules a client auto-unlock timer at `planned_end_at`.

---

## 4. Feature 4 — Authoritative Server Clock Synchronization

Prevents skewed client OS clocks from breaking Focus Timer **Present Time** (`#current-clock`), Focus Shield `HH:MM` previews, or friend auto-unlock timing.

### Implementation
- **Database RPC ([supabase/focus_shield.sql](supabase/focus_shield.sql)):** `public.get_server_time()` (`SELECT now()`, `TIMESTAMPTZ`), granted to `anon` and `authenticated`.
- **Shared Monotonic Sync ([js/utils.js](js/utils.js)):**
  - `syncServerClock()`, `getServerNow()`, `getServerNowMs()`, and `isServerClockSynced()`.
  - Queries `supabase.rpc('get_server_time')` with round-trip midpoint compensation (`+ (t1 - t0) / 2`), falling back automatically to same-origin HTTP `Date` headers if the RPC is unavailable.
  - Advances via `performance.now()` and re-syncs every 5 minutes plus on `visibilitychange` (handles device sleep/wake).
- **Consumers:** [js/focus.js](js/focus.js), [js/social.js](js/social.js), and [js/vault-focus-reader.js](js/vault-focus-reader.js).

---

## 5. Feature 5 — Full-Curriculum Study Vault Seeding (Classes 9–12)

Populated the `study-materials` Storage bucket and `public.study_materials` across **Classes 9, 10, 11, and 12** with real CBSE/NCERT materials.

### Synced & Generated Inventory
- **Storage & Sync Scripts Fixed:** Updated [scripts/init_storage_folders.js](scripts/init_storage_folders.js) and [scripts/sync_local_library.js](scripts/sync_local_library.js) from legacy `study-library` / `Class X` paths to `study-materials` and `9th/`–`12th/`.
- **Core Seeder ([scripts/seed_vault_materials.py](scripts/seed_vault_materials.py)):**
  - Uploaded **33** previously un-synced local Class 10 PDFs from `assets/Study Library/class 10/` and reconciled **28** pre-existing `10th/` Storage PDFs.
  - Removed stray `11th/Untitled folder/.emptyFolderPlaceholder`.
  - Generated and uploaded **704** pure-Python vector `%PDF-1.4` study guides (`Notes`, `Chapter Wise Questions`, `Formula Sheets`, `Practice Paper`, `Pyq's`).
- **Extra Materials Seeder ([scripts/seed_extra_vault_materials.py](scripts/seed_extra_vault_materials.py)):**
  - Generated and uploaded **288** additional high-yield PDFs (`NCERT Exemplar & HOTS`, `Case Study & Assertion-Reasoning`, `Mind Maps & One-Shot Revision`, `Syllabus & Exam Blueprint`, `Practicals & Map Work`, Mock Practice Paper Set 02, Solved PYQ Trends, expanded Cheat Sheets, and remaining 9th/10th Chapter Wise Questions).
- **Legacy Cleanup ([supabase/cleanup_legacy_vault.sql](supabase/cleanup_legacy_vault.sql)):** Audits and removes orphaned `Archive Initialization` (`file_path IS NULL`) and missing-storage `10th/Maths/*` legacy rows.

### Live Approved Totals (Verified in Supabase)

| Class | Storage Root | Top-Level Vault Folders (All 9 Present) | Approved DB Records (`file_path` linked) |
| :--- | :--- | :--- | :--- |
| **Class 9** | `9th/` | `Notes`, `Formula Sheets`, `Practice Paper`, `Pyq's`, `NCERT Exemplar & HOTS`, `Case Study & Assertion-Reasoning`, `Mind Maps & One-Shot Revision`, `Syllabus & Exam Blueprint`, `Practicals & Map Work` | **176** |
| **Class 10** | `10th/` | Same 9 folders | **207** |
| **Class 11** | `11th/` | Same 9 folders | **346** |
| **Class 12** | `12th/` | Same 9 folders | **356** |
| **Total** | `study-materials` | **Classes 9–12 Complete** | **1,085 PDFs** |

---

## 6. Feature 6 — Gemini 3-Way Hybrid PDF Reviewing System (Admins Only)

Replaces the bare-bones moderation table with an automated Gemini multimodal accuracy/misinformation gate and an Admin-only split-screen Review Workspace. Full specification in [vault-review-system.md](vault-review-system.md).

### Workflow & Security
1. **Student Upload ([html/upload-material.html](html/upload-material.html), [js/upload.js](js/upload.js)):**
   - Pre-validates `%PDF-` binary header, size (`<= 10 MB`), schema, and target Vault folder (`#target_folder`).
   - Uploads to `<user_id>/...` in `study-materials`, inserts `pending` DB row, and invokes `review-material` Edge Function (`mode: 'submit'`).
   - Displays 3-way result UI (**Published +10 XP**, **Queued for Admin Review**, or **Declined with issues**) plus a **My Vault Submissions** live status tracker.
2. **Gemini Multimodal Edge Function ([supabase/functions/review-material/index.ts](supabase/functions/review-material/index.ts)):**
   - Verifies `%PDF-` magic bytes, defends against PDF prompt injection, and evaluates `metadata_match`, `factual_accuracy`, `safety_ok`, `is_readable`, `misinformation_risk`, `flagged_issues[]`, `summary`, and `recommended_folder`.
   - **PASS (`confidence >= 85`, 0 flags, `misinformation_risk === 'none'`):** Moves PDF to `<9th..12th>/<Folder>/<Subject>/...`, approves row, awards `+10` XP, and notifies student.
   - **NEEDS_REVIEW (`50–84` or minor uncertainty):** Holds as `pending` with AI report attached for Admin verification.
   - **DECLINE (`< 50`, misinformation, wrong subject/class, spam, invalid PDF):** Marks `rejected` with `rejection_reason`, removes temporary Storage PDF, and notifies student.
   - Supports `mode: 'audit'` for Admin-triggered re-scans.
3. **Admin Split-Screen Review Workspace ([html/admin-dashboard.html](html/admin-dashboard.html), [js/admin-dashboard.js](js/admin-dashboard.js), [_headers](_headers)):**
   - CSP updated (`frame-src 'self' https://wpluzesjitwmklpwvqlv.supabase.co blob:`) for embedded PDF viewing.
   - Left pane: embedded `<iframe id="review-pdf-frame">` + external link.
   - Right pane: Gemini Audit Card (+ **Run AI Audit**), editable metadata, destination Vault folder picker (`reorganizeMaterialStorage()` in [js/utils.js](js/utils.js)), required 2-point verification checklist, **Pass to Public Vault**, and **Decline** with preset/custom feedback + Storage deletion.
4. **Admin-Only Lock ([supabase/vault_review_system.sql](supabase/vault_review_system.sql), [js/teacher-dashboard.js](js/teacher-dashboard.js)):**
   - Restricts `study_materials` moderation, `study-materials` Storage management, and `admin_award_points()` strictly to `public.is_admin()` (and `service_role`). Teachers see an informational notice instead of approve/reject/revoke controls.

---

## 7. Feature 7 — Achievement & Badge Notification Deduplication Fix

Eliminated the bug where opening any Vault PDF re-triggered popups for previously claimed or unpersisted badges.

### Fixes Applied ([js/rewards.js](js/rewards.js), [js/study-library.js](js/study-library.js))
- **Server-Confirmed Notifications Only:** `persistBadges()` now returns `data.awarded` from the `award-badge` Edge Function; `checkAndAwardBadges()` and `awardBadgeDirect()` only trigger `showBadgeNotification()` for newly inserted DB badges returned in `data.awarded`.
- **Multi-Layer Deduplication:** Added `inFlightBadgeChecks` (concurrency lock), `earnedBadgeCache` (session cache per `userId`), and `notifiedBadgeTypes` inside `showBadgeNotification()`.
- **Scoped Vault Triggers:** `viewMaterial()` and `downloadMaterial()` now call `awardBadgeDirect()` specifically for `vault_visitor`, `speedy_notes`, and `vault_leecher` instead of sweeping all badges on every PDF open.

---

## 8. Feature 8 — RBVP 2026–27 Alignment & Ephemeral Math Lab Sandbox

### Competition Alignment
NeuroSync aligns with NCERT Rashtriya Bal Vaigyanik Pradarshani (RBVP) 2026–27 under the sub-theme **Mathematical Modelling and Computational Thinking**. Rather than serving only as a static Pomodoro and study-log utility, the platform treats a student's focus history, mood logs, study-library diversity, site visits, and challenge standings as time-series inputs to predictive mathematical models.

### Ephemeral Experimentation Dashboard (`dashboard-lab`)
- **Purpose:** Standalone copy of the main dashboard (`html/dashboard-lab.html`, `js/dashboard-lab.js`, documented in `experimental-dashboard.md`) for live demonstrations and rapid testing without authentication or database writes.
- **Zero-Persistence Rule:** Uses an in-memory `labState` object only. It performs zero writes to `localStorage`, `sessionStorage`, or Supabase, so refreshing the browser tab resets all session progress cleanly.
- **Interactive Sandbox Controls:**
  - **Load 30-Day Demo Data:** Populates 30 days of synthetic focus, mood, vault, site-access, and challenge data so all graphs and mathematical models compute immediately.
  - **Simulate Complete Session:** Appends a completed focus session in memory and recalculates XP, levels, and every chart.
  - **+ Log Site Visit:** Increments synthetic site access history for the Poisson visit model.
  - **Add Sample Study Topic & `#lab-mood-modal`:** Adds in-memory curriculum items and mood check-ins without touching Supabase.
  - **Reset Tab State:** Clears `labState` back to an empty baseline.
- **Shared HTML Structural Fixes:** Resolved missing closing `</head>` tags and restored the `<div class="grid grid-cols-1 lg:grid-cols-3 gap-8">` layout wrapper across both `html/dashboard-lab.html` and production `html/dashboard.html`.

---

## 9. Feature 9 — 10-Slide Mathematical Modelling Engine & SVG Visualization Suite

### Architecture & Design Constraints
- **Pure Client-Side Engine (`js/math-models.js`):** Deterministic mathematical modelling functions running in pure ES module JavaScript with zero third-party charting or math dependencies (100% CSP-safe).
- **Custom Obsidian Stream SVG Charts (`js/lab-charts.js`):** Zero-dependency SVG charts styled to match the NeuroSync Obsidian Stream HUD palette (Signal Orange `#F97316`, Sky Cyan `#38BDF8`, Emerald `#10B981`, Amber `#FBBF24`, Red `#EF4444`, Zinc `#A1A1AA`; zero purple/violet).
- **Shared Carousel & Formula Transparency (`js/math-carousel.js`):** Powers both `dashboard-lab.html` and production `dashboard.html`, featuring:
  - **"How do we calculate??" Modal (`#lab-calc-modal`):** Pop-up modal documenting telemetry capture, live XP/Level rules (`+1 XP/min` capped at `120` per session, `+2 XP` per mood check-in limited to 3 per 300s, `+1 XP` per feedback limited to 3 per 3600s, and avatar level thresholds `[0, 50, 150, 350, 600, 1000, 1500]`), plus all 10 slide equations paired with the user's live computed values.
  - **Read-Only "Preview 30-Day Demo" (Production Dashboard):** Lets a newly signed-in user inspect populated models temporarily without altering Supabase records.

### The 10 Mathematical Modelling Slides

| Slide | Label | Mathematical Model & Core Equations | Interactive / Closed-Loop Behavior |
| :--- | :--- | :--- | :--- |
| **1** | `01 // Trend + Error` | 30-day bar series + 7-day Simple Moving Average (SMA) + Ordinary Least Squares linear regression ($\hat{y} = mx + b$), sample std. dev. $\sigma$, next-day forecast, $R^2$, $\text{RMSE}$, and $\text{MAE}$. | Hover/read error metrics and next-day session forecast. |
| **2** | `02 // 3-Way Ratio` | Empirical probability distribution across Short ($<20\text{m}$), Optimal ($20\text{–}45\text{m}$), and Extended ($>45\text{m}$) sessions plus Mean Attention Efficiency. | Visualizes session quality split beyond raw session counts. |
| **3** | `03 // Vault Entropy` | Normalized Shannon Entropy $H_{\text{norm}} \in [0, 1]$ across subject contributions in `study_materials`. | Production includes **My Uploads / Full Vault** scope toggle. |
| **4** | `04 // Access Model` | Website visit frequency modeled as a Poisson process ($\lambda = \text{visits}/30$, $P(k \ge 1) = 1 - e^{-\lambda}$) paired with Pearson $r$, $R^2$, and $\text{RMSE}$ against study output. | Quantifies return-visit consistency vs. completed focus work. |
| **5** | `05 // Attention Sim` | Differential attention-fatigue curve $E(t) = (1 - e^{-k_1 t})e^{-k_2^{\text{eff}} t}$ with closed-form optimum $T^* = \frac{1}{k_1}\ln\left(1 + \frac{k_1}{k_2^{\text{eff}}}\right)$. | Live sensitivity sliders (`k1`, `k2`, stress multiplier) + **Apply Optimal ($T^*$m) to Timer** calling `setSessionDuration()`. |
| **6** | `06 // Mood 2D` | 26 moods (`MOOD_CIRCUMPLEX_MAP`) mapped to Russell's Valence-Arousal plane $(V, A) \in [-1, 1]^2 \to \text{Readiness} \in [0, 100]$, matched to focus sessions within $\pm 8\text{h}$, with OLS fit and predicted duration for the latest mood. | Links emotional check-ins directly to expected focus stamina. |
| **7** | `07 // Memory Decay` | Ebbinghaus Forgetting-Curve Time-Warp: $R(t) = 100e^{-t/S_n}$, stability $S_n = 24 \cdot 1.85^n$, 80% recall threshold $t_{\text{rev}} = -S_n\ln(0.80)$ across `0–168h`. | **+ Log Revision (Boost S)** button increments $n$ and extends stability; **Reset** restores $n=0$. |
| **8** | `08 // Burnout Risk` | Multivariable Logistic Sigmoid $P(\text{Burnout}) = \frac{1}{1 + e^{-z}}$ where $z = 2.2D + 2.0S_{\text{neg}} + 1.4L - 2.3$ (combining daily density, negative mood share, and late-night load). | Flags rising overwork risk from 0% to 100%. |
| **9** | `09 // Golden Hour` | Laplace-smoothed hourly completion probability $P(\text{Complete}\mid h) = \frac{c_h + 1}{n_h + 2}$ plus circular-statistics mean peak hour $\bar{\theta} = \operatorname{atan2}\left(\sum w_i\sin\theta_i, \sum w_i\cos\theta_i\right)$. | Avoids midnight wrap-around distortion (`23:00` vs `01:00`) when locating peak study hours. |
| **10** | `10 // Challenge Win` | Normal CDF $P(\text{Win}) = \Phi(\mu_\Delta / \sigma_\Delta)$ using Abramowitz-Stegun `erf(x)` aligned with `create_social_system.sql` scoring (`+10` pts per qualifying session). | Interactive What-If sliders + **+1 Qualifying Session (+10 XP)** live simulation. |

---

## 10. Feature 10 — Live Website Access Telemetry & Challenge Win Meter

### Live Site Access Telemetry (`supabase/site_access_logs.sql`, `js/navbar-component.js`)
- **Database Table & Policy:** `supabase/site_access_logs.sql` creates `public.site_access_logs` with row-level security for authenticated users to log and read their own visits.
- **Navbar Telemetry Logger (`logSiteAccess()`):** Automatically records authenticated page visits across the site with a 30-minute `sessionStorage` cooldown per tab/session, while skipping `dashboard-lab.html` so sandbox testing remains zero-persistence.

### Production Dashboard Wiring (`html/dashboard.html`, `js/dashboard-page.js`)
- **Multi-Source Data Fetch:** `js/dashboard-page.js` fetches `userMaterials`, `vaultMaterials`, `site_access_logs` (with graceful fallback when not yet migrated), focus sessions, mood logs, and challenge standings to feed all 10 slides of `js/math-carousel.js`.
- **Live Challenge Win Probability Badge:** `#active-challenge-banner-container` renders a live `WIN CHANCE` percentage computed from the active head-to-head challenge via `computeChallengeWinModel` in `js/math-models.js`.

---

## 11. Feature 11 — Real Seeded Supabase Exemplar Accounts (Aditya_4 & Aryan_11)

### Purpose
Provides two complete, realistic Class 10 student accounts in live Supabase (`Aditya_4` and `Aryan_11`) so evaluators, judges, or testers can explore the entire authenticated website (dashboard, math carousel, social challenges, study vault, and profile/rewards) with populated 30-day history.

### Exemplar Credentials & Quick Login
Password for both exemplar accounts: `NeuroSyncDemo!2026`

| User | Name | Class / Age | Username | Login Email | Password |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **User 1** | Aditya Saha | Class 10, Age 16 | `Aditya_4` | `aditya4.demo@neurosync.app` | `NeuroSyncDemo!2026` |
| **User 2** | Aryan Rawat | Class 10, Age 16 | `Aryan_11` | `aryan11.demo@neurosync.app` | `NeuroSyncDemo!2026` |

- **One-Click Auth UI (`html/auth.html`, `js/auth.js`):** Added an **Exemplar Student Access (Demo)** section with one-click sign-in buttons for **Aditya Saha (`Aditya_4`)** and **Aryan Rawat (`Aryan_11`)** that authenticate directly through Supabase Auth.

### Schema-Adaptive Idempotent Seed (`supabase/seed_exemplar_users.sql`)
- **Safe Re-Execution (495 lines):** Idempotent SQL block that detects optional schema elements dynamically via `information_schema.columns` and `to_regclass()` before inserting (handling optional columns such as `completed_at` / `goal` on `focus_sessions` and `last_earned_at` on `rewards`, resolving earlier SQL errors `42703` and `42601`).
- **Seeded Scope Across Entire Site:** Populates `auth.users`, `profiles`, `focus_sessions`, `mood_logs`, `rewards`, `site_access_logs`, friendships, challenges/participants, Study Vault uploads, and Focus Shield / chat activity for both students so their 10 math slides and `WIN CHANCE` banner show distinct, realistic trajectories.

---

## 12. Feature 12 — Planned Future Mathematical Extensions

Three follow-on modelling upgrades identified for subsequent sprints:
1. **Focus Shield Conditional Lift & Interruption Cost:** Compare completion rate, duration, and XP yield with Focus Shield ON vs. OFF to quantify shielding lift $P(\text{Complete}\mid \text{Shield ON}) - P(\text{Complete}\mid \text{Shield OFF})$.
2. **Markov Chain $4\times 4$ Mood Transition Matrix:** Estimate quadrant transition probabilities $P(Q_j \mid Q_i)$ across Russell's 4 Valence-Arousal quadrants before vs. after focus sessions.
3. **Printable RBVP Math Report:** One-click clean print/PDF export summarizing the student's fitted regression coefficients, $R^2$, Shannon entropy, optimal focus block $T^*$, forgetting stability $S_n$, burnout probability, circular peak hour $\bar{\theta}$, and challenge win odds.

---

## 13. Feature 13 — Landing Page, Auth, Google OAuth & Route Guards

### Landing Hub (`index.html`, `js/index.js`)
- **Dual Guest / Authenticated Layouts:** Dynamically reorders sections based on session state (`#active-challenge-banner-container`, `#hero-section`, `#features-stream`, `#focus-timer`, `#evolution-section`, `#achievements-section`, `#study-vault-section`, `#activity-relay`, `#social-strip-section`, and `#peer-logs-section`).
- **Telemetry & Personalization When Signed In:**
  - Displays time-of-day greeting (`#user-greeting-name`), daily focus telemetry (`#hero-today-focus`, `#hero-streak-days`, `#hero-unread-alerts`), and a resume shortcut (`#hero-resume-btn`).
  - Merges up to 3 `moods` and 3 `focus_sessions` into `#activity-relay` (top 6 recent events).
  - Ranks top 3 approved `study_materials` into `#personal-vault-grid` by the user's top subjects (`+(10 - idx) * 10`) and matching `class_level` (`+5`).
  - Shows peer counts (`#social-friends-count`, `#social-requests-pill`, `#social-unread-chats`, `#social-active-challenges`) and a `homepage` discussion feed (`#comment-form`).

### Authentication & Google OAuth (`html/auth.html`, `js/auth.js`, `js/auth-page.js`, `supabase/fix_google_oauth_signup.sql`)
- **Email Sign-Up / Sign-In / Password Reset:** Tabs `#tab-signup` and `#tab-signin` with a 4-segment password strength indicator (`#seg1`–`#seg4`: length `>= 8`, `>= 12`, special char, uppercase+digit), client/server rate-limit checks, and `#forgot-link` password reset (`resetPasswordForEmail`).
- **Google OAuth Flow:** Calls `supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo } })` toward `dashboard.html`, strips URL OAuth errors via `history.replaceState` in `showOAuthRedirectError()`, and displays live platform counts in the brand panel via `get_public_platform_stats` refreshed every `30000` ms.
- **Database OAuth & UID Triggers (`supabase/fix_google_oauth_signup.sql`):**
  - `public.generate_unique_uid()` + `public.handle_new_profile_uid()` auto-assign unique 6-character uppercase (`A–Z`) UIDs on new profiles.
  - `public.protect_profile_role()` defaults self-service inserts to `'Student'` and restricts role changes to admins (`is_admin()`).
  - `chk_profiles_photo_url_host` pins avatar URLs to NeuroSync Supabase `profile-photos` storage or `*.googleusercontent.com`.

### Route Guards (`js/auth-guard.js`, `js/admin-auth-guard.js`)
- **Student Page Guard (`js/auth-guard.js`):** Keeps protected pages hidden (`visibility = 'hidden'`) until session verification finishes. Allows `PUBLIC_PATHS` (`'/'`, `'/index.html'`, `'/html/auth.html'`, `'/html/about.html'`, `'/html/admin-login.html'`), retries transient `getSession()` errors up to 3 times (`500 * retries` ms), and waits up to `2500` ms (`waitForOAuthSession(2500)`) for OAuth callback URLs (`code`, `access_token`, `refresh_token`) before redirecting to `/html/auth.html`.
- **Admin Page Guard (`js/admin-auth-guard.js`):** Hides protected admin pages and enforces `profiles.role === 'Admin'`, redirecting unauthenticated or non-admin users to `admin-login.html` (`?error=unauthorized` / `?error=profile_error`).

---

## 14. Feature 14 — Core Focus Timer Engine, Ambient Soundscapes, Themes & Navigation

### Focus Timer & Ambient Media (`js/focus.js`, `js/fullscreen.js`, `css/flip-clock.css`)
- **Flip-Clock Pomodoro Engine:** Defaults to `25` minutes with `#time-15`, `#time-25`, `#time-30`, `#time-45` presets and custom input (`1`–`1440` min) across `General Focus` + 11 subjects (`Mathematics`, `Physics`, `Chemistry`, `Biology`, `History`, `Geography`, `Economics`, `English`, `Computer Science`, `Sociology`, `Psychology`).
- **Zen & Fullscreen Modes:** Supports container fullscreen (`toggleTimerFullscreen()` in `js/fullscreen.js`), Zen mode (`body.focus-mode`), looping `#timer-bg-video` (`/assets/Timer BG videos/138770-770553751.mp4`), and Web Audio `playFocusChime('start' | 'complete')`.
- **Ambient Soundscapes:** `js/index.js` toggles `#rain-sound` (`/assets/audio/rain.mp3`), `#nature-sound` (`/assets/audio/nature.mp3`), and `#white-noise-sound` (`/assets/audio/white-noise.mp3`); completing a session with sound playing awards `'sound_sync'` plus `'rain_lover'`, `'forest_dweller'`, or `'noise_reducer'`.
- **Verified Completion & Victory UX:** Inserts `focus_sessions` rows guarded by triggers, completes via `supabase.rpc('complete_focus_session', { session_id })`, awards `1–120` XP (`Math.round(seconds / 60)`), spawns 50 `.golden-particle` victory particles (`2000` ms) with `#victory-banner`, and resets `focus_sessions` + `user_focus_status` on cancel.

### Theme Customizer (`html/theme.html`, `js/theme.js`, `js/theme-page.js`)
- **10 CSS-Variable Presets (`NEUROSYNC_THEMES`):** `dark` (Obsidian Dark), `light` (Obsidian Light), `crimson`, `emerald`, `cobalt`, `cyberpunk`, `amethyst`, `sakura`, `solarized`, and `oled`, each setting 18 CSS variables and dark/light document classes.
- **Persistence & Award:** Saves to `localStorage` keys `'ns-theme'`, `'theme'`, and `'ns-last-dark-theme'`, and awards `'theme_switch'` on user-triggered changes.

### Unified Responsive Chrome (`js/navbar-component.js`, `js/sidemenu.js`, `js/bottom-nav.js`)
- **Top Navbar (`js/navbar-component.js`):** Injects `#universal-navbar` with desktop navigation, theme toggle, authenticated notification bell (`postgres_changes` `INSERT` on `public:notifications`, limit `10`), profile chip, and `site_access_logs` telemetry.
- **Slide-Out Sidebar (`js/sidemenu.js`):** Left drawer (`#side-menu`) with 9 base routes, hover-edge reveal on pointer devices, `Theme Settings` for signed-in users, and role-gated links (`Teacher Dashboard`, `Admin Hub`).
- **Mobile Bottom Nav (`js/bottom-nav.js`):** Fixed `#mobile-bottom-nav` (5 tabs: Home, Dashboard, Social, Vault, Profile) plus floating `#mobile-float-menu-btn` (hidden on `auth.html` and `admin-login.html`).

---

## 15. Feature 15 — Mood Selection, Interactive Coping Widgets & Neural Assistant

### Mood Check-In Telemetry (`html/mood-selection.html`, `js/mood.js`, `js/mood-page.js`)
- **19 Interactive Mood Nodes:** `#mood-grid` presents 7 Positive (`Happy`, `Excited`, `Ambitious`, `Confident`, `Determined`, `Proud`, `Grateful`), 4 Neutral (`Calm`, `Focused`, `Curious`, `Bored`), and 8 Negative (`Sad`, `Angry`, `Anxious`, `Stressed`, `Tired`, `Lonely`, `Hurt`, `Hopeless`) selections with `.cat-filter` filtering. (`moodEmojiMap` in `js/mood.js` supports `26` moods total.)
- **Logging, Streak & XP:** `saveMoodEntry(mood)` validates via `SCHEMAS.MOOD`, applies `AUTHENTICATED` rate limiting, inserts `{ user_id, mood }` into `public.moods`, calls `updateRewards(..., 2, 'mood')` (`+2 XP`), and calculates check-in streaks (`computeStreak()`).

### Guided Coping Widgets & AI Neural Assistant (`js/mood.js`, `supabase/functions/chat/index.ts`)
- **4 In-Chat Coping Widgets (`renderCopingWidget`):**
  - `BREATHING` (`BREATH_SYNC`): 4 cycles x 4000 ms guided breathing phases, calling `increment_breathing_count()` (`breath_1`, `breath_10`, `breather_pro`).
  - `ANXIETY_COPING` (`SENSORY_GROUNDING`): 5-step 5-4-3-2-1 sensory grounding walkthrough (`coping_anxiety`).
  - `STRESS_COPING` (`MUSCLE_RELAX`): 6-phase x 5 s Progressive Muscle Relaxation timer (`coping_stress`).
  - `ANGER_COPING` (`COOL_DOWN`): 10-second cool-down timer (`coping_anger`).
- **AI Edge Companion (`supabase/functions/chat/index.ts`):** Verifies Bearer JWT, enforces `srv_rl_chat_<uid>` (`20` req / `60s`), trims history to `20` turns (`1000` char input limit), invokes Gemini (`GEMINI_MODEL || 'gemini-3.5-flash-lite'`, `maxOutputTokens: 800`), and emits `[WIDGET:*]` markers, with deterministic `buildLocalNeuralReply()` fallback in `js/mood.js`.

---

## 16. Feature 16 — Social Network: Friends, P2P Chat, Challenges & Leaderboards

### Friends & Notifications (`html/social.html`, `js/social.js`, `docs/create_social_system.sql`)
- **User Discovery:** `searchUsers(query)` validates `SCHEMAS.SEARCH_QUERY` (`[a-zA-Z0-9_-]{2,30}`) against `public_profiles` (`username.ilike` or `uid.eq`, max 5 results).
- **Friend Lifecycle:** `sendRequestDirect`, `acceptRequestDirect`, `rejectRequestDirect`, and `unfriendDirect` manage `public.friendships` (`pending` -> `accepted` / `rejected`, or delete), protected so only `receiver_id` can accept/reject pending rows, while inserting `friend_request` and `approval` rows into `public.notifications`.

### Real-Time P2P Chat & Encrypted-Bucket Attachments (`js/social.js`, `supabase/chat_attachments_rls.sql`, `supabase/production_security_hardening.sql`)
- **Paginated Chat & Read Locks:** `loadChatMessageHistory()` loads `50` messages per page and calls `mark_chat_messages_read({ p_friend_id })`. Trigger `tr_protect_chat_message_immutability` forbids altering `sender_id`, `receiver_id`, `content` (`1`–`5000` chars), `type`, or `file_url` after insert.
- **Realtime Subscriptions:** Channels `public:social-notifs`, `public:chat:<friendId>`, and `public:focus_status:<friendId>` update incoming messages, requests, challenges, and Focus Shield banners live.
- **Private Attachment Bucket (`chat-attachments`):** `public: false`, restricted to `image/jpeg`, `image/png`, `image/gif`, `image/webp`, and `application/pdf`, `<= 5 MB` (`file_size_limit = 5242880` in `chat_attachments_rls.sql` and `CHAT_MAX_FILE_BYTES` in `js/social.js`), validated by `verifyChatAttachmentSignature()` magic bytes and sender/receiver folder prefix RLS (`<myId>_<friendId>/...`).

### Focus Challenges & Global Leaderboard (`html/social.html`, `js/social.js`, `docs/create_social_system.sql`)
- **Challenge Modes & Atomic State RPCs:** Supports `'highest_focus_time'`, `'most_focus_sessions'`, and `'longest_single_session'` across `3days` / `1week` / `2weeks` / `1month` durations and `0` / `25` / `30` / `45` / `60` min session filters. Direct `UPDATE` is blocked in favor of `accept_challenge`, `reject_challenge`, and `cancel_challenge` RPCs (requires accepted friendship).
- **Automatic Scoring & Resolution:** Trigger `tr_focus_session_completed` awards `+10` points to the active challenge participant per qualifying completed session; `check_and_resolve_challenges()` finalizes expired challenges, grants `+100` XP + `'challenge_win_<id>'` badge to winners, and sends notifications.
- **Leaderboard:** `loadLeaderboard()` caches top `10` users from `rewards` (`60s` TTL `LEADERBOARD_TTL_MS = 60000`) joined with `public_profiles` and featured badges.

---

## 17. Feature 17 — Full Gamification Engine, 108-Badge Catalog & User Profiles

### XP Economy, Levels & 108 Badges (`html/rewards.html`, `js/rewards.js`, `supabase/rewards_and_badges.sql`, `supabase/functions/award-badge/index.ts`)
- **Server-Verified XP (`add_points()` RPC):**
  - `'mood'`: `+2` XP (requires recent `moods` row within 2 min; limit 3 / `300s`).
  - `'feedback'`: `+1` XP (requires recent `feedback` row within 2 min; limit 3 / `3600s`).
  - `'focus'` variants: `1`–`120` XP (`1 XP/min` from unclaimed completed `focus_sessions` row).
  - Staff award (`admin_award_points` RPC): `1`–`200` XP (`is_teacher_or_admin()`).
  - Challenge victory (`check_and_resolve_challenges` RPC): `+100` XP.
- **7 Avatar Levels (`MAX_LEVEL = 7`):** `Beginner` (`0`), `Newbie` (`50`), `Emerge` (`150`), `Enthusiast` (`350`), `Advance` (`600`), `Absolute` (`1000`), `Experienced` (`1500+`).
- **108 Verified Badge Types (`ALL_BADGES` / `VALID_BADGE_META`):** Covers Core Focus (`9`), Marathon Hours (`10`), Streaks up to 365d (`9`), Points & Levels (`12`), Mood & Zen (`7`), Library Contributions (`5`), Time-of-Day & Holidays (`7`), Subject Specializations (`11` subjects x 10 sessions), Coping & Breathing (`6`), System/UI (`4`), and Hybrid/Completionist milestones (`28`, up to `omega_badge` at 100 badges), plus dynamic `challenge_win_<id>` trophies.
- **Edge-Verified Unlocking (`award-badge`):** Client `INSERT` on `public.badges` is denied (`WITH CHECK (false)`). The `award-badge` Edge Function recomputes DB eligibility, enforces `srv_rl_badge_ev_<uid>` (`5` / `300s`) on UI/event badges, and inserts via `service_role`. Users can showcase up to **4** badges (`is_featured = true`).

### User Profile & Avatar Showcase (`html/profile.html`, `js/profile.js`, `js/profile-page.js`)
- **Account Management:** Edits `username` (`3–20` alphanumeric/underscore with live uniqueness check), `first_name`, `last_name`, `age` (`5–120`), `class_grade` (`Class 9–12`), and pinned `photo_url` (with dirty-form protection against `TOKEN_REFRESHED`). `role` is read-only in UI and write-protected by DB trigger.
- **Avatar Uploads:** Uploads images (`JPEG/PNG/GIF/WebP <= 5 MB`) to `profile-photos/<userId>/avatar.jpg` under the `'upload'` server rate limit.
- **Showcase & Security Action:** Renders the user's featured badges in `#equipped-badges-grid` and awards `'privacy_lock'` via `#security-protocol-btn`.

---

## 18. Feature 18 — Feedback, Likes/Comments, Staff Portals & About Page

### Community Feedback, Likes & Comments
- **Feedback Submission (`html/feedback.html`, `js/feedback.js`, `js/feedback-page.js`):** 1–5 star rating, category, subject (`3–200` chars), message (`10–5000` chars), optional anonymous redaction (`'Redacted'`/`'Anonymous'`), rate-limited insert into `public.feedback`, `+1 XP` reward, and last-5 history list. *(Audit note: `html/feedback.html` includes UI category labels such as `'Dashboard'` and `'Mood Tracker'` while `SCHEMAS.FEEDBACK.feedbackType` in `js/input-validator.js` checks `['bug', 'feature', 'improvement', 'other', 'general', 'complaint', 'suggestion']`; `js/feedback.js` checks `'addressed'` whereas `js/feedback-admin.js` updates status to `'reviewed'` or `'resolved'`.)*
- **Likes (`js/likes.js`):** `toggleLike()`, `getLikeCount()`, `hasLiked()` against `public.likes` (unique constraint `(post_id, user_id)`).
- **Comments (`js/comment.js`):** `addComment()`, `getComments()`, `deleteComment()` validated by `SCHEMAS.COMMENT` (`name` `1–50`, `text` `1–2000`, `postId` `[a-zA-Z0-9_-]{1,100}`).

### Admin & Teacher Portals + About Page
- **Admin Login & Command Hub (`html/admin-login.html`, `js/admin-login-page.js`, `html/admin.html`, `js/admin-portal.js`):** Admin sign-in checks rate limits and verifies `profiles.role === 'Admin'` (auto-signing out non-admins). Admin Hub measures live DB latency (`#core-latency`), reads `public_profiles` count (`#active-users-count`), and routes to Feedback Moderation (`/html/feedback-admin.html`) and Vault Review (`/html/admin-dashboard.html`).
- **Admin Feedback Console (`html/feedback-admin.html`, `js/feedback-admin.js`):** Filters feedback by `'all'`, `'pending'`, `'reviewed'`, `'resolved'`, updates statuses, and performs 2-click confirmed deletion (`3000` ms confirm window).
- **Teacher Dashboard (`html/teacher-dashboard.html`, `js/teacher-dashboard.js`):** Accessible to `'Teacher'` and `'Admin'` roles; shows approved material count, student count (`public_profiles` where `role = 'Student'`), recent approved materials, and Admin-only moderation controls (teachers see the `"Admin-Only Vault Verification"` notice).
- **About Page (`html/about.html`, `js/about-page.js`):** Presents "The Collective" founding team from KV OEF Kanpur with live `#sys-time` telemetry.

---

## 19. Feature 19 — Platform Security Hardening, Rate Limiting & Cloudflare Build Pipeline

### Multi-Layer Database Security (`supabase/admin_rls.sql`, `supabase/production_security_hardening.sql`, `supabase/security_hardening_v2.sql`)
- **Role Helpers & Privacy Views:** `public.is_admin()`, `public.is_teacher_or_admin()`, `public.protect_profile_role()`, and `public.public_profiles` (hiding emails, ages, and private profile columns from peer lookups; `anon` access revoked).
- **Server-Authority Triggers & URL Pinning:** `protect_focus_session_completion()` blocks client spoofing of `completed`, `duration_minutes`, `completed_at`, and `xp_awarded`; `chk_study_materials_file_url_host` and `chk_profiles_photo_url_host` pin URLs to the project's Supabase host (and Google avatar host); `study-materials` bucket enforces `10 MB` (`10485760` bytes) `application/pdf` limits and owner-prefixed inserts.

### Client + Server Rate Limiting & Input Validation
- **Client Limiter (`js/rate-limit-config.js`, `js/rate-limiter.js`):** Sliding windows stored across `localStorage` / `sessionStorage` / memory (`ns_rl_`): `AUTH` (`5 / 15m`, max `3` per account, exponential backoff up to `5m`), `PUBLIC` (`30 / 60s`), `AUTHENTICATED` (`20 / 60s`).
- **Server Limiter (`supabase/rate_limits.sql`, `supabase/functions/rate-limit-check/index.ts`):** `rate_limits` table locked to `service_role` via `check_rate_limit()` and `cleanup_stale_rate_limits()`; Edge Function checks allowed origins and enforces `auth` (`5/900s`), `auth_account` (`3/900s`), `upload` (`5/60s`), `social` (`10/60s`), `authenticated` (`20/60s`), and `public` (`30/60s`), returning HTTP `429` with `Retry-After`.
- **Schema & File Validation (`js/input-validator.js`):** Strict field/type/regex/length validation for 10 form schemas (`SCHEMAS`), control-character rejection, 23 banned executable extensions, and MIME-to-extension checking (HTML output escaping is handled separately via `escapeHtml()` in `js/utils.js`).

### Build, Bundling & Security Headers (`package.json`, `build.js`, `wrangler.jsonc`, `_headers`, `tailwind.config.js`)
- **Build Pipeline (`npm run build` / `npm.cmd run build`):** Compiles minified Tailwind CSS (`css/tailwind-input.css` -> `css/tailwind.css`), bundles `@supabase/supabase-js` locally via `esbuild` into `js/vendor/supabase-js.js` (zero third-party script CDNs), ensures `js/config.js`, and assembles `dist/`.
- **Cloudflare Workers & CSP (`wrangler.jsonc`, `_headers`):** Deploys `dist/` with strict CSP (`default-src 'self'`, `script-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`, `frame-src 'self' https://wpluzesjitwmklpwvqlv.supabase.co blob:`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, HSTS preload (`max-age=31536000`), and `Permissions-Policy: camera=(), microphone=(), geolocation=()`.

---

## 20. Consolidated File Inventory

| Area | Files |
| :--- | :--- |
| **SQL Migrations & Seeds** | `supabase/admin_rls.sql`, `supabase/fix_google_oauth_signup.sql`, `supabase/production_security_hardening.sql`, `supabase/security_hardening_v2.sql`, `supabase/rate_limits.sql`, `supabase/rewards_and_badges.sql`, `supabase/chat_attachments_rls.sql`, `supabase/focus_shield.sql`, `supabase/vault_review_system.sql`, `supabase/vault_versatility.sql`, `supabase/cleanup_legacy_vault.sql`, `supabase/site_access_logs.sql`, `supabase/public_platform_stats.sql`, `supabase/seed_exemplar_users.sql`, `docs/create_social_system.sql` |
| **Edge Functions** | `supabase/functions/award-badge/index.ts`, `supabase/functions/chat/index.ts`, `supabase/functions/rate-limit-check/index.ts`, `supabase/functions/review-material/index.ts` |
| **Frontend HTML** | `index.html`, `html/auth.html`, `html/dashboard.html`, `html/dashboard-lab.html`, `html/mood-selection.html`, `html/study-library.html`, `html/upload-material.html`, `html/social.html`, `html/rewards.html`, `html/profile.html`, `html/theme.html`, `html/feedback.html`, `html/about.html`, `html/admin-login.html`, `html/admin.html`, `html/admin-dashboard.html`, `html/feedback-admin.html`, `html/teacher-dashboard.html` |
| **Frontend JS** | `js/supabase.js`, `js/config.js`, `js/vendor/supabase-js.js`, `js/utils.js`, `js/input-validator.js`, `js/rate-limit-config.js`, `js/rate-limiter.js`, `js/auth-guard.js`, `js/admin-auth-guard.js`, `js/navbar-component.js`, `js/sidemenu.js`, `js/bottom-nav.js`, `js/index.js`, `js/auth.js`, `js/auth-page.js`, `js/focus.js`, `js/fullscreen.js`, `js/theme.js`, `js/theme-page.js`, `js/mood.js`, `js/mood-page.js`, `js/social.js`, `js/rewards.js`, `js/rewards-page.js`, `js/profile.js`, `js/profile-page.js`, `js/study-library.js`, `js/study-library-page.js`, `js/vault-interactive.js`, `js/vault-focus-reader.js`, `js/upload.js`, `js/upload-page.js`, `js/feedback.js`, `js/feedback-page.js`, `js/feedback-admin.js`, `js/likes.js`, `js/comment.js`, `js/about-page.js`, `js/admin-login-page.js`, `js/admin-portal.js`, `js/admin-dashboard.js`, `js/teacher-dashboard.js`, `js/math-models.js`, `js/lab-charts.js`, `js/math-carousel.js`, `js/dashboard-lab.js`, `js/dashboard-page.js` |
| **Build, Config & Styles** | `package.json`, `build.js`, `wrangler.jsonc`, `_headers`, `tailwind.config.js`, `css/tailwind-input.css`, `css/tailwind.css`, `css/flip-clock.css`, `css/global.css`, `css/mood-selection.css` |
| **Seed & Maintenance Scripts** | `scripts/init_storage_folders.js`, `scripts/sync_local_library.js`, `scripts/seed_vault_materials.py`, `scripts/seed_extra_vault_materials.py`, `scripts/seed_interactive_vault.py` |
| **Design & Project Plans** | `README.md`, `focus-shield-chat.md`, `vault-review-system.md`, `experimental-dashboard.md`, `rbvp-math-plan.md`, `vault-versatility-plan.md` |

---

## 21. Deployment & Activation Checklist

Run these steps against your live Supabase project and hosting build:

1. **Apply Core Security, Auth & Social SQL Migrations (in Supabase SQL Editor):**
   - Apply foundational social/rewards schemas (`docs/create_social_system.sql`, `supabase/rewards_and_badges.sql`, `supabase/admin_rls.sql`, `supabase/fix_google_oauth_signup.sql`, `supabase/rate_limits.sql`, `supabase/chat_attachments_rls.sql`, `supabase/production_security_hardening.sql`, `supabase/security_hardening_v2.sql`).
2. **Apply Vault, Focus Shield, Telemetry & Stats Migrations:**
   - Run `supabase/focus_shield.sql` (Focus Shield tables/triggers + `get_server_time()`).
   - Run `supabase/vault_review_system.sql` (AI review columns + Admin-only RLS).
   - Run `supabase/vault_versatility.sql` (Multi-format `study_materials` columns + `user_material_progress`).
   - Run `supabase/site_access_logs.sql` (Authenticated site-visit logging table + RLS).
   - Run `supabase/public_platform_stats.sql` (Public stats RPC for `auth.html`).
   - *(Optional)* Run `supabase/cleanup_legacy_vault.sql` to clean orphaned legacy `Archive Initialization` / missing-file rows.
3. **Seed Exemplar Accounts (Optional / Demo Mode):**
   - Run `supabase/seed_exemplar_users.sql` in the Supabase SQL Editor to create or refresh `Aditya_4` and `Aryan_11` with 30-day historical telemetry.
4. **Deploy Edge Functions & Secrets:**
   - Configure `GEMINI_API_KEY` (and optional `GEMINI_REVIEW_MODEL` / `GEMINI_MODEL` / `ALLOWED_ORIGINS`) in Supabase Edge Function secrets.
   - Deploy all 4 functions: `npx supabase functions deploy review-material`, `award-badge`, `chat`, `rate-limit-check`.
5. **Seed Interactive Modules (once `vault_versatility.sql` is applied):**
   - Preview: `python scripts/seed_interactive_vault.py --dry-run`
   - Seed: set `SUPABASE_SERVICE_ROLE_KEY` and run `python scripts/seed_interactive_vault.py`
   - *(PDF seeding via `seed_vault_materials.py` and `seed_extra_vault_materials.py` is already live in Supabase with 1,085 approved PDFs.)*
6. **Rebuild & Verify Production Bundle (`dist/`):**
   - Check JS syntax on modified modules (`node --check js/math-models.js js/lab-charts.js js/math-carousel.js js/dashboard-lab.js js/dashboard-page.js js/navbar-component.js js/auth.js`).
   - Run `npm.cmd run build` on Windows PowerShell (or `npm run build` on POSIX) to bundle `js/vendor/supabase-js.js`, compile `css/tailwind.css`, and populate `dist/` before running `wrangler deploy`.
