# NeuroSync — Focus Shield & Shared Focus Goal Plan

**Status:** Planned (Awaiting implementation approval)  
**Feature:** Focus Timer Goal Popup + Automatic Friend Chat Shield  
**Confirmed Product Decisions:**
- **1A (Mandatory Goal):** Goal input is required before starting a focus session (with quick-fill preset chips including `"Deep Focus"` for fast start).
- **2A (Pause Behavior):** Friend chat remains locked while the timer is paused; `planned_end_at` is recalculated on resume, and chat unlocks only on **Reset** or **Complete** (with a 24h stale-pause safety cap).
- **3B (Always-On Shield + Warning):** Every focus session automatically activates the chat shield (no toggle), and the Goal Popup explicitly warns Friend 1 before starting that friends will see their goal and `HH:MM` end time and cannot message them until the session completes or is reset.
- **4A (Strict Block):** Zero chat messages and zero chat notifications are sent to Friend 1 while the Focus Shield is active, enforced both in UI and in Supabase Postgres.

---

## 1. End-to-End User Flow

### Friend 1 (Focus Timer — `html/dashboard.html` + `js/focus.js`)
1. Friend 1 picks a duration (or custom minutes) and clicks `#start-btn`.
2. If starting a fresh session (`!currentSessionId`), a **Focus Goal & Shield Modal** opens instead of starting immediately:
   - **Goal Input (Required):** Text input (`maxlength="120"`, trimmed non-empty validation) + quick-fill chips (`Deep Focus`, `Exam Prep`, `Problem Solving`, `Reading`).
   - **Focus Shield Warning Box:** Clearly informs Friend 1:
     > *Focus Shield Active: Once you start, your friends will see this goal and your end time (`HH:MM`). Incoming friend messages and chat notifications will be blocked until you complete or reset this session.*
   - **Actions:** `Start Focus` (validates goal, closes modal, begins timer & sync) and `Cancel` (keeps timer idle).
3. On **Pause** (`pauseFocusSession()`):
   - Updates `user_focus_status` to `is_paused = true` and stores `remaining_seconds` so friends see *"Focus Session (Paused)"* and messaging stays locked.
4. On **Resume** (`startFocusSession()` when `currentSessionId` exists):
   - Skips the Goal Modal, recalculates `planned_end_at = now() + remainingSeconds`, and updates `user_focus_status` (`is_paused = false`, new `planned_end_at`).
5. On **Reset** (`resetFocusSession()`) or **Complete** (`completeFocusSession()`):
   - Clears `user_focus_status` (`is_active = false` or deletes row), immediately unlocking chat for all friends via Realtime.

### Friend 2 (Social Chat — `html/social.html` + `js/social.js`)
1. **Sidebar Indicator (`loadChatFriends()`):**
   - Friends currently in an active focus session show a subtle `Focusing · HH:MM` (or `Focusing · Paused`) badge in `#chat-friends-list`.
2. **Opening Chat (`establishChatConnection()`):**
   - Checks Friend 1's row in `user_focus_status`.
   - When active (`is_active = true` and either `planned_end_at > now()` or `is_paused = true` within 24h):
     - Calls `setChatControlsEnabled(false)` (locks `#chat-text-input`, `#chat-send-btn`, `#chat-attachment-btn`, `#chat-emoji-btn`).
     - Displays a **Focus Shield Banner** inside `#chat-active-view` right above the composer:
       - Header: `Focus Shield Active — Until HH:MM` (local timezone via `Intl.DateTimeFormat` / `toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })`) or `Focus Session Paused`.
       - Reflected Goal: Friend 1's sanitized goal text (rendered via `textContent` to prevent XSS).
       - Helper text: *"Messages are paused so they can stay focused."*
3. **Live Auto-Unlock & Lock:**
   - Subscribes to Supabase Realtime `postgres_changes` on `user_focus_status` filtered by `user_id=eq.${friendId}`.
   - Also sets a client-side `setTimeout` up to `planned_end_at` so the UI unlocks cleanly at `HH:MM` even if Friend 1's browser went offline.
4. **Hard Block on Send (`transmitChatMessage()`):**
   - Re-checks active focus state before uploading attachments or inserting into `chat_messages`.
   - If the database trigger rejects an insert (`FOCUS_SHIELD_ACTIVE`), displays a clear toast and re-locks the composer.

---

## 2. Database & Security Design (`supabase/focus_shield.sql`)

### Table Changes
1. **`public.focus_sessions`** (add historical goal storage):
   ```sql
   ALTER TABLE public.focus_sessions
     ADD COLUMN IF NOT EXISTS goal TEXT;
   ```
   - `protect_focus_session_completion()` in `supabase/security_hardening_v2.sql` allows setting `goal` on `INSERT` without interfering with server-controlled `completed`, `duration_minutes`, `start_time`, or `xp_awarded`.

2. **`public.user_focus_status`** (real-time friend-visible active state):
   - Columns:
     - `user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE`
     - `session_id UUID REFERENCES public.focus_sessions(id) ON DELETE SET NULL`
     - `goal TEXT NOT NULL` (check `char_length(trim(goal)) BETWEEN 1 AND 120`)
     - `is_active BOOLEAN NOT NULL DEFAULT true`
     - `is_paused BOOLEAN NOT NULL DEFAULT false`
     - `planned_end_at TIMESTAMPTZ NOT NULL`
     - `remaining_seconds INTEGER`
     - `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`
   - **RLS Policies:**
     - `SELECT` (authenticated): `auth.uid() = user_id` OR `EXISTS (SELECT 1 FROM public.friendships f WHERE f.status = 'accepted' AND ((f.sender_id = auth.uid() AND f.receiver_id = user_focus_status.user_id) OR (f.receiver_id = auth.uid() AND f.sender_id = user_focus_status.user_id)))`
     - `INSERT` / `UPDATE` / `DELETE` (authenticated): `auth.uid() = user_id`
   - **Realtime Publication:** `ALTER PUBLICATION supabase_realtime ADD TABLE public.user_focus_status;` (if not already `FOR ALL TABLES`).

### Server-Side Enforcement (Cannot Be Bypassed via Client/API)
1. **Helper Function `public.is_user_in_focus_shield(p_user_id UUID)`:**
   - `SECURITY DEFINER`, returns `BOOLEAN`:
     ```sql
     SELECT EXISTS (
       SELECT 1
       FROM public.user_focus_status ufs
       WHERE ufs.user_id = p_user_id
         AND ufs.is_active = true
         AND (
           (ufs.is_paused = false AND ufs.planned_end_at > now())
           OR (ufs.is_paused = true AND ufs.updated_at > now() - interval '24 hours')
         )
     );
     ```
2. **Trigger on `public.chat_messages` (`BEFORE INSERT`):**
   - If `public.is_user_in_focus_shield(NEW.receiver_id)` is true, `RAISE EXCEPTION 'FOCUS_SHIELD_ACTIVE: Recipient is currently in a focus session.' USING ERRCODE = 'P0001';`.
3. **Trigger / Policy Guard on `public.notifications` (`BEFORE INSERT`):**
   - If `NEW.type = 'chat'` and `public.is_user_in_focus_shield(NEW.user_id)` is true, reject insert (consistent with strict block `4A`).
4. **Update `public.complete_focus_session(session_id UUID)`:**
   - Inside the existing `SECURITY DEFINER` RPC (from `supabase/security_hardening_v2.sql`), clear `public.user_focus_status` (`DELETE FROM public.user_focus_status WHERE user_id = v_uid;`) when the session completes.

---

## 3. File-by-File Implementation Breakdown

| File | Agent | Changes |
| :--- | :--- | :--- |
| `supabase/focus_shield.sql` | `database-architect` + `security-auditor` | New migration adding `focus_sessions.goal`, `user_focus_status` table + friend-scoped RLS, `is_user_in_focus_shield()`, `chat_messages` + `notifications` insert guards, and updated `complete_focus_session()`. |
| `html/dashboard.html` | `frontend-specialist` | Add Focus Goal & Shield Warning modal (`#focus-goal-modal`) matching NeuroSync's existing brutalist/dark HUD design and CSP (`script-src 'self'`). |
| `js/focus.js` | `frontend-specialist` | Intercept fresh `startFocusSession()` with goal modal; sync `user_focus_status` on start, pause, resume, reset, and completion; restore active `user_focus_status` sync cleanly. |
| `html/social.html` | `frontend-specialist` | Add `#chat-focus-shield-banner` inside `#chat-active-view` above `#chat-input-area` (or composer wrapper) showing `HH:MM` end time and Friend 1's goal. |
| `js/social.js` | `frontend-specialist` | Fetch friends' `user_focus_status` in `loadChatFriends()`; apply/remove lock + banner in `establishChatConnection()`; subscribe to Realtime `user_focus_status` changes + local expiry timer; handle `FOCUS_SHIELD_ACTIVE` error in `transmitChatMessage()`. |
| `dist/` (`npm run build`) | `test-engineer` / verification | Run `npm run build` (`build:css` + `build.js`) and verify CSP compliance, JS syntax, and end-to-end flows. |

---

## 4. Edge Cases & Invariants Checklist
- **XSS Safety:** Friend 1's goal text must ONLY be inserted via `.textContent` (never `innerHTML`), and validated client + server-side (`1..120` chars).
- **Attachment Upload Guard:** `transmitChatMessage()` must verify Friend 1 is not in Focus Shield *before* uploading files to the `chat-attachments` storage bucket so orphaned files aren't uploaded when a message is blocked.
- **Stale Tab / Refresh on Friend 1:** If Friend 1 closes the dashboard tab while running, `planned_end_at > now()` auto-expires the shield at `HH:MM`. If paused and abandoned, the 24h cap prevents permanent chat lockout.
- **Multiple Tabs:** If Friend 1 already has an active session and opens another tab, clicking Reset or Complete clears `user_focus_status` cleanly for that `user_id`.
- **Same-Account / Self-Chat:** Social chat only connects to accepted friends (`friendId !== myProfile.id`).
