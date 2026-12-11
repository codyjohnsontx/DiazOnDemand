# Spam protection for the public leads endpoint

Research for ticket #84 (part of map #80). Date read for every web source below: **2026-12-11**.

## Summary

- **Bot checks don't fix the consent problem.** Turnstile, a honeypot, rate limits and format validation stop scripted junk. None of them stops a person (or a bot fed scraped numbers) from typing someone else's real mobile number. The only things that prove the visitor holds the number are a code sent to it (Twilio Verify, $0.0583 per US SMS verification) or a confirmation text the lead must answer before staff start a conversation. Whether to require one is a product and consent decision for the owner and the 10DLC/consent work. It is not a spam-control choice. Twilio's Messaging Policy requires keeping proof of each consent, including its date and method, so the API should store consent evidence with every web lead whatever else is chosen.
- **The checks belong in the API, in either form shape.** The API's URL is public, so anyone can bypass the website's server and post to it directly. A check that runs only on the website's server protects nothing unless the API endpoint also requires a server credential. If the form posts through the Next.js server, that server has to pass on the Turnstile token and the visitor's IP. The API can trust the passed-on IP only from that authenticated caller.
- **Recommended minimum for slice 1:** Cloudflare Turnstile in Managed mode, verified by the API. It is free and unlimited, WCAG 2.2 AA, works without Cloudflare proxying, Attend already uses it, and it needs no npm package. It is a new external service, so the owner has to agree. Add a honeypot field, strict server-side validation that the phone number is a US (NANP) number, one open lead per phone number per school (checked against the leads table, no new table), and one Vercel WAF rate-limit rule on the leads path keyed by IP.
- **Without Turnstile** (if the owner declines a bot-check service), the fallback minimum is the honeypot, the phone validation, the per-phone limit and the WAF rule. Turnstile then becomes the first thing to add when spam appears.
- **If spam appears:** add Turnstile if it is not already in, then tighten the WAF rule or switch its action to Challenge. After that, Twilio Lookup Line Type Intelligence ($0.008 per US request) to drop landlines and VoIP. Next is a signed time-to-submit token, then a database-backed per-IP counter (a new table, which needs agreement). Twilio Verify is the last resort.
- **Not recommended:** `@nestjs/throttler` with its default in-memory store, because each serverless instance counts on its own. reCAPTCHA: classic keys need a Google Cloud project since Q1 2026, and v3 asks to be loaded on every page. hCaptcha: its privacy policy describes a market for labelled data, and passive mode costs $99-139/month. Upstash Redis is also out for now: a new external store for one low-volume form that Postgres and Vercel already cover.
- **Repo constraints a build must respect:** `ValidationPipe({ whitelist: true })` strips any field the DTO does not declare, so the honeypot and token fields must be declared. The coming-soon wall answers 503 to every path that is not allowlisted. A new `TURNSTILE_SECRET_KEY` must be a startup requirement under `isDeployment`. Do not copy Attend's `NODE_ENV` gate.
- **Vercel plan:** Vercel's Terms limit Hobby to "personal or non-commercial use", and a school's lead form is commercial. Hobby also allows only one rate-limit rule. Which plan the API project is on could not be checked from here. The owner should confirm it.

## Threat model

| Abuse | Example | What stops it |
|---|---|---|
| Untargeted form bots | Crawlers that fill every form with SEO links or junk | Honeypot, Turnstile, format validation |
| Scripted flooding | A script posting hundreds of leads to fill the inbox or run up texting cost | IP rate limit (WAF), Turnstile, per-phone limit |
| A wrong or malicious number | A person enters a neighbour's or an ex's mobile, or a bot enters scraped real numbers | Only proof that the visitor holds the number (an OTP or a confirmation reply). Rate limits only cap how many get through. |

The ticket's concern is the third row. Every lead may lead staff to text the number it carries. Twilio's Messaging Policy (https://www.twilio.com/en-us/legal/messaging-policy, read 2026-12-11) says "you must obtain prior express consent from the message recipient", that "blanket consents or consents provided on behalf of a third party are not acceptable", and "You are required to retain proof of all consents obtained from recipients". On request, you must produce that proof, including the date and method. A form submission carrying someone else's number is exactly third-party consent. Spam controls reduce how often that happens. They cannot make it impossible.

## Local context (read-only)

### DiazOnDemand API

- `apps/api/src/create-app.ts`: the one wiring function for both entrypoints. Anything application-wide goes here (AGENTS.md, "The API on Vercel serverless").
  - CORS is `origin: CORS_ORIGIN.split(',')` with `credentials: true`. A browser-posted form needs the website's origin added. CORS does not protect anything here: it limits what browsers may read, and a script with curl ignores it.
  - `ValidationPipe({ whitelist: true, transform: true })` strips undeclared properties. A honeypot field or a `turnstileToken` that the DTO does not declare disappears before the controller sees it, and the honeypot silently stops working.
  - `useComingSoonWall` answers 503 to every path except `/health`, three webhooks and the internal entitlements route while `VOD_COMING_SOON=true`. A public leads route needs an allowlist entry, or the website form fails while the wall is up.
- `apps/api/src/serverless.ts`: the function exports the Express instance. No in-memory state is shared between instances, which the ticket confirms.
- `apps/api/vercel.json`: `rewrites` sends `/(.*)` to `/api`. A WAF rule can still match on the request path (for example `/leads`), because the firewall evaluates the incoming request before the rewrite. This is inferred from the rule model and not measured.
- `apps/api/src/config/env.ts`: `isDeployment` (`NODE_ENV=production` or a non-loopback `DATABASE_URL`) decides every startup requirement. A Turnstile secret should be added the same way, so a deployment without it refuses to start.
- No rate limiting exists anywhere in the API. `apps/api/src/me/me.controller.ts:36` has `// TODO: add request rate limiting for this internal endpoint.`
- No phone-number code exists in `apps/api/src` or `packages/` (grep for `phone`, `e.164`, `libphonenumber`).

### Attend (ctxconnect) Turnstile wiring

Files: `/Users/codypjohnson/firstmate/projects/ctxconnect/src/lib/turnstile.ts`, `src/lib/turnstile-deadline.ts`, `src/components/login-form.tsx`, `src/lib/auth.ts`.

- **Client:** loads `https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit` with `next/script` and calls `window.turnstile.render(el, { sitekey, callback, ... })`. It keeps token, failed and interactive state, and runs a 15 s deadline (`TURNSTILE_DEADLINE_MS`) that tells the visitor "The security check did not complete." The clock does not run while an interactive challenge is showing. The widget is reset after each submit, because tokens are single-use. The site key is `NEXT_PUBLIC_TURNSTILE_SITE_KEY`.
- **Server:** `verifyTurnstileToken(token, remoteIp)` sends a form-encoded POST to siteverify with `secret`, `response` and an optional `remoteip`, under a 10 s `AbortSignal.timeout`. It accepts only `success === true`, and a network error counts as a failure. `remoteIp` comes from the first `x-forwarded-for` entry.
- **Do not port as-is:** when `TURNSTILE_SECRET_KEY` is missing, Attend returns `false` only under `NODE_ENV === "production"` and otherwise skips verification. This repo's Security Invariants forbid that spelling. Here a missing secret on a deployment has to be a startup refusal under `isDeployment`, the same as `MUX_WEBHOOK_SECRET`.
- It also does not check `hostname` or `action` from the siteverify response. For a leads endpoint that other gyms' sites will later post to, checking `hostname` against the expected site is cheap and worth doing.

## Options

### 1. Cloudflare Turnstile (bot check)

- **Cost:** free, with "Unlimited challenges (traffic or verification requests)". The free plan allows up to 20 widgets per account and 10 hostnames per widget. Enterprise is "Contact Sales". Source: https://developers.cloudflare.com/turnstile/plans/ (read 2026-12-11).
- **Form:** one script tag and a widget container. Managed mode "Automatically decides whether to show a checkbox based on visitor risk level". Non-interactive mode never prompts. Invisible mode is "completely hidden". Source: https://developers.cloudflare.com/turnstile/ and https://developers.cloudflare.com/turnstile/concepts/widget/ (read 2026-12-11).
- **API:** one `fetch` POST to `https://challenges.cloudflare.com/turnstile/v0/siteverify` with `secret`, `response`, an optional `remoteip` and an optional `idempotency_key`. Tokens are valid for 300 s and meant to be validated once ("token-reuse detection is eventually consistent"). The response carries `hostname`, `action`, `cdata` and `error-codes`. "You must call the Siteverify API to complete your Turnstile implementation" and "The client-side widget alone does not protect your forms." Source: https://developers.cloudflare.com/turnstile/get-started/server-side-validation/ (read 2026-12-11).
- **Accessibility:** "Turnstile is WCAG 2.2 AA compliant." There are no image or text puzzles. Source: https://developers.cloudflare.com/turnstile/ (read 2026-12-11).
- **Privacy:** Turnstile processes "client IP address, TLS Fingerprint, User-Agent Header and Sitekey and associated origin". It "does not access, store, or transmit user communications, form entries, or other page inputs", and "The purpose of collecting these Signals is not to identify, profile or target any individuals." Cloudflare also uses the signals to improve detection, as a controller. Retention is not stated. Invisible mode requires referencing the Turnstile Privacy Addendum in the site's privacy policy. Sources: https://www.cloudflare.com/turnstile-privacy-policy/, https://developers.cloudflare.com/turnstile/concepts/widget/ (read 2026-12-11).
- **Hosting:** Turnstile "can be embedded into any website without sending traffic through Cloudflare". Source: https://developers.cloudflare.com/turnstile/ (read 2026-12-11).
- **Dependency:** a new external service and two new secrets (site key on the website, secret key on the API). No npm package, because Attend uses plain `fetch` and a script tag. Needs the owner's agreement under the ticket's rule.

### 2. hCaptcha (bot check)

- **Cost:** Basic is $0. Pro is $139/month billed monthly or $99/month billed yearly, with 100K evaluations included and then $0.99 per 1K. Pro adds "Low Friction 99.9% Passive Mode". Enterprise adds "Passive (No-CAPTCHA) Mode" at a price set through sales. Source: https://www.hcaptcha.com/pricing (read 2026-12-11).
- **Form and API:** a widget, then a form-encoded POST to `https://api.hcaptcha.com/siteverify` with `secret`, `response`, `remoteip` (recommended) and `sitekey` (optional). Tokens are single-use and expire after 120 s by default. Source: https://docs.hcaptcha.com/ (read 2026-12-11).
- **Accessibility:** "We believe hCaptcha is compliant with WCAG 2.2 AA". The free tier can show visual challenges, and hCaptcha says "some features like visual challenges cannot be fully accessible while fulfilling security functions." Its accessibility route is a sign-up with email that sets a cookie which must be refreshed periodically, plus an optional text challenge the site operator has to enable. Source: https://www.hcaptcha.com/accessibility (read 2026-12-11).
- **Privacy:** collects IP, browser and device data and "mouse movements, scroll position, keypress events, touch events". It describes "a market for Labeled Data" disclosed to its customers, says the data is "not tied to any identified individual", and says it has not "sold" personal information. Source: https://www.hcaptcha.com/privacy (read 2026-12-11).
- **Dependency:** a new external service. It offers nothing over Turnstile for this form, and the free tier's visual puzzles are worse for accessibility.

### 3. Google reCAPTCHA (bot check)

- **Cost:** Essentials is free up to 10,000 assessments per month. Premium is free to 10,000, an $8 flat fee from 10,001 to 100,000, and $1 per 1,000 after that, and "Requires a valid billing instrument in Google Cloud". Enterprise is a 12-month commitment. Source: https://docs.cloud.google.com/recaptcha/docs/compare-tiers (read 2026-12-11).
- **Google Cloud is now required:** the classic-key migration timeline lists "Q1 2026: Complete automated migration. API access locked for keys without a Google Cloud project." Source: https://docs.cloud.google.com/recaptcha/docs/migration-overview (read 2026-12-11).
- **Form and API:** v3 is score-based and "will never interrupt your users". Google recommends loading it "in the background of pages for analytics" as well as on forms, with a default threshold of 0.5. Server verification at `https://www.google.com/recaptcha/api/siteverify` uses tokens that are valid for two minutes and "can only be verified once". The badge may be hidden only if the text "This site is protected by reCAPTCHA." is shown. Sources: https://developers.google.com/recaptcha/docs/v3, https://developers.google.com/recaptcha/docs/verify, https://developers.google.com/recaptcha/docs/faq (read 2026-12-11).
- **Privacy:** the recommended setup runs Google's script on every page, which sends more visitor data to Google than a widget on one form.
- **Accessibility:** the pages read did not address it.
- **Dependency:** a new external service plus a Google Cloud project. It is the heaviest of the three for no gain here.

### 4. Honeypot field

- **Cost:** none. **Dependency:** none.
- **Form:** one extra input that people never see, given an unremarkable name, moved off-screen with CSS, and marked `aria-hidden="true"`, `tabindex="-1"` and `autocomplete="off"` so screen readers, keyboard users and browser autofill skip it. **API:** declare the field in the DTO (otherwise `whitelist` strips it). If it is non-empty, answer exactly as a success would and store nothing, so the bot learns nothing.
- **Accessibility:** a mistake here hurts real users. A field that a screen reader announces or that autofill fills turns a real lead into a silent drop. The attributes above are standard practice. I found no primary source for them, so test them with VoiceOver and browser autofill.
- **Privacy:** nothing extra is collected.
- **Strength:** stops untargeted form bots only. Anyone writing a script for this form reads the HTML and leaves the field empty.

### 5. Time-to-submit check

- **Cost:** none. **Dependency:** none.
- **What it needs to work:** a timestamp the client cannot forge. A plain hidden timestamp is useless, because a bot sets it. That means an HMAC-signed `issuedAt` from the website's server or from a small API endpoint, checked on submit, for example rejecting anything under about 3 s and over a few hours. That adds a signing secret and either an extra request or server rendering of the form. This design is mine and has no primary source.
- **Accessibility:** a lower bound set too high rejects fast humans using autofill or password managers. A rejection should ask the visitor to resubmit, not drop the lead silently.
- **Strength:** like the honeypot, it stops naive bots only. Turnstile covers the same ground better, so this belongs in the "if spam appears" tier and only if Turnstile is declined.

### 6. Rate limit: Vercel WAF rule

- **Plans and limits:** "WAF Rate Limiting is available on all plans." The counting algorithm is fixed window (token bucket is Enterprise only), over a window of 10 s to 10 min (up to 1 h on Enterprise). Keys are IP and JA4 digest (User Agent and header keys need Enterprise, or Pro with Priority projects). Hobby allows 1 rule per project, which counts toward its 3 custom rules, Pro 40 and Enterprise 250. Actions are 429 (the default), Log, Deny (403) or Challenge. Rule conditions include request path. "Rate limit counters are tracked on a per-region basis." Source: https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting (read 2026-12-11).
- **Cost:** Hobby includes "1,000,000 Allowed requests". Pro is usage-based at "$0.50 per 1,000,000 Allowed Requests" in iad1. "WAF deny, challenge, or rate-limit mitigated traffic does not incur CDN Requests or Fast Data Transfer", so blocked flood traffic costs nothing extra. Sources: https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting, https://vercel.com/docs/pricing/regional-pricing/iad1, https://vercel.com/docs/vercel-firewall/vercel-waf/usage-and-pricing (read 2026-12-11). For one school's form the cost is effectively $0.
- **Code variant:** `@vercel/firewall`'s `checkRateLimit(id, { request, rateLimitKey })` counts against a dashboard rule from inside a function and can key on something only the code knows, such as the normalised phone number. It is a new npm package, its examples use the Web `Request` type rather than Express's, and testing on a preview deployment needs Protection Bypass for Automation. Source: https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting-sdk (read 2026-12-11).
- **IP trust:** Vercel "overwrite[s] the X-Forwarded-For header and do[es] not forward external IPs" to prevent spoofing. `x-real-ip` and `x-vercel-forwarded-for` match it. Source: https://vercel.com/docs/headers/request-headers (read 2026-12-11). This holds for a browser posting directly. If the website's server proxies, every lead arrives from that server's IP, and an IP-keyed WAF rule then limits all visitors as one.
- **Form and API:** nothing in either. **Accessibility:** a person blocked by a 429 needs a message telling them to call the school. **Privacy:** no new data leaves Vercel.
- **Dependency:** none new, since Vercel is already the host. The rule lives in the dashboard rather than in the repo, so it should be written down in README's API deploy runbook or it will drift silently.
- **Plan caveat:** Vercel's Terms, Section 4: "You shall only use the Services under a Hobby plan for your personal or non-commercial use." Source: https://vercel.com/legal/terms (read 2026-12-11). Which plan the API project is on is not visible from the repository.

### 7. Rate limit: `@nestjs/throttler`

- "The built-in storage is an in-memory cache that keeps track of requests until their TTL has passed." For distributed servers, the docs point to a community Redis store. Behind a proxy you configure `trust proxy` or override `getTracker()`. Source: https://docs.nestjs.com/security/rate-limiting (read 2026-12-11).
- On Vercel serverless each instance counts on its own, and an attacker's requests spread across instances. The in-memory store gives a false sense of protection. With a shared store it becomes option 9.
- **Dependency:** a new npm package. Not recommended.

### 8. Rate limit: database-backed counter (existing Postgres)

- **Per phone number, no new table:** before creating a lead, count recent leads for the same normalised phone number and school in the leads table the slice already adds. Answer a repeat by attaching it to the open lead instead of creating another. This also answers map #80's open "Duplicates" question, and it caps how often one victim's number can be put in front of staff however many IPs the attacker uses. It has to be decided together with that question.
- **Per IP:** needs a new table (for example a hashed IP, a window start and a count) with an upsert per request and a cleanup. That is a new data model, which needs agreement first. It duplicates the WAF rule, so it is worth having only if the form posts through the website's server, where the API cannot see per-visitor IPs at the edge.
- **Cost:** none beyond the existing database. One extra query per lead on a low-volume form.
- **Privacy:** store a keyed hash of the IP, not the IP itself, and expire rows.
- **Dependency:** none new.

### 9. Rate limit: external store (Upstash Redis + `@upstash/ratelimit`)

- Free tier: 500K commands per month and 250 MB. Pay as you go: $0.20 per 100K commands. Source: https://upstash.com/pricing/redis (read 2026-12-11).
- `@upstash/ratelimit` is a "Rate limiting library for serverless runtimes" that talks to Redis over HTTP. Source: https://github.com/upstash/ratelimit-js (read 2026-12-11).
- **Dependency:** a new external service, a new npm package and new secrets. Not justified for one school's form while Postgres and the WAF cover it. Reconsider if the platform later needs shared limits on many routes, such as the internal-API TODO in `me.controller.ts`.

### 10. Phone number validation

- **In code, no dependency:** normalise to E.164 and require a US NANP shape (+1, an area code and exchange code that do not start with 0 or 1, 10 digits). That is enough for a US school in slice 1. Adding `libphonenumber-js` would be a new dependency, and slice 1 does not need it. Its details were not researched here.
- **Twilio Lookup v2 Basic:** "The Basic Lookup request is a free feature". It returns E.164 and national formats, `country_code`, `valid` ("in a valid range that can be freely assigned by a carrier to a user") and `validation_errors`. Source: https://www.twilio.com/docs/lookup/v2-api (read 2026-12-11). It needs a network call to Twilio per lead. Twilio is already an accepted dependency, but it adds latency and a failure mode for little more than the in-code check.
- **Paid Lookup packages (US):** Line Type Intelligence $0.008 per request (mobile, landline or VoIP, which tells you whether the number can receive texts), Line Status from $0.007, Reassigned Number from $0.02, Identity Match $0.10, Caller Name $0.01. SMS Pumping Risk is free in North America. Source: https://www.twilio.com/en-us/user-authentication-identity/pricing/lookup (read 2026-12-11).
- **None of these proves the visitor holds the number.** Lookup confirms the number exists and is a mobile. It does not show that the person who typed it consented.
- **Proof of holding the number:**
  - **Twilio Verify (OTP on the form):** "$0.05 per successful verification + $0.0083 per SMS (US)". SMS attempts are billed even when undelivered. Source: https://www.twilio.com/en-us/verify/pricing (read 2026-12-11). It adds a second form step, which costs conversions, and texting a code to an unconfirmed number is itself a message to that number. Use it only as a last resort.
  - **Confirmation reply through the existing send path:** the first outbound message to a web lead asks the person to confirm the request, and staff conversation starts only after a reply. There is no new dependency, but it is a product and consent policy decision (carrier opt-in rules, wording, whether staff may text before a reply). It belongs to the 10DLC and consent work, not this ticket. Twilio's policy also recommends that you "proactively ask recipients to reconfirm their consent" in some situations (https://www.twilio.com/en-us/legal/messaging-policy, read 2026-12-11).

### Comparison

| Option | Monthly cost here | Form change | API change | Accessibility | Visitor data sent to | New dependency |
|---|---|---|---|---|---|---|
| Turnstile | $0 | Script + widget | siteverify call, secret | WCAG 2.2 AA, no puzzles | Cloudflare (IP, TLS fingerprint, UA) | External service (needs agreement) |
| hCaptcha Basic | $0 | Script + widget | siteverify call | Visual puzzles; a11y cookie or text option | hCaptcha (IP, device, interaction events) | External service |
| reCAPTCHA | $0 under 10K | Script on every page (v3) | siteverify or Cloud assessment | Not stated | Google | External service + Google Cloud project |
| Honeypot | $0 | One hidden field | DTO field + silent drop | Risky if hidden wrongly | Nobody | None |
| Time-to-submit | $0 | Signed timestamp | Verify signature + window | Risk to fast humans | Nobody | None (new secret) |
| Vercel WAF rule | ~$0 (Hobby 1M included; Pro $0.50/1M) | None | None | 429 needs a human message | Vercel (already the host) | None |
| `@nestjs/throttler` | $0 | None | Module + guard | - | Nobody | npm package; ineffective in-memory |
| Postgres counter | $0 | None | Query per lead (+ table for IP) | - | Nobody | None (IP table is a new data model) |
| Upstash | $0 under 500K cmds | None | Client + secrets | - | Upstash (hashed key) | External service + npm package |
| NANP check | $0 | Input hint | Validation | Clear error text needed | Nobody | None |
| Twilio Lookup Basic / LTI | $0 / $0.008 per lead | None | Twilio call | - | Twilio (phone number) | None (Twilio accepted) |
| Twilio Verify | $0.0583 per lead | Code step | Two endpoints | Extra step, SMS needed | Twilio | None (Twilio accepted) |

## Where the check runs: API, website server, or both

The map leaves open whether the form posts from the browser or from the Diaz Martial Arts Next.js server (#80, "Not yet specified").

**The API must enforce the checks in either shape.** The leads endpoint is reachable by anyone who reads the API's address in the page's network traffic or guesses it. A Turnstile check or a limit that runs only on the website's server is skipped by posting straight to the API. The only way to move enforcement to the website server is to make the API endpoint require a server credential, at which point it is no longer a public endpoint. The later embeddable widget for other gyms (out of scope, #80) will post from browsers on sites the platform does not run, which points the same way.

**Shape A, browser posts to the API (simpler):**
- The API verifies the Turnstile token, with `remoteip` from `x-forwarded-for`, which Vercel overwrites and can therefore be trusted. It checks `hostname` against the website's domain, checks the honeypot, validates the phone number and applies the per-phone limit.
- A WAF rule on the leads path keyed by IP works as intended.
- The website's origin is added to `CORS_ORIGIN`. A public, cookie-less POST does not need `credentials: true`, though the global setting allows it.

**Shape B, browser posts to the Next.js server, which calls the API:**
- The website server passes on the Turnstile token unverified, because a token can be validated once and the API is the place that must validate it. It also sends the visitor's IP in a header the API reads only when the request carries the website server's credential (a shared secret like `DIAZ_INTERNAL_API_KEY`, but its own). Otherwise any caller could set that header and pick its own rate-limit bucket.
- An IP-keyed WAF rule on the API then sees only the website server's IP, so it caps total lead volume rather than per-visitor volume. A per-visitor WAF rule would have to go on the website's own Vercel project instead, if it is on Vercel (unknown, separate repository).
- The website server can still run the honeypot check early to save a round trip. The API repeats it for the direct path.

Shape A keeps all enforcement in one codebase and gives the edge rate limit real per-visitor IPs. Choosing between the shapes is the endpoint-placement question still open in #80.

## Recommendation

### Minimum for slice 1

1. **Cloudflare Turnstile, Managed mode, verified by the API.** The owner needs to agree to this new service. It is free, unlimited, WCAG 2.2 AA, needs no npm package, and the owner already runs it in Attend. Port Attend's client deadline and reset logic, and its `fetch` verify with a timeout that fails closed. Check `hostname` (and `action`). Make `TURNSTILE_SECRET_KEY` a startup requirement under `isDeployment`, not `NODE_ENV`. The website's privacy page should name Turnstile.
2. **Honeypot field**, declared in the lead DTO. On a hit, answer as a success and store nothing.
3. **Strict phone validation in code:** normalise to E.164 and accept US NANP only. No Lookup call yet.
4. **One open lead per phone number per school**, enforced against the leads table. A repeat request joins the existing lead and does not create a second one. Decide it with the Duplicates question in #80.
5. **One Vercel WAF rate-limit rule** on the leads path keyed by IP, for example 5 requests per 10 minutes with action 429, started on Log to watch real traffic first. Record it in README's API deploy runbook, because it lives in the dashboard. The API's 429 handling and the form's copy should tell a blocked person to call the school.
6. **Store consent evidence with each web lead:** submission time, the consent wording version shown, the page URL and a hashed IP. Twilio's policy requires proof of consent with date and method, whatever the spam controls catch.
7. **Allowlist the leads route in `useComingSoonWall`** if the wall can be on while the form is live.

If the owner declines Turnstile, slice 1 ships items 2 to 7, and Turnstile becomes the first addition below.

### Add if spam appears, roughly in order

1. Turnstile, if it was not in the minimum.
2. Tighten the WAF rule, or change its action to Challenge for the leads path.
3. Twilio Lookup Line Type Intelligence ($0.008 per lead) to reject landline and VoIP numbers that cannot take texts or are common in junk.
4. A signed time-to-submit token, if bots are getting past Turnstile.
5. A Postgres per-hashed-IP counter (new table, needs agreement), mainly if shape B leaves the API blind to visitor IPs.
6. A confirmation reply before staff start a conversation, or Twilio Verify ($0.0583 per lead) on the form, if fake leads carrying real third-party numbers show up. This is the only control in the list that addresses the texting-consent risk directly. It is also the most friction for real visitors, so it is a decision for the owner.

### New dependencies flagged

- **External services needing the owner's agreement:** Cloudflare Turnstile (recommended), hCaptcha, reCAPTCHA (plus a Google Cloud project), Upstash Redis.
- **New npm packages:** `@nestjs/throttler`, `@vercel/firewall`, `@upstash/ratelimit` and `@upstash/redis`, `libphonenumber-js`. None is needed for the recommended minimum.
- **New data model:** a per-IP counter table (option 8). The per-phone limit and the consent evidence fit the leads model the slice already adds. Their columns are part of that model's design.
- **No new dependency:** honeypot, time-to-submit (one new secret), Vercel WAF rule (dashboard config), NANP validation, Twilio Lookup and Verify (Twilio already accepted).

## Sources (all read 2026-12-11)

- Cloudflare Turnstile overview: https://developers.cloudflare.com/turnstile/
- Turnstile plans: https://developers.cloudflare.com/turnstile/plans/
- Turnstile server-side validation: https://developers.cloudflare.com/turnstile/get-started/server-side-validation/
- Turnstile widget modes: https://developers.cloudflare.com/turnstile/concepts/widget/
- Turnstile Privacy Addendum: https://www.cloudflare.com/turnstile-privacy-policy/
- hCaptcha pricing: https://www.hcaptcha.com/pricing
- hCaptcha developer docs: https://docs.hcaptcha.com/
- hCaptcha accessibility: https://www.hcaptcha.com/accessibility
- hCaptcha privacy policy: https://www.hcaptcha.com/privacy
- reCAPTCHA tiers: https://docs.cloud.google.com/recaptcha/docs/compare-tiers
- reCAPTCHA Classic migration: https://docs.cloud.google.com/recaptcha/docs/migration-overview
- reCAPTCHA verify: https://developers.google.com/recaptcha/docs/verify
- reCAPTCHA v3: https://developers.google.com/recaptcha/docs/v3
- reCAPTCHA FAQ: https://developers.google.com/recaptcha/docs/faq
- Vercel WAF rate limiting: https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting
- Vercel rate limiting SDK: https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting-sdk
- Vercel WAF usage and pricing: https://vercel.com/docs/vercel-firewall/vercel-waf/usage-and-pricing
- Vercel iad1 regional pricing: https://vercel.com/docs/pricing/regional-pricing/iad1
- Vercel request headers: https://vercel.com/docs/headers/request-headers
- Vercel Hobby plan: https://vercel.com/docs/plans/hobby
- Vercel fair use guidelines: https://vercel.com/docs/limits/fair-use-guidelines
- Vercel Terms of Service: https://vercel.com/legal/terms
- NestJS rate limiting: https://docs.nestjs.com/security/rate-limiting
- Upstash Redis pricing: https://upstash.com/pricing/redis
- `@upstash/ratelimit`: https://github.com/upstash/ratelimit-js
- Twilio Lookup v2: https://www.twilio.com/docs/lookup/v2-api
- Twilio Lookup pricing: https://www.twilio.com/en-us/user-authentication-identity/pricing/lookup
- Twilio Verify pricing: https://www.twilio.com/en-us/verify/pricing
- Twilio Messaging Policy: https://www.twilio.com/en-us/legal/messaging-policy
