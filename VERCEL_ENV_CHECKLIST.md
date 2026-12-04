# Vercel production environment checklist

Names and purpose only. Never paste values into chat, Git, or logs.
Set every variable for the **Production** environment in Vercel
(Project → Settings → Environment Variables).

## Required

| Variable | Sensitive? | Where the value comes from | Notes |
|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | No | Supabase → Project Settings → API | Project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | No | Supabase → API keys (publishable/anon) | Browser-safe, protected by RLS |
| `SUPABASE_SERVICE_ROLE_KEY` | **Yes** | Supabase → API keys (service role/secret) | **Rotate first.** Server only. Never `NEXT_PUBLIC_` |
| `GOOGLE_CLIENT_ID` | Yes | Google Cloud → Credentials → OAuth client | Same client as before |
| `GOOGLE_CLIENT_SECRET` | **Yes** | Google Cloud → Credentials → OAuth client | **Rotate first.** Server only |
| `TOKEN_ENCRYPTION_KEY` | **Yes** | Your existing 64-hex key | **Do not change** (see below) |
| `NEXT_PUBLIC_APP_URL` | No | Your Vercel URL, e.g. `https://<project>.vercel.app` | Used for the Google redirect. Set by `vercel-env.ps1 -AppUrl` |
| `APP_TIMEZONE` | No | e.g. `Asia/Kolkata` | Read at **build time** (`next.config.mjs`) |

## Nightly Drive backup (recommended)

| Variable | Sensitive? | Where the value comes from | Notes |
|---|---|---|---|
| `CRON_SECRET` | **Yes** | Generate any long random value | Lets Vercel Cron start the nightly backup, Drive record sync, verification and log archive at 02:00 IST. Without it the schedule is off, and the free Supabase project can pause after a week of no use. |

## Social publishing (Facebook + Instagram)

Leave these unset and social publishing stays off. Everything else keeps working.

| Variable | Sensitive? | Where the value comes from | Notes |
|---|---|---|---|
| `META_APP_ID` | No | developers.facebook.com → your app → App settings → Basic | Server only |
| `META_APP_SECRET` | **Yes** | Same page, *App secret* | Server only. Never `NEXT_PUBLIC_` |
| `META_GRAPH_VERSION` | No | Optional, default `v23.0` | Only change when Meta retires the version |

`TOKEN_ENCRYPTION_KEY` also encrypts the Facebook Page token and signs the short-lived
media links Meta downloads from. Changing it means reconnecting Facebook as well as Drive.

## Optional (defaults are fine)

| Variable | Default | Purpose |
|---|---|---|
| `DAILY_UPLOAD_LIMIT` | `10` | Posters per designer per day (a carousel counts once) |
| `VIDEO_MAX_MB` | `500` | Largest video accepted |
| `VIDEO_DAILY_UPLOAD_LIMIT` | `10` | Videos per designer per day |

## Not for production

| Variable | Why |
|---|---|
| `DEMO_PASSWORD` | Used only by `scripts/seed.mjs`, which creates demo accounts. Do not set it in Vercel and do not run the seed against production. The database currently has no demo accounts, so none are exposed. |
| `NEXT_DIST_DIR`, `NEXT_TELEMETRY_DISABLED` | Local build/test settings only |

## Rotation steps (before deploying)

1. **Supabase service role**: create the new secret key, update
   `SUPABASE_SERVICE_ROLE_KEY` in Vercel and in your local `.env.local`, then
   revoke the old key. The app stops working with the old key once it's revoked.
2. **Google OAuth client secret**: generate a new secret in Google Cloud, update
   `GOOGLE_CLIENT_SECRET` in Vercel and `.env.local`, then delete the old secret.
   Existing refresh tokens usually keep working; if Drive reports an authorization
   error after rotation, reconnect Drive in **Settings → Google Drive**.
3. Keep `GOOGLE_CLIENT_ID` unless you create a new OAuth client.

## Why `TOKEN_ENCRYPTION_KEY` must not change

The Google refresh token is stored in `drive_settings.refresh_token_encrypted`,
encrypted with this key (AES-256-GCM). If the key changes, the stored token can
no longer be decrypted, and every upload, download, preview and Drive test fails
until an admin reconnects Google Drive. Reconnecting fixes it, but nothing is lost.
Keep the existing key so the connection carries over without reconnecting.

## After setting the variables

- Set `NEXT_PUBLIC_APP_URL` to the Vercel URL, and redeploy.
- Supabase → Authentication → URL Configuration: Site URL = Vercel URL.
- Google Cloud OAuth client: add `https://<project>.vercel.app/api/drive/callback`
  to Authorized redirect URIs (keep the localhost one).
- Supabase → Authentication → URL Configuration → *Redirect URLs*: add
  `https://<project>.vercel.app/auth/confirm` (invitation and password-reset links land there).
- Meta app → Facebook Login settings → *Valid OAuth Redirect URIs*: add
  `https://<project>.vercel.app/api/meta/callback`.
- Confirm no `NEXT_PUBLIC_` variable holds a secret.
