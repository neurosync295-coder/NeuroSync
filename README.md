# NeuroSync

Cognitive performance, focus tracking, and CBSE/NCERT study vault built with Vanilla ES6+ JavaScript, Tailwind CSS, and Supabase (PostgreSQL, Auth, RLS, Storage, Edge Functions), deployed on Cloudflare Workers.

---

## Architecture & Tech Stack

| Layer | Technology | Details |
| :--- | :--- | :--- |
| **Frontend** | Vanilla ES6+ (ESM), HTML5, Tailwind CSS | **Obsidian Stream** design system (`#0D0D0E` dark / `#FAFAFA` light, `#F97316` Signal Orange accents, zero purple/violet). |
| **Build** | Node.js (`build.js`) + Tailwind CLI | Minifies `css/tailwind.css`, bundles `@supabase/supabase-js` locally into `js/vendor/supabase-js.js` (supporting `script-src 'self'`), and outputs `dist/`. |
| **Backend** | Supabase | PostgreSQL with Row-Level Security (RLS), Auth + Google OAuth, `study-materials` Storage bucket, and Deno Edge Functions. |
| **Hosting** | Cloudflare Workers (`wrangler.jsonc`) | Serves `dist/` with strict CSP, HSTS, `X-Frame-Options: DENY`, and `nosniff` headers via `_headers`. |

---

## Core Modules & Features

### 1. Study Vault & Multi-Format Learning
- **Pages & Scripts**: `html/study-library.html`, `js/study-library.js`, `js/vault-interactive.js`, `supabase/vault_versatility.sql`
- **Content Coverage**:
  - **PDF Archive**: 1,065 PDFs in the `study-materials` Storage bucket across Classes 9–12 (`9th`: 176, `10th`: 187, `11th`: 346, `12th`: 356) spanning Notes, Chapter Wise Questions, Formula Sheets, Practice Papers, PYQs, NCERT Exemplar & HOTS, Case Study & Assertion-Reasoning, Mind Maps, Syllabus Blueprints, and Practicals.
  - **Interactive Quizzes & Flashcard Decks**: Structured JSON payloads (`resource_type`: `'quiz' | 'flashcards'`) stored in `public.study_materials` alongside `tags`, `difficulty` (`foundation`, `core`, `hots`), and `estimated_minutes`. Seeded with 11 starter CBSE/NCERT modules across Classes 9–12 via `scripts/seed_interactive_vault.py`.
- **Filter & Progress Strip**: Filter by `ALL_ARCHIVE`, `PDF_NOTES`, `QUIZZES`, `FLASHCARDS`, `BOOKMARKED`, or `REVISED`, with live `BOOKMARKED` and `REVISED` counters for signed-in users.
- **In-App Interactive Players (`js/vault-interactive.js`)**:
  - **Quiz Runner**: Multi-choice chapter quiz player with instant answer feedback, explanations, results breakdown, retry support, best-score tracking (`last_quiz_score`), and one-click revision marking.
  - **Flashcard Deck Player**: Active-recall flip cards (click, `Space`, or `Enter` to flip; `ArrowLeft`/`ArrowRight` to navigate), optional hints, per-card "Got It" mastery counter, shuffle, and Mark Deck Revised.
  - **AI Quick Preview Modal**: Displays `ai_summary` (with `description` fallback), structured `ai_report` takeaways, `ai_confidence`, metadata tags, and Bookmark / Revised / Focus actions.
- **Per-User Progress (`public.user_material_progress`)**:
  - Persists `is_bookmarked`, `is_revised`, `last_quiz_score`, and `revised_at` per `(user_id, material_id)` with strict owner-only RLS (`anon` revoked).
  - Applies to all materials registered in `public.study_materials` (PDFs, quizzes, and flashcard decks).
- **Safe Storage URL Normalization (`js/utils.js`)**:
  - `normalizeSupabaseStorageUrl()` and `getSafeStoragePublicUrl()` apply RFC-3986 percent-encoding to path segments (such as apostrophes in `Pyq's/` -> `Pyq%27s/`, parentheses, and spaces) so legitimate Supabase Storage files pass `isSafeSupabaseUrl()` without weakening injection checks.

### 2. Focus PDF Reader, Floating Timer & Focus Shield
- **Scripts & SQL**: `js/vault-focus-reader.js`, `js/focus.js`, `supabase/focus_shield.sql`
- **In-App Focus PDF Reader**:
  - Clicking **FOCUS** on any PDF card (or **FOCUS READER** in its Quick Preview modal) opens a full-screen embedded PDF reader (`iframe` permitted via `frame-src` CSP) with `MARK REVISED` and `NEW TAB` controls.
- **Draggable Floating Timer Pill (`#vault-focus-pill`)**:
  - Slides anywhere within the viewport via mouse or touch Pointer Events, isolates iframe pointer events during drags, persists its coordinates in `localStorage`, and displays the live `MM:SS` countdown plus status indicator.
- **Pop-Out Timer Window (`#vault-focus-popout`)**:
  - Clicking the pill opens a compact settings window anchored inside viewport bounds containing:
    - Editable **Session Goal** (pre-filled with `Study <Subject>: <Title>`, max 120 chars)
    - Duration presets (`15M`, `25M`, `30M`, `45M`) and custom duration (`1`–`1440` min)
    - **Start / Pause / Resume / Reset** controls
    - **Sound Chime** toggle and **Fullscreen** reader toggle
  - **30-Second Auto-Collapse**: Any interaction inside the pop-out resets a 30-second idle timer; after 30 seconds of inactivity, the pop-out collapses back into the draggable pill while the countdown keeps running.
- **Focus Shield & Dashboard Deep-Linking**:
  - Starting or pausing a session syncs `public.focus_sessions` and `public.user_focus_status`, locking incoming friend chat messages and showing your active goal and planned end time to accepted friends.
  - Clicking **FOCUS** on Quizzes or Flashcard Decks opens `/html/dashboard.html?focusGoal=...#focus-timer`, pre-filling the Dashboard Focus Goal modal.

### 3. XP Rewards, Levels & Badges
- **Scripts & SQL**: `js/rewards.js`, `supabase/rewards_and_badges.sql`, `supabase/security_hardening_v2.sql`
- **Focus Session XP**:
  - Both the Dashboard timer and the Focus PDF Reader floating timer award **1 XP per completed minute** (minimum 1 XP, capped at 120 XP per session).
  - Completion is verified server-side by `complete_focus_session()` (requires >= 90% of target duration and >= 30 seconds elapsed on `get_server_time()`) before `add_points('focus')` updates `public.rewards.total_points`, recalculates `avatar_level` (Levels 1–7), and triggers `checkAndAwardBadges()`.
  - Resetting or exiting an unfinished session deletes the incomplete session and awards 0 XP.

### 4. AI Material Moderation Pipeline
- **Files**: `supabase/vault_review_system.sql`, `supabase/functions/review-material/index.ts`, `html/upload-material.html`, `js/upload.js`, `html/admin-dashboard.html`, `js/admin-dashboard.js`
- **3-Way Hybrid Gemini Review**:
  - **Pass (`ai_confidence >= 85`, 0 flags)**: Auto-published to the target Vault folder (`status = 'approved'`), XP awarded, student notified.
  - **Needs Review (`50–84` or minor warnings)**: Held in `pending` with the Gemini audit report for Admin inspection.
  - **Decline (`< 50`, wrong subject/class, spam, or invalid PDF)**: Rejected, temporary Storage upload deleted, student notified with reason.
  - Moderation (`SELECT` pending/rejected, `UPDATE`, `DELETE`, Storage management, and `admin_award_points()`) is restricted to Admins (`public.is_admin()`).

### 5. Additional Platform Modules
- **Dashboard & Analytics**: `html/dashboard.html`, `html/dashboard-lab.html`
- **Mood Tracker & Neural Assistant**: `html/mood-selection.html`, `js/mood.js`
- **Social, Friends & Chat**: `html/social.html`, `js/social.js`, `supabase/functions/chat/index.ts`
- **Profile, Rewards, Feedback & Staff**: `html/profile.html`, `html/rewards.html`, `html/feedback.html`, `html/feedback-admin.html`, `html/teacher-dashboard.html`, `html/admin-login.html`, `html/auth.html`, `html/about.html`, `html/theme.html`

---

## Security & Secret Hygiene

- **Git History & Guardrails**:
  - Scrubbed legacy Firebase/Google API keys from all commits across `main` and `Syncs`.
  - `.gitignore` blocks `.env`, `.env.*` (keeping `.env.example`), `js/config.js`, `google-services.json`, `GoogleService-Info.plist`, `*firebase-adminsdk*.json`, `service-account*.json`, `keystore.properties`, and key/keystore files (`*.jks`, `*.keystore`, `*.p12`, `*.pfx`, `*.pem`, `*.key`).
  - Local `.git/hooks/pre-commit` blocks staging sensitive credential files, Google/GitHub/AWS/Stripe keys, private keys, and Supabase `service_role` JWTs (while permitting client-side `anon` JWTs).
- **Database Hardening**:
  - Strict RLS across user tables, `user_material_progress`, `user_focus_status`, `study_materials`, and `storage.objects`.
  - Only the public Supabase `anon` key is exposed in client code (`js/supabase.js`); `SUPABASE_SERVICE_ROLE_KEY` is kept strictly in `.env` or Edge Function secrets.

---

## Setup, Build & Deployment

### Prerequisites
- Node.js 20+
- Python 3.12+ (with `requests` for seeding scripts)
- Supabase project + Cloudflare Wrangler CLI (for deployment)

### 1. Local Environment
Copy `.env.example` to `.env` and populate your private keys (never commit `.env`):
```env
SUPABASE_URL=https://wpluzesjitwmklpwvqlv.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key_here
ADMIN_USER_ID=your_admin_user_id_here
```

### 2. Install, Build & Deploy
```powershell
npm install
npm run build        # Use npm.cmd run build if PowerShell script execution policy blocks npm.ps1
npm run deploy       # Deploys dist/ via wrangler deploy
```

### 3. Supabase CLI Access (from Claude Code)

The Supabase CLI v3.6.0 is installed at `~/.local/bin/supabase`.

```bash
# View database tables and schema
~/.local/bin/supabase db remote list

# Deploy migrations
~/.local/bin/supabase db push

# Deploy edge functions
~/.local/bin/supabase functions deploy award-badge
~/.local/bin/supabase functions deploy chat
~/.local/bin/supabase functions deploy rate-limit-check
~/.local/bin/supabase functions deploy review-material
```

**Note:** Create `.env` from `.env.example` with your `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `ADMIN_USER_ID` for CLI operations.

### 5. Supabase SQL Migrations
Apply SQL scripts in the Supabase SQL Editor as needed:

| Script | Purpose |
| :--- | :--- |
| `supabase/focus_shield.sql` | `focus_sessions.goal`, `user_focus_status`, friend-only Focus Shield RLS, `complete_focus_session()`, `get_server_time()`. |
| `supabase/vault_review_system.sql` | AI review columns (`ai_verdict`, `ai_confidence`, `ai_summary`, `ai_report`), Admin-only moderation RLS, Storage policies. |
| `supabase/vault_versatility.sql` | Multi-format `study_materials` columns (`resource_type`, `interactive_payload`, `tags`, `difficulty`, `estimated_minutes`) + `user_material_progress` table. |
| `supabase/cleanup_legacy_vault.sql` | Read-only audit + idempotent cleanup for empty `"Archive Initialization"` rows and orphaned legacy PDF rows missing from Storage. |
| `supabase/security_hardening_v2.sql` | Rate-limit lockdown and server-verified `add_points()` XP enforcement. |

### 6. Vault Seeding Scripts
All Python seeders accept `SUPABASE_SERVICE_ROLE_KEY` from the environment (and `scripts/seed_interactive_vault.py` automatically loads `.env`):
```powershell
# Preview interactive quizzes & flashcard decks without writing to Supabase
python scripts/seed_interactive_vault.py --dry-run

# Seed interactive quizzes & flashcard decks
python scripts/seed_interactive_vault.py

# Seed PDF study modules (Classes 9-12) and extra modules
python scripts/seed_vault_materials.py
python scripts/seed_extra_vault_materials.py
```

---

## Legacy Cleanup Summary
- Removed unused root/docs migration files: `build.py` (replaced by `build.js`), `replace.py`, `replace_html.py`, `update_index.py`, and `docs/score.page`.
- Added `supabase/cleanup_legacy_vault.sql` to audit and clean up 6 empty `"Archive Initialization"` rows, 8 legacy `10th/Maths/*` rows missing from Storage, and optionally 12 synthetic `Exemplar/` demo rows from `supabase/seed_exemplar_users.sql`.
