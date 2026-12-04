-- =====================================================================
-- PosterFlow – 0003: Carousel slides (ADDITIVE ONLY)
--
--   * Creates one new table, public.poster_slides.
--   * Does not alter, drop or rewrite any existing table, row or policy.
--   * Idempotent: safe to run twice.
--
-- One social-media post = one row in public.posters. Its images (carousel
-- slides) are stored as ordered rows here, all pointing at the same version.
-- Single-image posts simply have no rows here and keep working as before.
-- =====================================================================

create table if not exists public.poster_slides (
  id                   uuid primary key default gen_random_uuid(),
  poster_id            uuid not null references public.posters (id) on delete cascade,
  version_id           uuid not null references public.poster_versions (id) on delete cascade,
  slide_number         integer not null check (slide_number >= 1 and slide_number <= 10),
  file_name            text not null,
  mime_type            text not null,
  size_bytes           bigint not null default 0,
  width                integer,
  height               integer,
  drive_file_id        text not null,
  drive_web_view_link  text,
  created_at           timestamptz not null default now(),
  unique (version_id, slide_number)
);

create index if not exists poster_slides_poster_idx on public.poster_slides (poster_id, version_id, slide_number);

alter table public.poster_slides enable row level security;

drop policy if exists "members read poster slides" on public.poster_slides;
create policy "members read poster slides" on public.poster_slides
  for select to authenticated using (public.is_active_member());

-- Writes happen only through the server (service role), after role checks in the API.
