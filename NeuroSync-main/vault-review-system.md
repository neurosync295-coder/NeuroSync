# NeuroSync — Gemini 3-Way Hybrid PDF Reviewing System Plan

**Status:** Implementing  
**Confirmed Decisions:**
- **1A (3-Way Hybrid Gemini Auto-Reviewer):**
  - **PASS (`confidence >= 85`, 0 factual/metadata/safety flags):** Auto-published to the target Vault folder, `status = 'approved'`, `+10` XP awarded, student notified.
  - **NEEDS_HUMAN_REVIEW (`50–84` or minor uncertainty/legibility warning):** Held as `pending` with Gemini's AI Verification Report attached for Admin inspection.
  - **DECLINE (`confidence < 50`, wrong subject/class, misinformation, spam, or unsafe/corrupted PDF):** Auto-declined, temporary Storage file deleted, student notified with exact reason.
- **2B (Admins Only):** Human review, override, approval, and rejection are strictly restricted to `Admin` role (`admin-dashboard.html` + Supabase RLS).

---

## Architecture & Files

| Layer | File | Purpose |
| :--- | :--- | :--- |
| **DB & RLS** | `supabase/vault_review_system.sql` | Adds AI audit & review columns (`ai_verdict`, `ai_confidence`, `ai_summary`, `ai_report`, `target_folder`, `rejection_reason`, `reviewed_by`, `reviewed_at`) and locks moderation RLS + Storage + `admin_award_points` to `is_admin()`. |
| **AI Reviewer** | `supabase/functions/review-material/index.ts` | Downloads uploaded PDF (`<= 10 MB`), verifies `%PDF` header, calls Gemini multimodal PDF audit with strict JSON schema + prompt-injection defense, executes 3-way routing (`submit` mode) or re-audit (`audit` mode). |
| **Storage Routing** | `js/utils.js`, `js/input-validator.js` | Aligns `reorganizeMaterialStorage()` with `<9th..12th>/<Folder>/<Subject>/...` Vault layout and supports all 10 Vault folders in validation schemas. |
| **Student Flow** | `html/upload-material.html`, `js/upload.js` | Adds Vault folder/type picker, invokes `review-material` after upload, renders 3-way feedback (`Published`, `Queued for Admin`, `Declined + Reason`), and adds a **My Submissions** status tracker. |
| **Admin Workspace** | `html/admin-dashboard.html`, `js/admin-dashboard.js`, `_headers` | Adds split-screen **Review Workspace** (embedded PDF viewer + Gemini Audit Report + Re-run AI Audit + Editable Metadata + Destination Folder Picker + Verification Checklist + Pass to Public / Decline with Reason). |
| **Teacher Lock** | `html/teacher-dashboard.html`, `js/teacher-dashboard.js` | Updates Teacher dashboard to reflect Admin-only Vault verification policy. |
