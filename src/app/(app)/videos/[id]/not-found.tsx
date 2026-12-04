import Link from 'next/link';
import { EmptyState } from '@/components/ui';

export default function NotFound() {
  return (
    <EmptyState title="Video not found">
      It may have been removed. <Link href="/videos" className="font-medium underline">Back to the Video Gallery</Link>
    </EmptyState>
  );
}
