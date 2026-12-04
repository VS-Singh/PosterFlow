'use client';
import { useEffect, useState } from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import { cx } from './ui';

type Tone = 'success' | 'error' | 'info';
interface ToastMsg {
  id: number;
  message: string;
  tone: Tone;
}

const EVENT = 'pf-toast';

/** Show a toast from any client component. */
export function toast(message: string, tone: Tone = 'success') {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(EVENT, { detail: { message, tone } }));
}

export function Toaster() {
  const [items, setItems] = useState<ToastMsg[]>([]);

  useEffect(() => {
    let n = 0;
    const onToast = (e: Event) => {
      const { message, tone } = (e as CustomEvent<{ message: string; tone: Tone }>).detail;
      const id = ++n + Date.now();
      setItems((prev) => [...prev.slice(-3), { id, message, tone }]);
      setTimeout(() => setItems((prev) => prev.filter((t) => t.id !== id)), tone === 'error' ? 8000 : 4000);
    };
    window.addEventListener(EVENT, onToast);
    return () => window.removeEventListener(EVENT, onToast);
  }, []);

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[60] flex flex-col items-center gap-2 px-4 sm:items-end sm:pr-6" aria-live="polite">
      {items.map((t) => {
        const Icon = t.tone === 'success' ? CheckCircle2 : t.tone === 'error' ? AlertCircle : Info;
        return (
          <div
            key={t.id}
            role={t.tone === 'error' ? 'alert' : 'status'}
            className={cx(
              'pointer-events-auto flex w-full max-w-sm items-start gap-2 rounded-xl border bg-white px-3 py-2.5 text-sm shadow-lift',
              t.tone === 'success' && 'border-emerald-200',
              t.tone === 'error' && 'border-red-200',
              t.tone === 'info' && 'border-gray-200',
            )}
          >
            <Icon
              className={cx(
                'mt-0.5 h-4 w-4 shrink-0',
                t.tone === 'success' && 'text-emerald-600',
                t.tone === 'error' && 'text-red-600',
                t.tone === 'info' && 'text-gray-500',
              )}
            />
            <p className="flex-1 text-gray-800">{t.message}</p>
            <button className="text-gray-400 hover:text-gray-700" onClick={() => setItems((p) => p.filter((x) => x.id !== t.id))} aria-label="Dismiss">
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
