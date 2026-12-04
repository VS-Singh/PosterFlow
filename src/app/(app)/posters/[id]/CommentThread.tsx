'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Reply, Send } from 'lucide-react';
import { Alert, Avatar, Spinner } from '@/components/ui';
import { api } from '@/lib/api-client';
import { timeAgo } from '@/lib/time';
import { ROLE_LABELS, type Comment, type Profile } from '@/lib/types';

type Person = Pick<Profile, 'id' | 'full_name' | 'avatar_color' | 'role'>;

function Composer({
  posterId,
  parentId,
  onDone,
  placeholder,
  apiBase,
  onPosted,
}: {
  posterId: string;
  parentId?: string;
  onDone?: () => void;
  placeholder: string;
  apiBase?: string;
  /** Receives the saved comment; when given, the page is not reloaded. */
  onPosted?: (comment: Comment) => void;
}) {
  const router = useRouter();
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!body.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ comment: Comment }>(`${apiBase ?? `/api/posters/${posterId}`}/comments`, { method: 'POST', json: { body, parentId } });
      setBody('');
      onDone?.();
      if (onPosted) onPosted(res.comment);
      else router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={send} className="space-y-2">
      {error && <Alert>{error}</Alert>}
      <div className="flex gap-2">
        <textarea
          className="input min-h-[42px] flex-1"
          rows={parentId ? 1 : 2}
          placeholder={placeholder}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) send(e);
          }}
        />
        <button className="btn-primary self-end" disabled={busy || !body.trim()} aria-label="Send">
          {busy ? <Spinner /> : <Send className="h-4 w-4" />}
        </button>
      </div>
    </form>
  );
}

export function CommentThread({
  posterId,
  comments,
  people,
  versionNumbers,
  apiBase,
  onPosted,
}: {
  posterId: string;
  comments: Comment[];
  people: Record<string, Person>;
  versionNumbers: Record<string, number>;
  /** Optional API base (e.g. /api/videos/<id>). Defaults to the poster endpoint. */
  apiBase?: string;
  onPosted?: (comment: Comment) => void;
}) {
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const roots = comments.filter((c) => !c.parent_id);
  const replies = (id: string) => comments.filter((c) => c.parent_id === id);

  const Item = ({ c, small }: { c: Comment; small?: boolean }) => {
    const p = people[c.author_id];
    return (
      <div className="flex gap-3">
        <Avatar name={p?.full_name ?? '?'} color={p?.avatar_color} size={small ? 24 : 30} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
            <span className="font-medium">{p?.full_name ?? 'Former member'}</span>
            {p && <span className="text-xs text-gray-400">{ROLE_LABELS[p.role]}</span>}
            {c.version_id && versionNumbers[c.version_id] && <span className="text-xs text-gray-400">· on v{versionNumbers[c.version_id]}</span>}
            <span className="text-xs text-gray-400" suppressHydrationWarning>· {timeAgo(c.created_at)}</span>
          </div>
          <p className="mt-0.5 whitespace-pre-wrap text-sm text-gray-700">{c.body}</p>
        </div>
      </div>
    );
  };

  return (
    <div className="card p-4">
      <h3 className="mb-3 font-semibold">Comments <span className="text-gray-400">({comments.length})</span></h3>
      <Composer posterId={posterId} apiBase={apiBase} onPosted={onPosted} placeholder="Add a comment for the team… (Ctrl+Enter to send)" />
      <div className="mt-4 space-y-5">
        {roots.length === 0 && <p className="text-sm text-gray-500">No comments yet. Start the conversation.</p>}
        {roots.map((c) => (
          <div key={c.id} className="space-y-3">
            <Item c={c} />
            <div className="ml-10 space-y-3 border-l border-gray-100 pl-4">
              {replies(c.id).map((r) => (
                <Item key={r.id} c={r} small />
              ))}
              {replyTo === c.id ? (
                <Composer posterId={posterId} apiBase={apiBase} parentId={c.id} onPosted={onPosted} placeholder="Write a reply…" onDone={() => setReplyTo(null)} />
              ) : (
                <button className="inline-flex items-center gap-1 text-xs font-medium text-gray-500 hover:text-gray-900" onClick={() => setReplyTo(c.id)}>
                  <Reply className="h-3.5 w-3.5" /> Reply
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
