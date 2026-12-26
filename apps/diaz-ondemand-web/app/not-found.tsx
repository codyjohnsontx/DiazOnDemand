import type { Metadata } from 'next';
import { AppShell } from '@/components/app-shell';
import { EmptyState } from '@/components/empty-state';

export const metadata: Metadata = { title: 'Page not found' };

/**
 * Shown for any address the app has no page for. Without this file Next serves
 * its own 404, which sets the page colours from the device theme and so turns
 * the dark design white, header included, on a device in light mode.
 */
export default function NotFound() {
  return (
    <AppShell>
      <EmptyState ctaHref="/library" ctaLabel="Back to library" title="Page not found" />
    </AppShell>
  );
}
