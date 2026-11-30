# Must the Next.js 15.2 line move before launch, and what each candidate opens or closes

Research for https://github.com/codyjohnsontx/DiazOnDemand/issues/67. All measurements taken 2026-11-29 against the worktree at `/Users/codypjohnson/.treehouse/DiazOnDemand-d4bb0b/2/DiazOnDemand` (HEAD `d090466`). Nothing in the repository was changed; nothing was installed. Raw outputs (OSV and GitHub advisory JSON, nextjs.org page captures, 6.9 MB) were kept out of the branch; the scripts that produced them are in `docs/research/nextjs-launch-floor/scripts/` and re-run in minutes.

## Summary and recommendation

The pin `next@15.2.9` is affected by 35 advisories in the OSV / GitHub advisory database today (3 critical, 11 high, 19 moderate, 2 low), up from the 26 the README measured on 2026-09-02; the two criticals that were repository-only then have since been ingested, and a third critical (SVG RCE in image optimization, GHSA-2464-fhr4-w9xw) and a new high landed in October. The two candidates, `15.5.29` (latest 15.5) and `16.4.6` (npm `latest`), are clean on both sources and carry no npm deprecation. 15.2.9 is not deprecated and still passes Vercel's deploy block, which is keyed to CVE-2025-66478 alone.

Reachability in this app's configuration (no `images` config, no rewrites, no route handlers, no Server Actions, no Edge routes, no Pages Router, Vercel on Linux) rules out all three criticals and most of the rest. Two high-severity rows cannot be ruled out from configuration: GHSA-q4gf-8mx6-v5v3 and GHSA-8h8q-6873-q5fj, the React Server Components deserialization DoS pair (upstream CVE-2026-23869 / CVE-2026-23870). Both are reachable by "specially crafted HTTP requests to Server Function endpoints" in any App Router application; the app defines no Server Action, but neither the Next.js nor the React advisory conditions the exposure on one being defined, and the earlier member of the same family (GHSA-h25m-26qc-wcjf) was the reason the pin moved to 15.2.9 in the first place. Their fixes are 15.5.15 / 16.2.3; nothing on the 15.2 line will ever carry them, because every 2026 fix in the whole set landed on 15.5.x and 16.x only.

Separately, the map's video-first redesign plan to add `image.mux.com` to `images.remotePatterns` removes the single condition that keeps both image-optimization RCEs (GHSA-2xp9-vwfh-vxw4 AVIF, GHSA-2464-fhr4-w9xw SVG) unreachable at 15.2.9, and also re-opens three moderates. Every one of those is closed at 15.5.29 and 16.4.6.

Recommendation, with the final pick the owner's: move before launch, and move to **15.5.29**. The grounds are (a) two high DoS advisories reachable in principle on the launch configuration with no 15.2 fix ever coming, (b) the redesign's image allowlist turning two unreachable criticals into reachable ones on the same line, and (c) the 15.2 minor being outside the patch stream while 15.x as a major is still Maintenance LTS through Jan 31, 2027. 15.5.29 is the smaller risk for this app because it is a semver-minor on the same major: it keeps the `webpack` alias in `next.config.ts` working, keeps the `next lint` script and legacy `.eslintrc.cjs`, keeps `middleware.ts` un-deprecated, keeps the Node engine range, and keeps Clerk's `next` peer satisfied. 16.4.6 fixes the same set but, per the official upgrade guide, fails `next build` on a project with a custom `webpack` config under Turbopack-by-default, removes `next lint`, raises Node to >= 20.9, and deprecates `middleware` in favour of `proxy`. Moving to 15.5 buys roughly 14 months before the same question returns as a major upgrade. An independent finding that is not a Next question: the web app's `react@19.0.0` pin does not satisfy `@clerk/nextjs`'s react peer (`~19.0.3`), and fixing it (`19.0.9` is the latest 19.0.x) is orthogonal to the Next move.

## Sources

| # | Source | What it was used for | Read |
| - | ------ | -------------------- | ---- |
| S1 | `README.md` lines 892-1071, "Next.js Version Floor" and "Checking a candidate version" (repo) | Recipe, prior counts, prior reachability arguments, verification list | 2026-11-29 |
| S2 | https://api.osv.dev/v1/query (POST, package `next`, versions 15.2.9 / 15.5.29 / 16.4.6); per-id https://api.osv.dev/v1/vulns/{id} | Advisory-database set, fix floors, advisory details | 2026-11-29 |
| S3 | `gh api --paginate repos/vercel/next.js/security-advisories?per_page=100` | Repository advisories, patched versions, published dates | 2026-11-29 |
| S4 | `gh api advisories/GHSA-479c-33wc-g2pg` and `advisories/GHSA-rv78-f8rc-xrxh` | React upstream scope for the RSC DoS pair | 2026-11-29 |
| S5 | `npm view next dist-tags`, `npm view next versions`, `npm view next@<v> deprecated / peerDependencies / engines` | Latest versions, deprecation, Node engines | 2026-11-29 |
| S6 | `npm view @clerk/nextjs version peerDependencies dist-tags`, `npm view @clerk/nextjs@6.39.9 peerDependencies`, `npm view react dist-tags / versions` | Clerk peers on npm, React versions | 2026-11-29 |
| S7 | `apps/diaz-ondemand-web/node_modules/@clerk/nextjs/package.json` (real path `node_modules/.pnpm/@clerk+nextjs@6.37.5_.../node_modules/@clerk/nextjs/package.json`) | Installed Clerk peer ranges | 2026-11-29 |
| S8 | `apps/diaz-ondemand-web/package.json`, `next.config.ts`, `middleware.ts`, `.eslintrc.cjs`, `lib/api-shared.ts`, `components/top-nav.tsx`, `tests/middleware.test.ts`, `app/**` listing, `public/` listing; `pnpm-lock.yaml` line 8108; `.github/workflows/ci.yml` line 49 | App configuration and pins | 2026-11-29 |
| S9 | https://nextjs.org/support-policy | LTS status of 15.x and 16.x, extension to Jan 31, 2027 | 2026-11-29 |
| S10 | https://nextjs.org/blog/CVE-2025-66478 | Affected versions and fixed versions for React2Shell | 2026-11-29 |
| S11 | https://nextjs.org/blog/august-2026-security-release | AVIF RCE and Windows RCE, Linux/macOS unaffected statement | 2026-11-29 |
| S12 | https://nextjs.org/blog/nextjs-security-update-october-14-2026 | SVG RCE (glibc Linux), typed-array RCE, Server Actions DoS; fixed in 15.5.28 / 16.4.1 | 2026-11-29 |
| S13 | https://nextjs.org/blog/november-2026-security-release | Seven advisories fixed in 15.5.29 / 16.4.5 | 2026-11-29 |
| S14 | https://nextjs.org/blog/next-16-4 (6 Oct 2026), https://nextjs.org/blog/next-15-5 (18 Aug 2025) | Release dates of the candidate lines | 2026-11-29 |
| S15 | https://nextjs.org/docs/app/guides/upgrading/version-16 | Breaking changes for a 16 move | 2026-11-29 |
| S16 | https://vercel.com/changelog/new-deployments-of-vulnerable-next-js-applications-are-now-blocked-by (Dec 5, 2025) | Deploy block keyed to CVE-2025-66478, escape hatch variable | 2026-11-29 |
| S17 | https://vercel.com/kb/bulletin/react2shell | "the platform already blocks new deployments of vulnerable versions" | 2026-11-29 |
| S18 | https://vercel.com/docs/image-optimization | On Vercel, `next/image` requests go through Vercel's image optimization pipeline | 2026-11-29 |
| S19 | `node_modules/.pnpm/sharp@0.33.5`, `apps/diaz-ondemand-web/node_modules/next/package.json` (`optionalDependencies.sharp: ^0.33.5`) | Installed sharp against GHSA-2464's workaround floor | 2026-11-29 |
| S20 | `raw/matcher-check.txt` from `matcher-check.mjs` (scratch, runs Clerk's `createRouteMatcher` and the app's `config.matcher` via Next's compiled path-to-regexp) | Whether RSC / segment-prefetch path variants are still matched | 2026-11-29 |

## 1. The recipe, run against three versions

The README's block was saved verbatim to `check-candidate.sh` (hardening intact: `set -euo pipefail`, `curl -fsS`, `(.vulns // [])[]`, `--paginate`, the `grep || [ $? -eq 1 ]` guard), with `V` taken from the environment, and run with `bash` once per version. All three runs exited 0. Raw outputs: `raw/recipe-15.2.9.txt`, `raw/recipe-15.5.29.txt`, `raw/recipe-16.4.6.txt`; full JSON in `raw/osv-*.json` and `raw/gh-advisories.json`.

Versions found (S5): `next-15-2` dist-tag is 15.2.9, so the pin is the last release on its line; the latest 15.5.x is **15.5.29** (dist-tag `backport`); `latest` is **16.4.6**.

| Version | Step 1, OSV set | Critical | High | Moderate | Low | Step 2, repository-only advisories covering the version | Step 3, npm deprecated |
| ------- | --------------- | -------- | ---- | -------- | --- | --------------------------------------------------------- | ---------------------- |
| 15.2.9 (pin) | 35 | 3 | 11 | 19 | 2 | 0 (see note) | no |
| 15.5.29 | 0 | 0 | 0 | 0 | 0 | 0 | no |
| 16.4.6 | 0 | 0 | 0 | 0 | 0 | 0 | no |

Step 2 is not version-filtered; it prints every critical/high the repository has ever published (79 published advisories today, up from the 61 the README recorded, still under the 100-per-page line that `--paginate` guards). Intersecting its ranges with 15.2.9 by hand: every repository advisory whose range covers 15.2.9 is now also in the OSV set, so the repository-only count at 15.2.9 is zero today. The two criticals the README found repository-only on 2026-09-02 (GHSA-2xp9-vwfh-vxw4, GHSA-p293-qw3h-jr36) were ingested by OSV on 2026-09-08 (S2 `published`). The repository rows with open-ended ranges (`>=15`, `>=15.0.0`, `>=10.0.0`) are all closed at 15.2.9 by their `patched_versions` (GHSA-9qr9 at 15.2.6, GHSA-w37m and GHSA-mwv6 at 15.2.7, GHSA-5j59 at 15.2.8, GHSA-h25m at 15.2.9), and the rows showing `15.5.?` / `16.3.?` resolve in OSV to 15.5.27 / 16.3.8 (`raw/osv-GHSA-*.json`). For 15.5.29 and 16.4.6, the repository rows whose ranges reach into their lines all end at or below 15.5.28 / 16.4.4 (S3).

Three moderates at 15.2.9 show an empty 15.5/16 column in step 1 (GHSA-4342-x723-ch2f, GHSA-g5qg-72qw-gw5v, GHSA-xv57-4mr9-wg8v). They are not unfixed: they date from 2025-08-29 and were fixed at 15.4.7 / 15.4.5, before the 15.5 line existed, so the recipe's `startswith("15.5.")` filter hides the floor. Any 15.5.x or 16.x clears them.

What clears the whole 15.2.9 set: the highest 15.5 floor in the set is **15.5.29** (GHSA-7qx7-33qx-rqx2, GHSA-f3mh-rxg3-f5g2, GHSA-pc58-hwjq-p385, all 2026-11-19) and the highest 16 floor is **16.4.5**. The README's 15.5.21 / 16.2.11 and 15.5.24 / 16.3.3 targets are below that now; only the current patch of each line is clean, and the set has grown by nine rows in twelve weeks (26 on 2026-09-02, 35 today).

## 2. Every advisory open at 15.2.9: reachable in this app today?

Configuration facts the table relies on (S8):

- `next.config.ts` sets `reactStrictMode` and a `webpack` alias for `@diaz/shared`, nothing else: no `images`, no `rewrites`, `redirects` or `headers`, no `i18n`, no `experimental`, no `output`. So `images.remotePatterns` and `images.domains` are `[]`, `images.dangerouslyAllowSVG` is `false`, `images.localPatterns` is the permissive default.
- `app/` holds 20 `page.tsx` files, `layout.tsx` and `globals.css`. There is no `route.ts`, no `opengraph-image`, `icon`, `sitemap` or `robots` file, no `'use server'`, no `'use cache'`, no `export const runtime`, no `next/script`, no `next/og`, no `draftMode`, no `unstable_cache`, no `generateStaticParams`, no `revalidate`, no CSP nonce handling, no `headers()` or `x-forwarded-host` reads, no `WebSocket`. Three pages are `force-dynamic`; every API call goes through `lib/api-shared.ts`, a single `fetch(\`${apiBaseUrl}${path}\`, { ...init, headers, cache: 'no-store' })` whose host comes from `NEXT_PUBLIC_API_URL` and whose result is parsed as JSON, never forwarded as a `Response`.
- Two facts the README's section states the other way and which have since changed: `public/diaz-logo.png` exists (added in `d51aa9c`, PR #52), and `components/top-nav.tsx` imports `next/image` and renders `<Image src="/diaz-logo.png" ...>`. The optimizer therefore has one same-origin, repository-controlled PNG to fetch. That does not create attacker-controlled bytes, so the AVIF/SVG conclusions below hold, but the README's "no `public/` directory" and "imports `next/image` nowhere" sentences are stale and should be corrected when the floor section is next edited.
- `middleware.ts`: `createRouteMatcher(['/account(.*)','/favorites(.*)','/journal(.*)','/subscribe/(.*)','/admin(.*)'])`, `config.matcher` of `'/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)'` and `'/(api|trpc)(.*)'`. Measured (S20): `/account.rsc`, `/account/index.rsc`, `/account.segments/_tree.segment.rsc`, `/account/__PAGE__.segment.rsc`, `/admin/members.rsc`, `/admin.segments/members/_tree.segment.rsc`, `/journal.rsc`, `/subscribe/success.rsc` all pass `config.matcher` (so middleware runs) and all return `true` from `isProtectedRoute`; `/subscribe.rsc` and `/library.rsc` run middleware and are correctly unprotected.
- Hosting: Vercel (README "Vercel Deployment Notes"), Linux. The app is not self-hosted, uses no custom server, and Vercel pins `Host` upstream.
- Installed `sharp` is 0.33.5, the version `next@15.2.9` declares (`^0.33.5`) (S19).

"Reachable" below means the condition the advisory text names is present in this configuration. "Conditional" means the text does not let configuration exclude it, or it depends on infrastructure behaviour this repository does not control.

| Advisory | Sev. | Fixed in (15.5 / 16) | Reachable here today | Deciding fact |
| -------- | ---- | -------------------- | -------------------- | ------------- |
| GHSA-2464-fhr4-w9xw (CVE-2026-96889), SVG RCE in image optimization on glibc Linux | critical | 15.5.28 / 16.4.1 | **no** | Needs the optimizer to decode an attacker-supplied SVG. `images.remotePatterns`/`domains` are `[]` (no `images` key in `next.config.ts`) so `/_next/image?url=` accepts only same-origin paths, and the origin serves one repository-controlled PNG and no route handlers. Note: installed sharp 0.33.5 is below the advisory's workaround floor of 0.35.5 (S12, S19), so the only thing standing between this app and the bug is the allowlist. Second, unverified observation: on Vercel `next/image` requests go through Vercel's optimization pipeline (S18), but no Vercel or Next.js statement says Vercel-hosted apps are unaffected by this advisory, so it is not counted. |
| GHSA-2xp9-vwfh-vxw4, AVIF RCE in image optimization (libheif via sharp) | critical | 15.5.24 / 16.3.3 | **no** | Same allowlist reason as above; the README's "exactly one reason" still holds, with `public/diaz-logo.png` as the only same-origin fetchable image. |
| GHSA-p293-qw3h-jr36 (CVE-2026-75604), RCE on Windows-hosted servers | critical | 15.5.24 / 16.3.3 | **no** | Hosting target is Vercel on Linux; S11 states Linux and macOS are not affected. A property of the host, not the pin. |
| GHSA-q4gf-8mx6-v5v3 (upstream CVE-2026-23869), RSC deserialization DoS | high | 15.5.15 / 16.2.3 | **conditional, treat as reachable** | "A specially crafted HTTP request can be sent to any App Router Server Function endpoint" (S2); React's advisory (S4) conditions exposure only on using a server and an RSC-capable framework. The app defines no Server Action, but neither text requires one to be defined, and the same family's earlier member (GHSA-h25m, backported to 15.2.9) was treated as reachable by the README. Cannot be excluded from configuration. |
| GHSA-8h8q-6873-q5fj (upstream CVE-2026-23870), RSC deserialization DoS | high | 15.5.16 / 16.2.5 | **conditional, treat as reachable** | Same as above. |
| GHSA-267c-6grr-h53f (CVE-2026-44575), middleware bypass via segment-prefetch routes | high | 15.5.16 / 16.2.5 | **no, as measured** | The bypass is that generated matchers omitted transport variants. This app's `createRouteMatcher` patterns end in `(.*)` and its `config.matcher` excludes only `_next` and static extensions (`.rsc` is not excluded), so the variants are still matched (S20). The measurement is of the matchers, not of a running Next server; the README's post-bump route check should include a `.rsc` and a `.segments/` path. |
| GHSA-26hh-7cqf-hhc6 (CVE-2026-45109), incomplete fix of the above under Turbopack | high | 15.5.18 / 16.2.6 | **no** | 15.2.9 builds with webpack (no `--turbopack` in `package.json` scripts), and the matcher measurement above applies regardless. |
| GHSA-36qx-fr4f-26g5 (CVE-2026-44573), middleware bypass in Pages Router with i18n | high | 15.5.16 / 16.2.5 | **no** | App Router only, no `pages/`, no `i18n`. |
| GHSA-89xv-2m56-2m9x (CVE-2026-64649), SSRF in Server Actions on custom servers | high | 15.5.21 / 16.2.11 | **no** | No Server Actions; advisory says managed hosting pins the host and is not affected. |
| GHSA-c4j6-fc7j-m34r (CVE-2026-44578), SSRF via WebSocket upgrades | high | 15.5.16 / 16.2.5 | **no** | "Vercel-hosted deployments are not affected" (S2); self-hosted Node server only. |
| GHSA-m99w-x7hq-7vfj (CVE-2026-64641), DoS in App Router using Server Actions | high | 15.5.21 / 16.2.11 | **no** | "Applications ... not using Server Actions are not vulnerable" (S2); zero `'use server'`. |
| GHSA-p3m5-59mp-jv5r (CVE-2026-94482), DoS in App Router using Server Actions | high | 15.5.28 / 16.4.1 | **no** | Same sentence as GHSA-m99w. |
| GHSA-mg66-mrh9-m8jx (CVE-2026-44579), connection exhaustion with Cache Components | high | 15.5.16 / 16.2.5 | **no** | No `cacheComponents` / PPR; 15.2 has no stable Cache Components. |
| GHSA-p9j2-gv94-2wf4 (CVE-2026-64645), SSRF via rewrites with dynamic destination hostname | high | 15.5.21 / 16.2.11 | **no** | No `rewrites()` or `redirects()` in `next.config.ts`; the README's analysis of the coming-soon redirect still matches `middleware.ts` lines 26-34 (constant pathname and search, no host template). |
| GHSA-3x4c-7xq6-9pq8 (CVE-2026-27980), unbounded image disk cache | moderate | 15.5.14 / 16.1.7 | **no** | "does not impact platforms that have their own image optimization capabilities, such as Vercel" (S2). |
| GHSA-4342-x723-ch2f (CVE-2025-57822), middleware SSRF via headers passed to `NextResponse.next()` | moderate | 15.4.7 (any 15.5/16) | **no** | Scoped to self-hosted applications; the app's own middleware returns `undefined`, a `NextResponse.redirect`, or a plain `Response`. Clerk's wrapper does call `NextResponse.next()` internally, which is why hosting is the deciding fact rather than the app's code. |
| GHSA-4633-3j49-mh5q (CVE-2026-64647), fetch cache confusion with non-UTF-8 bodies | moderate | 15.5.21 / 16.2.11 | **no** | Every server fetch is `cache: 'no-store'` with a JSON content type (`lib/api-shared.ts` lines 19, 30). |
| GHSA-4c39-4ccg-62r3 (CVE-2026-64646), unbounded Server Action payload on Edge | moderate | 15.5.21 / 16.2.11 | **no** | No Server Actions, no Edge runtime exports. |
| GHSA-4jqv-mc3x-m676 (CVE-2026-94543), SSG/ISR cache poisoning, self-hosted Pages Router | moderate | 15.5.27 / 16.3.8 | **no** | "Applications deployed on Vercel are not affected" (S2); no Pages Router. |
| GHSA-68g3-v927-f742 (CVE-2026-64648), fetch cache confusion with differing init | moderate | 15.5.21 / 16.2.11 | **no** | The unsafe shape is `fetch(new Request(init), aDifferentInit)`; the app calls `fetch(url, init)` with `no-store`. |
| GHSA-7qx7-33qx-rqx2 (CVE-2026-119347), SVG rejection bypass in image optimization | moderate | 15.5.29 / 16.4.5 | **no** | "an attacker-controlled image from a permitted source" (S13); no permitted remote source. Scoped to self-hosted deployments. |
| GHSA-955p-x3mx-jcvp (CVE-2026-64643), disclosure of Server Function endpoints | moderate | 15.5.21 / 16.2.11 | **no** | No Server Actions or `use cache`. |
| GHSA-9g9p-9gw9-jx7f (CVE-2025-59471), DoS via `remotePatterns` images, self-hosted | moderate | 15.5.10 / 16.1.5 | **no** | Requires `remotePatterns` configured and self-hosting; neither. |
| GHSA-f3mh-rxg3-f5g2 (CVE-2026-119346), HttpOnly cookie exposure on Edge routes | moderate | 15.5.29 / 16.4.5 | **no** | Scoped to App Router Edge Route Handlers and Pages Router Edge API routes (S13); the app has no route handlers. Middleware is not in the advisory's scope. |
| GHSA-ffhc-5mcf-pf4q (CVE-2026-44581), XSS via CSP nonces | moderate | 15.5.16 / 16.2.5 | **no** | No CSP nonce anywhere in the app. |
| GHSA-g5qg-72qw-gw5v (CVE-2025-57752), image cache key confusion for API routes | moderate | 15.4.5 (any 15.5/16) | **no** | No API routes serving images. |
| GHSA-ggv3-7p47-pfv8 (CVE-2026-29057), request smuggling in rewrites | moderate | 15.5.13 / 16.1.7 | **no** | No rewrites; "does not impact applications hosted on providers that handle rewrites at the CDN level, such as Vercel" (S2). |
| GHSA-gx5p-jg67-6x7h (CVE-2026-44580), XSS in `beforeInteractive` scripts | moderate | 15.5.16 / 16.2.5 | **no** | No `next/script`. |
| GHSA-h64f-5h5j-jqjh (CVE-2026-44577), DoS via large local images | moderate | 15.5.16 / 16.2.5 | **no** | "If you are using Vercel, you are NOT impacted" (S2). |
| GHSA-mcj8-r9mp-w47p (CVE-2026-94484), SSG/ISR poisoning via root catch-all | moderate | 15.5.27 / 16.3.8 | **no** | No root catch-all page, no SSG/ISR routes; the only catch-all is `/sign-in/[[...sign-in]]`. |
| GHSA-pc58-hwjq-p385 (CVE-2026-119348), response desync when forwarding fetched responses | moderate | 15.5.29 / 16.4.5 | **no** | Self-hosted route handlers returning an upstream `Response` unchanged; the app has none and parses every fetch to JSON. |
| GHSA-wfc6-r584-vfw7 (CVE-2026-44576), RSC response cache poisoning behind shared caches | moderate | 15.5.16 / 16.2.5 | **conditional, low** | Depends on a shared cache not partitioning on RSC headers. The app's pages are dynamic (`no-store` fetches, `force-dynamic` on three) and Vercel's CDN keys on the RSC header for Next apps, but that is platform behaviour, not repository configuration. |
| GHSA-xv57-4mr9-wg8v (CVE-2025-55173), content injection via external image sources | moderate | 15.4.5 (any 15.5/16) | **no** | "All users relying on `images.domains` or `images.remotePatterns`" (S2); neither is set. |
| GHSA-3g8h-86w9-wvmq (CVE-2026-44572), middleware redirects cache-poisoned via `x-nextjs-data` | low | 15.5.16 / 16.2.5 | **conditional, low** | The app does issue middleware redirects (coming-soon 302, Clerk 307). Needs a CDN that caches those 3xx responses without varying on `x-nextjs-data`; whether Vercel's CDN does so for this project is platform behaviour, not repository configuration. |
| GHSA-vfv6-92ff-j949 (CVE-2026-44582), `_rsc` cache-busting collisions | low | 15.5.16 / 16.2.5 | **conditional, low** | Same shared-cache dependency as GHSA-wfc6. |

Totals at 15.2.9: 30 not reachable, 2 high treated as reachable (the RSC DoS pair), 3 low-likelihood conditionals (2 low, 1 moderate) that turn on CDN behaviour. All 35 are closed at both 15.5.29 and 16.4.6.

## 3. What adding `image.mux.com` to `images.remotePatterns` re-opens at 15.2.9

The README's AVIF bullet (S1) states the dependency exactly: the allowlist being empty is the one reason the image-optimization RCEs are unreachable, and "this re-opens at 15.2.9 the moment either half goes - one `remotePatterns` or `domains` entry (Mux thumbnails, an avatar CDN)". Today's set has grown since that sentence was written, so the list is longer:

| Advisory | Sev. | Re-opened by `image.mux.com` in `remotePatterns` at 15.2.9 | Closed at 15.5.29 | Closed at 16.4.6 |
| -------- | ---- | ------------------------------------------------------------ | ----------------- | ---------------- |
| GHSA-2xp9-vwfh-vxw4, AVIF RCE | critical | yes: the optimizer will fetch and decode bytes from a host the gym does not control. `image.mux.com` serves every Mux customer's public playback ids, not only this account's, so a hostname-only pattern admits bytes chosen by any Mux customer; whether Mux will return an AVIF for a thumbnail request is a Mux product question not settled here (open question 3). | yes (15.5.24) | yes (16.3.3) |
| GHSA-2464-fhr4-w9xw, SVG RCE on glibc Linux | critical | yes, same mechanism; installed sharp 0.33.5 is below the 0.35.5 workaround floor. `dangerouslyAllowSVG: false` is not a defence on this line, because GHSA-7qx7 (below) is the bypass of exactly that setting. | yes (15.5.28) | yes (16.4.1) |
| GHSA-7qx7-33qx-rqx2, SVG rejection bypass | moderate | yes ("attacker-controlled image from a permitted source"); scoped to self-hosted, so partially mitigated by Vercel, but Vercel is not named as unaffected. | yes (15.5.29) | yes (16.4.5) |
| GHSA-xv57-4mr9-wg8v, content injection via external image sources | moderate | yes, this is the advisory's exact precondition. | yes (any 15.5) | yes (any 16) |
| GHSA-9g9p-9gw9-jx7f, OOM via large remote images | moderate | only if self-hosted; on Vercel the optimizer is Vercel's. Not re-opened on the current host, re-opened the day hosting changes. | yes (15.5.10) | yes (16.1.5) |

Vercel's own guidance for a hostname you do not own is to narrow the `pathname` to your account's prefix (S18: "you should consider adding your account id to the `pathname` if you don't own the `hostname`"). Mux thumbnail URLs are keyed by playback id, not account id, so that narrowing is not available in the obvious form; the practical narrowing would be an explicit list of this account's playback ids, which changes with every upload. This is a second reason, beyond the advisory list, to be on a line where the two RCEs are fixed before the allowlist is opened.

## 4. Peer ranges: Clerk, Next, React

Installed (S7, S8): `@clerk/nextjs` 6.37.5 at `node_modules/.pnpm/@clerk+nextjs@6.37.5_@types+react@19.2.14_next@15.2.9_.../node_modules/@clerk/nextjs/package.json`. Web app pins: `next` 15.2.9, `react` 19.0.0, `react-dom` 19.0.0, `@clerk/nextjs` `^6.11.0`, `eslint-config-next` 15.2.9.

| Peer (installed @clerk/nextjs 6.37.5) | Range | 15.2.9 | 15.5.29 | 16.4.6 |
| -------------------------------------- | ----- | ------ | ------- | ------ |
| `next` | `^13.5.7 \|\| ^14.2.25 \|\| ^15.2.3 \|\| ^16` | satisfies | satisfies | satisfies |
| `react` | `^18.0.0 \|\| ~19.0.3 \|\| ~19.1.4 \|\| ~19.2.3 \|\| ~19.3.0-0` | react 19.0.0 does **not** satisfy (`~19.0.3` means >= 19.0.3 < 19.1.0) | same, independent of Next | same |
| `react-dom` | identical to `react` | same | same | same |

Checked mechanically with `semver@7.7.4` from the workspace store (`raw/semver-checks.txt`): `satisfies('19.0.0', <react peer>)` is `false`; `19.0.3` and `19.2.3` are `true`; `19.1.0` and `19.2.0` are `false`. The backlog's "Clerk asks ~19.0.3" is confirmed from the installed file. The lockfile shows pnpm resolved the peer against `react@19.0.0` anyway (`pnpm-lock.yaml` line 8108: `@clerk/nextjs@6.37.5(...)(react@19.0.0)`), which is pnpm issuing an unmet-peer warning and continuing, not a hard failure. The pin dates from the initial scaffold commit `7b49e7f` and has not moved since. Satisfying the peer without leaving the 19.0 line means `react`/`react-dom` 19.0.9 (latest 19.0.x on npm, S6); moving to 19.2.x would need `>= 19.2.3` (19.2.9 is latest). Either stays inside every `next` candidate's `react` peer (`^19.0.0` on 15.2.9, 15.5.29 and 16.4.6 alike, S5). This is independent of the Next decision and can be fixed in the same PR or separately.

Newer Clerk on npm (S6): `latest` is **7.10.10** (a major); the latest on the 6.x line (`latest-v5` dist-tag, confusingly named) is **6.39.9**.

| Package | `next` peer | `react` / `react-dom` peer | 15.2.9 | 15.5.29 | 16.4.6 |
| ------- | ----------- | -------------------------- | ------ | ------- | ------ |
| @clerk/nextjs 6.39.9 | `^13.5.7 \|\| ^14.2.25 \|\| ^15.2.3 \|\| ^16` | same as 6.37.5 | ok | ok | ok |
| @clerk/nextjs 7.10.10 | `^15.2.8 \|\| ^15.3.8 \|\| ^15.4.10 \|\| ^15.5.9 \|\| ^15.6.0-0 \|\| ^16.0.10 \|\| ^16.1.0-0` | same as 6.37.5 | ok | ok | ok |

Clerk 7 has raised its `next` floor to the React2Shell-patched releases but admits all three candidates; no candidate is blocked by Clerk at either major. Nothing was installed; whether Clerk 7 has behaviour changes for this app is out of scope here.

Next's own requirements (S5): `next@15.2.9` and `15.5.29` declare `engines.node: ^18.18.0 || ^19.8.0 || >= 20.0.0`; `next@16.4.6` declares `>=20.9.0`. CI runs Node 22 (`ci.yml` line 49) and the local toolchain is 22.23.5, so both candidates pass locally and in CI. The Vercel project's Node setting is not visible from the repository (open question 2).

## 5. Support status on nextjs.org, and the Vercel deploy block

From https://nextjs.org/support-policy (S9): "Supported Versions: 16.x (Active LTS), released Oct. 21, 2025; 15.x (Maintenance LTS), released Oct. 21, 2024." During Maintenance LTS "Next.js commits to shipping only critical bug fixes and essential security updates", and: "To give teams more time to upgrade, Maintenance LTS for Next.js 15 has been extended beyond its original end date of Oct. 21, 2026. We'll continue publishing security releases for Next.js 15 through Jan. 31, 2027." Also: "For Maintenance LTS versions, updates will land as semver-minor releases, even if they are breaking changes."

What that means for the three lines:

- **15.2**: the major is supported but the minor is not where patches land. Every 2026 advisory in section 1 has its 15.x fix on 15.5.x only (S2, S3), and the last 15.2 release, 15.2.9, is the January 2026 backport of GHSA-h25m (S3 `patched_versions`). The 15.2 line has received nothing in the ten months since and the policy sentence above says fixes land as minors, so there is no mechanism by which it will. In practice the line is end-of-life, as the README already says.
- **15.5**: the current 15.x minor (15.5 released 18 Aug 2025, S14); the November 2026 release shipped 15.5.29 as "Maintenance LTS" (S13). Security releases are promised through Jan 31, 2027, about 14 months from today. After that a 16 move is unavoidable.
- **16**: Active LTS; 16.4 released 6 Oct 2026 (S14), 16.4.5 is the November 2026 security release's Active LTS target (S13), 16.4.6 is current. Stays Active until 17 ships, then two years of Maintenance from its own release date (Oct 2025), i.e. to around Oct 2027 under the stated policy.

Vercel deploy block (S16, S17, S10): the Vercel changelog of December 5, 2025 says any new deployment containing a Next.js version "that is vulnerable to CVE-2025-66478 will now automatically fail to deploy on Vercel", with the escape hatch `DANGEROUSLY_DEPLOY_VULNERABLE_CVE_2025_66478=1`, and names no other CVE. The KB bulletin says "the platform already blocks new deployments of vulnerable versions". The nextjs.org post gives the fixed versions as 15.2.6 / 15.5.7 / 16.0.7. So the block applies to 15.2.x below 15.2.6 and does not apply to 15.2.9, 15.5.29 or 16.4.6; it was not extended to the 2026 advisories. npm's deprecation notices (S5) track the same floors: 15.2.5 names the CVE-2025-66478 post, 15.2.6 and 15.2.7 name the 2025-12-11 post, 15.2.8 and 15.2.9 carry none.

## 6. Recommendation: before launch or after, and which line

**Must it move before launch?** On the strict reading of the configuration, yes, for two reasons that do not depend on each other.

1. Two high-severity DoS advisories (GHSA-q4gf-8mx6-v5v3, GHSA-8h8q-6873-q5fj) are reachable in principle on the launch configuration, because they fire on crafted requests to App Router Server Function endpoints and neither Vercel's nor React's advisory text makes a defined Server Action a precondition. The README treated the earlier member of this family the same way when it moved the pin to 15.2.9. Their fixes are 15.5.15 / 16.2.3 and the 15.2 line will not receive them. A member-facing launch on a version with a known, unpatched, unauthenticated CPU-exhaustion vector is a weaker position than a one-minor bump.
2. The redesign's `image.mux.com` allowlist entry turns two unreachable criticals into reachable ones on 15.2.9 (section 3). If that work lands before or around launch, the line has to move first; sequencing the Next bump ahead of the image work keeps the two changes from being tested together.

A third reason is about posture rather than a specific advisory: the open set at 15.2.9 grew from 26 to 35 in twelve weeks, and the November release alone added three rows with fixes only at 15.5.29 / 16.4.5. Every future month on 15.2 adds rows that each need a fresh reachability argument, and the reachability arguments in section 2 are exactly the kind that silently stop holding when a route handler or an `images` key is added.

If the owner decides to launch on 15.2.9 anyway, the facts that support that are: all three criticals are unreachable today for config and hosting reasons, the deploy block does not apply, the version is not deprecated, and Clerk's `next` peer is satisfied. The condition would be: no `images` configuration, no route handlers, no Server Actions until the bump, and acceptance of the two DoS rows.

**Which line is the smaller risk for this app?** 15.5.29.

| Concern | 15.5.29 | 16.4.6 |
| ------- | ------- | ------ |
| Advisory set | clean on both sources | clean on both sources |
| Support | Maintenance LTS, security releases through Jan 31, 2027 (S9) | Active LTS |
| `next.config.ts` `webpack` alias for `@diaz/shared` | unchanged; webpack remains the default | S15: "If your project has a custom webpack configuration and you run next build (which now uses Turbopack by default), the build will fail". Needs either `next build --webpack` or migrating the alias to `turbopack.resolveAlias` |
| `lint: next lint` and `.eslintrc.cjs` (`extends: ['next/core-web-vitals', 'next/typescript']`) | unchanged | S15: "The next lint command has been removed ... next build no longer runs linting"; `@next/eslint-plugin-next` defaults to flat config. The `lint` script and the legacy config both need rewriting; CI runs `pnpm lint` |
| `middleware.ts` | unchanged | S15: deprecated and renamed to `proxy`, which runs on Node only; `middleware` still works in 16. Clerk's `clerkMiddleware` is the Edge-runtime integration this app tests, so the deprecation would be left in place for now |
| Node | unchanged (`>= 20.0.0` admits CI's 22) | `>= 20.9.0`; Vercel project Node setting unverified |
| React | peer `^19.0.0`, same as today | peer `^19.0.0`; App Router bundles a React canary (S15 "React 19.2"). `@types/react` 19.2.14 in the web app is already on that line |
| `eslint-config-next` | pin moves to 15.5.29 alongside `next` | pin moves to 16.4.6 and is reworked for flat config |
| Behaviour surface to re-verify | semver-minor; the policy allows breaking changes in Maintenance minors, so the README's list applies | the whole 15 to 16 guide applies, including async request APIs (already async in 15.2) and `next/image` default changes (`minimumCacheTTL`, `qualities`, `imageSizes`) |

Moving to 15.5 defers the 16 work by about 14 months and keeps the bump to one concern. Moving to 16 now does the Turbopack, lint and Node work at the same time as the security motivation, in a launch window. Either is defensible; the facts favour 15.5.29 for a pre-launch change and a planned 16 move afterwards, scheduled before Jan 31, 2027.

**Verification list after changing the pin** (the README's own list, S1, plus two additions from this research):

- `pnpm install` reports no unmet `next` peer (and, if the react pin is fixed at the same time, no unmet `react` peer either).
- `pnpm exec turbo run build --force` and `pnpm typecheck` in separate invocations; `pnpm lint`; `pnpm --filter diaz-ondemand-web test` (the middleware matrix in `tests/middleware.test.ts`).
- Route set and static/dynamic classification unchanged in the build output.
- Middleware response matrix: coming-soon on, Clerk configured, Clerk unconfigured; `/account`, `/favorites`, `/journal`, `/subscribe/success`, `/subscribe/cancel`, `/admin` still gate; `/subscribe`, `/library`, `/sign-in`, `/privacy` still permitted.
- Addition: run a `.rsc` and a `.segments/_tree.segment.rsc` variant of one protected path through the middleware test harness, so GHSA-267c's "transport variants" are asserted against the server rather than against the matchers alone.
- `curl -o /dev/null -w '%{http_code}' http://localhost:3000/sign-in/SignIn_clerk_catchall_check_1` answers 200.
- Addition: re-run `check-candidate.sh` with `V` set to the new pin on the day of the PR, because the set moved nine rows in twelve weeks.
- Update the README floor section: current pin, the stale `public/` and `next/image` sentences, the counts (35 / 79), and the fact that the two criticals are now in the advisory databases.

## Raw recipe output appendix (trimmed to the tables)

Step 1 for `V=15.2.9` (severity, id, 15.5 fix floors, 16 fix floors); steps 1 for 15.5.29 and 16.4.6 returned no rows.

```
CRITICAL  GHSA-2464-fhr4-w9xw  15.5.28  16.4.1
CRITICAL  GHSA-2xp9-vwfh-vxw4  15.5.24  16.3.3
CRITICAL  GHSA-p293-qw3h-jr36  15.5.24  16.3.3
HIGH      GHSA-267c-6grr-h53f  15.5.16  16.2.5
HIGH      GHSA-26hh-7cqf-hhc6  15.5.18  16.2.6
HIGH      GHSA-36qx-fr4f-26g5  15.5.16  16.2.5
HIGH      GHSA-89xv-2m56-2m9x  15.5.21  16.2.11
HIGH      GHSA-8h8q-6873-q5fj  15.5.16  16.2.5
HIGH      GHSA-c4j6-fc7j-m34r  15.5.16  16.2.5
HIGH      GHSA-m99w-x7hq-7vfj  15.5.21  16.2.11
HIGH      GHSA-mg66-mrh9-m8jx  15.5.16  16.2.5
HIGH      GHSA-p3m5-59mp-jv5r  15.5.28  16.4.1
HIGH      GHSA-p9j2-gv94-2wf4  15.5.21  16.2.11
HIGH      GHSA-q4gf-8mx6-v5v3  15.5.15  16.2.3
LOW       GHSA-3g8h-86w9-wvmq  15.5.16  16.2.5
LOW       GHSA-vfv6-92ff-j949  15.5.16  16.2.5
MODERATE  GHSA-3x4c-7xq6-9pq8  15.5.14  16.1.7
MODERATE  GHSA-4342-x723-ch2f  (fixed 14.2.32, 15.4.7)
MODERATE  GHSA-4633-3j49-mh5q  15.5.21  16.2.11
MODERATE  GHSA-4c39-4ccg-62r3  15.5.21  16.2.11
MODERATE  GHSA-4jqv-mc3x-m676  15.5.27  16.3.8
MODERATE  GHSA-68g3-v927-f742  15.5.21  16.2.11
MODERATE  GHSA-7qx7-33qx-rqx2  15.5.29  16.4.5
MODERATE  GHSA-955p-x3mx-jcvp  15.5.21  16.2.11
MODERATE  GHSA-9g9p-9gw9-jx7f  15.5.10  16.1.5
MODERATE  GHSA-f3mh-rxg3-f5g2  15.5.29  16.4.5
MODERATE  GHSA-ffhc-5mcf-pf4q  15.5.16  16.2.5
MODERATE  GHSA-g5qg-72qw-gw5v  (fixed 14.2.31, 15.4.5)
MODERATE  GHSA-ggv3-7p47-pfv8  15.5.13  16.1.7
MODERATE  GHSA-gx5p-jg67-6x7h  15.5.16  16.2.5
MODERATE  GHSA-h64f-5h5j-jqjh  15.5.16  16.2.5
MODERATE  GHSA-mcj8-r9mp-w47p  15.5.27  16.3.8
MODERATE  GHSA-pc58-hwjq-p385  15.5.29  16.4.5
MODERATE  GHSA-wfc6-r584-vfw7  15.5.16  16.2.5
MODERATE  GHSA-xv57-4mr9-wg8v  (fixed 14.2.31, 15.4.5)
```

Step 2 (identical for all three runs, version-independent), the repository critical/high rows whose ranges reach the 15.2, 15.5 or 16 lines, with `patched_versions` from the full JSON:

```
critical  GHSA-2464-fhr4-w9xw  >= 10.0.0 <= 15.5.27; > 16.0.0 <= 16.4.0      patched 15.5.28; 16.4.1
critical  GHSA-vcvr-r3jv-pc5j  >= 16.2.0 < 16.3.6                            patched 16.3.6        (16 only, next/og)
critical  GHSA-673q-mjm6-r5xr  >= 16.0.0 <= 16.4.0                           patched 16.4.1        (16 only, use cache)
high      GHSA-cjq9-62q9-8jv4  >= 16.0.0 < 16.3.?                            OSV: fixed 16.3.8     (16 only)
high      GHSA-p3m5-59mp-jv5r  >= 13.0.0 <= 15.5.27; >= 16.0.0 <= 16.4.0     patched 15.5.28; 16.4.1
critical  GHSA-2xp9-vwfh-vxw4  >= 10.0.0 < 15.5.24; < 16.3.3                 patched 15.5.24; 16.3.3
critical  GHSA-p293-qw3h-jr36  >= 13.4 < 15.5.24; >= 16.0 < 16.3.3           patched 15.5.24; 16.3.3
high      GHSA-p9j2-gv94-2wf4  >= 12.0.0 < 15.5.21; >= 16.0.0 < 16.2.11      patched 15.5.21; 16.2.11
high      GHSA-89xv-2m56-2m9x  >= 14.1.1 < 15.5.21; >= 16.0.0 < 16.2.11      patched 15.5.21; 16.2.11
high      GHSA-6gpp-xcg3-4w24  >= 16.0.0 < 16.2.11                           patched 16.2.11       (16 only)
high      GHSA-m99w-x7hq-7vfj  >= 13.0.0 < 15.5.21; >= 16.0.0 < 16.2.11      patched 15.5.21; 16.2.11
high      GHSA-26hh-7cqf-hhc6  >= 15.2.0 < 15.5.18; >= 16.0.0 < 16.2.6       patched 15.5.18; 16.2.6
high      GHSA-267c-6grr-h53f  >= 15.2.0 < 15.5.16; >= 16.0.0 < 16.2.5       patched 15.5.16; 16.2.5
high      GHSA-mg66-mrh9-m8jx  >= 15.0.0 < 15.5.16; >= 16.0.0 < 16.2.5       patched 15.5.16; 16.2.5
high      GHSA-492v-c6pp-mqqv  >= 15.4.0 < 15.5.16; >= 16.0.0 < 16.2.5       patched 15.5.16; 16.2.5  (does not cover 15.2)
high      GHSA-c4j6-fc7j-m34r  >= 13.4.13 < 15.5.16; >= 16.0.0 < 16.2.5      patched 15.5.16; 16.2.5
high      GHSA-36qx-fr4f-26g5  >= v12.2.0 < 15.5.16; >= 16.0.0 < 16.2.5      patched 15.5.16; 16.2.5
high      GHSA-8h8q-6873-q5fj  >= 13.0.0 < 15.5.16; >= 16.0.0 < 16.2.5       patched 15.5.16; 16.2.5
high      GHSA-q4gf-8mx6-v5v3  >= 13.0.0 < 15.5.15, >= 16.0 < 16.2.3         patched 15.5.15, 16.2.3
high      GHSA-h25m-26qc-wcjf  >= 15.0.0 < 15.6.0-canary.61 ...              patched 15.2.9, 15.5.10, 16.0.11, 16.1.5 (closed at the pin)
high      GHSA-5j59-xgg2-r9c4  >= 13.3, >= 14, >= 15, >= 16                  patched 15.2.8, 15.5.9, 16.0.10 (closed at the pin)
high      GHSA-mwv6-3258-q52c  >= 13.3, >= 14, >= 15, >= 16                  patched 15.2.7, 15.5.8, 16.0.9 (closed at the pin)
critical  GHSA-9qr9-h5gf-34mp  >= 14.3.0-canary.77, >= 15, >= 16             patched v15.2.6, v15.5.7, v16.0.7 (closed at the pin)
critical  GHSA-f82v-jwr5-mffw  => 15.0 < 15.2.3 ...                          patched 15.2.3 (closed at the pin)
```

Step 3: `npm view next@15.2.9 deprecated`, `next@15.5.29`, `next@16.4.6` each printed nothing.

Repository advisories not in the OSV set that nonetheless cover 15.2.9 after applying `patched_versions`: none.

## Open questions

1. **Does Vercel's hosted image pipeline, rather than the function's `sharp`, answer `/_next/image` for this deployment, and is a Vercel-hosted app therefore outside GHSA-2xp9 / GHSA-2464?** Vercel's docs say `next/image` uses "Vercel's image optimization pipeline" (S18), and three other image advisories in the set explicitly name Vercel as unaffected, but neither RCE advisory nor either security post does. Not counted above; only Vercel can settle it. It does not change the recommendation, because the allowlist reasoning stands on its own.
2. **Which Node version does the Vercel project build and run with?** Not visible in the repository; matters only for the 16 candidate (`>= 20.9.0`). CI is on 22.
3. **Can `image.mux.com` be made to return AVIF or SVG bytes for a thumbnail request?** Mux's documented thumbnail formats and whether the host serves other customers' public playback ids are Mux product facts not verified here. The section 3 table assumes the worst case for a hostname-only pattern, which is the assumption Vercel's own `remotePatterns` guidance makes.
4. **Does the 19.0.0 react pin have a reason?** It dates from the scaffold commit `7b49e7f` with no recorded rationale found in README or AGENTS.md. It fails Clerk's react peer today regardless of the Next decision; `19.0.9` would satisfy it without leaving the 19.0 line.
5. **Vercel CDN behaviour for the three conditional rows** (GHSA-3g8h, GHSA-wfc6, GHSA-vfv6): whether 3xx middleware responses and RSC responses are cached with the right `Vary` for this project is platform behaviour. All three are closed at either candidate, so the question only matters if the pin stays.
