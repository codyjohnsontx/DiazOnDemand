import path from 'node:path';
import type { NextConfig } from 'next';

/**
 * Sent on every route. The admin pages ban members and delete programs with the
 * signed-in admin's own session, so no other site may frame them: the CSP's
 * `frame-ancestors 'none'` is the current control and `X-Frame-Options: DENY` covers
 * browsers that predate it. This is not a full Content-Security-Policy, which would
 * have to allow Clerk, the Mux player, the YouTube embed and Google Fonts.
 */
const securityHeaders = [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  async headers() {
    return [{ source: '/(.*)', headers: securityHeaders }];
  },
  webpack: (config) => {
    config.resolve ??= {};
    config.resolve.alias ??= {};
    config.resolve.alias['@diaz/shared'] = path.resolve(
      process.cwd(),
      '../../packages/shared/dist/index.js',
    );
    return config;
  },
};

export default nextConfig;
