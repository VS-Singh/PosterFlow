-- =====================================================================
-- 0007: caption & hashtag editing (additive)
--
--  * New permission "edit_captions" (Super Admin, Admin and the marketing
--    role "social_media_manager" by default; grantable per person).
--  * caption_history: who changed a caption or hashtags, when, from what, to what.
-- Nothing existing is removed or changed. Safe to run more than once.
-- =====================================================================

-- Allow the new permission name in both permission tables.
alter table public.role_permissions drop constraint if exists role_permissions_permission_check;
alter table public.role_permissions add constraint role_permissions_permission_check check (permission in (
  'upload_posters', 'upload_videos', 'edit_content', 'edit_captions', 'delete_content',
  'approve_content', 'reject_content', 'publish_facebook', 'publish_instagram',
  'manage_team', 'manage_integrations', 'view_reports', 'manage_settings'));

alter table public.user_permission_overrides drop constraint if exists user_permission_overrides_permission_check;
alter table public.user_permission_overrides add constraint user_permission_overrides_permission_check check (permission in (
  'upload_posters', 'upload_videos', 'edit_content', 'edit_captions', 'delete_content',
  'approve_content', 'reject_content', 'publish_facebook', 'publish_instagram',
  'manage_team', 'manage_integrations', 'view_reports', 'manage_settings'));

insert into public.role_permissions (role, permission) values
  ('super_admin', 'edit_captions'),
  ('admin', 'edit_captions'),
  ('social_media_manager', 'edit_captions')
on conflict do nothing;

-- Every caption / hashtag change, kept even if the poster or video is later deleted.
create table if not exists public.caption_history (
  id               bigint generated always as identity primary key,
  asset_type       text not null check (asset_type in ('poster', 'video')),
  poster_id        uuid references public.posters (id) on delete set null,
  video_id         uuid references public.videos (id) on delete set null,
  asset_code       text not null default '',
  caption_before   text not null default '',
  caption_after    text not null default '',
  hashtags_before  text not null default '',
  hashtags_after   text not null default '',
  edited_by        uuid references public.profiles (id) on delete set null,
  edited_at        timestamptz not null default now()
);
create index if not exists caption_history_poster_idx on public.caption_history (poster_id, edited_at desc);
create index if not exists caption_history_video_idx on public.caption_history (video_id, edited_at desc);

alter table public.caption_history enable row level security;
drop policy if exists "members read caption history" on public.caption_history;
create policy "members read caption history" on public.caption_history
  for select to authenticated using (public.is_active_member());
