'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, CheckCircle2, ChevronDown, Copy, Facebook, Instagram, RefreshCw, Unplug } from 'lucide-react';
import { Alert, Spinner, cx } from '@/components/ui';
import { ConfirmDialog } from '@/components/Modal';
import { toast } from '@/components/Toaster';
import { api } from '@/lib/api-client';
import { formatDate } from '@/lib/time';
import type { PublicConnection } from '@/lib/meta';

type Choice = { id: string; name: string; picture: string | null; instagram: string | null };

const STATUS: Record<PublicConnection['status'], { label: string; cls: string }> = {
  connected: { label: 'Connected', cls: 'bg-emerald-100 text-emerald-800' },
  pending_page: { label: 'Choose a Page', cls: 'bg-amber-100 text-amber-800' },
  reauth_required: { label: 'Reconnect needed', cls: 'bg-red-100 text-red-700' },
  disconnected: { label: 'Not connected', cls: 'bg-slate-200 text-slate-700' },
};

export function MetaIntegration({ initial, initialChoices }: { initial: PublicConnection; initialChoices: Choice[] }) {
  const router = useRouter();
  const [c, setC] = useState(initial);
  const [choices, setChoices] = useState(initialChoices);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmOff, setConfirmOff] = useState(false);
  const [guide, setGuide] = useState(!initial.configured);

  async function act(action: string, extra: Record<string, unknown> = {}) {
    setBusy(action);
    try {
      const res = await api<{ connection: PublicConnection; message?: string }>('/api/meta', { method: 'POST', json: { action, ...extra } });
      setC(res.connection);
      setChoices([]);
      toast(res.message ?? (action === 'disconnect' ? 'Facebook and Instagram disconnected.' : action === 'select' ? 'Page connected.' : 'Connection refreshed.'));
      router.refresh();
      return true;
    } catch (e) {
      toast((e as Error).message, 'error');
      return false;
    } finally {
      setBusy(null);
    }
  }

  const connect = () => {
    setBusy('connect');
    window.location.href = '/api/meta/connect';
  };

  const fbOn = c.status === 'connected' && !!c.pageId;
  const igOn = fbOn && !!c.igUserId;
  const st = STATUS[c.status];
  const blocked = !c.migrated || !c.configured;

  return (
    <section className="card overflow-hidden">
      <div className="flex flex-col gap-2 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-semibold text-navy-950">Social media integration</h2>
          <p className="text-sm text-slate-500">Publish approved posters and videos to the GetSetFix Facebook Page and Instagram account through Meta’s official Graph API.</p>
        </div>
        <span className={cx('inline-flex shrink-0 self-start rounded-full px-2.5 py-0.5 text-xs font-medium sm:self-auto', st.cls)}>{st.label}</span>
      </div>

      <div className="space-y-4 p-5">
        {!c.migrated && <Alert tone="warning">Run database migrations 0004 and 0005 in Supabase before connecting Facebook.</Alert>}
        {c.migrated && !c.configured && (
          <Alert tone="warning">
            Meta isn’t configured on the server yet. Add <code className="font-mono">META_APP_ID</code> and <code className="font-mono">META_APP_SECRET</code> to the environment
            (see the setup steps below), then restart or redeploy.
          </Alert>
        )}
        {c.status === 'reauth_required' && (
          <Alert>
            <span className="inline-flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>Facebook no longer accepts PosterFlow’s access{c.lastError ? `: ${c.lastError}` : '.'} Reconnect to keep publishing.</span>
            </span>
          </Alert>
        )}
        {c.status === 'connected' && c.lastError && <Alert tone="warning">Last check: {c.lastError}</Alert>}

        {choices.length > 0 && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
            <p className="mb-3 text-sm font-medium text-amber-900">Facebook shared more than one Page. Choose the one PosterFlow should publish to:</p>
            <ul className="grid gap-2 sm:grid-cols-2">
              {choices.map((p) => (
                <li key={p.id}>
                  <button
                    className="flex w-full items-center gap-3 rounded-lg bg-white p-3 text-left ring-1 ring-slate-200 hover:ring-brand-400 disabled:opacity-60"
                    disabled={busy !== null}
                    onClick={() => act('select', { pageId: p.id })}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {p.picture ? <img src={p.picture} alt="" className="h-9 w-9 rounded-full object-cover" /> : <Facebook className="h-9 w-9 text-[#1877F2]" />}
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">{p.name}</span>
                      <span className="block truncate text-xs text-slate-500">{p.instagram ? `Instagram @${p.instagram}` : 'No Instagram account linked'}</span>
                    </span>
                    {busy === 'select' && <Spinner className="ml-auto" />}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="grid gap-4 md:grid-cols-2">
          <AccountCard
            icon={<Facebook className="h-5 w-5" />}
            iconCls="bg-[#1877F2] text-white"
            platform="Facebook Page"
            on={fbOn}
            name={c.pageName}
            handle={c.pageId ? `Page ID ${c.pageId}` : null}
            picture={c.pagePicture}
            lastSync={c.lastSyncAt}
            emptyText="No Page connected."
          >
            {fbOn ? (
              <>
                <button className="btn-secondary" onClick={() => act('sync')} disabled={busy !== null}>
                  {busy === 'sync' ? <Spinner /> : <RefreshCw className="h-4 w-4" />} Refresh
                </button>
                <button className="btn-secondary" onClick={connect} disabled={busy !== null || blocked}>Reconnect</button>
                <button className="btn-secondary text-red-600" onClick={() => setConfirmOff(true)} disabled={busy !== null}>
                  <Unplug className="h-4 w-4" /> Disconnect
                </button>
              </>
            ) : (
              <button className="btn-primary" onClick={connect} disabled={busy !== null || blocked}>
                {busy === 'connect' ? <Spinner /> : <Facebook className="h-4 w-4" />} {c.status === 'reauth_required' ? 'Reconnect Facebook' : 'Connect Facebook'}
              </button>
            )}
          </AccountCard>

          <AccountCard
            icon={<Instagram className="h-5 w-5" />}
            iconCls="bg-gradient-to-br from-[#f58529] via-[#dd2a7b] to-[#8134af] text-white"
            platform="Instagram Professional account"
            on={igOn}
            name={c.igName || (c.igUsername ? `@${c.igUsername}` : null)}
            handle={c.igUsername ? `@${c.igUsername}` : null}
            picture={c.igPicture}
            lastSync={c.lastSyncAt}
            emptyText={fbOn ? 'No Instagram Professional account is linked to this Facebook Page.' : 'Instagram connects through the Facebook Page it is linked to.'}
          >
            {igOn ? (
              <button className="btn-secondary" onClick={() => act('sync')} disabled={busy !== null}>
                {busy === 'sync' ? <Spinner /> : <RefreshCw className="h-4 w-4" />} Refresh
              </button>
            ) : fbOn ? (
              <button className="btn-primary" onClick={() => act('sync')} disabled={busy !== null}>
                {busy === 'sync' ? <Spinner /> : <Instagram className="h-4 w-4" />} Connect Instagram
              </button>
            ) : (
              <button className="btn-primary" onClick={connect} disabled={busy !== null || blocked}>
                <Instagram className="h-4 w-4" /> Connect Instagram
              </button>
            )}
          </AccountCard>
        </div>

        {fbOn && !c.publicMediaReady && (
          <Alert tone="info">
            Facebook image posts work now. Instagram posts and Facebook videos need PosterFlow running at a public <strong>https</strong> address (the deployed site), because
            Meta downloads the media from PosterFlow. They’ll be enabled automatically once <code className="font-mono">NEXT_PUBLIC_APP_URL</code> is your live https URL.
          </Alert>
        )}

        {(c.scopes.length > 0 || c.tokenExpiresAt || c.connectedAt) && (
          <dl className="grid gap-x-6 gap-y-1 text-xs text-slate-500 sm:grid-cols-3">
            {c.connectedAt && (<div><dt className="inline font-medium text-slate-600">Connected: </dt><dd className="inline">{formatDate(c.connectedAt)}</dd></div>)}
            <div><dt className="inline font-medium text-slate-600">Access expires: </dt><dd className="inline">{c.tokenExpiresAt ? formatDate(c.tokenExpiresAt) : fbOn ? 'Does not expire (Page token)' : '—'}</dd></div>
            <div><dt className="inline font-medium text-slate-600">Graph API: </dt><dd className="inline">{c.graphVersion}</dd></div>
            {c.scopes.length > 0 && (<div className="sm:col-span-3"><dt className="inline font-medium text-slate-600">Permissions granted: </dt><dd className="inline">{c.scopes.join(', ')}</dd></div>)}
          </dl>
        )}

        <div className="rounded-xl ring-1 ring-slate-200">
          <button className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-medium text-navy-950" onClick={() => setGuide((v) => !v)} aria-expanded={guide}>
            Meta Developer setup
            <ChevronDown className={cx('h-4 w-4 transition', guide && 'rotate-180')} />
          </button>
          {guide && <SetupGuide redirectUri={c.redirectUri} />}
        </div>
      </div>

      <ConfirmDialog
        open={confirmOff}
        title="Disconnect Facebook and Instagram?"
        message="PosterFlow will forget the Page access it holds. Nothing already posted is removed. Publishing stops until someone reconnects. To fully revoke access, also remove PosterFlow under Facebook Settings → Business integrations."
        confirmLabel="Disconnect"
        busy={busy === 'disconnect'}
        onCancel={() => setConfirmOff(false)}
        onConfirm={async () => {
          if (await act('disconnect')) setConfirmOff(false);
        }}
      />
    </section>
  );
}

function AccountCard({
  icon,
  iconCls,
  platform,
  on,
  name,
  handle,
  picture,
  lastSync,
  emptyText,
  children,
}: {
  icon: React.ReactNode;
  iconCls: string;
  platform: string;
  on: boolean;
  name: string | null;
  handle: string | null;
  picture: string | null;
  lastSync: string | null;
  emptyText: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col rounded-xl p-4 ring-1 ring-slate-200">
      <div className="flex items-center gap-3">
        <span className={cx('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', iconCls)}>{icon}</span>
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{platform}</p>
          <p className="flex items-center gap-1.5 text-sm font-medium">
            {on ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <span className="h-2 w-2 rounded-full bg-slate-300" />}
            {on ? 'Connected' : 'Not connected'}
          </p>
        </div>
      </div>
      {on ? (
        <div className="mt-3 flex items-center gap-3 rounded-lg bg-slate-50 p-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {picture ? <img src={picture} alt="" className="h-10 w-10 rounded-full object-cover" /> : <span className="h-10 w-10 rounded-full bg-slate-200" />}
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-navy-950">{name}</p>
            {handle && <p className="truncate text-xs text-slate-500">{handle}</p>}
            <p className="text-[11px] text-slate-400" suppressHydrationWarning>Last sync: {lastSync ? formatDate(lastSync, true) : 'never'}</p>
          </div>
        </div>
      ) : (
        <p className="mt-3 text-sm text-slate-500">{emptyText}</p>
      )}
      <div className="mt-auto flex flex-wrap gap-2 pt-4">{children}</div>
    </div>
  );
}

function SetupGuide({ redirectUri }: { redirectUri: string }) {
  return (
    <ol className="list-decimal space-y-2 border-t border-slate-200 px-9 py-4 text-sm text-slate-700">
      <li>
        At <span className="font-medium">developers.facebook.com</span> → My Apps → Create app → choose <em>Other</em> → <em>Business</em>. Connect it to the GetSetFix Business
        portfolio.
      </li>
      <li>Add the <strong>Facebook Login for Business</strong> product (or Facebook Login). Under its settings, add this Valid OAuth Redirect URI:</li>
      <li className="list-none">
        <span className="flex items-center gap-2 rounded-lg bg-slate-100 px-3 py-2 font-mono text-xs">
          <span className="min-w-0 flex-1 break-all">{redirectUri}</span>
          <button
            className="shrink-0 text-slate-500 hover:text-navy-950"
            aria-label="Copy redirect URI"
            onClick={() => navigator.clipboard.writeText(redirectUri).then(() => toast('Copied.'))}
          >
            <Copy className="h-4 w-4" />
          </button>
        </span>
      </li>
      <li>
        Under App settings → Basic, copy the App ID and App secret into the server environment as <code className="font-mono">META_APP_ID</code> and{' '}
        <code className="font-mono">META_APP_SECRET</code> (Vercel → Settings → Environment Variables). Never put them in the browser or in git.
      </li>
      <li>
        Permissions PosterFlow asks for: <code className="font-mono text-xs">pages_show_list, pages_read_engagement, pages_manage_posts, instagram_basic, instagram_content_publish, business_management</code>.
      </li>
      <li>The Instagram account must be a Professional (Business or Creator) account linked to the Facebook Page, and you must be an admin of the Page.</li>
      <li>
        While the app is in Development mode, only people with a role on the app can connect. For the GetSetFix team’s own Page that’s usually enough. Otherwise request{' '}
        <strong>Advanced Access</strong> for the permissions above through App Review, which needs Business Verification, a privacy policy URL and a screencast.
      </li>
    </ol>
  );
}
