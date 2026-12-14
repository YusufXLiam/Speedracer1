-- Speed Racer 1 database setup. Run this in Supabase SQL Editor.
create table if not exists public.speed_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  distance_m numeric(8,2) not null check (distance_m > 0),
  elapsed_s numeric(8,3) not null check (elapsed_s > 0),
  average_speed_kmh numeric(8,2) not null check (average_speed_kmh >= 0),
  max_speed_kmh numeric(8,2),
  camera_type text not null default 'unknown'
    check (camera_type in ('fixed', 'moving', 'unknown')),
  notes text
);

alter table public.speed_runs
  add column if not exists max_speed_kmh numeric(8,2);
alter table public.speed_runs
  alter column max_speed_kmh drop not null;

alter table public.speed_runs enable row level security;
grant select, insert, delete on public.speed_runs to authenticated;

drop policy if exists "Users can view their own runs" on public.speed_runs;
create policy "Users can view their own runs"
  on public.speed_runs for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can save their own runs" on public.speed_runs;
create policy "Users can save their own runs"
  on public.speed_runs for insert to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete their own runs" on public.speed_runs;
create policy "Users can delete their own runs"
  on public.speed_runs for delete to authenticated
  using (auth.uid() = user_id);

create index if not exists speed_runs_user_created_idx
  on public.speed_runs (user_id, created_at desc);
