# NeuroSync Security & Compliance Checklist

This checklist catalogs the security controls, validation engines, and information leakage prevention features implemented in this session.

---

## ⏱️ 1. Tiered Rate Limiting (Brute Force Protection)
Prevents API flooding, rapid clicks, credential stuffing, and brute force attacks.

- [x] **Centralized Configuration**: Defined thresholds in [rate-limit-config.js](file:///c:/Users/Admin/Documents/Projects/NeuroSync/js/rate-limit-config.js) (no hardcoded limits in code).
- [x] **Sliding Window Counters**: Implemented timestamp arrays saved in browser `localStorage`.
- [x] **Dual Authentication Gates (AUTH)**: Checks both per-IP (browser fingerprint) and per-account (email) to stop distributed dictionary attacks.
- [x] **Exponential Backoff**: Login/Signup failure count increases delay dynamically (resets on success).
- [x] **User Guidance**: Blocks actions with human-friendly messages displaying exactly how long to wait.
- [x] **Tier Placements**:
  - **AUTH**: Strictest (15-min window, 5/IP, 3/account, exponential backoff).
  - **PUBLIC**: Moderate (1-min window, 30 req, linear backoff).
  - **AUTHENTICATED**: Looser (1-min window, 60 req, linear backoff).

*Files Protected:* [auth.js](file:///c:/Users/Admin/Documents/Projects/NeuroSync/js/auth.js), [index.js](file:///c:/Users/Admin/Documents/Projects/NeuroSync/js/index.js), [social.js](file:///c:/Users/Admin/Documents/Projects/NeuroSync/js/social.js), [profile.js](file:///c:/Users/Admin/Documents/Projects/NeuroSync/js/profile.js), [feedback.js](file:///c:/Users/Admin/Documents/Projects/NeuroSync/js/feedback.js), [upload.js](file:///c:/Users/Admin/Documents/Projects/NeuroSync/js/upload.js), [mood.js](file:///c:/Users/Admin/Documents/Projects/NeuroSync/js/mood.js).

---

## 🛡️ 2. Strict Input Validation (Injection Protection)
Rejects invalid data on the client side before committing queries to the database.

- [x] **Reject, Don't Sanitize**: Implemented in [input-validator.js](file:///c:/Users/Admin/Documents/Projects/NeuroSync/js/input-validator.js) to reject matching failures rather than cleaning inputs silently.
- [x] **Centralized Schemas**: Defines 10 schemas covering:
  - `AUTH_LOGIN` / `AUTH_SIGNUP` (RFC 5322 email format, 6+ password characters, name character-checks).
  - `PROFILE` (Username `[a-zA-Z0-9_]{3,20}`, age 5-120 integer, whitelist role and class enums, valid photo URL).
  - `FEEDBACK` (Subject/message length, type enums, rating 1-5).
  - `UPLOAD` / `ADMIN_EDIT` (Title, description length limits, class level/type enums).
  - `COMMENT` (Name format, text length, alphanumeric post reference).
  - `CHAT_MESSAGE` (Character counts).
  - `MOOD` (Enum whitelist protection).
  - `SEARCH_QUERY` (Alphanumeric restrictor to prevent SQL injection in usernames/UID search).
- [x] **Control Character Rejection**: Explicitly rejects strings containing null bytes (`\x00`) or control characters.

---

## 📁 3. File Upload Safety (Malicious Code Prevention)
Ensures files uploaded to static storage cannot compromise server or client environments.

- [x] **Extension Whitelists**: Restricts uploads to permitted extensions only (PDF for documents, JPG/PNG/WEBP/GIF for images).
- [x] **Banned Scripting Formats**: Specifically blocks script and executable formats (`.html`, `.js`, `.exe`, `.bat`, `.sh`, `.php`, etc.) to prevent XSS and payload downloads.
- [x] **MIME-to-Extension Matching**: Cross-references `file.type` against the file's actual extension (rejects if a user attempts to spoof an `.exe` file as `application/pdf`).
- [x] **Size Restrictions**: Restricts files to safe limits (5MB for photos, 10MB for chat, 50MB for study materials).
- [x] **Storage Isolation**: Stores all uploads in cloud buckets hosted outside the application domain, preventing execution inside the app.

*Files Protected:* [upload.js](file:///c:/Users/Admin/Documents/Projects/NeuroSync/js/upload.js), [social.js](file:///c:/Users/Admin/Documents/Projects/NeuroSync/js/social.js), [profile.js](file:///c:/Users/Admin/Documents/Projects/NeuroSync/js/profile.js).

---

## ❌ 4. Error Sanitization (Information Leakage Protection)
Prevents database structure leakage, schema disclosures, paths, and stack trace exposures.

- [x] **Centralized Mapping**: Implemented `getFriendlyErrorMessage` inside [input-validator.js](file:///c:/Users/Admin/Documents/Projects/NeuroSync/js/input-validator.js).
- [x] **Secure Logging**: Logs the full error stack trace using `console.error` for developer diagnostics.
- [x] **Generic Messaging**: Detects sensitive words and returns generic messages:
  - Row Level Security (RLS) policies ➔ `Access Denied: You do not have permission...`
  - Unique conflicts / duplicate key errors ➔ `Validation Conflict: This registry already exists...`
  - Fetch / network failures ➔ `Network connection failure...`
  - JWT / Expired session issues ➔ `Authentication failure...`

---

## 🔑 5. Secrets & Environment Configuration
Prevents API keys, passwords, and private tokens from leaking into Git or public builds.

- [x] **Git Protection**: Verified `.env` is listed in [.gitignore](file:///c:/Users/Admin/Documents/Projects/NeuroSync/.gitignore) to protect local keys.
- [x] **Local Dev Protection**: Refactored developer utility scripts to read from `process.env` (via `dotenv`) rather than hardcoding placeholders.
- [x] **Environment Template**: Created [.env.example](file:///c:/Users/Admin/Documents/Projects/NeuroSync/.env.example) detailing the exact environment parameters required.
- [x] **Client-Side Verification**: Confirmed client keys are limited to public `anon` JWT tokens (protected by database RLS rules).

---

## 📦 6. Dependency Vulnerability Upgrades
Removes packages with known vulnerabilities from the dependencies list.

- [x] **Root Clean**: Upgraded `wrangler` to `^4.110.0` (zero vulnerabilities remaining).
- [x] **Functions Clean**: Upgraded `firebase-admin` to `^12.7.0`, `firebase-functions` to `^6.3.0`, and `cloudinary` to `^2.10.0` (all critical/high-severity vulnerabilities eliminated).
