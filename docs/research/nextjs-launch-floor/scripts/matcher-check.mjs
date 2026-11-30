// Scratch: does the app's middleware matching cover the RSC / segment-prefetch
// transport variants named by GHSA-267c-6grr-h53f? Read-only; imports from the
// app's installed node_modules.
import { createRequire } from 'node:module';
const appDir = process.argv[2];
const require = createRequire(appDir + '/package.json');
const { createRouteMatcher } = require('@clerk/nextjs/server');
const isProtected = createRouteMatcher(['/account(.*)','/favorites(.*)','/journal(.*)','/subscribe/(.*)','/admin(.*)']);
// config.matcher from middleware.ts, compiled the way Next does for a bare string (path-to-regexp)
const { pathToRegexp } = require('next/dist/compiled/path-to-regexp');
const matchers = [
  '/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)',
  '/(api|trpc)(.*)',
].map((m) => pathToRegexp(m));
const paths = ['/account','/account.rsc','/account/index.rsc','/account.segments/_tree.segment.rsc','/account/__PAGE__.segment.rsc','/admin/members.rsc','/admin.segments/members/_tree.segment.rsc','/journal.rsc','/subscribe/success.rsc','/subscribe.rsc','/library','/library.rsc'];
for (const p of paths) {
  const req = { nextUrl: new URL('http://localhost:3000' + p), url: 'http://localhost:3000' + p };
  const inConfig = matchers.some((r) => r.test(p));
  console.log(p.padEnd(48), 'config.matcher runs middleware:', String(inConfig).padEnd(5), 'isProtectedRoute:', isProtected(req));
}
