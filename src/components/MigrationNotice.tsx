import { Database } from 'lucide-react';

/** Shown wherever video data is needed but the 0002 migration has not been applied yet. */
export function MigrationNotice({ isAdmin }: { isAdmin: boolean }) {
  return (
    <div className="card flex items-start gap-3 border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
      <Database className="mt-0.5 h-5 w-5 shrink-0" />
      <div>
        <p className="font-semibold">Video storage isn’t set up yet</p>
        {isAdmin ? (
          <p className="mt-1">
            Run <code className="rounded bg-amber-100 px-1 font-mono">supabase/migrations/0002_videos.sql</code> in the Supabase SQL Editor. It only
            adds new tables and leaves existing posters untouched. Then reload this page.
          </p>
        ) : (
          <p className="mt-1">An admin needs to finish the video setup. Posters keep working normally.</p>
        )}
      </div>
    </div>
  );
}
