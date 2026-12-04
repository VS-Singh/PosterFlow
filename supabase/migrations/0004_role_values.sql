-- =====================================================================
-- PosterFlow – 0004: new role values (ADDITIVE ONLY)
--
-- Run this file ON ITS OWN, before 0005. Postgres does not allow a new
-- enum value to be used in the same transaction that adds it, so the
-- statements that use 'super_admin' / 'manager' live in 0005.
--
-- Existing roles (designer, social_media_manager, graphics_reviewer, admin)
-- are kept unchanged. Safe to run twice.
-- =====================================================================

alter type public.app_role add value if not exists 'super_admin';
alter type public.app_role add value if not exists 'manager';
