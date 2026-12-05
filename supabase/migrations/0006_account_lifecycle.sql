-- =====================================================================
-- 0006: account lifecycle (additive only)
--
-- Deleting a team member's login keeps their profile row so every poster,
-- comment, review, approval and audit entry stays attributed to them.
-- These columns mark such profiles as deleted. Nothing existing changes.
-- Safe to run more than once.
-- =====================================================================

alter table public.profiles add column if not exists deleted_at timestamptz;
alter table public.profiles add column if not exists deleted_by uuid references public.profiles (id) on delete set null;

comment on column public.profiles.deleted_at is
  'Set when the member''s login was permanently removed. The row is kept so their history stays attributed.';
