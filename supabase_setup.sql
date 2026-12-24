-- PY1 Command — Supabase Cloud Sync Schema
-- Run this once in your Supabase project: Dashboard -> SQL Editor -> New query -> Run

create table if not exists public.py1_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.py1_state enable row level security;

-- Drop old policies if re-running
drop policy if exists "py1_select_own" on public.py1_state;
drop policy if exists "py1_insert_own" on public.py1_state;
drop policy if exists "py1_update_own" on public.py1_state;
drop policy if exists "py1_delete_own" on public.py1_state;

create policy "py1_select_own"
  on public.py1_state for select
  using (auth.uid() = user_id);

create policy "py1_insert_own"
  on public.py1_state for insert
  with check (auth.uid() = user_id);

create policy "py1_update_own"
  on public.py1_state for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "py1_delete_own"
  on public.py1_state for delete
  using (auth.uid() = user_id);
