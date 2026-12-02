import { redirect } from 'next/navigation';
import { auth } from '@clerk/nextjs/server';
import { ComingSoonView } from '@/components/coming-soon-view';
import { LandingView } from '@/components/landing-view';
import { clerkKeysConfigured, comingSoonEnabled } from '@/lib/config';

export const dynamic = 'force-dynamic';

export default async function Home() {
  if (comingSoonEnabled) {
    return <ComingSoonView />;
  }

  // auth() throws unless clerkMiddleware ran for this request, and middleware.ts
  // only constructs it when Clerk has real keys.
  if (clerkKeysConfigured) {
    const { userId } = await auth();
    if (userId) redirect('/library');
  }
  return <LandingView />;
}
