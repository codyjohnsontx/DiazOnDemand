import { clerkMiddleware, createRouteMatcher } from '@clerk/nextjs/server';
import { type NextRequest, NextResponse } from 'next/server';
import { isClerkPublishableKey } from './lib/clerk-keys';

// /subscribe itself is public: it is the sales page a prospective member
// reaches before they have an account, and it asks them to sign in only when
// they start checkout. The Stripe return pages under it stay protected.
const isProtectedRoute = createRouteMatcher([
  '/account(.*)',
  '/favorites(.*)',
  '/journal(.*)',
  '/subscribe/(.*)',
  '/admin(.*)',
]);

// Keep these auth flags in sync with lib/config.ts. Middleware runs in the
// Edge runtime, so this file reads process.env directly instead of importing
// the shared app config module.
const devBypassEnabled =
  process.env.NODE_ENV !== 'production' && process.env.NEXT_PUBLIC_DEV_BYPASS_AUTH === 'true';
const clerkKeysConfigured = isClerkPublishableKey(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY);
const comingSoonEnabled =
  process.env.VOD_COMING_SOON === 'true' || process.env.NEXT_PUBLIC_VOD_COMING_SOON === 'true';

function comingSoonRedirect(req: NextRequest) {
  if (!comingSoonEnabled || req.nextUrl.pathname === '/') {
    return null;
  }

  const url = req.nextUrl.clone();
  url.pathname = '/';
  url.search = '';
  // NextResponse, not Response.redirect: clerkMiddleware appends its auth
  // headers to whatever this returns, and Response.redirect's headers are
  // immutable, so every walled path answered 500 (TypeError: immutable).
  return NextResponse.redirect(url, 302);
}

const withClerk = clerkMiddleware(
  async (auth, req) => {
    const walled = comingSoonRedirect(req);
    if (walled) {
      return walled;
    }

    if (devBypassEnabled) {
      return;
    }

    if (isProtectedRoute(req)) {
      await auth.protect();
      return;
    }
  },
  {
    // Without this, a signed-out page load of a protected route is redirected to
    // Clerk's hosted Account Portal on another domain rather than to the app's
    // own sign-in page. Clerk appends redirect_url so sign-in returns here.
    signInUrl: '/sign-in',
  },
);

// Used when the publishable key is missing or a placeholder, as in a verbatim
// copy of .env.example. clerkMiddleware is never constructed then: it asserts
// its keys before any handler runs, so wrapping requests in it answered every
// route - the public home page included - with a 500. Protected routes are
// still never served without the dev bypass; they go to /sign-in, which says
// member access is not configured.
function withoutClerk(req: NextRequest) {
  const walled = comingSoonRedirect(req);
  if (walled) {
    return walled;
  }

  if (devBypassEnabled || !isProtectedRoute(req)) {
    return NextResponse.next();
  }

  return NextResponse.redirect(new URL('/sign-in', req.url), 307);
}

export default clerkKeysConfigured ? withClerk : withoutClerk;

export const config = {
  matcher: [
    '/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)',
    '/(api|trpc)(.*)',
  ],
};
