-- =====================================================================
-- PosterFlow – 0002: Video assets (ADDITIVE ONLY)
--
-- Safe to run on the existing database:
--   * Creates new tables, views, functions and policies only.
--   * Adds two NULLABLE columns (activity_logs.video_id, drive_settings.video_folder_id).
--   * Does NOT alter, drop or rewrite any existing poster table, constraint or row.
--   * Idempotent: every statement uses IF NOT EXISTS / OR REPLACE / DROP POLICY IF EXISTS,
--     so running it twice is harmless.
--
-- Videos get their own parallel tables instead of being forced into the
-- poster tables (whose poster_id / version_id columns are NOT NULL and
-- reference poster rows). They reuse:
--   * the poster_status enum (same workflow states),
--   * review_verdict, manager_action, social_platform, app_role enums,
--   * publishing_batches (one batch can hold up to 4 posters AND up to 4 videos).
-- =====================================================================

-- ---------- Videos ---------------------------------------------------
create sequence if not exists public.video_number_seq start 1;

create table if not exists public.videos (
  id               uuid primary key default gen_random_uuid(),
  video_number     integer not null unique default nextval('public.video_number_seq'),
  code             text generated always as ('VID-' || lpad(video_number::text, 4, '0')) stored,
  title            text not null check (char_length(title) between 1 and 160),
  description      text not null default '',
  campaign         text not null default '',
  platform         social_platform not null default 'instagram',
  caption          text not null default '',
  hashtags         text not null default '',
  designer_id      uuid not null references public.profiles (id),
  status           poster_status not null default 'new',
  current_version  integer not null default 1,
  drive_folder_id  text,
  batch_id         uuid references public.publishing_batches (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists videos_designer_created_idx on public.videos (designer_id, created_at desc);
create index if not exists videos_status_idx on public.videos (status);

drop trigger if exists videos_touch on public.videos;
create trigger videos_touch before update on public.videos for each row execute function public.touch_updated_at();

-- ---------- Video versions (Drive references only – never binaries) --
create table if not exists public.video_versions (
  id                   uuid primary key default gen_random_uuid(),
  video_id             uuid not null references public.videos (id) on delete cascade,
  version_number       integer not null,
  file_name            text not null,
  mime_type            text not null,
  size_bytes           bigint not null default 0,
  duration_seconds     numeric(10, 2),
  width                integer,
  height               integer,
  drive_file_id        text not null,
  drive_web_view_link  text,
  notes                text not null default '',
  uploaded_by          uuid not null references public.profiles (id),
  created_at           timestamptz not null default now(),
  unique (video_id, version_number)
);

-- ---------- Video reviews (recommendations, not final approval) -----
create table if not exists public.video_reviews (
  id             uuid primary key default gen_random_uuid(),
  video_id       uuid not null references public.videos (id) on delete cascade,
  version_id     uuid not null references public.video_versions (id) on delete cascade,
  reviewer_id    uuid not null references public.profiles (id),
  reviewer_role  app_role not null,
  verdict        review_verdict not null,
  reason         text not null default '',
  checklist      jsonb not null default '{}'::jsonb,
  created_at     timestamptz not null default now(),
  check (verdict = 'pass' or char_length(trim(reason)) > 0)
);
create index if not exists video_reviews_video_idx on public.video_reviews (video_id, created_at desc);

-- ---------- Video comments ------------------------------------------
create table if not exists public.video_comments (
  id          uuid primary key default gen_random_uuid(),
  video_id    uuid not null references public.videos (id) on delete cascade,
  version_id  uuid references public.video_versions (id) on delete set null,
  parent_id   uuid references public.video_comments (id) on delete cascade,
  author_id   uuid not null references public.profiles (id),
  body        text not null check (char_length(trim(body)) between 1 and 4000),
  created_at  timestamptz not null default now()
);
create index if not exists video_comments_video_idx on public.video_comments (video_id, created_at);

-- ---------- Video manager decisions ---------------------------------
create table if not exists public.video_decisions (
  id          uuid primary key default gen_random_uuid(),
  video_id    uuid not null references public.videos (id) on delete cascade,
  version_id  uuid references public.video_versions (id) on delete set null,
  manager_id  uuid not null references public.profiles (id),
  action      manager_action not null,
  note        text not null default '',
  created_at  timestamptz not null default now()
);
create index if not exists video_decisions_video_idx on public.video_decisions (video_id, created_at desc);

-- ---------- Video publishing records --------------------------------
create table if not exists public.video_publishing_records (
  id             uuid primary key default gen_random_uuid(),
  batch_id       uuid not null references public.publishing_batches (id) on delete cascade,
  video_id       uuid not null references public.videos (id) on delete cascade,
  version_id     uuid not null references public.video_versions (id),
  selected_by    uuid not null references public.profiles (id),
  selected_at    timestamptz not null default now(),
  status         text not null default 'queued' check (status in ('queued', 'published')),
  published_by   uuid references public.profiles (id),
  published_at   timestamptz,
  platform       social_platform,
  post_url       text,
  unique (batch_id, video_id)
);

create or replace function public.enforce_video_publishing_rules()
returns trigger language plpgsql as $$
declare
  v_count  integer;
  v_status poster_status;
begin
  select status into v_status from public.videos where id = new.video_id;
  if tg_op = 'INSERT' then
    if v_status not in ('manager_approved', 'final_four') then
      raise exception 'Only manager-approved videos can be selected for publishing (video is %)', v_status;
    end if;
    select count(*) into v_count from public.video_publishing_records where batch_id = new.batch_id;
    if v_count >= 4 then
      raise exception 'A publishing batch can contain at most four videos';
    end if;
  end if;
  if v_status = 'rejected' then
    raise exception 'Rejected videos cannot be published';
  end if;
  return new;
end $$;

drop trigger if exists video_publishing_rules on public.video_publishing_records;
create trigger video_publishing_rules
  before insert or update on public.video_publishing_records
  for each row execute function public.enforce_video_publishing_rules();

-- ---------- In-progress uploads (server-only) -----------------------
-- Holds the Google Drive resumable-session URI while a video is uploading.
-- RLS enabled with NO policies: only the service role (server) can read it.
create table if not exists public.video_upload_sessions (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references public.profiles (id) on delete cascade,
  video_id          uuid references public.videos (id) on delete cascade, -- set for revisions
  session_uri       text not null,
  file_name         text not null,
  mime_type         text not null,
  total_bytes       bigint not null,
  received_bytes    bigint not null default 0,
  drive_folder_id   text not null,
  created_folder    boolean not null default false,
  drive_file        jsonb,
  metadata          jsonb not null default '{}'::jsonb,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

-- ---------- Additive columns on existing tables ---------------------
alter table public.activity_logs add column if not exists video_id uuid references public.videos (id) on delete set null;
alter table public.drive_settings add column if not exists video_folder_id text;

-- ---------- Row Level Security --------------------------------------
alter table public.videos                    enable row level security;
alter table public.video_versions            enable row level security;
alter table public.video_reviews             enable row level security;
alter table public.video_comments            enable row level security;
alter table public.video_decisions           enable row level security;
alter table public.video_publishing_records  enable row level security;
alter table public.video_upload_sessions     enable row level security;  -- no policies: server only

drop policy if exists "members read videos" on public.videos;
create policy "members read videos" on public.videos for select to authenticated using (public.is_active_member());

drop policy if exists "members read video versions" on public.video_versions;
create policy "members read video versions" on public.video_versions for select to authenticated using (public.is_active_member());

drop policy if exists "members read video reviews" on public.video_reviews;
create policy "members read video reviews" on public.video_reviews for select to authenticated using (public.is_active_member());

drop policy if exists "members read video comments" on public.video_comments;
create policy "members read video comments" on public.video_comments for select to authenticated using (public.is_active_member());

drop policy if exists "members read video decisions" on public.video_decisions;
create policy "members read video decisions" on public.video_decisions for select to authenticated using (public.is_active_member());

drop policy if exists "members read video publishing" on public.video_publishing_records;
create policy "members read video publishing" on public.video_publishing_records for select to authenticated using (public.is_active_member());

-- ---------- Overview view (mirrors poster_overview) -----------------
create or replace view public.video_overview with (security_invoker = true) as
select
  v.*,
  d.full_name as designer_name,
  (select count(*) from public.video_comments c where c.video_id = v.id)::int as comment_count,
  (select count(*) from public.video_reviews r where r.video_id = v.id)::int as review_count,
  cv.id as current_version_id,
  cv.duration_seconds as current_duration_seconds,
  cv.size_bytes as current_size_bytes,
  cv.file_name as current_file_name,
  cv.mime_type as current_mime_type
from public.videos v
join public.profiles d on d.id = v.designer_id
left join public.video_versions cv on cv.video_id = v.id and cv.version_number = v.current_version;
