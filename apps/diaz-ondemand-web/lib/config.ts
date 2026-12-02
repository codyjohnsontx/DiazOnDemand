import { isClerkPublishableKey } from './clerk-keys';

export const apiBaseUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';
const rawDevUserId = process.env.NEXT_PUBLIC_DEV_USER_ID?.trim();
export const devBypassEnabled =
  process.env.NODE_ENV !== 'production' && process.env.NEXT_PUBLIC_DEV_BYPASS_AUTH === 'true';
// True when middleware.ts wraps requests in clerkMiddleware, which is what makes
// Clerk's server-side auth() callable. It does whenever the publishable key is a
// real one, dev bypass or not.
export const clerkKeysConfigured = isClerkPublishableKey(
  process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
);
export const clerkEnabled = !devBypassEnabled && clerkKeysConfigured;
export const devUserId = devBypassEnabled ? rawDevUserId || 'dev_clerk_user' : null;
export const marketingSiteUrl =
  process.env.NEXT_PUBLIC_MARKETING_SITE_URL ?? 'https://www.diazmartialarts.com';
export const comingSoonEnabled =
  process.env.VOD_COMING_SOON === 'true' || process.env.NEXT_PUBLIC_VOD_COMING_SOON === 'true';
