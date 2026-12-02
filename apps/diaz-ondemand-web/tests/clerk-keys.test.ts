import type { NextFetchEvent } from 'next/server';
import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isClerkPublishableKey } from '../lib/clerk-keys';

const encode = (frontendApi: string) => Buffer.from(frontendApi).toString('base64');

const FAKE_SECRET_KEY = 'sk_test_fakefakefakefakefakefakefakefakefake';

const acceptedKeys: [string, string][] = [
  ['a development key', `pk_test_${encode('fake-frontend.clerk.accounts.dev$')}`],
  ['a production key', `pk_live_${encode('clerk.example.com$')}`],
];

const rejectedKeys: [string, string | undefined][] = [
  ['undefined', undefined],
  ['an empty string', ''],
  ['the .env.example placeholder', 'pk_test_your_key'],
  ['a secret key', `sk_test_${encode('fake-frontend.clerk.accounts.dev$')}`],
  ['a key with no encoded part', 'pk_test_'],
  ['a key that is not base64', 'pk_test_not*base64'],
  ['a decoded host with no trailing $', `pk_test_${encode('fake-frontend.clerk.accounts.dev')}`],
  ['a decoded host with no dot', `pk_test_${encode('localhost$')}`],
  ['a decoded host with a second $', `pk_test_${encode('fake$frontend.dev$')}`],
];

async function runClerkMiddleware(publishableKey: string | undefined) {
  vi.resetModules();
  vi.stubEnv('NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY', '');
  vi.stubEnv('CLERK_SECRET_KEY', FAKE_SECRET_KEY);
  vi.stubEnv('NEXT_PUBLIC_CLERK_TELEMETRY_DISABLED', '1');
  const { clerkMiddleware } = await import('@clerk/nextjs/server');
  const event = { waitUntil: () => undefined } as unknown as NextFetchEvent;
  const request = new NextRequest('http://localhost:3000/', {
    headers: { cookie: '__clerk_db_jwt=dvb_fake; __client_uat=0' },
  });
  return clerkMiddleware({ publishableKey })(request, event);
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('isClerkPublishableKey', () => {
  it.each(acceptedKeys)('accepts %s, and so does clerkMiddleware', async (_label, key) => {
    expect(isClerkPublishableKey(key)).toBe(true);
    await expect(runClerkMiddleware(key)).resolves.toBeDefined();
  });

  it.each(rejectedKeys)('rejects %s, and so does clerkMiddleware', async (_label, key) => {
    expect(isClerkPublishableKey(key)).toBe(false);
    await expect(runClerkMiddleware(key)).rejects.toThrow(/publishable ?key/i);
  });
});
