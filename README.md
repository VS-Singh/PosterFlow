# PosterFlow – Poster Upload, Review & Approval Portal

A Next.js 15 + Supabase + Google Drive web app for a four-person creative team:
designers upload posters, two reviewers give PASS / FAIL / SUGGESTION recommendations,
and the manager makes the final decision and picks the **Final Four** for publishing.

```
New Upload → Under Review → Changes Required / Reviewed → Manager Approval → Final Four → Published
                                                       ↘ Rejected (kept for reference, never publishable)
```

## Contents

1. [Features](#features)
2. [Architecture](#architecture)
3. [Local setup](#local-setup)
4. [Supabase setup](#1-supabase)
5. [Google Drive / OAuth setup](#2-google-cloud--drive-api)
6. [Demo data](#4-demo-data)
7. [Deploying to Vercel](#deploying-to-vercel)
8. [Verifying Google Drive](#verifying-the-google-drive-integration)
9. [Security notes](#security-notes)
10. [Troubleshooting](#troubleshooting)

---

## Features

| Area | What it does |
|---|---|
| **Auth & roles** | Supabase email/password auth. Four roles: Poster Designer, Social Media Manager, Graphics Reviewer, Admin/Manager. Roles live in `profiles.role` (mirrored to `app_metadata`, which users cannot edit). Every API route checks the role server-side. |
| **Upload** (`/upload`) | Drag & drop, multiple files, PNG/JPG/JPEG/WEBP (checked by file signature, not just extension), 20 MB max, live previews, per-file progress, title/description/campaign/platform/caption/hashtags, “apply to all”, retry on error. **Max 10 new posters per designer per day** (in `APP_TIMEZONE`; revisions don’t count). Files go straight to Google Drive. |
| **Gallery** (`/posters`) | Responsive visual grid: preview, poster ID (PF-0001), title, designer, date, platform, status, reviewer verdicts, comment count. Filters: search, date range, designer, reviewer, platform, status. |
| **Poster detail** (`/posters/[id]`) | Full-size viewer, version history, workflow tracker, review summary per reviewer role, review panel with role-specific checklist, manager decision panel, revision upload, threaded comments with replies, full feedback & decision history, “Open in Drive”. |
| **Reviews** | PASS (timestamp + reviewer saved), FAIL (reason required), SUGGESTION (details required). Verdicts are **recommendations**; status is derived from the latest verdict of each reviewer role on the *current* version. A new revision restarts review. |
| **Manager** | Final Approve, Request Changes (note required), Reject (reason required), Select / Remove from Final Four. Max 4 per batch – enforced in the API **and** by a database trigger. |
| **Final Four** (`/final-four`) | Four slots for the open batch + approved, eligible posters to pick from. |
| **Publishing** (`/publishing`) | Queue of Final Four posters → “Mark as published” (optional post link). When all posters in a batch are published, the batch closes and the next selection starts a new one. Rejected posters can never be published (trigger-enforced). |
| **Feedback** (`/feedback`) | Team-wide feed of reviews and comments, filterable; designers default to their own posters. |
| **Team** (`/team`) | Add members (with initial password), change roles, deactivate/reactivate (bans sign-in), per-member stats. Guards against removing the last admin. |
| **Reports** (`/reports`) | Daily uploads chart (30 days), team-today panel, monthly summary table, last 100 activity-log events. |
| **Drive settings** (`/settings/drive`) | Connect Google account (OAuth 2.0), set & verify destination folder, run a **real upload + retrieval test**. |

## Architecture

```
Browser ──► Next.js (App Router, Vercel)
              ├─ Server Components: read data as the signed-in user (Supabase RLS applies)
              ├─ /api/* route handlers: verify session + role, then write with the service-role key
              │     ├─ /api/posters            upload new poster → Google Drive
              │     ├─ /api/posters/[id]/versions   revision → same Drive sub-folder
              │     ├─ /api/posters/[id]/image      streams the private Drive file to signed-in users
              │     ├─ /api/posters/[id]/reviews | comments | decision
              │     ├─ /api/publishing/[recordId]   mark published
              │     ├─ /api/team, /api/team/[id]
              │     └─ /api/drive/connect | callback | folder | test | disconnect
              └─ middleware.ts: refreshes the Supabase session; redirects signed-out users to /login
Supabase Postgres ── tables + RLS + triggers (supabase/migrations/0001_schema.sql)
Google Drive API v3 ── files stored in  <Destination folder>/PF-0007 – Title/v1_file.png, v2_file.png …
```

**Database tables:** `roles`, `profiles` (users), `posters`, `poster_versions`, `reviews`, `comments`,
`manager_decisions`, `publishing_batches`, `publishing_records`, `activity_logs`, `drive_settings`,
plus the `poster_overview` view.

`poster_versions` stores `drive_file_id` and `drive_web_view_link` returned by the Drive API.

---

## Local setup

Prerequisites: **Node.js 20+** and npm, a free **Supabase** project, a **Google Cloud** project.

```bash
cd posterflow
npm install
cp .env.example .env.local      # then fill in the values (steps below)
```

### 1. Supabase

1. Create a project at <https://supabase.com>.
2. **SQL Editor → New query** → paste all of `supabase/migrations/0001_schema.sql` → **Run**.
   (Or with the Supabase CLI: `supabase link` then `supabase db push`.)
3. **Authentication → Sign In / Providers → Email**: keep Email enabled and **turn OFF “Allow new users to sign up”**
   – accounts are created by the admin from the Team page.
4. **Project Settings → API**: copy the Project URL, `anon` key and `service_role` key into `.env.local`:
   ```
   NEXT_PUBLIC_SUPABASE_URL=...
   NEXT_PUBLIC_SUPABASE_ANON_KEY=...
   SUPABASE_SERVICE_ROLE_KEY=...
   ```

### 2. Google Cloud & Drive API

1. <https://console.cloud.google.com> → create/select a project.
2. **APIs & Services → Library** → enable **Google Drive API**.
3. **APIs & Services → OAuth consent screen**
   - User type: **Internal** if you use Google Workspace (no verification needed), otherwise **External**.
   - Scopes: add `.../auth/drive`, `.../auth/userinfo.email`, `openid`.
   - For *External* apps left in **Testing** mode, add the admin’s Google account under **Test users**.
     (Note: in Testing mode Google expires refresh tokens after 7 days – publish the app or use an Internal app for long-term use.)
4. **APIs & Services → Credentials → Create credentials → OAuth client ID**
   - Application type: **Web application**
   - Authorized redirect URIs: `http://localhost:3000/api/drive/callback`
     (add `https://YOUR-DOMAIN/api/drive/callback` for production)
5. Put the client ID/secret in `.env.local`, and generate an encryption key for the stored refresh token:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
   ```
   GOOGLE_CLIENT_ID=...apps.googleusercontent.com
   GOOGLE_CLIENT_SECRET=...
   TOKEN_ENCRYPTION_KEY=<64 hex chars>
   NEXT_PUBLIC_APP_URL=http://localhost:3000
   APP_TIMEZONE=Asia/Kolkata        # your team's timezone, for the daily limit
   ```
6. In Google Drive, create the destination folder (e.g. *PosterFlow Uploads*) in, or shared with **Editor** access to,
   the Google account you will connect.

> Why the full `drive` scope? `drive.file` only lets an app touch files it created itself, so it cannot write into a
> folder you created in Drive. Making the folder “public” does not grant API access either.

### 3. Run

```bash
npm run dev
```

Open <http://localhost:3000>.

### 4. Demo data

```bash
npm run seed            # 4 demo users + 11 demo posters with reviews, comments, decisions, batches
npm run seed -- --reset # wipe demo posters and recreate them
```

| Role | Email | Password |
|---|---|---|
| Admin / Manager | `admin@posterflow.test` | `PosterFlow!2026` |
| Poster Designer | `designer@posterflow.test` | `PosterFlow!2026` |
| Social Media Manager | `social@posterflow.test` | `PosterFlow!2026` |
| Graphics Reviewer | `graphics@posterflow.test` | `PosterFlow!2026` |

Set `DEMO_PASSWORD` in `.env.local` before seeding to use a different password. Demo posters use generated
placeholder artwork (marked “DEMO ARTWORK”) so the UI works before Drive is connected. **Real uploads always go to Google Drive.**
Change or deactivate the demo accounts before going live.

### 5. Connect Drive (as admin)

Sign in as the admin → **Google Drive** in the sidebar → follow the three steps (see
[Verifying the Google Drive integration](#verifying-the-google-drive-integration)).

---

## Deploying to Vercel

1. Push the `posterflow` folder to a Git repository and import it in <https://vercel.com/new>.
2. Framework preset: **Next.js** (auto-detected). Build command `npm run build`.
3. **Settings → Environment Variables**: add every variable from `.env.example`, with
   `NEXT_PUBLIC_APP_URL=https://your-app.vercel.app` (your real domain).
4. In Google Cloud, add `https://your-app.vercel.app/api/drive/callback` to the OAuth client’s redirect URIs.
5. In Supabase → **Authentication → URL Configuration**, set the Site URL to your domain.
6. Deploy, sign in as admin, and reconnect Drive from the production URL (the OAuth state cookie is per-domain).

Notes
- Uploads are sent through the Next.js API (so credentials stay server-side). Vercel limits request bodies to
  **4.5 MB on serverless functions**. For larger posters either deploy on a host without that limit
  (Render, Railway, Fly.io, a VM with `npm run build && npm start`) or lower `MAX_FILE_BYTES` in `src/lib/types.ts`.
- `maxDuration = 60` is set on upload routes; the Hobby plan caps at 60 s.

---

## Verifying the Google Drive integration

The integration is only considered working once a **real authorized upload and retrieval** succeeds:

1. **Connect** – OAuth consent; the refresh token is AES-256-GCM encrypted into `drive_settings`.
2. **Folder** – paste the folder ID/URL; the server calls `files.get` to confirm it is a folder, not trashed, and writable.
3. **Test** – the server uploads a PNG into the folder, downloads it with `alt=media`, compares the bytes, then deletes it.
   The result (pass/fail + message + time) is saved and shown on the settings page and the dashboard.

After the test passes, upload a poster as the designer and confirm:
- a `PF-xxxx – Title` sub-folder appears in Drive containing `v1_<file>`,
- the poster preview loads in the gallery (served via `/api/posters/[id]/image`),
- “Open in Drive” on the detail page opens the file (`webViewLink`).

---

## Security notes

- OAuth client secret, service-role key and encryption key are **server-only** env vars (never `NEXT_PUBLIC_`).
- The Google refresh token is encrypted at rest and lives in `drive_settings`, a table with RLS enabled and **no policies**,
  so it can only be read with the service-role key on the server.
- Drive files are **not** shared publicly. The image route checks the user’s session, then streams the file.
- OAuth uses a random `state` value in an httpOnly cookie to prevent CSRF; only a signed-in admin can complete it.
- All writes go through API routes that check role and business rules; the database adds triggers for the
  Final-Four limit and “rejected posters can never be published”.
- Roles are read from `app_metadata` / `profiles`, never from user-editable metadata. Public sign-up should be disabled.
- Uploaded files are validated by magic bytes (PNG/JPEG/WEBP) and size on the server.

## Troubleshooting

| Message | Fix |
|---|---|
| “Supabase is not configured” on login | Fill `NEXT_PUBLIC_SUPABASE_URL` / `ANON_KEY` in `.env.local` and restart. |
| “Google Drive is not connected…” when uploading | Admin must complete Settings → Google Drive. |
| `redirect_uri_mismatch` from Google | Add the exact `…/api/drive/callback` URL shown on the settings page to the OAuth client. |
| “Google did not return a refresh token” | Remove the app at <https://myaccount.google.com/permissions> and connect again. |
| “Folder … was not found or the connected Google account cannot access it” | Wrong ID, or the connected account lacks Editor access. |
| `invalid_grant` after a week | External app in Testing mode – publish the consent screen or use an Internal app, then reconnect. |
| “Daily limit reached” | Designer has uploaded `DAILY_UPLOAD_LIMIT` posters today (`APP_TIMEZONE`). |
| 413 on Vercel for big files | See the 4.5 MB note under Deploying. |
