import type { NextFetchEvent } from 'next/server';
import { NextRequest } from 'next/server';
import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

// Syntactically valid, made-up Clerk keys: the publishable key decodes to a
// frontend API host that does not exist. Every request here is anonymous, so
// Clerk resolves it as signed-out without any network call.
const FAKE_PUBLISHABLE_KEY = `pk_test_${Buffer.from('fake-frontend.clerk.accounts.dev$').toString('base64')}`;
const FAKE_SECRET_KEY = 'sk_test_fakefakefakefakefakefakefakefakefake';

// The placeholder earlier versions of apps/diaz-ondemand-web/.env.example shipped.
const PLACEHOLDER_PUBLISHABLE_KEY = 'pk_test_your_key';
const PLACEHOLDER_SECRET_KEY = 'sk_test_your_key';

type MiddlewareEnv = {
  publishableKey?: string;
  secretKey?: string;
  devBypass?: 'true' | 'false';
};

const REAL_KEYS: MiddlewareEnv = {
  publishableKey: FAKE_PUBLISHABLE_KEY,
  secretKey: FAKE_SECRET_KEY,
};

// middleware.ts and Clerk both read their environment at module load, so each
// case stubs it first and imports a fresh copy.
async function loadMiddleware(comingSoon: 'true' | 'false', env: MiddlewareEnv = REAL_KEYS) {
  vi.resetModules();
  vi.stubEnv('NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY', env.publishableKey);
  vi.stubEnv('CLERK_SECRET_KEY', env.secretKey);
  vi.stubEnv('NEXT_PUBLIC_CLERK_TELEMETRY_DISABLED', '1');
  vi.stubEnv('NEXT_PUBLIC_DEV_BYPASS_AUTH', env.devBypass ?? 'false');
  vi.stubEnv('VOD_COMING_SOON', comingSoon);
  vi.stubEnv('NEXT_PUBLIC_VOD_COMING_SOON', comingSoon);
  return (await import('../middleware')).default;
}

async function loadMiddlewareModule() {
  await loadMiddleware('false');
  return import('../middleware');
}

async function run(
  comingSoon: 'true' | 'false',
  path: string,
  headers?: HeadersInit,
  env?: MiddlewareEnv,
) {
  const middleware = await loadMiddleware(comingSoon, env);
  const event = { waitUntil: () => undefined } as unknown as NextFetchEvent;
  return middleware(new NextRequest(`http://localhost:3000${path}`, { headers }), event);
}

// A signed-out browser that has already been through Clerk's dev-browser
// handshake: any __clerk_db_jwt and a zero __client_uat. Without them a
// development key answers every page load with the handshake redirect.
const SIGNED_OUT_COOKIES = '__clerk_db_jwt=dvb_fake; __client_uat=0';
// Clerk only redirects a signed-out caller to sign in when the request looks
// like a page load; anything else is answered as not found.
const PAGE_REQUEST = { accept: 'text/html,application/xhtml+xml', cookie: SIGNED_OUT_COOKIES };

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('coming-soon wall', () => {
  // Response.redirect returned immutable headers, which clerkMiddleware then
  // appends to, so each of these threw "TypeError: immutable" and answered 500.
  it.each(['/account', '/favorites', '/admin', '/library', '/course/abc', '/sign-in'])(
    'redirects %s to the landing page',
    async (path) => {
      const res = await run('true', `${path}?next=1`);

      expect(res?.status).toBe(302);
      expect(res?.headers.get('location')).toBe('http://localhost:3000/');
    },
  );

  it('lets the landing page through', async () => {
    const res = await run('true', '/');

    expect(res?.status).toBe(200);
    expect(res?.headers.get('location')).toBeNull();
  });

  it('does not redirect anything when the wall is off', async () => {
    const res = await run('false', '/library');

    expect(res?.status).toBe(200);
    expect(res?.headers.get('location')).toBeNull();
  });
});

describe('signed-out visitors', () => {
  // Without a signInUrl, protect() sent page loads to Clerk's hosted Account
  // Portal on another domain instead of the app's own /sign-in page.
  it.each([
    '/account',
    '/favorites',
    '/journal',
    '/admin',
    '/subscribe/success',
    '/subscribe/cancel',
  ])('sends a page load of %s to the in-app sign-in page with a return path', async (path) => {
    const res = await run('false', `${path}?tab=1`, PAGE_REQUEST);

    expect(res?.status).toBe(307);
    const location = new URL(res?.headers.get('location') ?? '');
    expect(location.origin + location.pathname).toBe('http://localhost:3000/sign-in');
    expect(location.searchParams.get('redirect_url')).toBe(`http://localhost:3000${path}?tab=1`);
  });

  it('answers 404 rather than an HTML redirect to a non-page request', async () => {
    const res = await run('false', '/account', {
      accept: 'application/json',
      cookie: SIGNED_OUT_COOKIES,
    });

    expect(res?.headers.get('location')).toBeNull();
    // Clerk throws Next's notFound(), which middleware turns into a rewrite
    // to a path that renders the 404 page.
    expect(res?.headers.get('x-middleware-rewrite')).toMatch(/\/clerk_\d+$/);
  });

  // The sales page is where a prospective member arrives before they have an
  // account; checkout itself still needs one, and the page asks for it then.
  it.each(['/subscribe', '/library', '/sign-in', '/privacy'])('lets %s through', async (path) => {
    const res = await run('false', path, PAGE_REQUEST);

    expect(res?.status).toBe(200);
    expect(res?.headers.get('location')).toBeNull();
  });
});

// GHSA-267c-6grr-h53f: App Router also serves a page through transport
// variants - the RSC payload (`.rsc`) and segment prefetches
// (`.segments/<segment>.segment.rsc`). A matcher that misses them lets those
// requests reach the page without running middleware, so its auth check is
// skipped. Both halves are asserted: Next's own compilation of `config.matcher`
// must run middleware on each variant, and the middleware must then gate it.
describe('App Router transport variants of protected paths', () => {
  const transportVariants = [
    '/account.rsc',
    '/account/index.rsc',
    '/account.segments/_tree.segment.rsc',
    '/account/__PAGE__.segment.rsc',
    '/admin/members.rsc',
    '/admin.segments/members/_tree.segment.rsc',
    '/journal.rsc',
    '/favorites.segments/_tree.segment.rsc',
    '/subscribe/success.rsc',
  ];

  it.each(transportVariants)('runs middleware on %s', async (path) => {
    const { config } = await loadMiddlewareModule();

    expect(unstable_doesMiddlewareMatch({ config, url: path })).toBe(true);
  });

  it.each(transportVariants)('does not let a signed-out request for %s through', async (path) => {
    const res = await run('false', path, { rsc: '1', accept: '*/*', cookie: SIGNED_OUT_COOKIES });

    // A non-page request is gated the same way as above: a rewrite to the
    // 404 page, never a pass-through to the protected page's payload.
    expect(res?.headers.get('x-middleware-next')).toBeNull();
    expect(res?.headers.get('x-middleware-rewrite')).toMatch(/\/clerk_\d+$/);
  });
});

// clerkMiddleware asserts its keys before any handler runs, so wrapping requests
// in it without keys answered every route - the public home page included -
// with a 500. Outside a production build, with no publishable key set, the
// middleware must never construct Clerk.
describe('without Clerk keys', () => {
  const unconfiguredEnvs: [string, MiddlewareEnv][] = [
    ['the empty keys .env.example ships', { publishableKey: '', secretKey: '' }],
    ['no Clerk keys at all', {}],
  ];

  describe.each(unconfiguredEnvs)('with %s', (_label, keys) => {
    it.each(['/', '/library', '/privacy', '/subscribe', '/sign-in'])(
      'serves public page %s',
      async (path) => {
        const res = await run('false', path, PAGE_REQUEST, keys);

        expect(res?.status).toBe(200);
        expect(res?.headers.get('location')).toBeNull();
        expect(res?.headers.get('x-middleware-next')).toBe('1');
      },
    );

    it.each(['/account', '/favorites', '/journal', '/admin', '/subscribe/success'])(
      'sends protected page %s to the sign-in page, which says sign-in is not configured',
      async (path) => {
        const res = await run('false', `${path}?tab=1`, PAGE_REQUEST, keys);

        expect(res?.status).toBe(307);
        expect(res?.headers.get('location')).toBe('http://localhost:3000/sign-in');
        expect(res?.headers.get('x-middleware-next')).toBeNull();
      },
    );

    it.each(['/account.rsc', '/admin.segments/members/_tree.segment.rsc', '/journal.rsc'])(
      'does not let %s through',
      async (path) => {
        const res = await run('false', path, { rsc: '1', accept: '*/*' }, keys);

        expect(res?.headers.get('x-middleware-next')).toBeNull();
        expect(res?.headers.get('location')).toBe('http://localhost:3000/sign-in');
      },
    );

    it.each(['/account', '/admin/programs', '/subscribe/success'])(
      'lets protected page %s through with the dev bypass on',
      async (path) => {
        const res = await run('false', path, PAGE_REQUEST, { ...keys, devBypass: 'true' });

        expect(res?.status).toBe(200);
        expect(res?.headers.get('location')).toBeNull();
        expect(res?.headers.get('x-middleware-next')).toBe('1');
      },
    );

    it('keeps the coming-soon wall', async () => {
      const res = await run('true', '/account?next=1', PAGE_REQUEST, keys);

      expect(res?.status).toBe(302);
      expect(res?.headers.get('location')).toBe('http://localhost:3000/');
    });
  });
});

const PLACEHOLDER_KEYS: MiddlewareEnv = {
  publishableKey: PLACEHOLDER_PUBLISHABLE_KEY,
  secretKey: PLACEHOLDER_SECRET_KEY,
};

describe('keys Clerk still refuses on the public home page', () => {
  it.each<[string, 'production' | 'test', MiddlewareEnv, RegExp]>([
    ['no Clerk keys at all', 'production', {}, /Missing publishableKey/],
    [
      'the empty keys',
      'production',
      { publishableKey: '', secretKey: '' },
      /Missing publishableKey/,
    ],
    ['the old placeholder keys', 'production', PLACEHOLDER_KEYS, /Publishable key not valid/],
    ['the old placeholder keys', 'test', PLACEHOLDER_KEYS, /Publishable key not valid/],
  ])('runs Clerk on %s with NODE_ENV=%s', async (_label, nodeEnv, keys, error) => {
    vi.stubEnv('NODE_ENV', nodeEnv);

    await expect(run('false', '/', PAGE_REQUEST, keys)).rejects.toThrow(error);
  });
});

describe('with real Clerk keys and the dev bypass on', () => {
  // Unchanged by the no-keys path: Clerk still wraps every request, and the
  // bypass skips only its protect() call.
  it.each(['/account', '/admin', '/'])(
    'lets %s through without a sign-in redirect',
    async (path) => {
      const res = await run('false', path, PAGE_REQUEST, { ...REAL_KEYS, devBypass: 'true' });

      expect(res?.status).toBe(200);
      expect(res?.headers.get('location')).toBeNull();
      expect(res?.headers.get('x-clerk-auth-status')).toBe('signed-out');
    },
  );
});
