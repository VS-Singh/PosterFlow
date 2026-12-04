-- =====================================================================
-- PosterFlow – 0005: access management, audit log, Meta publishing
-- Run AFTER 0004_role_values.sql (in a separate run).
--
-- ADDITIVE: creates new tables, policies and functions; updates one
-- read policy on activity_logs so the new admin roles can read it.
-- No existing row is deleted. One existing account is promoted:
-- if no Super Admin exists yet, the earliest active Admin becomes Super Admin
-- (so the current owner keeps full access, including integrations).
-- Safe to run twice.
-- =====================================================================

-- ---------- Role labels ---------------------------------------------
insert into public.roles (key, label, description) values
  ('super_admin', 'Super Admin', 'Full access: users, permissions, integrations, approvals, deletion and publishing.'),
  ('admin',       'Admin',       'Manages team, posters, videos and publishing. Cannot change the Super Admin.'),
  ('manager',     'Manager',     'Reviews content, approves or requests changes, sees reports. Publishes only if granted.')
on conflict (key) do update set label = excluded.label, description = excluded.description;

-- ---------- Role helpers ---------------------------------------------
create or replace function public.has_admin_access()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.current_app_role() in ('super_admin', 'admin'), false);
$$;

-- Admin roles (and managers) can read the whole activity feed; others see their own.
drop policy if exists "admins read activity" on public.activity_logs;
create policy "admins read activity" on public.activity_logs for select to authenticated
  using (public.current_app_role() in ('super_admin', 'admin', 'manager') or actor_id = auth.uid());

-- ---------- Permissions ----------------------------------------------
-- A role's default permissions. Presence of a row = granted.
create table if not exists public.role_permissions (
  role        app_role not null,
  permission  text not null check (permission in (
    'upload_posters', 'upload_videos', 'edit_content', 'delete_content',
    'approve_content', 'reject_content', 'publish_facebook', 'publish_instagram',
    'manage_team', 'manage_integrations', 'view_reports', 'manage_settings')),
  primary key (role, permission)
);

insert into public.role_permissions (role, permission)
select r, p from (values
  ('super_admin'::app_role, 'upload_posters'), ('super_admin', 'upload_videos'), ('super_admin', 'edit_content'),
  ('super_admin', 'delete_content'), ('super_admin', 'approve_content'), ('super_admin', 'reject_content'),
  ('super_admin', 'publish_facebook'), ('super_admin', 'publish_instagram'), ('super_admin', 'manage_team'),
  ('super_admin', 'manage_integrations'), ('super_admin', 'view_reports'), ('super_admin', 'manage_settings'),
  ('admin', 'upload_posters'), ('admin', 'upload_videos'), ('admin', 'edit_content'), ('admin', 'delete_content'),
  ('admin', 'approve_content'), ('admin', 'reject_content'), ('admin', 'publish_facebook'), ('admin', 'publish_instagram'),
  ('admin', 'manage_team'), ('admin', 'view_reports'),
  ('manager', 'edit_content'), ('manager', 'approve_content'), ('manager', 'reject_content'), ('manager', 'view_reports'),
  ('designer', 'upload_posters'), ('designer', 'upload_videos'), ('designer', 'edit_content'), ('designer', 'delete_content')
) as d(r, p)
on conflict do nothing;

-- Per-user overrides set by the Super Admin (granted=false removes a role default).
create table if not exists public.user_permission_overrides (
  user_id     uuid not null references public.profiles (id) on delete cascade,
  permission  text not null check (permission in (
    'upload_posters', 'upload_videos', 'edit_content', 'delete_content',
    'approve_content', 'reject_content', 'publish_facebook', 'publish_instagram',
    'manage_team', 'manage_integrations', 'view_reports', 'manage_settings')),
  granted     boolean not null,
  updated_by  uuid references public.profiles (id) on delete set null,
  updated_at  timestamptz not null default now(),
  primary key (user_id, permission)
);

-- ---------- Audit log -------------------------------------------------
create table if not exists public.audit_logs (
  id           bigint generated always as identity primary key,
  actor_id     uuid references public.profiles (id) on delete set null,
  action       text not null,
  target_type  text not null,
  target_id    text,
  details      jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now()
);
create index if not exists audit_logs_created_idx on public.audit_logs (created_at desc);

-- ---------- Meta (Facebook Page + Instagram) connection ---------------
-- Server-only: RLS on, no policies. Tokens are AES-256-GCM encrypted.
create table if not exists public.social_connections (
  provider                 text primary key check (provider = 'meta'),
  status                   text not null default 'disconnected'
                             check (status in ('disconnected', 'pending_page', 'connected', 'reauth_required')),
  page_id                  text,
  page_name                text,
  page_picture_url         text,
  page_token_encrypted     text,
  ig_user_id               text,
  ig_username              text,
  ig_name                  text,
  ig_picture_url           text,
  scopes                   text[] not null default '{}',
  token_expires_at         timestamptz,
  pending_pages_encrypted  text,
  connected_by             uuid references public.profiles (id) on delete set null,
  connected_at             timestamptz,
  last_sync_at             timestamptz,
  last_error               text,
  updated_at               timestamptz not null default now()
);
insert into public.social_connections (provider) values ('meta') on conflict do nothing;

-- ---------- Social publishing history --------------------------------
create table if not exists public.social_publications (
  id              uuid primary key default gen_random_uuid(),
  asset_type      text not null check (asset_type in ('poster', 'video')),
  poster_id       uuid references public.posters (id) on delete set null,
  video_id        uuid references public.videos (id) on delete set null,
  asset_title     text not null default '',
  asset_code      text not null default '',
  version_number  integer,
  platform        text not null check (platform in ('facebook', 'instagram')),
  status          text not null default 'draft' check (status in ('draft', 'publishing', 'published', 'failed')),
  media_kind      text not null default 'image' check (media_kind in ('image', 'carousel', 'video')),
  media_count     integer not null default 1,
  caption         text not null default '',
  external_id     text,
  external_url    text,
  error           text,
  attempts        integer not null default 0,
  created_by      uuid references public.profiles (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  published_at    timestamptz
);
create index if not exists social_publications_created_idx on public.social_publications (created_at desc);
create index if not exists social_publications_asset_idx on public.social_publications (poster_id, video_id, platform);

drop trigger if exists social_publications_touch on public.social_publications;
create trigger social_publications_touch before update on public.social_publications
  for each row execute function public.touch_updated_at();

-- ---------- Row Level Security ---------------------------------------
alter table public.role_permissions          enable row level security;
alter table public.user_permission_overrides enable row level security;
alter table public.audit_logs                enable row level security;
alter table public.social_connections        enable row level security;  -- no policies: server only
alter table public.social_publications       enable row level security;

drop policy if exists "members read role permissions" on public.role_permissions;
create policy "members read role permissions" on public.role_permissions for select to authenticated
  using (public.is_active_member());

drop policy if exists "read own or admin overrides" on public.user_permission_overrides;
create policy "read own or admin overrides" on public.user_permission_overrides for select to authenticated
  using (user_id = auth.uid() or public.has_admin_access());

drop policy if exists "admins read audit" on public.audit_logs;
create policy "admins read audit" on public.audit_logs for select to authenticated
  using (public.has_admin_access());

drop policy if exists "members read social publications" on public.social_publications;
create policy "members read social publications" on public.social_publications for select to authenticated
  using (public.is_active_member());

-- All writes go through the server (service role) after permission checks.

-- ---------- Keep the current owner in full control -------------------
update public.profiles set role = 'super_admin'
where id = (
  select id from public.profiles
  where role = 'admin' and is_active
  order by created_at asc
  limit 1
)
and not exists (select 1 from public.profiles where role = 'super_admin');
