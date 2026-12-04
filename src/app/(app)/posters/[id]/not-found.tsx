import Link from 'next/link';
import { EmptyState } from '@/components/ui';

export default function NotFound() {
  return (
    <EmptyState title="Poster not found">
      It may have been removed. <Link href="/posters" className="font-medium underline">Back to the gallery</Link>
    </EmptyState>
  );
}
