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

## Inviting team members

PosterFlow accounts are created by the admin – nobody can sign up on their own.

1. Sign in at the production URL as the admin.
2. Open **Team** → **Add team member**.
3. Enter the person's name, email, role and an initial password (at least 8 characters):
   - **Poster Designer** – uploads posters and videos, uploads revisions
   - **Social Media Manager** – reviews captions, content, hashtags, platform fit
   - **Graphics Reviewer** – reviews typography, layout, colours, image quality
   - **Admin / Manager** – final approval, Final Four, team, reports, Drive settings
4. Send them the production URL, their email and the initial password through a private channel.
5. To remove access later, use **Deactivate** (their work stays; they can no longer sign in).

## Troubleshooting

| Symptom | Fix |
|---|---|
| Images don't load / "authorization expired" | Admin → Google Drive → Reconnect (needs the production redirect URI from step 4) |
| `redirect_uri_mismatch` | The redirect URI in Google Cloud must exactly match `<production URL>/api/drive/callback` |
| Everyone is sent to /login repeatedly | Check `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` in Vercel → Settings → Environment Variables, then redeploy |
| 504 on a very large video download | Use *Open in Drive*; Vercel functions stop after 300 s |
