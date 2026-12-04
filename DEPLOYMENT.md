# Deploying GetSetFix PosterFlow to Vercel

The app runs on Vercel with a free `*.vercel.app` URL (no custom domain needed).
It keeps using the **same** Supabase project and the **same** Google Drive connection,
so every existing poster, video, review and account carries over unchanged.

## What the production setup changes (and what it doesn't)

| Item | Production |
|---|---|
| Database / records | Same Supabase project – nothing is copied, recreated or deleted |
| Google Drive | Same connection. The encrypted refresh token in Supabase is reused because `TOKEN_ENCRYPTION_KEY`, `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are copied unchanged. |
| Secrets | Stored in Vercel as environment variables (server secrets marked *sensitive*). Never committed, never sent to the browser. |
| Login / roles | Unchanged: Supabase email + password, role checks on every page and API route |
| Large files | Posters over 4 MB and all videos upload in 4 MB chunks; images, downloads and video playback stream – so Vercel's 4.5 MB request/response limits don't apply. |

## Vercel plan

Vercel's **Hobby (free) plan is for personal, non-commercial use**. A tool used by a
company team should run on **Pro**. Functions on either plan have a 300-second limit,
so downloading a very large video (hundreds of MB on a slow connection) may time out –
use *Open in Drive* for those.

## One-time setup

All commands run from the `posterflow` folder.

1. **Log in to Vercel** (opens your browser):
   ```powershell
   npx vercel login
   ```
2. **Create and link the project**:
   ```powershell
   npx vercel project add getsetfix-posterflow
   npx vercel link --yes --project getsetfix-posterflow
   ```
   Your production URL will be `https://getsetfix-posterflow.vercel.app`
   (check the exact name with `npx vercel project inspect getsetfix-posterflow`).
3. **Copy environment variables** (values are never printed):
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\vercel-env.ps1 -AppUrl https://getsetfix-posterflow.vercel.app
   ```
4. **Google OAuth redirect** – Google Cloud Console → APIs & Services → Credentials →
   your OAuth client → *Authorized redirect URIs* → add
   `https://getsetfix-posterflow.vercel.app/api/drive/callback` (keep the localhost one).
   This is only needed if an admin ever reconnects Drive from production.
   If the OAuth consent screen is *External* and still in **Testing**, Google expires the
   refresh token after 7 days – publish it (or use an *Internal* Workspace app).
5. **Supabase** – Authentication → URL Configuration → set *Site URL* to the production URL.
   Keep *Allow new users to sign up* **off** (the admin creates accounts).
6. **Deploy**:
   ```powershell
   npx vercel deploy --prod
   ```

Later updates: run `npx vercel deploy --prod` again. Environment variables stay in Vercel.

## Database migrations for access management and social publishing

Run these in the Supabase SQL Editor, **as two separate runs, in this order**
(Postgres won't use a new enum value in the same transaction that adds it):

1. `supabase/migrations/0004_role_values.sql` (adds the Super Admin and Manager roles)
2. `supabase/migrations/0005_access_audit_social.sql` (permissions, audit log, social tables)

Both are additive: no existing rows are changed or removed, except that the earliest
active Admin is promoted to **Super Admin** if there isn't one yet. Until they run, the
portal keeps its original role rules and Admin Settings shows a reminder.

## Inviting team members

PosterFlow accounts are created by an admin – nobody can sign up on their own.

1. Sign in, open **Admin Settings → Team members → Invite member**.
2. Enter the name, email and role, and choose either:
   - **Email an invitation**: Supabase emails a link to `/auth/confirm`, where they choose a password.
   - **Set an initial password**: share it with them privately.
3. Roles: **Super Admin** (everything, including permissions), **Admin** (everything except
   integrations and portal settings by default; cannot change a Super Admin), **Manager**
   (approves and rejects, sees reports), **Designer / Team Member** (uploads and edits their own
   work), plus the two reviewer roles.
4. Fine-tune what each role, or one person, may do in **Admin Settings → Roles & permissions**
   (Super Admin only).
5. To remove access, use **Deactivate** (their work stays; they can no longer sign in).
   **Remove** works only for accounts with no uploads, reviews or comments.

Supabase's built-in email sender allows only a few emails per hour. For a team, set up
custom SMTP in Supabase → Authentication → Emails (SMTP settings).
Add `<production URL>/auth/confirm` under Authentication → URL Configuration → *Redirect URLs*.

## Backups and records in Google Drive

Media has always lived in Google Drive. Records (posters, reviews, comments, approvals,
publishing, logs) live in the Supabase database, which enforces numbering, limits and
all-or-nothing changes. Drive now also holds a complete, verified copy of those records:

| What | Where in Drive | When |
|---|---|---|
| Full JSON backup of every table (no tokens or secrets) | `<root>/PosterFlow Backups/`, newest 30 kept | Nightly, or **Admin Settings → Backups & Drive → Back up now** |
| `poster.json` / `video.json` with the item's full history | Inside each poster's or video's own folder | Right after every change, plus a nightly catch-up |
| Activity and audit logs older than 12 months | `<root>/PosterFlow Archive/`, one file per table per month | Nightly. Rows are removed from the database only after the file is read back and every row is confirmed. |

**Verification** runs nightly. It compares every Drive record with the database: content
hash, plus Drive's own checksum to catch hand edits. It also fully re-reads a sample of files
and opens the latest backup to confirm all tables are present and no secrets are in it. The
**Backups & Drive** tab counts consecutive clean days. After 14 clean days, the Drive copy can
be relied on for recovery.

**Setup:** add `CRON_SECRET` to Vercel (see `VERCEL_ENV_CHECKLIST.md`) and redeploy.
`vercel.json` schedules `/api/cron/nightly` daily at 20:30 UTC (02:00 IST). On the Hobby plan
Vercel may start it at any point within that hour.

**Keep the backup folders private:** share the root PosterFlow folder only with people who need
it. Anyone with edit access to Drive can edit or delete files there. PosterFlow detects
edited records, but it can't stop the edits.

**Monthly:** download `PosterFlow Backups` (or use Google Takeout) to a computer or an external
drive, as an offline copy in case the Google account itself is lost.

## Facebook and Instagram publishing (Meta)

PosterFlow publishes through Meta's official Graph API. Tokens stay on the server,
encrypted with `TOKEN_ENCRYPTION_KEY`; the browser never sees them.

### 1. Requirements
- The GetSetFix **Facebook Page**, with your Facebook account as a Page admin.
- An **Instagram Professional** (Business or Creator) account **linked to that Page**
  (Instagram app → Settings → Account type and tools / Facebook Page connection).
- A **Meta Business portfolio** (business.facebook.com) that owns the Page.

### 2. Create the Meta app
1. developers.facebook.com → **My Apps → Create app** → use case *Other* → type **Business**,
   linked to the GetSetFix Business portfolio.
2. Add the product **Facebook Login for Business** (or *Facebook Login*).
   In its **Settings**, add the *Valid OAuth Redirect URIs*:
   - `https://<production URL>/api/meta/callback`
   - `http://localhost:3000/api/meta/callback` (local testing, optional)
3. **App settings → Basic**: fill in the Privacy Policy URL, App icon and category, then copy the
   **App ID** and **App secret** into Vercel as `META_APP_ID` and `META_APP_SECRET` (server only).
4. Redeploy so the new variables take effect.

### 3. Permissions PosterFlow requests
| Permission | Why |
|---|---|
| `pages_show_list` | List the Pages you manage so you can pick the GetSetFix Page |
| `pages_read_engagement` | Read Page details (name, picture) and post links |
| `pages_manage_posts` | Publish photos, multi-photo posts and videos to the Page |
| `instagram_basic` | Read the linked Instagram account (username, picture) |
| `instagram_content_publish` | Publish images, carousels and Reels to Instagram |
| `business_management` | Access Pages and Instagram accounts owned through a Business portfolio |

### 4. App mode and App Review
- In **Development** mode, only people with a role on the Meta app (Admin, Developer, Tester)
  can connect, and posts are made with their access. For publishing to GetSetFix's own Page
  by its own admins, this is often enough. Add each PosterFlow admin who will press *Connect*
  as an app role under **App roles**.
- To switch the app to **Live** (or if Meta asks), request **Advanced Access** for the
  permissions above in **App Review → Permissions and features**. Meta usually needs
  **Business Verification**, a privacy-policy URL, a description of the use case, and a
  screencast showing the connect and publish flow in PosterFlow.

### 5. Connect in PosterFlow
Admin Settings → **Integrations** → **Connect Facebook**. Approve in Facebook and tick the
GetSetFix Page (and its Instagram account). If several Pages were shared, pick one.
If Instagram shows as not connected, check the link between the Page and the Instagram
account, then press **Connect Instagram** to refresh.

### 6. Limits to know
- Instagram and Facebook video posts need PosterFlow at a **public https URL**: Meta's
  servers download the media through short-lived signed links (30 minutes).
  Facebook image posts are uploaded directly and also work locally.
- Instagram: JPEG only (PosterFlow converts PNG/WebP automatically; the file in Drive is
  untouched), 8 MB, aspect ratio between 4:5 and 1.91:1, up to 10 carousel slides,
  2,200-character captions, 30 hashtags, and 100 API posts per 24 hours.
- Facebook photos: 4 MB each (PosterFlow re-compresses larger images to JPEG).
- Only content with status **Manager Approved**, **Final Four** or **Published** can be published.
- Publishing results (post ID and link, or the exact error from Meta) are stored in
  **Social History**, where failed posts can be retried.

## Troubleshooting

| Symptom | Fix |
|---|---|
| Images don't load / "authorization expired" | Admin → Google Drive → Reconnect (needs the production redirect URI from step 4) |
| `redirect_uri_mismatch` | The redirect URI in Google Cloud must exactly match `<production URL>/api/drive/callback` |
| Everyone is sent to /login repeatedly | Check `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` in Vercel → Settings → Environment Variables, then redeploy |
| 504 on a very large video download | Use *Open in Drive*; Vercel functions stop after 300 s |
