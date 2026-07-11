# Product Requirement Document (PRD) — Rate Limiting Extension

This document outlines the product requirements and technical tasks for implementing rate limiting across the NeuroSync system. It is designed to be parsed and executed iteratively by the developer agent loop.

---

## 1. Problem Statement & Objectives

Currently, NeuroSync's endpoints lack robust rate-limiting controls. This exposes authentication routes to brute-force and credential-stuffing attacks, public routes to Denial-of-Service (DoS) abuse, and authenticated APIs to potential resource exhaustion.

### Goal
Implement a tiered, configurable rate-limiting system that dynamically protects endpoints based on their function, utilizing IP-based and account-based checks, and introduces exponential backoff for security-critical routes.

---

## 2. System Tiers & Rules

| Endpoint Type | Classification | Tracking Keys | Default Limit (Configurable) | Behavior on Exceeded Limit |
| :--- | :--- | :--- | :--- | :--- |
| **Authentication** | Strict | Per-IP + Per-Account | 5 attempts per 15 minutes | **Exponential Backoff** (Increasing response delay) |
| **Public Endpoints** | Moderate | Per-IP | 60 requests per hour | **HTTP 429** (Too Many Requests) |
| **Authenticated User Actions** | Loose | Per-User (UID) | 300 requests per 15 minutes | **HTTP 429** (Too Many Requests) |

---

## 3. Key Design Requirements

### 3.1. Exponential Backoff (No Hard Lockout)
For authentication routes (e.g. login, signup, password reset), exceeding limits must trigger a delayed response rather than a hard account lockout.
*   **Backoff Formula:** Delay ($D$) is calculated based on the number of failed attempts ($n$):
    $$D = \text{base\_delay} \times (\text{multiplier})^{n-1}$$
*   **Configurability:** The base delay (e.g., $1000\text{ms}$), multiplier (e.g., $2$), and max delay (e.g., $30000\text{ms}$) must be configurable.

### 3.2. Configurability
All thresholds, time windows, and backoff constants must be loaded dynamically from configuration sources (e.g. environment variables or `.env` files). No rate-limiting values should be hardcoded in route handlers.

---

## 🛠️ Implementation Task List (Ralph Loop)

The following checklist guides the automated agent loop through sequential implementation phases.

### Phase 1: Setup & Configuration
- [ ] **Task 1.1:** Add rate limit configurations to the environment configuration.
  - *Verification:* Verify config object exposes `AUTH_LIMIT_IP`, `AUTH_LIMIT_ACCOUNT`, `PUBLIC_LIMIT_IP`, `AUTH_BACKOFF_BASE_MS`, and `AUTH_BACKOFF_MULTIPLIER` correctly without defaults hardcoded inside business logic.
- [ ] **Task 1.2:** Install or set up tracking storage (e.g., memory cache, database-backed log, or cloud KV store depending on runtime environment).
  - *Verification:* Run a sanity check script to verify store read/write speed and expiration capabilities.

### Phase 2: Core Rate Limiting Middleware
- [ ] **Task 2.1:** Implement rate-limiting check function that checks current count against config threshold.
  - *Verification:* Execute test assertions verifying correct boolean returns for below-limit, at-limit, and above-limit request sequences.
- [ ] **Task 2.2:** Implement the exponential backoff calculation and throttle middleware/handler.
  - *Verification:* Verify response times increase exponentially (e.g. 1s -> 2s -> 4s) upon consecutive failures.

### Phase 3: Route Integration
- [ ] **Task 3.1:** Apply strict auth rate limiting to authentication handlers (login, signup, password reset).
  - *Verification:* Verify login attempts from same IP/account trigger backoff delay.
- [ ] **Task 3.2:** Apply moderate rate limiting to all public endpoints.
  - *Verification:* Run a curl loop simulation to exceed 60 requests and assert HTTP 429 is returned.
- [ ] **Task 3.3:** Apply loose rate limiting to authenticated user actions.
  - *Verification:* Verify regular user operations are not impacted by normal usage but blocked if they exceed the high threshold.

### Phase 4: Final Audits & Performance Validation
- [ ] **Task 4.1:** Verify rate-limiting overhead does not adversely affect Core Web Vitals or API response latency.
  - *Verification:* Run `checklist.py` and verify all tests pass.
Rate limiting C
Add rate Limiting appropriate to each endpoint type: stricter Limits
on authentication routes (eg. login, signup, password reset).
maderate limits on public endpoints, and looser limits on
authenticated user actiors.
For auth routes, use a combination of per-IP and per-account limits
with exponential backoff rather than a hard lockout.
Make all thresholds configurable, not hardcoded.