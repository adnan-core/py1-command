# PY1 Command — MBBS Phase I Personal Study Center

Standalone static PWA built for **MTMC Jamshedpur · MBBS Batch 2026 (Batch B1)**. Zero backend required — all marks, competency mastery, notes, class check-offs, study logs, snoozes, and attendance are stored privately in `localStorage` with JSON backup export/import, local snapshot rollback, and offline service worker support.

## What's Inside
- **632 Official NMC CBME 2024 Competencies** (`AN` 413 · `PY` 136 · `BC` 83) extracted from *Guidelines for Competency Based Medical Education (CBME) Curriculum 2024* (12 Sep 2024), with Topic, Domain, Level, Core status, TLM, Assessment metadata, and Practical/Histology drill filters.
- **Official MTMC Class Schedule (Oct – Dec 2026) & Academic Calendar (2026–2027)** auto-filtered for **Batch B1** (switchable in Data settings), with clickable CBME code chips, Pre-Read / Done checkboxes, vacation detection, and RFC 5545 **`.ics` calendar export** (timed `Asia/Kolkata` classes + exam reminders).
- **KMC / MAHE Exam Pattern & PYQ Bank (1,240 questions)** across Anatomy (17 papers, 2021–2024), Physiology (26 papers, 2020–2024), and Biochemistry (12 papers, 2020–2024), ranked into `HOT` (3×+), `WARM` (2×), and `COLD` (1×), with built-in **PYQ practice timer** and taught-chapter scoping (`taughtScopeOnly`).
- **Adaptive Daily Priority To-Do & Spaced Recall Engine**:
  - `SSS–E` priority grades with an `AN` / `PY` / `BC` diversity mixer and `Mix` / `AN` / `PY` / `BC` subject focus queues.
  - **Auto `L0→L4` spaced recall** (`3d → 7d → 14d → 30d`, tightened on pass-risk subjects) on task completion with clean **Undo** restoring prior mastery/PYQ/revision state.
  - **Snooze & Wake List** (1–7d or custom date), **Log Studied** quick modal, and task breakdown popups matching related CBME competencies & PYQs.
  - **12-week Activity Heatmap** & 30-day subject balance tracker.
- **Upcoming Exam Analyzer & Sprint Planner**: hybrid matching (CBME topics, code ranges, and keywords), daily pacing math, and a vacation-to-sessional sprint plan ending before your target exam.
- **Standalone Readiness Engine & Marks Logger**: tracks FA, PCT, Sessional, Viva, OSPE, Practical, and self-quiz scores against official NMC passing cutoffs (`≥40%` separate, `≥50%` aggregate, `≥75%/80%` attendance), detects weak topic tags, and ranks your next study moves automatically.
- **Installable Offline-First PWA**: includes `manifest.webmanifest`, icon suite, and network-first service worker (`sw.js`) for reliable mobile/desktop offline use.
- **Optional Cross-Device Cloud Sync (Supabase)**: offline-first `localStorage` with automatic debounced sync and anti-wipe safety guards via your own private Supabase project + RLS (`supabase_setup.sql`).

## Data Protection Notes
- Local 3-slot snapshot ring + best-backup safeguard protect against accidental wipes or imports.
- Static assets are cache-busted via query versions (`?v=...`) and `CACHE_NAME` in `sw.js`.
- Note: if publishing a fork with Supabase credentials, consider disabling open signups in Supabase Auth after creating your personal account.
