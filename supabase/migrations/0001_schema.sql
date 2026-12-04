-- =====================================================================
-- PosterFlow – database schema (Supabase PostgreSQL)
-- Run in Supabase SQL editor, or with `supabase db push`.
--
-- Security model
--   * Every table has RLS enabled.
--   * Authenticated, active team members may READ team data.
--   * All WRITES go through Next.js API routes, which verify the caller's
--     role and then write with the service-role key. No insert/update/delete
--     policies are granted to the anon/authenticated roles.
--   * drive_settings (OAuth tokens) has NO policies at all: only the
--     service role can read it, so tokens never reach a browser.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- Enums ----------------------------------------------------
do $$ begin
  create type app_role as enum ('designer', 'social_media_manager', 'graphics_reviewer', 'admin');
exception when duplicate_object then null; end $$;

do $$ begin
  create type poster_status as enum (
    'new',               -- just uploaded
    'under_review',      -- at least one review in progress
    'changes_required',  -- reviewer FAIL/SUGGESTION or manager requested changes
    'reviewed',          -- both reviewer roles PASSed the current version
    'manager_approved',  -- final approval by manager
    'rejected',          -- rejected by manager (kept for reference, never publishable)
    'final_four',        -- selected into the current publishing batch
    'published'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type review_verdict as enum ('pass', 'fail', 'suggestion');
exception when duplicate_object then null; end $$;

do $$ begin
  create type manager_action as enum ('approve', 'request_changes', 'reject', 'select_final_four', 'unselect_final_four');
exception when duplicate_object then null; end $$;

do $$ begin
  create type social_platform as enum ('instagram', 'facebook', 'linkedin', 'x', 'youtube', 'pinterest', 'whatsapp', 'other');
exception when duplicate_object then null; end $$;

-- ---------- Roles (reference table) ---------------------------------
create table if not exists public.roles (
  key          app_role primary key,
  label        text not null,
  description  text not null
);

insert into public.roles (key, label, description) values
  ('designer',             'Poster Designer',        'Uploads posters and revisions, tracks status and feedback.'),
  ('social_media_manager', 'Social Media Manager',   'Reviews captions, content, hashtags and platform suitability.'),
  ('graphics_reviewer',    'Graphics Reviewer',      'Reviews typography, alignment, colours, image quality and brand consistency.'),
  ('admin',                'Admin / Manager',        'Final approval authority, selects the Final Four, manages the team.')
on conflict (key) do update set label = excluded.label, description = excluded.description;

-- ---------- Users (profiles) ----------------------------------------
create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       text not null,
  full_name   text not null default '',
  role        app_role not null default 'designer' references public.roles (key),
  avatar_color text not null default '#6366f1',
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Create a profile whenever an auth user is created.
-- The role is read from app_metadata (settable only with the service key),
-- never from user_metadata (which a user could set themselves).
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name, role)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(coalesce(new.email, ''), '@', 1)),
    coalesce((new.raw_app_meta_data ->> 'role')::app_role, 'designer')
  )
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- Publishing batches --------------------------------------
create table if not exists public.publishing_batches (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  status        text not null default 'open' check (status in ('open', 'published')),
  created_by    uuid references public.profiles (id),
  created_at    timestamptz not null default now(),
  published_at  timestamptz
);
-- Only one open batch at a time.
create unique index if not exists one_open_batch on public.publishing_batches ((status)) where status = 'open';

-- ---------- Posters --------------------------------------------------
create sequence if not exists public.poster_number_seq start 1;

create table if not exists public.posters (
  id               uuid primary key default gen_random_uuid(),
  poster_number    integer not null unique default nextval('public.poster_number_seq'),
  code             text generated always as ('PF-' || lpad(poster_number::text, 4, '0')) stored,
  title            text not null check (char_length(title) between 1 and 160),
  description      text not null default '',
  campaign         text not null default '',
  platform         social_platform not null default 'instagram',
  caption          text not null default '',
  hashtags         text not null default '',
  designer_id      uuid not null references public.profiles (id),
  status           poster_status not null default 'new',
  current_version  integer not null default 1,
  drive_folder_id  text,               -- per-poster subfolder in Google Drive (keeps versions together)
  batch_id         uuid references public.publishing_batches (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists posters_designer_created_idx on public.posters (designer_id, created_at desc);
create index if not exists posters_status_idx on public.posters (status);
create index if not exists posters_batch_idx on public.posters (batch_id);

-- ---------- Poster versions -----------------------------------------
create table if not exists public.poster_versions (
  id                    uuid primary key default gen_random_uuid(),
  poster_id             uuid not null references public.posters (id) on delete cascade,
  version_number        integer not null,
  file_name             text not null,
  mime_type             text not null,
  size_bytes            bigint not null default 0,
  width                 integer,
  height                integer,
  drive_file_id         text,          -- Google Drive file id
  drive_web_view_link   text,          -- Google Drive webViewLink
  demo_seed             text,          -- demo data only: renders a generated placeholder image
  notes                 text not null default '',
  uploaded_by           uuid not null references public.profiles (id),
  created_at            timestamptz not null default now(),
  unique (poster_id, version_number),
  check (drive_file_id is not null or demo_seed is not null)
);

-- ---------- Reviews (reviewer recommendations, NOT final approval) --
create table if not exists public.reviews (
  id             uuid primary key default gen_random_uuid(),
  poster_id      uuid not null references public.posters (id) on delete cascade,
  version_id     uuid not null references public.poster_versions (id) on delete cascade,
  reviewer_id    uuid not null references public.profiles (id),
  reviewer_role  app_role not null,
  verdict        review_verdict not null,
  reason         text not null default '',
  checklist      jsonb not null default '{}'::jsonb,
  created_at     timestamptz not null default now(),
  check (verdict = 'pass' or char_length(trim(reason)) > 0)  -- FAIL needs a reason, SUGGESTION needs detail
);
create index if not exists reviews_poster_idx on public.reviews (poster_id, created_at desc);

-- ---------- Comments (threaded one level) ---------------------------
create table if not exists public.comments (
  id          uuid primary key default gen_random_uuid(),
  poster_id   uuid not null references public.posters (id) on delete cascade,
  version_id  uuid references public.poster_versions (id) on delete set null,
  parent_id   uuid references public.comments (id) on delete cascade,
  author_id   uuid not null references public.profiles (id),
  body        text not null check (char_length(trim(body)) between 1 and 4000),
  created_at  timestamptz not null default now()
);
create index if not exists comments_poster_idx on public.comments (poster_id, created_at);

-- ---------- Manager decisions ---------------------------------------
create table if not exists public.manager_decisions (
  id          uuid primary key default gen_random_uuid(),
  poster_id   uuid not null references public.posters (id) on delete cascade,
  version_id  uuid references public.poster_versions (id) on delete set null,
  manager_id  uuid not null references public.profiles (id),
  action      manager_action not null,
  note        text not null default '',
  created_at  timestamptz not null default now()
);
create index if not exists decisions_poster_idx on public.manager_decisions (poster_id, created_at desc);

-- ---------- Publishing records --------------------------------------
create table if not exists public.publishing_records (
  id             uuid primary key default gen_random_uuid(),
  batch_id       uuid not null references public.publishing_batches (id) on delete cascade,
  poster_id      uuid not null references public.posters (id) on delete cascade,
  version_id     uuid not null references public.poster_versions (id),
  selected_by    uuid not null references public.profiles (id),
  selected_at    timestamptz not null default now(),
  status         text not null default 'queued' check (status in ('queued', 'published')),
  published_by   uuid references public.profiles (id),
  published_at   timestamptz,
  platform       social_platform,
  post_url       text,
  unique (batch_id, poster_id)
);

-- Hard guarantees for the publishing queue (backstop for the API checks)
create or replace function public.enforce_publishing_rules()
returns trigger language plpgsql as $$
declare
  v_count  integer;
  v_status poster_status;
begin
  select status into v_status from public.posters where id = new.poster_id;
  if tg_op = 'INSERT' then
    if v_status not in ('manager_approved', 'final_four') then
      raise exception 'Only manager-approved posters can be selected for the Final Four (poster is %)', v_status;
    end if;
    select count(*) into v_count from public.publishing_records where batch_id = new.batch_id;
    if v_count >= 4 then
      raise exception 'A publishing batch can contain at most four posters';
    end if;
  end if;
  if v_status = 'rejected' then
    raise exception 'Rejected posters cannot be published';
  end if;
  return new;
end $$;

drop trigger if exists publishing_rules on public.publishing_records;
create trigger publishing_rules
  before insert or update on public.publishing_records
  for each row execute function public.enforce_publishing_rules();

-- ---------- Activity log --------------------------------------------
create table if not exists public.activity_logs (
  id           bigint generated always as identity primary key,
  actor_id     uuid references public.profiles (id) on delete set null,
  action       text not null,
  entity_type  text not null,
  entity_id    uuid,
  poster_id    uuid references public.posters (id) on delete set null,
  details      jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now()
);
create index if not exists activity_created_idx on public.activity_logs (created_at desc);

-- ---------- Google Drive settings (server-only) ---------------------
create table if not exists public.drive_settings (
  id                      integer primary key default 1 check (id = 1),
  connected_email         text,
  refresh_token_encrypted text,          -- AES-256-GCM, key in TOKEN_ENCRYPTION_KEY env var
  scope                   text,
  folder_id               text,
  folder_name             text,
  connected_by            uuid references public.profiles (id),
  connected_at            timestamptz,
  last_test_at            timestamptz,
  last_test_ok            boolean,
  last_test_message       text,
  updated_at              timestamptz not null default now()
);
insert into public.drive_settings (id) values (1) on conflict do nothing;

-- ---------- updated_at helper ---------------------------------------
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

drop trigger if exists posters_touch on public.posters;
create trigger posters_touch before update on public.posters for each row execute function public.touch_updated_at();
drop trigger if exists profiles_touch on public.profiles;
create trigger profiles_touch before update on public.profiles for each row execute function public.touch_updated_at();

-- ---------- Role helpers --------------------------------------------
create or replace function public.is_active_member()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and is_active);
$$;

create or replace function public.current_app_role()
returns app_role language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid() and is_active;
$$;

-- ---------- Row Level Security --------------------------------------
alter table public.roles               enable row level security;
alter table public.profiles            enable row level security;
alter table public.publishing_batches  enable row level security;
alter table public.posters             enable row level security;
alter table public.poster_versions     enable row level security;
alter table public.reviews             enable row level security;
alter table public.comments            enable row level security;
alter table public.manager_decisions   enable row level security;
alter table public.publishing_records  enable row level security;
alter table public.activity_logs       enable row level security;
alter table public.drive_settings      enable row level security;  -- no policies: service role only

drop policy if exists "members read roles" on public.roles;
create policy "members read roles" on public.roles for select to authenticated using (true);

drop policy if exists "members read profiles" on public.profiles;
create policy "members read profiles" on public.profiles for select to authenticated
  using (public.is_active_member() or id = auth.uid());

drop policy if exists "members read batches" on public.publishing_batches;
create policy "members read batches" on public.publishing_batches for select to authenticated using (public.is_active_member());

drop policy if exists "members read posters" on public.posters;
create policy "members read posters" on public.posters for select to authenticated using (public.is_active_member());

drop policy if exists "members read versions" on public.poster_versions;
create policy "members read versions" on public.poster_versions for select to authenticated using (public.is_active_member());

drop policy if exists "members read reviews" on public.reviews;
create policy "members read reviews" on public.reviews for select to authenticated using (public.is_active_member());

drop policy if exists "members read comments" on public.comments;
create policy "members read comments" on public.comments for select to authenticated using (public.is_active_member());

drop policy if exists "members read decisions" on public.manager_decisions;
create policy "members read decisions" on public.manager_decisions for select to authenticated using (public.is_active_member());

drop policy if exists "members read publishing" on public.publishing_records;
create policy "members read publishing" on public.publishing_records for select to authenticated using (public.is_active_member());

drop policy if exists "admins read activity" on public.activity_logs;
create policy "admins read activity" on public.activity_logs for select to authenticated
  using (public.current_app_role() = 'admin' or actor_id = auth.uid());

-- ---------- Reporting views -----------------------------------------
create or replace view public.poster_overview with (security_invoker = true) as
select
  p.*,
  d.full_name as designer_name,
  (select count(*) from public.comments c where c.poster_id = p.id)::int as comment_count,
  (select count(*) from public.reviews r where r.poster_id = p.id)::int as review_count,
  (select v.id from public.poster_versions v where v.poster_id = p.id and v.version_number = p.current_version) as current_version_id
from public.posters p
join public.profiles d on d.id = p.designer_id;
