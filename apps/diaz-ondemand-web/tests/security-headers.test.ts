import { unstable_getResponseFromNextConfig } from 'next/experimental/testing/server';
import { describe, expect, it } from 'vitest';
import nextConfig from '../next.config';

// The admin pages ban members and delete programs from the browser, so no other
// site may frame any page of this app. Next applies these through the same
// custom-route matching it uses at runtime.
const EXPECTED = {
  'x-frame-options': 'DENY',
  'content-security-policy': "frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
};

describe('security headers from next.config.ts', () => {
  it.each(['/', '/programs', '/admin', '/admin/members/some-id', '/sign-in/sso-callback'])(
    'sends all four on %s',
    async (path) => {
      const response = await unstable_getResponseFromNextConfig({
        url: `http://localhost:3000${path}`,
        nextConfig,
      });

      for (const [name, value] of Object.entries(EXPECTED)) {
        expect(response.headers.get(name), name).toBe(value);
      }
    },
  );
});
