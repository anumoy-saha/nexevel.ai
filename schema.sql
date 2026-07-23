-- db/schema.sql — Nexevel AI complete database schema.
-- Run once in the Supabase SQL editor. Safe to re-run (idempotent-ish).

-- ─────────────────────────────────────────────────────────────────────────────
-- PROFILES — one row per user, holds their plan (for quotas / future billing)
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  plan       text not null default 'free',   -- 'free' | 'pro'
  created_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
drop policy if exists "own profile - select" on public.profiles;
create policy "own profile - select" on public.profiles
  for select using (auth.uid() = id);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id) values (new.id) on conflict do nothing;
  return new;
end; $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users for each row execute function public.handle_new_user();

-- ─────────────────────────────────────────────────────────────────────────────
-- PROJECTS — saved builds (spec / plan / generated code)
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.projects (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  title       text,
  prompt      text,
  spec        text,
  plan        jsonb,
  code        text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists projects_user_idx on public.projects (user_id, created_at desc);
alter table public.projects enable row level security;
drop policy if exists "own projects - all" on public.projects;
create policy "own projects - all" on public.projects
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ─────────────────────────────────────────────────────────────────────────────
-- USAGE — per-user daily generation counter + atomic quota check
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.usage_daily (
  user_id  uuid not null references auth.users (id) on delete cascade,
  day      date not null default (now() at time zone 'utc')::date,
  count    integer not null default 0,
  primary key (user_id, day)
);
alter table public.usage_daily enable row level security;
-- Server-only (service role) touches this; no client policies.

create or replace function public.increment_usage(p_user uuid, p_limit int)
returns json language plpgsql security definer set search_path = public as $$
declare today date := (now() at time zone 'utc')::date; new_count int;
begin
  insert into public.usage_daily (user_id, day, count) values (p_user, today, 1)
  on conflict (user_id, day) do update set count = public.usage_daily.count + 1
  returning count into new_count;
  if new_count > p_limit then
    update public.usage_daily set count = count - 1 where user_id = p_user and day = today;
    return json_build_object('allowed', false, 'used', p_limit, 'limit', p_limit);
  end if;
  return json_build_object('allowed', true, 'used', new_count, 'limit', p_limit);
end; $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- DEPLOYMENTS — apps published to <subdomain>.nexevel.com
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.deployments (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  subdomain   text not null unique,
  project_id  uuid references public.projects (id) on delete set null,
  html        text not null,
  title       text,
  status      text not null default 'live',   -- 'live' | 'disabled'
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists deployments_user_idx on public.deployments (user_id, created_at desc);
alter table public.deployments enable row level security;

drop policy if exists "public read live deployments" on public.deployments;
create policy "public read live deployments" on public.deployments
  for select using (status = 'live');

drop policy if exists "owner read own deployments" on public.deployments;
create policy "owner read own deployments" on public.deployments
  for select using (auth.uid() = user_id);
-- Writes go through the server (service role); no client write policies.

-- Count a user's live deployments (used to enforce plan limits).
create or replace function public.count_deployments(p_user uuid)
returns int language sql security definer set search_path = public as $$
  select count(*)::int from public.deployments where user_id = p_user and status = 'live';
$$;
