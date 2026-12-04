'use client';
import { AlertTriangle } from 'lucide-react';

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="card mx-auto mt-10 max-w-lg p-6 text-center">
      <AlertTriangle className="mx-auto mb-3 h-10 w-10 text-amber-500" />
      <h1 className="text-lg font-semibold">Something went wrong</h1>
      <p className="mt-1 text-sm text-gray-600">{error.message || 'An unexpected error occurred while loading this page.'}</p>
      {error.digest && <p className="mt-1 font-mono text-xs text-gray-400">Ref: {error.digest}</p>}
      <button className="btn-primary mt-4" onClick={reset}>Try again</button>
    </div>
  );
}
