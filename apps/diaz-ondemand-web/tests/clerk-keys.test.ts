import { describe, expect, it } from 'vitest';
import { isClerkPublishableKey } from '../lib/clerk-keys';

const encode = (frontendApi: string) => Buffer.from(frontendApi).toString('base64');

describe('isClerkPublishableKey', () => {
  it.each([
    `pk_test_${encode('fake-frontend.clerk.accounts.dev$')}`,
    `pk_live_${encode('clerk.example.com$')}`,
  ])('accepts %s', (key) => {
    expect(isClerkPublishableKey(key)).toBe(true);
  });

  it.each([
    ['undefined', undefined],
    ['an empty string', ''],
    ['the .env.example placeholder', 'pk_test_your_key'],
    ['a secret key', `sk_test_${encode('fake-frontend.clerk.accounts.dev$')}`],
    ['a key with no encoded part', 'pk_test_'],
    ['a key that is not base64', 'pk_test_not*base64'],
    ['a decoded host with no trailing $', `pk_test_${encode('fake-frontend.clerk.accounts.dev')}`],
    ['a decoded host with no dot', `pk_test_${encode('localhost$')}`],
    ['a decoded host with a second $', `pk_test_${encode('fake$frontend.dev$')}`],
  ])('rejects %s', (_label, key) => {
    expect(isClerkPublishableKey(key)).toBe(false);
  });
});
