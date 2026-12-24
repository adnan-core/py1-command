# PY1 Command — MBBS Phase I Personal Study Center

Standalone static web app built for **MTMC Jamshedpur · MBBS Batch 2026 (Batch B1)**. Zero backend required — all marks, competency mastery, notes, class check-offs, and attendance are stored privately in `localStorage` with JSON backup export/import.

## What's Inside
- **632 Official NMC CBME 2024 Competencies** (`AN` 413 · `PY` 136 · `BC` 83) extracted from *Guidelines for Competency Based Medical Education (CBME) Curriculum 2024* (12 Sep 2024), with Topic, Domain, Level, Core status, TLM, and Assessment metadata.
- **Official MTMC Class Schedule (Oct – Dec 2026)** auto-filtered for **Batch B1** (switchable in Data settings), with clickable CBME code chips and Pre-Read / Done checkboxes.
- **KMC / MAHE Exam Pattern & PYQ Bank (1,240 questions)** across Anatomy (17 papers, 2021–2024), Physiology (26 papers, 2020–2024), and Biochemistry (12 papers, 2020–2024), ranked into `HOT` (3×+), `WARM` (2×), and `COLD` (1×).
- **Standalone Readiness Engine & Marks Logger**: tracks FA, PCT, Sessional, Viva, OSPE, Practical, and self-quiz scores against official NMC passing cutoffs (`≥40%` separate, `≥50%` aggregate, `≥75%/80%` attendance), detects weak topic tags, and ranks your next study moves automatically.
- **Optional Cross-Device Cloud Sync (Supabase)**: offline-first `localStorage` with automatic debounced sync across phone & laptop via your own private Supabase project + RLS (`supabase_setup.sql`).
