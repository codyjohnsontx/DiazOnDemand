/**
 * Whether `key` is a Clerk publishable key Clerk itself would accept: a `pk_test_` or
 * `pk_live_` prefix, then the base64 of the instance's frontend API host with a trailing `$`.
 *
 * This mirrors `isPublishableKey` in `@clerk/shared/keys`, the check behind Clerk's
 * `Publishable key not valid` error, which is not exported by `@clerk/nextjs`. The app asks
 * it before constructing `clerkMiddleware` or mounting `<ClerkProvider>`, so the placeholder
 * `pk_test_your_key` in `.env.example` reads as "Clerk is not configured" instead of being
 * handed to Clerk and failing every route with a 500.
 */
export function isClerkPublishableKey(key: string | undefined): boolean {
  if (!key || !(key.startsWith('pk_test_') || key.startsWith('pk_live_'))) {
    return false;
  }

  const parts = key.split('_');
  if (parts.length !== 3 || !parts[2]) {
    return false;
  }

  let decoded: string;
  try {
    decoded = atob(parts[2]);
  } catch {
    return false;
  }

  if (!decoded.endsWith('$')) {
    return false;
  }
  const frontendApi = decoded.slice(0, -1);
  return !frontendApi.includes('$') && frontendApi.includes('.');
}

/**
 * Whether the app runs on Clerk: `clerkMiddleware` wraps every request and `<ClerkProvider>`
 * and server-side `auth()` are used. Always in a production build, so a missing or invalid key
 * there still fails loudly in Clerk; otherwise only with a key Clerk would accept.
 */
export const clerkInUse =
  process.env.NODE_ENV === 'production' ||
  isClerkPublishableKey(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY);
