# Diaz on Demand

The video-on-demand product of Diaz Martial Arts: members browse a library of BJJ, Muay Thai and
Haganah lessons, watch the free lessons without an account, and go Premium to unlock the premium ones.
Lessons play on the web and in the mobile app. Staff upload and publish lessons from an admin portal.

**Live web app:** https://ondemand.diazmartialarts.com

| App                      | Stack                                                                                                                 |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| `apps/api`               | NestJS 11, Prisma 6, PostgreSQL, Stripe subscriptions and webhooks, Mux signed playback and direct upload, Clerk auth |
| `apps/diaz-ondemand-web` | Next.js 15, React 19, Tailwind, Clerk, Mux Player (member web player and admin portal)                                |
| `apps/mobile`            | Expo SDK 54, React Native, React Navigation, Clerk                                                                    |

The three share a Turborepo + pnpm workspace, TypeScript throughout, with shared zod schemas and
rules in `packages/shared` and the Prisma schema and migrations in `packages/db`.

**Tests:** `pnpm test` runs vitest in the API, shared and web workspaces and Jest (`jest-expo`) in
mobile. Three API suites run against a real Postgres instead of a mocked Prisma client:
`apps/api/src/tests/billing-lifecycle.db.test.ts`, `apps/api/src/tests/mux-ingestion.db.test.ts`
and `apps/api/src/tests/admin-members.db.test.ts`.
See [Tests](#tests) for how to run them.

| Landing                                       | Library                                         |
| --------------------------------------------- | ----------------------------------------------- |
| ![Landing page](docs/screenshots/landing.png) | ![Lesson library](docs/screenshots/library.png) |

## Developer guide

Video-on-demand product monorepo for Diaz on Demand. This repo contains:

- `apps/diaz-ondemand-web`: Next.js web app (admin portal + member web player)
- `apps/api`: NestJS REST API
- `apps/mobile`: Expo React Native member app
- `packages/db`: Prisma schema, client, seed script
- `packages/shared`: shared enums, zod schemas, typed API helper
- `packages/ui`: minimal shared UI component(s)

### Stack Summary

- Monorepo: Turborepo + pnpm workspaces
- Language: TypeScript everywhere
- Web: Next.js 15 + Tailwind
- API: NestJS + Prisma + Postgres
- Mobile: Expo + React Navigation + expo-av
- Auth: Clerk (with local dev bypass mode)
- Billing: Stripe subscriptions + webhooks
- Video: Mux playback IDs with public/free and signed/premium playback handling

### MVP Features Included

- Browse Programs/Courses/Lessons (published only)
- Lesson playback on web and mobile using Mux playback IDs
- Progress upsert (`lastPositionSeconds`, `completed`), and the web and mobile players resume
  a lesson at its saved position
- Favorites create/list/remove
- Admin CRUD + publish/unpublish for programs/courses/lessons
- Admin members screen (`/admin/members`): find a member, see their access and why they have
  none, grant or remove access, ban a member or lift a ban, restore a refund made by mistake, with
  an audit trail
- Entitlement gating for premium lessons (`FREE` vs `PREMIUM`)
- Stripe checkout session endpoint, and a Stripe billing portal endpoint so members can cancel
- Stripe webhook handler syncing `Subscription` history + `Entitlement`, including refunds and
  chargebacks
- Mux webhook with signature verification, syncing playback ID + duration on `video.asset.ready`

### Repository Layout

- `/apps/api`
- `/apps/diaz-ondemand-web`
- `/apps/mobile`
- `/packages/db`
- `/packages/shared`
- `/packages/ui`

### Separate Website Repo

- `https://github.com/codyjohnsontx/DiazMartialArts.git`
- `git@github.com:codyjohnsontx/DiazMartialArts.git`

### Environment Variables

Root `.env.example` is the catalog of every variable. At runtime each app loads its own
file: the API the monorepo-root `.env`, Next.js `apps/diaz-ondemand-web/.env`, Expo
`apps/mobile/.env`. See "Local Setup" below.

Required core values:

- `DATABASE_URL`
- `DEV_BYPASS_AUTH` (`false` everywhere except local development - see below)
- `DEFAULT_DEV_CLERK_USER_ID`
- `NEXT_PUBLIC_API_URL`
- `NEXT_PUBLIC_DEV_BYPASS_AUTH` (`true` only for local development bypass)
- `VOD_COMING_SOON` (`true` in production while the VOD app is hidden)
- `NEXT_PUBLIC_VOD_COMING_SOON` (`true` in production while the VOD app is hidden)
- `EXPO_PUBLIC_API_URL`
- `EXPO_PUBLIC_DEV_BYPASS_AUTH` (`true` only for local development bypass)

Auth (Clerk):

- `CLERK_PUBLISHABLE_KEY`
- `CLERK_SECRET_KEY`
- `CLERK_JWT_ISSUER` (the instance's Frontend API URL; every session token's `iss` must match it
  exactly, ignoring a trailing slash, or the request gets `401`)
- `CLERK_AUTHORIZED_PARTIES` (comma-separated web origins whose session tokens the API accepts,
  checked against the token's `azp` claim; bare origins, no trailing slash. Expo tokens carry
  no `azp` and are accepted without an entry)
- `CLERK_WEBHOOK_SIGNING_SECRET` (signing secret of the Clerk `user.deleted` webhook; optional
  locally, **required on any deployment** - see "Member Journal")
- `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`
- `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY`

Stripe:

- `STRIPE_SECRET_KEY`
- `STRIPE_WEBHOOK_SECRET`
- `STRIPE_PRICE_ID_MONTHLY`
- `WEB_APP_URL`
- `BILLING_ALERT_WEBHOOK_URL` (optional; Slack/Discord incoming webhook for billing failures. Leave
  it unset for log-only alerts - an empty value is rejected as an invalid URL, not treated as unset,
  which is why it is documented here and deliberately kept out of `.env.example`)

Mux (optional locally; the webhook secret and the signing key pair are required on any
deployment):

- `MUX_TOKEN_ID` / `MUX_TOKEN_SECRET` (API access token, from Settings > Access Tokens; the
  lesson editor's direct upload needs it with video write permission, and without it that one
  route answers 503 while the rest of the API runs)
- `WEB_APP_URL` doubles as the `cors_origin` of every direct upload, so it must be the origin the
  admin uploads from
- `MUX_WEBHOOK_SECRET` (webhook signing secret; **required on any deployment**, with no "is Mux
  enabled" condition attached - see "Vercel Deployment Notes")
- `MUX_SIGNING_KEY_ID` / `MUX_SIGNING_KEY_PRIVATE` (signing key, from Settings > Signing Keys - a
  separate credential from the access token; signs the RS256 playback JWTs for `PAID` lessons.
  Optional locally, **required on any deployment** - see "Vercel Deployment Notes")

Seed helper:

- `SEED_DEV_CLERK_USER_ID`

### Local Setup

1. Install deps:

```bash
corepack prepare pnpm@9.12.3 --activate
pnpm install
```

2. Configure env. Each app reads its own `.env`, and turbo forwards nothing between them:
   the API loads the monorepo-root `.env` (see `apps/api/src/create-app.ts`), Next.js loads
   `apps/diaz-ondemand-web/.env`, and Expo loads `apps/mobile/.env`. Copy all three:

```bash
cp .env.example .env
cp apps/diaz-ondemand-web/.env.example apps/diaz-ondemand-web/.env
cp apps/mobile/.env.example apps/mobile/.env
```

Every `.env.example` ships the auth bypass flags as `false`, so a fresh copy leaves the API
with no working auth: it rejects the walkthrough below with `401` until you enable the bypass
or configure real Clerk credentials.

A verbatim copy of the web example starts cleanly under `pnpm dev`, because both of its Clerk
keys ship empty. Outside a production build, `apps/diaz-ondemand-web/middleware.ts` constructs
`clerkMiddleware` only when `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` is set, and the app skips
`<ClerkProvider>` and every server-side `auth()` call on the same test (`clerkInUse` and
`clerkEnabled` in `apps/diaz-ondemand-web/lib/config.ts`). With no key - an empty value, or no
web `.env` at all:

- public pages (`/`, `/library`, `/privacy`, `/subscribe`, ...) render;
- the protected routes listed in `middleware.ts` (`/account`, `/favorites`, `/journal`,
  `/admin`, `/subscribe/...`) redirect to `/sign-in`, which says member access is not
  configured - unless `NEXT_PUBLIC_DEV_BYPASS_AUTH=true`, which opens them.

Any non-empty publishable key is handed to `clerkMiddleware`, which asserts its keys in the Edge
runtime before any handler runs. Earlier versions of the example shipped the placeholder
`pk_test_your_key`, and a copy of one of those answers every route, `/` included, with a `500`
(`Publishable key not valid`). If your `apps/diaz-ondemand-web/.env` holds that placeholder, blank
both Clerk values (`NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=` and `CLERK_SECRET_KEY=`) or paste real
keys. A production build (`NODE_ENV=production`, as `next build` and every Vercel deploy set it)
always wraps requests in `clerkMiddleware`, so a deploy with a missing or invalid key fails
loudly on every route instead of looking like a working site where nobody can sign in.

What actually works, each verified by running it:

- **Local bypass (fastest), and the recommended local setup:** set `DEV_BYPASS_AUTH=true` in
  the root `.env` and `NEXT_PUBLIC_DEV_BYPASS_AUTH=true` in `apps/diaz-ondemand-web/.env`, and
  `EXPO_PUBLIC_DEV_BYPASS_AUTH=true` in `apps/mobile/.env` only if you are running the Expo
  app. The API then authenticates a request carrying **no credentials at all** as the seeded
  admin; a request that does present a Bearer token still goes through Clerk verification.
  This requires a loopback `DATABASE_URL` - `localhost`, any `127.x.x.x` address such as
  `127.0.0.1`, or the IPv6 loopback written as `[::1]` - which is what the examples already
  ship; the API refuses to start with the bypass enabled against any other database. See
  "Clerk Setup Notes" below for what the bypass grants. With both flags on, the web app that
  `pnpm dev` serves on `http://localhost:3000` works end to end against that API: `/`,
  `/library`, `/account` and `/admin/programs` all render seeded content, and the header shows
  **ACCOUNT** rather than Sign In. Set both: with only the API flag the header still shows
  **ACCOUNT**, because the API resolves the web app's uncredentialed calls as the seeded admin,
  while the protected pages redirect to the not-configured `/sign-in`; with only the web flag
  they open and the API answers their calls with `401`.
- **Real Clerk auth:** put real Clerk credentials - **both** `CLERK_SECRET_KEY` and
  `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` - in `apps/diaz-ondemand-web/.env`. Nothing less does it:
  with a real publishable key and no secret key, `clerkMiddleware` serves
  `@clerk/nextjs: Missing secretKey` as a `500` on every route, `/` included; the secret key
  alone changes nothing, because an empty publishable key still means a dev server runs
  without Clerk; and putting `CLERK_SECRET_KEY` in the root `.env` has no effect at all, since
  Next.js does not read that file. The API separately needs `CLERK_SECRET_KEY`,
  `CLERK_JWT_ISSUER` and `CLERK_AUTHORIZED_PARTIES` in the root `.env`.

3. Generate Prisma client and run migration:

```bash
pnpm db:generate
pnpm db:migrate
```

4. Seed sample data:

```bash
pnpm db:seed
```

5. Start web + api:

```bash
pnpm dev
```

This also runs workspace `@diaz/shared` and `@diaz/db` TypeScript watchers used by the API.

6. Start mobile separately:

```bash
pnpm dev:mobile
```

### Running Each App

- API: `pnpm --filter api dev` (`http://localhost:4000`, Swagger at `/docs`)
- Web: `pnpm --filter diaz-ondemand-web dev` (`http://localhost:3000`)
- Mobile: `pnpm --filter mobile dev`

### Web App Design Tokens

The web app is styled the Helios way: one named token set, one small component library, a
flat look with colour reserved for meaning.

- `apps/diaz-ondemand-web/app/globals.css` holds the token block (`--color-surface-*`,
  `--color-border-*`, `--color-foreground-*`, the type scale, `--space-*`, `--radius-*`, one
  elevation, sizes and motion). It is the only place in the web app that holds a raw design
  value.
- `apps/diaz-ondemand-web/tailwind.config.ts` maps those tokens into the Tailwind theme by
  name, replacing the default scales rather than extending them, so `bg-surface-raised`,
  `text-foreground-faint`, `p-400`, `rounded-200` and `text-display-500` exist and `p-4`,
  `text-sm`, `rounded-full` and `bg-white/5` do not.
- `apps/diaz-ondemand-web/components/ui/` is the component library: `Button` / `ButtonLink`
  (primary, secondary, ghost; sm, md, lg), `Chip`, `Badge` (neutral, premium, success,
  critical), `Card`, `List` / `ListRow`, `Progress`, and `Field` / `Input` / `Select` /
  `Textarea` / `Checkbox`. Orange is the one primary action on a screen; green means
  progress or success; gold means premium; red means critical.
- `apps/diaz-ondemand-web/lib/design-tokens.ts` mirrors the few token values (colours and
  the base radius) that Clerk's `appearance.variables` and the Mux player need as literals.
- `apps/diaz-ondemand-web/tests/design-tokens.test.ts` runs with `pnpm test`, compiles
  `globals.css` through Tailwind with this config over `app/` and `components/`, and fails
  if the output holds an arbitrary `-[...]` value, or a raw colour, gradient or blur outside
  the `:root` token block that Tailwind's own reset does not already carry. It also fails if
  a mirrored literal drifts from the token in `globals.css`.

### Vertical Slice Walkthrough

After seed:

1. Open web library at `http://localhost:3000/library`.
2. Open a lesson in the Instructor Showcase demo program and play it. Those three carry real
   YouTube demo videos and are the only seeded lessons with a video; the other 64
   show the not-yet-filmed state, which is deliberate - see "Catalogue video states" below.
3. On a Mux-backed lesson, progress saves every ~10 seconds and before unload, and reopening
   the lesson - from Resume or any other route - starts playback at the saved position.
   `getResumePositionSeconds` in `packages/shared` decides what starts from the beginning
   instead: no record, a completed record, a position at or past the stored duration, or a
   position with fewer than `LESSON_COMPLETION_MARGIN_SECONDS` left of it - the same boundary
   the save path uses to mark a lesson complete. Two different durations are involved: the
   resume rule reads the stored lesson duration (`durationSeconds` on the row), while the save
   path reads the player's media duration at save time. So a lesson whose stored duration is
   null still gets `completed: true` when playback reaches the end, and the resume rule
   restarts it through the completed record; a not-complete record on such a lesson resumes at
   the saved position. The seeded YouTube demos save no time-based progress, so this step needs
   a lesson with a Mux playback id. The mobile `LessonScreen` asks the same rule once per lesson
   load and hands the answer to expo-av as `positionMillis`, which the native player applies when
   the source loads; measured in Expo Go 54 on the iOS simulator, the first `onLoad` status
   reports the saved position and playback continues from it.
4. Open admin at `http://localhost:3000/admin/programs`.
5. Create/edit/publish content.
6. Premium lessons require a Premium entitlement (returns HTTP 402 otherwise).

### Catalogue Video States

Every published lesson resolves to exactly one of three states, and nothing else is allowed:

| State                       | Seeded lessons | What a member sees                                      |
| --------------------------- | -------------: | ------------------------------------------------------- |
| Real playable video         |              0 | The player, with real Diaz instruction                  |
| Labelled demonstration clip |              3 | A YouTube clip, badged `Demo video` in the demo program |
| Not yet filmed              |             64 | "This lesson has not been filmed", no player, no error  |

The seed previously gave 16 lessons with mnemonic Mux playback ids (`seedgrddef101`
and siblings). Every one of them loaded the player and then failed with "Video does not
exist". They are cleared, and the API will no longer resolve an identifier that is provably
unusable - see `isValidMuxPlaybackId` in `packages/shared` and `resolveVideoProvider` in
`apps/api/src/content/lesson-presentation.ts`.

The cause is closed structurally, not just the symptom. `LessonSeed` in
`packages/db/prisma/seed-curriculum/programs.ts` **has no field for a Mux playback id**, so
the seed cannot invent one again - adding one is a compile error, which `pnpm typecheck`
catches. That matters because it makes the remaining ids trustworthy by construction: every
Mux id that reaches the database now arrives through the `video.asset.ready` webhook, which
only ever reports ids Mux itself issued. A seeded lesson is therefore either YouTube with a
real public video id, or not filmed. (Validating an id an admin types by hand against Mux is
deliberately deferred and tracked separately.)

The read-path rule remains as the backstop for rows this repository never wrote. It rejects a
known-bad set rather than guessing at a valid shape: the 16 seeded
placeholders, plus values unsafe to interpolate into `stream.mux.com/<id>.m3u8`. Everything
else is accepted, because Mux documents `PlaybackID.id` only as a string. **Do not add a
length floor.** An earlier version required 20 or more characters and so refused Mux's own
documented 18-character example `a1B2c3D4e5F6g7H8i9`, hiding a real video behind "not
filmed" - the same dishonesty this rule exists to prevent, pointed the other way. It also
cannot tell that an accepted identifier addresses anything: a mistyped but URL-safe id is
accepted and fails in the player, and only provider validation at a write boundary could
change that. Members get the
not-yet-filmed state instead of a broken player; staff still see the stored value in the
lesson editor, now with a non-blocking hint next to any identifier the read path will refuse,
in the editor and on the admin course lesson rows. A not-yet-filmed lesson also shows no
runtime to a member - the seeded `durationSeconds` stays as a planned length and still counts
towards course totals. Whether unfilmed lessons stay published is an open product decision.

#### Waiting for Mux

A fourth state exists for staff only, and it is derived from the row rather than stored: a
lesson holding a `muxAssetId` with no `muxPlaybackId` and no `youtubeVideoId` is waiting for a
playback id. `isAwaitingMuxPlayback` in `packages/shared` is the only place that decides it, and
`where: { muxAssetId: { not: null }, muxPlaybackId: null, youtubeVideoId: null }` finds every
one of them - no status column, so nothing can fall out of step. Members see the not-yet-filmed
state, because nothing plays yet. Staff see a **Waiting for Mux** badge in the lesson editor and
on the admin course lesson rows. The stored `videoProvider` is deliberately not part of the
test: `syncMuxAsset` matches on the asset id alone and sets the provider itself, so a row that
lost its provider (re-running `pnpm db:seed` does exactly that) is still one the webhook will
complete.

A lesson can sit there indefinitely, and nothing alerts or times out. The four causes are
encoding still running, an upload that failed at Mux, a webhook that was never configured, and
(for an asset ID pasted in by hand) a `video.asset.ready` that was delivered _before_ any
lesson held the asset ID. The webhook answers 201 for an asset no lesson matches, so Mux never
retries it. **Remedy:** if the asset is already Ready in Mux _and_ carries the playback policy
the lesson's access level requires - signed-only for `PAID`, public for `FREE`, see "Video
Notes" below - redeliver its `video.asset.ready` event from the Mux dashboard now that the
lesson holds the asset ID. For any other asset that redelivery is refused every time, and the fix
is the asset itself: re-create it signed-only for a premium lesson, give it a public playback policy
for a free one. Both admin surfaces say exactly that, from one shared component
(`apps/diaz-ondemand-web/components/awaiting-mux-playback-note.tsx`), so the two cannot drift.

#### Uploading from the lesson editor

The lesson editor uploads straight to Mux, so filling the library no longer needs the Mux
dashboard. **Upload video** on `/admin/lessons/:id` asks `POST /admin/lessons/:id/mux-upload`
for a Mux direct upload, sends the file from the browser to the one-off signed URL Mux answers
(a single `PUT` with progress, no upload library), and then polls `GET /admin/lessons/:id` until
the webhooks have finished - every 4 seconds for the first two minutes, every 30 seconds after
that, and not at all after 30 minutes, when the editor says so and asks for a reload. The API chooses the asset's playback policy from the lesson's tier
before the file exists - `signed` for `PAID`, `public` for `FREE` - and sets the lesson id as the
asset's `passthrough`. No Mux credential reaches the browser; the route sits behind the same
`ADMIN`/`COACH` guards as the other content admin routes, and `MUX_TOKEN_ID` / `MUX_TOKEN_SECRET` are
read only on the server, per request, so a process without them still boots and answers this one
route 503.

Two columns on `Lesson` carry the upload, both Mux-issued facts rather than a status:
`muxUploadId`, held only from the request until `video.upload.asset_created` exchanges it for the
asset id, and `muxVideoError`, the last failure Mux reported. Staff see **one state per lesson**,
derived by `resolveLessonVideoState` in `packages/shared` and worded in one component
(`apps/diaz-ondemand-web/components/lesson-video-state.tsx`) for both admin surfaces:

| State              | Row                                                                | Badge                             |
| ------------------ | ------------------------------------------------------------------ | --------------------------------- |
| No video           | nothing stored                                                     | No video                          |
| Upload in progress | `muxUploadId` set                                                  | Upload in progress                |
| Processing         | `muxAssetId` set, no playback id (the waiting-for-Mux state above) | Waiting for Mux                   |
| Ready              | a playback identifier stored                                       | Video ready                       |
| Failed             | `muxVideoError` set                                                | Upload failed, with Mux's message |

Failed and Upload in progress outrank Ready on purpose: a replacement in flight over a lesson
that still plays has to say so, and the note adds that the previous video is unchanged.

`POST /webhooks/mux` handles four events on top of `video.asset.ready`:
`video.upload.asset_created` binds the asset to the lesson holding that upload id and, if the
lesson already had a playback id, retires it the way the FREE -> PAID flip does (members see the
not-filmed state until the new asset is ready; the previous asset stays in the Mux account);
`video.upload.errored` and `video.upload.cancelled` record the failure and stop the lesson waiting;
`video.asset.errored` records Mux's message beside the asset id. `video.asset.ready` also finds a
lesson by the asset's `upload_id`, because Mux orders nothing and a fast encode can deliver it
first; every handler writes only what would change, so redeliveries stay no-ops. The tier rule is
still checked at the end: an upload created signed-only for a premium lesson that was flipped free
while encoding is refused with the same remedy as a pasted asset id.

The webhooks also write the row behind an open editor, so the editor adopts only what the
webhook changed from every polled or reloaded row (`lessonEditorFieldsAfterRowChange`), the measured
`durationSeconds` included, and re-reads the row the same way right before every Save - a Save
that resent the form would otherwise blank the asset id the webhook just bound, or put a
typed-in planned length back over the real one, and an unchanged stored value is never adopted
because that would revert an unsaved edit. A reload that answers after a newer row has replaced the
one it started from, or after a later reload was asked, is ignored. The upload control is withheld while the form's access
level differs from the saved one, because the upload's playback policy comes from the saved tier.
Saving a lesson as a YouTube lesson clears both upload columns on the server, so a switch away
from Mux cannot leave a working YouTube video badged as uploading or failed. Uploads that never send a file (the tab was
closed) leave the lesson in Upload in progress until the operator chooses the file again; Mux
times the unused URL out on its own and no event announces that.

Verified end to end on 2026-09-11 against real Mux: a FREE and a PAID lesson each uploaded a
10-second file from the editor, Mux created a public and a signed-only asset respectively with the
lesson id as passthrough, the ready sync stored the playback id and overwrote the seeded planned
length with the measured 10 seconds, the anonymous payload carried the plain url for the free
lesson, and the entitled payload carried a signed url for the premium one whose unsigned form Mux
answers 403. A deliberately invalid file produced `video.asset.errored` and the Upload failed
state with Mux's message. Webhook _transport_ was simulated for that run - see "Video Notes".

### Member Journal

Every signed-in member, Free or Premium, writes a journal entry for a training session at `/journal`:
a date, a discipline, the courses they worked on, each with an outcome of Worked or Didn't work, and
an optional note. It is web only. The entry records each course worked on as its curriculum key,
which the code calls a `track` (`JournalEntryItem.track`), from `packages/shared/src/curriculum.ts`,
validated against that curriculum on every write. These keys are not linked to `Course` records in
the database.

- **Writing** (`POST /journal`, `PATCH /journal/:id`) needs only the one-time adult confirmation
  (`POST /journal/adult-confirmation`); without it the API answers 403. The journal is not a
  premium feature, and the entitlement tier plays no part in it. A ban (`User.bannedAt`) also
  blocks writing: a banned member gets 403 on both routes, and `GET /journal` answers
  `canWrite: false`, so the page hides the entry form and the Edit buttons.
- **Reading and deleting** (`GET /journal`, `DELETE /journal/:id`) need neither, so a banned
  member can still read and delete their entries. A delete is permanent, for staff too.
- **Deleting an account** in Clerk deletes that member's journal. Clerk sends `user.deleted` to
  `POST /webhooks/clerk`, which verifies the Svix signature with `CLERK_WEBHOOK_SIGNING_SECRET`
  and deletes every entry and note for that Clerk id - and nothing else: the `User` row, billing,
  progress and the adult confirmation date stay. An id the API never saw, or a redelivery, deletes
  nothing and answers 201, so Clerk stops retrying. The secret is required on any deployment, like
  `MUX_WEBHOOK_SECRET`: without it every delivery would answer 400 and the journal would stay, so
  the API exits at startup instead.
- **Staff** use `/admin/journal`, linked only from `/admin/programs` for coaches and admins. It reads
  `GET /admin/journal/trends`, `/admin/journal/members` and `/admin/journal/members/:id`, behind
  the same guards and roles as the admin controller, and left out of the Swagger document. Trends
  shows an item once `JOURNAL_TRENDS_MIN_MEMBERS` distinct members tagged it in the selected
  range; the member view has no threshold. Member names come from Clerk when `CLERK_SECRET_KEY` is
  set, and fall back to the Clerk id when the lookup fails.

The journal screens must not call it private or suggest that it is. `/privacy` is where staff
access is disclosed, and where the account-deletion promise above is made.

One-time Clerk dashboard setup, per Clerk instance (development and production are separate).
Do it before the first API deploy that carries this endpoint, because that deploy exits at startup
until `CLERK_WEBHOOK_SIGNING_SECRET` is set:

1. Configure > Webhooks > Add Endpoint, URL `https://YOUR-API/webhooks/clerk`.
2. Subscribe to `user.deleted` only.
3. Open the endpoint, copy its Signing Secret (`whsec_...`) into `CLERK_WEBHOOK_SIGNING_SECRET`
   on the API, and redeploy.
4. On the endpoint's Testing tab, send the `user.deleted` example. It must answer 201; a 400 means
   the secret is missing or does not belong to this endpoint.

### Clerk Setup Notes (Web + Expo)

- `DEV_BYPASS_AUTH=true` authenticates a request carrying **no credentials at all** as the
  seeded admin, so it is local-only. The API refuses to start with it enabled unless
  `DATABASE_URL` points at a loopback host - `localhost`, any `127.x.x.x` address such as
  `127.0.0.1`, or the IPv6 loopback written as `[::1]` - whatever `NODE_ENV` says.
  `NODE_ENV` alone is not trusted, because nothing in this repo guarantees a host exports it.
  Verified end to end against the built API with `NODE_ENV` unset throughout: it exits without
  opening a port whenever `DEV_BYPASS_AUTH=true` meets a non-loopback `DATABASE_URL` - whether
  the flag arrives from the host environment or from an app-directory `.env` - and still boots
  and authenticates an uncredentialed request as the seeded admin on a loopback database.
- `DEV_BYPASS_AUTH=true` on the API is what enables the bypass. The client flags
  `NEXT_PUBLIC_DEV_BYPASS_AUTH=true` / `EXPO_PUBLIC_DEV_BYPASS_AUTH=true` are separate: they
  make a client skip Clerk and send `x-dev-user-id`, so it acts as whichever seeded user
  `NEXT_PUBLIC_DEV_USER_ID` / `EXPO_PUBLIC_DEV_USER_ID` names. That defaults to `dev_clerk_user`,
  the same seeded admin the API already resolves an uncredentialed request to, so the two
  identities diverge only if you point one of those at a different id. A client without its flag
  simply sends no credentials. All three default to `false` in `.env.example`.
- API reads `x-dev-user-id` header and auto-upserts a user.
- For real Clerk auth, each app needs its own keys in its own `.env`: the API needs `CLERK_SECRET_KEY`, `CLERK_JWT_ISSUER` (for example `https://your-tenant.clerk.accounts.dev`) and `CLERK_AUTHORIZED_PARTIES` (for example `http://localhost:3000`) in the root `.env`; the web app needs **both** `CLERK_SECRET_KEY` and `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` in `apps/diaz-ondemand-web/.env`; Expo needs `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY` in `apps/mobile/.env`. The web/mobile clients then forward bearer tokens to the API.
- A signed-out page load of a protected web route redirects to the app's own `/sign-in` with a
  `redirect_url` back to it, because `middleware.ts` passes `signInUrl: '/sign-in'` to
  `clerkMiddleware`; without that, Clerk sends it to the hosted Account Portal on another domain.
  A request that is not a page load (no `text/html` in `Accept`, as with `curl` or `fetch`) gets
  Clerk's 404 instead, so probe with a browser `Accept` header. `/subscribe` is deliberately
  public: it is the sales page, and its checkout button sends a signed-out visitor to sign in.
- The Expo sign-in screen (`apps/mobile/src/sign-in-screen.tsx`) answers identically for an
  address that has a Clerk account and one that does not, so it cannot be used to ask whether
  someone is a member. Turning on **Strict user enumeration protection** in the Clerk dashboard
  is the account owner's half of that, and is not done from this repo: it closes the
  response-timing difference the app cannot.
- Signing out revokes the session at Clerk, so it needs the network. Offline it fails and says
  so, rather than clearing the local token and showing a signed-out app while the session stays
  live server-side.

### Stripe + Webhooks

Billing endpoints (both Clerk-authenticated):

- `POST /billing/create-checkout-session` - starts a monthly subscription. Returns **409** for three
  different reasons, told apart by a `code` on the body so the client can say the right thing:
  `subscription_exists` (the member already has an active subscription), `checkout_in_flight`
  (a checkout for them is already open) and `access_revoked` (the member is banned). The codes live
  in `packages/shared/src/schemas.ts`.
  Reuses the member's existing Stripe customer, so one person stays one customer in Stripe.
- `POST /billing/cancel-checkout` - expires the abandoned Stripe session and releases the calling
  member's checkout lock, called by the cancel return page. Holds the lock instead when Stripe
  reports the session already **complete**. Takes no body: the member comes from the auth guard,
  never the request, so nobody can clear somebody else's lock.
- `POST /billing/create-portal-session` - opens Stripe's hosted billing portal, which is where a
  member cancels, changes their card, and downloads invoices. Returns **404** when the member has
  no Stripe customer yet.

Stripe webhook endpoint:

- `POST /webhooks/stripe`
- Handles:
  - `customer.subscription.created` / `.updated` / `.deleted`
  - `charge.refunded` - a **full** refund revokes access immediately; a partial refund does not
  - `charge.dispute.created` - a chargeback revokes access immediately
  - `charge.dispute.closed` - a dispute Diaz **won** restores the access that chargeback took
  - `checkout.session.completed` / `.expired` / `.async_payment_failed` - release the checkout lock
- Syncs:
  - a `Subscription` row per Stripe subscription. This is a **history**, not one row per member:
    a member who cancels and resubscribes gets a new Stripe subscription id, and both rows are
    kept.
  - the `Entitlement`, always **derived from the member's stored subscriptions and their ban**
    rather than from the event in hand. `FREE` while the member is banned; otherwise `PREMIUM` while
    any unrevoked subscription is `active`/`trialing`/`past_due`, and `FREE` if none is. `Entitlement.source` records whether Stripe or a human last set it, and a
    **live** `MANUAL` `PREMIUM` row is left alone while it ends later than the Stripe access, so
    access collected in person does not vanish the moment a Stripe event touches that member, and a
    member who pays during a grant is not locked out when it lapses. The column defaults to `MANUAL`, which would have
    relabelled every row Stripe had already written and made that guard protect them from their own
    refunds - so `20260802120000_backfill_entitlement_source` stamps `STRIPE` on the entitlement of
    every user who has a `Subscription` row. That is sound because nothing granted an entitlement by
    hand before this change.
  - `validUntil` is the **furthest** `current_period_end` across the granting subscriptions. A
    subscription Stripe gave no period end for counts as _unknown_, not "never expires", so it can
    never override a sibling that has a real date. `validUntil` stays open only while **every**
    granting subscription lacks a date, and the live status is what holds that case up: a
    `canceled` or `deleted` event drops it to `FREE`.

Refund and chargeback scoping:

- A revocation applies to **exactly one subscription** - the one the charge paid for, resolved
  through charge -> invoice -> subscription. It is never applied customer-wide: checkout reuses a
  returning member's Stripe customer, so a refund of an old charge would otherwise take access from
  the subscription they are paying for right now.
- If the charge cannot be traced to a subscription - it carries no invoice, **or its invoice names
  no subscription** - access is left **unchanged** and an alert fires saying the money went back but
  access was not withdrawn. Guessing is what the scoping rule exists to prevent.
- Two paths read back from the Stripe API, both on the revocation side:
  - `stripe.invoices.retrieve`, to get from a charge to its subscription. `charge.refunded` carries
    `invoice` as a bare id unless expanded, so this runs on **essentially every real refund**. It is
    covered by tests against a stubbed Stripe client, never a live one.
  - `stripe.charges.retrieve`, only when `charge.dispute.created` arrives with an unexpanded charge.
    The expanded fast path is tested; **this fallback is not exercised**, because doing so would
    require a real Stripe call.
- A read that **throws** (429, 5xx, network) is deliberately _not_ swallowed: it returns 5xx so
  Stripe retries, exactly as a database failure does. Only a charge that genuinely resolves to no
  subscription takes the leave-access-alone-and-alert path. Treating the two the same is how a
  transient blip would have become a refunded member with permanent access and a `PROCESSED` row.

One checkout at a time (`CheckoutReservation`):

- Checking for an active subscription is a read-then-act test, and two concurrent requests both
  pass it. Measured against a real database before this existed: an **established member with no
  active subscription**, clicking twice at once, opened **two** Stripe checkout sessions and could
  be charged twice. A brand-new member was safe only by accident, via the `User.clerkUserId`
  constraint, and the loser got a 500.
- So a checkout now takes a lock first: a `CheckoutReservation` row with a **unique `userId`**,
  created before the Stripe call. The database picks the winner; the loser gets a clean **409**.
- The lock has three release paths, because no one of them covers everyone:
  - the member returning to `/subscribe/cancel` calls `POST /billing/cancel-checkout`, which frees
    it at once. This is the member who clicks back or Stripe's cancel button, and Stripe emits
    nothing at all for them. That path **reads the session's status at Stripe first**, and then:
    - an **open** session is expired before the lock goes, because dropping the lock alone would
      leave it payable until its own `expires_at` - a member with checkout still open in a second
      tab could then pay twice.
    - a session Stripe reports **complete** _keeps_ the lock. The member has already paid, and
      releasing here is the last remaining way two payable sessions can exist: they could press
      Subscribe again before `customer.subscription.created` lands, while the live-subscription
      check still has no row to refuse them on. Nothing real waits on it -
      `checkout.session.completed` frees the same lock moments later.
    - **everything else releases**, including a failed status read or a failed expire. Failures
      release, a confirmed completion holds: no member stays locked out because Stripe was
      unreachable. The status has to be read rather than inferred from a failed expire, which
      reports a non-open session generically and cannot tell _complete_ from _expired_.
  - Stripe saying the checkout resolved - `checkout.session.completed`, `.expired`, or
    `.async_payment_failed` - rather than being inferred from subscription rows, because a checkout
    that expired or failed never produces one. **Subscribe to those three events on the Stripe
    webhook endpoint.** This is the member who closes the tab without coming back.
  - the TTL, as the backstop for a process that dies mid-checkout.
- The TTL is 30 minutes (`CHECKOUT_RESERVATION_TTL_MS`), and an expired one is cleared on the
  member's next attempt. The Stripe session is given that same expiry (plus a small allowance, since
  Stripe rejects an `expires_at` under 30 minutes), so `.expired` arrives while the member is still
  trying to pay instead of at Stripe's 24-hour default, and the lock and the session cannot disagree
  about how long a checkout lasts. A failed Stripe call releases it immediately, so a retry is not
  blocked.
- To clear a stuck reservation by hand, delete the member's `CheckoutReservation` row. All of the
  take/release logic lives in `apps/api/src/billing/checkout-reservation.ts`, so a members screen
  can call it later without restating the rules.
- **Design note:** this was the reviewer's proposal, chosen by the owner over a cheaper
  alternative - passing a Stripe `idempotency_key` on `checkout.sessions.create`, which would make
  concurrent duplicates return the same session with no new table or lifecycle. The durable
  reservation was preferred as the more thorough option, knowing it adds a table, a TTL and a
  reconciliation path.

Giving access back:

- A Stripe revocation is cleared in exactly three ways, and nothing else. A **genuine paid renewal**
  (`current_period_end` moving strictly forward) clears a _refund_ revocation; a status of `active`
  is not enough on its own, because `cancel_at_period_end`, a card update and a plan change all
  keep it active.
- `charge.dispute.closed` with status **`won`** clears a _chargeback_ revocation, because the money
  stayed with Diaz and the member is a paying customer again. Any other close status leaves the
  revocation standing. Without this a chargeback is a one-way door: the revocation is sticky against
  renewals by design, so a member who disputes and loses would keep paying and never get access
  back.
- An admin clears a _refund_ revocation from **`/admin/members`** - the immediate way back for a
  refund issued by mistake. It never clears a chargeback. The entitlement is then re-derived from
  the subscription rows exactly as the webhook would (`syncEntitlementFromSubscriptions` in
  `apps/api/src/billing/entitlement-sync.ts`), so a subscription that was also cancelled gets its
  record cleared and no access back.
- Every refund or chargeback stores `revokedAt` **and** `revokedReason` together, so a member without access
  can always be shown _why_ ("revoked by refund on <date>") rather than an unexplained gap. The
  rules live in one place, `apps/api/src/billing/subscription-revocation.ts`; the Stripe webhook is
  just its first caller.
- A refund or chargeback is not a one-way door, and among subscription events only a **genuine
  renewal** opens it:
  - Resubscribing works after a refund or chargeback. A new Stripe subscription id is a new row,
    which was never revoked. A ban is the exception: it bars checkout until an admin lifts it.
  - For the same subscription, a **refund** revocation clears only when a later Stripe event moves
    `current_period_end` **strictly forward** - i.e. the member was actually charged again. A live
    status is deliberately _not_ enough: `cancel_at_period_end`, a card update and a plan change all
    keep the status `active`, and treating those as proof would let a refunded member press Cancel
    and keep the period they were refunded for.
  - The cost of that strictness is accepted knowingly: a member refunded **by mistake** stays locked
    out until their next renewal unless an admin restores them from `/admin/members`.
  - A **chargeback** revocation is sticky: no renewal clears it and neither can an admin. The
    customer forcibly took the money back, so unless the dispute is won they have to subscribe
    again. A chargeback landing on a subscription already revoked by
    a refund **upgrades** the stored reason, so the sticky outcome cannot inherit the clearable one.
  - Only an event Stripe generated _after_ the revocation can clear it. The subscription ordering
    guard alone does not cover this, because a revoke does not advance `lastEventAt`.

The admin members screen (`/admin/members`). Its routes are `ADMIN` only, unlike the other admin
routes, because they move paid access and expose billing identifiers; `COACH` keeps content editing:

- Search matches a Clerk user id, a member id, or a Stripe customer or subscription id. `User`
  stores no email or name, so these are the identifiers to copy from the Clerk and Stripe
  dashboards.
- A member without access is always shown why - banned by a named admin, revoked by refund or
  chargeback, access removed by a named admin, banned and since lifted, expired, or subscription
  inactive, each with its date. A ban is the answer whenever one stands, with the reason the admin
  gave; otherwise whichever happened most recently. A lifted ban counts there only when it ended
  live access; one that ended nothing is the answer only when nothing else explains it, and a grant
  that had already lapsed when the ban landed still reads as expired on the grant's end date.
- **Grant** writes a `MANUAL` premium entitlement with an optional end date. It has to end later
  than what the member's Stripe subscription grants, because the stored entitlement is always
  whichever access ends later: `syncEntitlementFromSubscriptions` keeps a live grant only while it
  outlasts Stripe, and writes the Stripe access once it does not. That is what stops a member who
  pays during a grant being locked out when it lapses. The cost is that the row holds one end date:
  once Stripe has taken over, a refund before the grant's end date ends access, and the `GRANT`
  history entry is what is left to re-grant from. A banned member cannot be granted access until
  the ban is lifted.
- There are two ways to take access away, for two different reasons.
  - **Remove access** is for a member who is not paying. It ends a live manual grant and leaves
    whatever their subscriptions grant. Nothing is stamped, so checkout stays open and the member
    gets back in by paying. It is only offered for a manual grant: when a member's access comes
    from Stripe, the screen names the subscription and says to cancel it in Stripe, because that is
    the removal a member can pay their way back from. Stripe also does it on its own once it gives
    up on a failed card (`past_due` still grants; `unpaid` and `canceled` do not).
  - **Ban member** is for abuse. It sets `User.bannedAt`, and needs a reason. While it is set the
    member is `FREE` whatever their subscriptions say - a live manual grant included - because
    `syncEntitlementFromSubscriptions` reads the ban, so no renewal, won dispute, recovered
    subscription or subscription opened later can give access back. Checkout refuses them with
    `access_revoked`, and the account page and `/subscribe` show "Premium is not available on this
    account. Please contact us." in place of checkout. They can still sign in and watch free
    lessons, and read and delete their journal but not add to or edit it; the API makes no Clerk
    write. A ban does not cancel the subscription or stop billing,
    so cancel in Stripe as well when the member should not be charged. **Lift ban** is the one way
    back: it clears `bannedAt` and re-derives the entitlement, so a live subscription gives access
    back at once and otherwise the member can subscribe again. A manual grant the ban ended is not
    brought back; re-grant from its history entry.
- Before bans, an admin barred a member by stamping `Subscription.adminRevokedAt` on their rows.
  The `20261109120001_member_ban_backfill` migration turned every member whose revocation was still
  in force into a ban dated from their first such revocation: those the stamps were already keeping
  from all access, so the ban changes nothing they can watch. A member an admin had given access
  back to - a live manual grant, or a live subscription without the stamp, which only a restore
  leaves - was not banned and keeps exactly the access they had. Nothing reads that column any
  more, and a later migration drops it. Their old `REVOKE` history entries, which name a
  subscription, read "Revoked access" and are where the ban's actor and reason are shown from. Staff
  should review each of those reasons on the members screen and lift the bans that were not abuse;
  the lift leaves an `UNBAN` entry saying why. This query lists them, before or after migrating:

  ```sql
  SELECT u."clerkUserId", a."createdAt", a."actorClerkUserId", a."reason", a."stripeSubscriptionId"
  FROM "MemberAccessAudit" a
  JOIN "User" u ON u.id = a."memberId"
  WHERE a.action = 'REVOKE' AND a."stripeSubscriptionId" IS NOT NULL
  ORDER BY a."createdAt";
  ```

- **Restore access** on a subscription clears a refund revocation, as described above. Under a ban
  it clears the record and gives nothing back until the ban is lifted.
- Every grant, removal, ban, lifted ban and restore is one transaction with a `MemberAccessAudit`
  row - actor, member, action, reason, the stored access before and after, and when - shown as the
  member's history. An acting admin's rows outlive their own account.
- That transaction holds the member's access lock (`withMemberAccessLock` in
  `apps/api/src/billing/member-access-lock.ts`, a transaction-scoped Postgres advisory lock keyed on
  the member id), and so does every Stripe webhook that writes a subscription row and re-derives
  the entitlement. A webhook and an admin change for the same member therefore never interleave:
  a subscription opened while a ban is being written waits for it and then grants nothing, and a
  grant is never overwritten by a sync that read the entitlement first.
- Each change also carries the `accessVersion` of the member detail the admin confirmed against.
  If the member's access has changed since - another admin, a ban or a lifted ban, a Stripe event,
  or a grant or paid period running out - the API answers 409 and changes nothing, and the page reloads the member so
  the confirmation says what would happen now. If that reload fails, the page keeps the member and
  the reason for the refusal, and says it may be out of date. A malformed request body answers 400.

Delivery safety:

- Every verified event is recorded in `StripeWebhookEvent` with `PROCESSED` or `FAILED`. That table
  is the answer to "somebody paid and did not get access" - query it rather than the Stripe
  dashboard.
- An event already recorded `PROCESSED` is skipped, so Stripe's redeliveries are safe. A `FAILED`
  one is retried.
- An event Stripe generated _before_ the state already recorded on a subscription is ignored, so an
  out-of-order delivery cannot restore access after a cancellation.
- A signature failure returns 400. A verified event that fails to persist returns **5xx**, so Stripe
  retries it instead of dropping it.

Alerting on billing failure (see `apps/api/src/billing/billing-alerter.ts`):

- Every failure logs at `error` level prefixed `BILLING_ALERT`, which any host's log viewer can
  alert on. The alert is raised **before** the `FAILED` row is written and neither step can mask the
  original error, because the usual reason a delivery fails is the database - which is also what
  stops the row being written.
- Alerts also fire for money that moved without access following it: a refund or chargeback whose
  charge genuinely carries no invoice link, and a **live** subscription carrying no `userId`
  metadata (one created in the Stripe dashboard or through a Payment Link). Those are processed,
  not rejected - they may be deliberate - but never silently.
- A subscription opened after a ban alerts too: a checkout left open before the admin banned the
  member can still complete, and Stripe then bills a member who stays locked out. Staff refund or
  cancel it in Stripe. Nothing does that automatically, and a subscription the member already had
  when the admin banned them does not alert, because the ban confirmation said to cancel it.
- Both of those subscription alerts fire **exactly once per subscription**, on the first delivery
  that shows it actually live. They wait for live rather than firing on creation because a card
  needing 3D Secure starts `incomplete` and only turns `active` on a later update - money taken,
  nobody granted access. `StripeWebhookEvent.stripeSubscriptionId` is stamped on the delivery that
  raised the alert, which is what keeps renewals and the eventual cancellation quiet.
- Set the optional `BILLING_ALERT_WEBHOOK_URL` to also POST `{"text": "..."}` to a Slack or Discord
  incoming webhook. Unset means log-only.

Test locally with Stripe CLI:

```bash
stripe listen --forward-to localhost:4000/webhooks/stripe
```

### Video Notes

- Lessons store `muxAssetId` and `muxPlaybackId`.
- API returns `playbackUrl` for clients to treat as an opaque playback source.
- Free lessons use a public playback URL; premium lessons use a signed playback URL.
- **A `PAID` lesson's provider identifiers are withheld from every unauthenticated payload.**
  `/programs`, `/programs/:id` and `/courses/:id` need no authentication, and neither
  identifier is a name for a video, each is the whole address of one: on an asset uploaded
  with a `public` playback policy, `https://stream.mux.com/<id>.m3u8` plays for anyone
  holding it, and a YouTube video id plays at youtube.com for anyone holding it unless that
  video is Private. So `publicVideoIdentifiers` in
  `apps/api/src/content/lesson-presentation.ts` nulls `muxPlaybackId` and `youtubeVideoId`
  together for premium lessons, on both the summary and the detail payload - one rule for every
  provider, so a new one cannot be added past it. `muxAssetId` is listed in the same function
  and answered null at every access level: it is admin-only, and it belongs there so the rule
  covers every stored provider identifier rather than only the two that address a stream.
  The entitlement-gated handles built in `mapLessonDetail` are what an entitled member watches
  with: the signed `playbackUrl` for Mux, the `embedUrl` for YouTube. `mapAdminLessonSummary`
  puts the real ids back for the `ADMIN`/`COACH`-guarded admin routes, which is where admins
  type them in. A `FREE` lesson's playback identifiers stay public on purpose, subject to one
  limit that applies at every access level: `publicVideoIdentifiers` emits only the identifier
  of the provider the lesson actually resolves to, so an id the read path refuses - see
  "Catalogue Video States" above - is never handed out, and neither is an id belonging to a
  provider the lesson does not play on.
  Withholding the id on the detail payload is also what keeps signed playback working:
  measured against `@mux/mux-player` 3.11.4 in Chrome, a player handed both a `playbackId`
  and a signed `src` requests `stream.mux.com/<id>.m3u8?redundant_streams=true` and drops
  the token entirely. The web player passes the id only when `src` carries no token for it
  to drop, and the mobile player prefers `playbackUrl`, but they deploy separately from the
  API, so neither substitutes for withholding the id.
- **Flipping a lesson from `FREE` to `PAID` clears its stored `muxPlaybackId`.** Withholding an
  id from later callers is not the same act as retiring one, and nothing on the row records which
  playback policy the asset carries, so the flip clears the id rather than carry it into premium
  content - the lesson is re-ingested against an asset the access level accepts instead.
  `clearsMuxPlaybackIdOnPaidTransition` in `packages/shared` holds the rule;
  `planPaidAccessTransition` in `apps/api/src/admin/admin.service.ts` applies it on the one write
  path both admin lesson PATCH routes go through. A write supplying a _different_ playback id is
  the rotation itself and is left alone. A lesson that keeps its `muxAssetId` lands in the
  **waiting-for-Mux** state; one with no asset id to fall back on drops to `videoProvider = NONE`,
  the not-yet-filmed state, because `lesson_video_provider_consistency_chk` refuses a Mux row
  holding neither identifier. The PATCH response carries
  `muxPlaybackIdClearedForPaidAccess`, and the lesson editor warns beside the access level before
  the save and reports what the API answered after it, a report that stays on the page when the
  reload after the save fails. Every playback id a lesson stops holding
  while it is `FREE` is kept in `retiredMuxPlaybackIds`, and a save that would leave the lesson
  `PAID` and carrying one of them answers 400 with a message the editor shows. Set the lesson back
  to `FREE` and the id is accepted again; a `video.asset.ready` accepted for a `PAID` lesson also
  takes the id it brings off that list, because it has just proved the asset signed-only. A save that would leave a Mux lesson with neither a
  playback id nor an asset id answers 400 the same way. `youtubeVideoId` is deliberately **not**
  cleared - a YouTube video id is the video's permanent name on YouTube, so re-ingesting yields
  the same id, there is no signed variant to rotate to, and clearing it would break a working
  lesson while retiring nothing. That remedy is in YouTube Studio, and the editor says so beside
  the field.
- `POST /webhooks/mux` verifies the `mux-signature` HMAC (rejecting timestamps older than
  300s) and, on `video.asset.ready`, writes `muxPlaybackId`, `durationSeconds` and
  `videoProvider` onto the lesson whose `muxAssetId` matches. Set `muxAssetId` in the admin
  lesson editor to opt a lesson into that sync. `videoProvider` is written too because a lesson
  can be saved holding the asset id alone, and a playback id on a row no read path treats as
  Mux is the same dead end as no id at all. Every field is written only where it would actually
  change the row, so a redelivery is a no-op rather than a write landing on the values already
  there.
  The sync **refuses** a lesson that still holds a `youtubeVideoId`: one lesson cannot be served
  by two providers, and completing it would violate `lesson_video_provider_consistency_chk` and
  turn every redelivery into an opaque 500. It logs the reason and throws, so it shows up as a
  failed delivery in the Mux dashboard next to the asset. To recover, change the lesson's video
  source to Mux in the lesson editor - that is what clears the YouTube video ID while keeping the
  asset ID, and deleting the ID by hand is a save the editor refuses - then redeliver the event.
  A lesson holding the asset id with no playback id yet is the **waiting-for-Mux** state - see
  "Catalogue Video States" above. It is normal: Mux issues the playback id later. It is also
  where a lesson lands when `video.asset.ready` was delivered _before_ the asset id was pasted
  into the editor, which is the likely order for an asset uploaded in the Mux dashboard rather
  than from the lesson editor. The
  handler answers 201 for an asset no lesson matches (assets exist in the account this app never
  created, and throwing would make Mux retry forever), so that event is gone. The remedy, named
  on both admin surfaces, is under "Waiting for Mux" above: redelivery only completes an asset
  whose playback policy the access level accepts. Nothing re-reconciles automatically on purpose;
  resolving the asset from Mux at save time is separately tracked.
  For a `PAID` lesson the asset must be **signed-only**: the sync refuses an asset that
  carries no `signed` playback id, and equally refuses one that carries a `public` playback
  id even when a signed id sits beside it, because nothing stops a caller using the public
  one. The refusal logs an error and throws, so the delivery fails visibly in the Mux
  dashboard next to the asset whose upload policy is wrong rather than quietly attaching a
  public id to a premium lesson's video, and Mux redelivers once a signed-only asset replaces it. A
  `FREE` lesson takes the asset's `public` id and is refused the same way when the asset
  carries none: a free lesson is served over a plain `stream.mux.com` url, so an id with any
  other policy would be stored and then silently fail to play. Either way the stored id
  comes from the policy the access level requires, never from whichever id arrived first.
- Signed playback needs a Mux _signing key_ (`MUX_SIGNING_KEY_ID` /
  `MUX_SIGNING_KEY_PRIVATE`), which is a different credential from the `MUX_TOKEN_ID` /
  `MUX_TOKEN_SECRET` API access token.
- What none of this fixes: an asset already uploaded to Mux with a `public` playback policy
  stays public, and no code change retracts a playback id that has already been served. Both
  are Mux dashboard work for the account owner. Two cases to audit, not one:
  - every asset backing a lesson that is `PAID` today, and
  - every asset backing a lesson that was `FREE` and later flipped to `PAID`. The flip now
    clears the stored `muxPlaybackId` (bullet above), so the row stops carrying an id whose
    policy nothing records - but that closes the flip from this change forward, and only for
    Mux. A flip that already happened left the id in place, and it was served to every
    anonymous `/programs` caller for as long as the lesson was published and free, so anyone
    who read the library then still holds a working, non-expiring `stream.mux.com` URL
    against a public-policy asset. No code change retracts an id already served: closing that
    needs the asset rotated or re-created in Mux.

  A `PAID` lesson hosted on YouTube needs the same audit in YouTube Studio, for the same
  reason: its video id was served anonymously too, and the video plays for anyone holding
  that id unless it is set to **Private**. Unlisted is not retracted.

Test webhooks locally with the Mux CLI - it forwards to localhost and prints a signing
secret to use as `MUX_WEBHOOK_SECRET`:

```bash
mux webhooks listen --forward-to http://localhost:4000/webhooks/mux
mux webhooks trigger video.asset.ready --forward-to http://localhost:4000/webhooks/mux
```

`listen` needs an access token with the webhooks permission. Measured on `mux` 1.3.2: with a
token holding only `video:read, video:write` it prints the secret and then exits with
"Permission denied or this route does not exist", so nothing is forwarded. Without such a token,
or a tunnel and a dashboard webhook pointed at it, drive the handlers with the real objects
instead: fetch the upload or asset from the Mux API (`GET /video/v1/uploads/:id`,
`GET /video/v1/assets/:id`), wrap it as `{ type, data }` and `POST` it to `/webhooks/mux` with a
`mux-signature` header computed from `MUX_WEBHOOK_SECRET` exactly as `verifyMuxSignature`
expects (`t=<unix>,v1=<hmac-sha256 of "<t>." + body>`). That exercises everything but the
transport and never bypasses the signature check.

### Next.js Version Floor

`apps/diaz-ondemand-web` pins `next` exactly. `AGENTS.md` carries the rule; this section carries
the evidence, so the next person moving the pin can re-derive it instead of guessing. **Current
pin: 15.5.29.** `eslint-config-next`, which `next lint` loads through
`apps/diaz-ondemand-web/.eslintrc.cjs`, is pinned to the same exact version and moves with it.
`react` and `react-dom` are pinned to **19.0.9**, for the Clerk peer range in the table below.

The pin moved from 15.2.9 on 2026-11-30, decided in issue #67. 15.2.9 was affected by 35
advisory-database rows that day (3 critical, 11 high, 19 moderate, 2 low), none of them fixable
inside the 15.2 line. 15.5.29 is the lowest version that clears all 35.

#### Why 15.5.29, and not lower

The safe version is the intersection of these constraints, not the newest release. Each floor is
the lowest release that satisfies that one constraint. Where an advisory was patched separately on
each minor line, the floor is the 15.5 one; the rows floored at 15.2.3 are met by every 15.5
release, and the `react` row by any 19.0 patch from 19.0.3 on.

| Constraint                                                                                                                              | Floor   | Why it binds                                                                                                                                                                                                                                                                      |
| --------------------------------------------------------------------------------------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The advisory-database set against 15.2.9, highest floor: GHSA-7qx7-33qx-rqx2, GHSA-f3mh-rxg3-f5g2, GHSA-pc58-hwjq-p385 (all 2026-11-19) | 15.5.29 | The three newest rows, all moderate, are fixed only at 15.5.29 / 16.4.5. The highest critical, GHSA-2464-fhr4-w9xw (SVG RCE in image optimization), needs 15.5.28. Every lower 15.5 release is still affected by part of the set, so only the current patch of the line is clean. |
| GHSA-9qr9-h5gf-34mp / CVE-2025-55182, named CVE-2025-66478 by Vercel - React2Shell, critical, CVSS 10.0, RCE in the RSC flight protocol | 15.5.7  | Vercel fails the build outright: "Vulnerable version of Next.js detected". This is the only advisory the deploy gate is keyed to. See the identifier note under this table before looking any of the three up.                                                                    |
| CVE-2025-29927 - `x-middleware-subrequest` authorization bypass                                                                         | 15.2.3  | `middleware.ts` is the app's only authorization boundary. Vercel-hosted deployments were architecturally not exploitable, because Vercel runs routing out of process, but the floor still holds for `next start` and local runs.                                                  |
| `@clerk/nextjs` 6.39.10 peer range on `next`                                                                                            | 15.2.3  | `^13.5.7 \|\| ^14.2.25 \|\| ^15.2.3 \|\| ^16`. 15.5.29 satisfies it.                                                                                                                                                                                                              |
| `@clerk/nextjs` 6.39.10 peer range on `react`                                                                                           | 19.0.3  | `^18.0.0 \|\| ~19.0.3 \|\| ~19.1.4 \|\| ~19.2.3 \|\| ~19.3.0-0`. The previous `react@19.0.0` did not satisfy it and `pnpm install` warned; 19.0.9 is the newest 19.0 patch and satisfies it without leaving the 19.0 line. `next` 15.5.29 asks only `^18.2.0 \|\| ^19.0.0`.       |

**Three identifiers, one vulnerability, and one of them looks broken.** `GHSA-9qr9-h5gf-34mp` is
the advisory record. `CVE-2025-55182` is the identifier the vulnerability databases recognise: NVD
has it Analyzed, at CVSS 3.1 10.0 CRITICAL, describing the pre-authentication RCE in React Server
Components. `CVE-2025-66478` is kept in the row above because it is what Vercel's own tooling
names - the deploy gate, its changelog, the blog at `nextjs.org/blog/CVE-2025-66478`, and the
escape-hatch variable `DANGEROUSLY_DEPLOY_VULNERABLE_CVE_2025_66478`. Looking `CVE-2025-66478` up
in NVD returns status **Rejected**, "This CVE is a duplicate of CVE-2025-55182", and GitHub's
record for the GHSA carries `cve_id: null` while referencing 55182. That is expected and is not a
sign this row is wrong: search the databases under the GHSA or 55182, and read Vercel's material
under 66478.

#### What is still open at 15.5.29

Nothing, measured 2026-11-30 with the recipe below: OSV returns no advisory for `next@15.5.29`,
every vercel/next.js repository advisory whose range reaches the 15.5 line is patched at or below
15.5.29, npm carries no deprecation for it, and `pnpm audit` lists no `next` row. That is a
statement about that day, not about the version: the set against 15.2.9 grew by nine rows between
2026-09-02 and 2026-11-29, so re-run the recipe rather than trusting this paragraph.

The per-advisory reachability analysis written for the 15.2.9 pin (SSRF via `rewrites()`, the
image-optimization RCEs and their dependency on an empty `images` allowlist, the Windows-only
RCE) is in this file's git history. All of it is moot at 15.5.29, which closes those advisories
outright. Two consequences of the move are worth knowing. Adding an `images.remotePatterns` entry
(Mux thumbnails, an avatar CDN) no longer re-opens a known critical; at 15.2.9 it would have
re-opened both image RCEs. And the `sharp` that `next` installs moved from 0.33.5 to 0.35.6, which
is above the 0.35.5 floor GHSA-2464-fhr4-w9xw names as its workaround.

GHSA-267c-6grr-h53f (middleware bypass via App Router segment-prefetch routes) never reached this
app's routes, because `config.matcher` in `middleware.ts` does not exclude `.rsc` and every
`createRouteMatcher` pattern ends in `(.*)`. 15.5.29 also appends the transport suffixes to every
matcher itself. `apps/diaz-ondemand-web/tests/middleware.test.ts` pins both halves: Next's own
matcher compilation runs middleware on the `.rsc` and `.segments/` variants of each protected
path, and a signed-out request for each is gated.

#### The 15.x line ends on 2027-01-31

Next.js supports 16.x (Active LTS) and 15.5 (Maintenance LTS), with 15.x security releases
through 2027-01-31, and every 2026 fix landed on 15.5.x only. 15.5.29 is therefore a resting place
until then, not after: the move to 16 is planned separately before that date. It is not a drop-in
change - 16 fails `next build` with this app's custom webpack config, removes `next lint`, and
deprecates `middleware.ts`.

Clerk compatibility does not block either move: `@clerk/nextjs` 6.39.10 asks
`^13.5.7 || ^14.2.25 || ^15.2.3 || ^16` of `next`. Re-check against the installed package rather
than this sentence if Clerk itself is upgraded.

#### Checking a candidate version

A clean `pnpm audit` is necessary and not sufficient. Vercel publishes some advisories to the
vercel/next.js repository before OSV and the GitHub advisory database ingest them, so `pnpm audit`
and OSV can both come back clean while a critical affecting the candidate is already public. Step 2
below is the step that catches those: on 2026-09-02 it found two criticals affecting 15.2.9,
GHSA-2xp9-vwfh-vxw4 and GHSA-p293-qw3h-jr36, that OSV did not ingest until 2026-09-08.
Set `V` to the candidate; it is set to the current pin here because this recipe was run that way.
Save the block to a file and run it with `bash`, which is how it was measured - do not paste it
into an interactive shell, where `set -euo pipefail` persists and the first failure ends the
session instead of showing you the error:

```bash
set -euo pipefail          # without this the pipeline below fails open: see the note after
V=15.5.29

# 1. advisory-database set, with each advisory's own fix floors on the 15.5 and 16 lines
curl -fsS -X POST https://api.osv.dev/v1/query \
  -d "{\"package\":{\"name\":\"next\",\"ecosystem\":\"npm\"},\"version\":\"$V\"}" \
  | jq -r '(.vulns // [])[] | . as $v | [ $v.database_specific.severity, $v.id,
    ([$v.affected[].ranges[].events[].fixed // empty | select(startswith("15.5."))] | join(",")),
    ([$v.affected[].ranges[].events[].fixed // empty | select(startswith("16."))] | join(",")) ] | @tsv' \
  | sort

# 2. repository-only advisories - published by vercel/next.js before OSV and the
# GitHub advisory database ingest them, so step 1 and pnpm audit cannot see them.
# grep exits 1 on no match, which is a valid result here, so allow only that code.
# --paginate is load-bearing, not redundant with per_page=100: without it everything past
# the first page is dropped with no error and the script still exits 0. The repository
# publishes 79 advisories today, so nothing is lost yet - it fails open the day it passes 100.
gh api --paginate "repos/vercel/next.js/security-advisories?per_page=100" \
  --jq '.[] | select(.state=="published") | [.severity, .ghsa_id, (.vulnerabilities|map(.vulnerable_version_range)|join("; "))] | @tsv' \
  | { grep -E 'critical|high' || [ $? -eq 1 ]; }

# 3. npm deprecation for the candidate - empty output means not deprecated
npm view "next@$V" deprecated
```

Those hardening details, `--paginate` in step 2 included, are the difference between a check and
the appearance of one, so do not simplify any of them away. `curl -fsS` fails on an HTTP error
instead of piping an error page into `jq`; `(.vulns // [])[]` distinguishes a genuinely clean
candidate from a malformed response instead of erroring on both; and `set -euo pipefail` makes a
failure anywhere in the pipeline stop the script rather than letting `sort` return 0 over nothing.
Without those three an OSV outage prints an empty advisory list and exits successfully -
indistinguishable from a clean candidate, which is the one wrong answer this recipe must never
give. Measured both ways on 2026-09-02, against 15.2.9: run normally it exited 0 and returned the
advisory rows; run with the OSV endpoint unreachable it exited 56 and printed the curl error,
where the unhardened version exited 0 and printed nothing.

Run on 2026-11-30, the recipe regenerates the counts above. With `V=15.2.9`, step 1 returned 35
rows - three critical, eleven high, nineteen moderate, two low - whose highest 15.5 floor is
15.5.29. With `V=15.5.29`, step 1 returned nothing. Step 2 is not version-filtered: it printed the
31 critical and high rows of the 79 published repository advisories, and intersecting their ranges
and `patched_versions` by hand, none covers 15.5.29. The rows whose ranges look open-ended (`>=15`,
`<15.6.0-canary.61`) are React2Shell and its follow-ups, patched on the 15.5 line at 15.5.7 to
15.5.10, and the newest critical and high rows to reach 15.5 (GHSA-2464-fhr4-w9xw,
GHSA-p3m5-59mp-jv5r) stop at `<= 15.5.27`. The three moderates in the first row of the table
above, which step 2 does not print, are newer still and stop at `<= 15.5.28`. Step 3 printed nothing for either version, which is what a version carrying no deprecation notice looks like; for a
superseded release it instead names the advisory blog. `pnpm audit` against the lockfile is still
worth running, but it reads the same GitHub advisory database step 1 covers, so it is a
cross-check rather than a fourth source.

Then read the security posts on nextjs.org/blog for anything newer than the databases carry, and
confirm the `@clerk/nextjs` peer ranges still admit the candidate (`pnpm install` reports an unmet
`next` or `react` peer when they do not).

After changing the pin, re-verify what the bump could silently break: the route set and its
static/dynamic classification, the middleware response matrix (coming-soon on, Clerk configured,
Clerk unconfigured), that `/account`, `/favorites`, `/journal`, `/subscribe/success`,
`/subscribe/cancel` and `/admin` still gate - their `.rsc` and `.segments/` variants included -
while everything else, `/subscribe` included, stays permitted, and that the Clerk catch-all check in
[Clerk Setup Notes](#clerk-setup-notes-web--expo) still answers 200.

### Vercel Deployment Notes

- Web app deploy: set Vercel project root to `apps/diaz-ondemand-web`.
- API deploy: its own Vercel project, rooted at `apps/api`, running as serverless functions.
  Step-by-step in [API Deploy Runbook (Vercel serverless)](#api-deploy-runbook-vercel-serverless)
  below. `pnpm start` still runs the same application as a long-running server and is what
  local and any non-Vercel host use.
- **Apply migrations before deploying the API, against the direct connection string.** Nothing
  applies them for you. The API build refuses to build for production against a database that
  is behind - see [The migration deploy gate](#the-migration-deploy-gate).
- Pre-deploy checklist. The API **exits instead of starting** if any of these is missing:
  - `DIAZ_INTERNAL_API_KEY` - always.
  - `MUX_WEBHOOK_SECRET` - always, with no "is Mux enabled" condition attached.
  - The signing key pair `MUX_SIGNING_KEY_ID` + `MUX_SIGNING_KEY_PRIVATE` - always,
    unconditionally, with no "is Mux enabled" condition attached.
  - `STRIPE_WEBHOOK_SECRET` - when Stripe is enabled (`STRIPE_SECRET_KEY` set).
  - `CLERK_WEBHOOK_SIGNING_SECRET` - always. Without it a deleted account keeps its journal.

  "Deployment" means the same thing for all five: `NODE_ENV=production` **or** a
  `DATABASE_URL` that is not loopback. They ask one predicate, `isDeployment` in
  `apps/api/src/config/env.ts`, so they cannot disagree. `NODE_ENV` alone was never enough -
  `pnpm start` is the only thing in this repository that sets it, so a run started as
  `node dist/main.js`, a Dockerfile `CMD` or a Procfile left every `NODE_ENV === 'production'`
  check inert. Measured against the built API with `NODE_ENV` never set and a non-loopback
  `DATABASE_URL`: it booted, answered `/health` with 200, and rejected every Mux delivery,
  every Stripe delivery and every internal entitlement lookup. It now exits without opening a
  port, and each refusal names the variable and what breaks without it.

  `MUX_WEBHOOK_SECRET` used to carry an `MUX_TOKEN_ID` condition. That drifted, for the same
  reason the signing-key rule's did: nothing on the webhook or playback path reads
  `MUX_TOKEN_ID` (its one runtime reader is the lesson editor's direct-upload route, which
  answers 503 without it), so it is not a reliable signal that Mux webhooks are wired, and a
  deployment serving Mux video without ever setting it skipped the check. The condition is gone rather than replaced - a deployment cannot
  ingest a Mux asset without this secret, so there is no configuration in which requiring it
  is wrong. `STRIPE_SECRET_KEY` stays as a condition on `STRIPE_WEBHOOK_SECRET` because it
  cannot drift the same way: it is exactly what `BillingService` and `WebhooksService`
  construct the Stripe client from.

  This refusal is deliberate. The webhook and internal-API paths already fail closed at
  request time - `verifyStripeSignature`/`verifyMuxSignature`/`verifyClerkSignature` throw when the secret is
  absent, and `GET /users/:clerkUserId/entitlements` rejects every caller when
  `DIAZ_INTERNAL_API_KEY` is unset. For those, booting without the value is not an
  exposure; it is a service that cannot do its job, silently, until someone notices.
  Refusing at startup makes that visible immediately.

  The Mux signing keys are the other kind. Without them a `PAID` lesson has no signed URL to
  serve, so the request-time half decides what happens next - and it is keyed on the same
  fact as the startup check, not on `NODE_ENV`: `isUnsignedPaidPlaybackAllowed` in
  `apps/api/src/config/env.ts` allows the unsigned fallback only against a loopback
  `DATABASE_URL`, the same predicate the dev auth bypass uses and for the same reason. On a
  deployed database, premium lesson detail answers 500 rather than handing out an unsigned,
  non-expiring `stream.mux.com` URL - however the process was started, and whatever
  `NODE_ENV` says. On a developer's localhost database the fallback still works.
  Two halves of one rule: a deployment cannot boot without the keys, and if it somehow runs
  without them it refuses to serve rather than serving a premium lesson's video unsigned.

  What this does **not** do: it does not make premium lessons' video safe on its own. Every existing Mux
  asset still carries whatever playback policy it was created with, and a playback id that
  has already been served cannot be retracted. See the audit list at the end of "Video Notes" -
  that part is the account owner's job in the Mux dashboard.

- **Before this change deploys, confirm three values on the host**, not one. Three startup
  checks widened from `NODE_ENV === 'production'` to `isDeployment`, so any of them can now
  refuse a deployment that booted yesterday: `DIAZ_INTERNAL_API_KEY`, `MUX_WEBHOOK_SECRET`,
  and `STRIPE_WEBHOOK_SECRET` when `STRIPE_SECRET_KEY` is set. Confirm all three are present
  on the API host before deploying.

  Assume all three are new refusals there. Two of them are unconditional on any deployment;
  `STRIPE_WEBHOOK_SECRET` is required only where `STRIPE_SECRET_KEY` is set, which step 3 of
  the runbook below does, because Stripe billing is built in. Assume the worse case because this
  repository holds two records that contradict each other and cannot settle which one
  describes the live service. This repository used to record the API as started by
  `pnpm start`, which sets `NODE_ENV=production` itself; on that reading two of the three
  already fired and the only new refusal is `MUX_WEBHOOK_SECRET`, which additionally dropped
  its `MUX_TOKEN_ID` condition. The `DEV_BYPASS_AUTH` entry under "Security Invariants" in
  `AGENTS.md` records the opposite as observed fact: on 2026-08-02 the project owner
  confirmed the deployed API running with `NODE_ENV=development`, and a run that went through
  `pnpm start` cannot carry that value. If that is still how it starts, its `DATABASE_URL` is
  not loopback, `isDeployment` is therefore true, and the widened checks are live on that
  deployment for the first time: `MUX_WEBHOOK_SECRET` and `DIAZ_INTERNAL_API_KEY`
  unconditionally, and `STRIPE_WEBHOOK_SECRET` wherever `STRIPE_SECRET_KEY` is set. Only the
  host can say which record is current. On the Vercel API project the question does not
  arise: nothing there runs `pnpm start` and step 3 of the runbook says not to set `NODE_ENV`
  at all, so `isDeployment` is true through the non-loopback `DATABASE_URL` and all three are
  live from the first deploy.

  This is written for the worse case on purpose, because the costs are not symmetric.
  Overstating it costs three environment-variable checks. Understating it means an API that
  refuses to boot after a deploy, with nothing said beforehand. The answer is confirming the
  values on the host, never relaxing a check to get the deploy green.

- Prefer real host environment variables for those production values, with the monorepo-root
  `.env` as the local fallback. That is ordinary good practice for a deployed service, not a
  workaround for a load-ordering bug. `apps/api/.env` is **not** a blind spot: `app.module.ts`
  calls `ConfigModule.forRoot` inside its `@Module({ ... })` decorator argument, which is
  evaluated when `create-app.ts` statically imports `AppModule`, and `forRoot` writes the
  working-directory `.env` into `process.env` synchronously - both before `createApiApp()`
  calls `validateApiEnv`. That holds for either entrypoint, since both reach `AppModule`
  through `create-app.ts`. So values placed in `apps/api/.env` **are** seen by startup
  validation.
  That is also why the dev-bypass startup refusal fires for a `DEV_BYPASS_AUTH=true` that
  arrives from `apps/api/.env`, not only for one exported by the host.
- Web project environment: `NEXT_PUBLIC_API_URL` pointing at the deployed API, plus **both**
  Clerk keys - `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY`. The secret key is
  required there because `clerkMiddleware` asserts it before any handler runs, the same reason
  it is needed locally (see "Local Setup" above); a web environment without it serves
  `Missing secretKey` on every route.
- Keep the API-only secrets - `DATABASE_URL`, `STRIPE_SECRET_KEY`, the Mux credentials and
  `DIAZ_INTERNAL_API_KEY` - on the API environment only. None of them belong on the web project.
- While Diaz on Demand is not launched, set `VOD_COMING_SOON=true` and
  `NEXT_PUBLIC_VOD_COMING_SOON=true` on production web/API deployments. Leave both unset or
  `false` for local and preview deployments so development routes stay usable.
  With the flag on, the web app redirects every path except `/` to `/` (302). The API's wall is
  a separate implementation in `apps/api/src/create-app.ts` and answers 503, which the
  post-deploy checks below depend on.

### API Deploy Runbook (Vercel serverless)

The API runs as its own Vercel project, `diaz-on-demand-api`. GitHub's deployment record for
this repository shows production deployments of it from 2026-09-01. "What is proven, and what
is not" at the end of this section lists what was measured locally.

**Decision, 2026-09-01 (project owner): two Vercel projects.** The API is its own project rooted
at `apps/api`, alongside the existing web project. Folding the API into the web project so it
served under `/api/*` on the same domain was offered and declined, because it couples them: a
broken web build would take webhook delivery down with it, and webhook delivery is the whole
reason the API is being deployed. Do not revisit this without that reason in hand.

#### How it runs

`apps/api` is the same NestJS application either way. What changes is who starts it:

- `pnpm start` builds nothing new and runs `dist/main.js`, which calls `app.listen(PORT)`.
- Vercel imports `apps/api/api/index.js`, which re-exports `dist/serverless.js`, which calls
  `app.init()` and exports the underlying Express instance. `apps/api/vercel.json` rewrites every
  path to that one function, so `/health`, `/programs` and `/webhooks/*` all reach the same
  router they do locally.

Both entrypoints build the application through `createApiApp` in `src/create-app.ts` - CORS, the
coming-soon wall, the global validation pipe, Swagger - so routes and behaviour cannot drift
between them. Three details there are load-bearing and should not be "tidied":

- `api/index.js` is hand-written JavaScript that only forwards to `dist/`. Vercel compiles a
  function entrypoint with esbuild, and esbuild cannot emit the decorator metadata Nest's
  dependency injection reads, so nothing Nest has to understand may go through it. `nest build`
  (tsc) produces `dist/`; the entrypoint just points at it.
- `dist/serverless.js` exports the Express instance, not an `(req, res)` wrapper. Vercel skips
  its request helpers for a listener that has a `listen` method, which keeps the request stream
  unread so webhook signatures verify against the real bytes.
- `restoreReadableBody` (`src/serverless-raw-body.ts`) is the backstop for when that does not
  happen. If the runtime reads the body first, `req.readable` goes false, `on-finished` reports
  the request finished, body-parser returns without calling the `verify` callback that sets
  `rawBody`, and **every webhook answers 400**. It is registered only by the serverless
  entrypoint and returns immediately when the stream is untouched.

#### 1. Create the project

- New Vercel project from this repository, separate from the web one.
- **Root Directory: `apps/api`.** Leave "Include source files outside of the Root Directory in
  the Build Step" enabled - the install has to happen at the workspace root or `@diaz/shared`
  and `@diaz/db` will not resolve.
- **Framework Preset: Other.** `apps/api/vercel.json` already sets the build command
  (`pnpm --filter @diaz/db db:check && pnpm exec turbo run build --filter=api` - the migration
  deploy gate below, then the build, which also runs `prisma generate` via `@diaz/db`), the
  output directory (`public`) and the catch-all rewrite. Do not also set them in the
  dashboard; the dashboard wins and they will disagree.
- **`apps/api/public/` is empty on purpose, and `outputDirectory` points at it.** With no output
  directory set and no `public/` directory present, Vercel's documented fallback is to serve the
  Root Directory itself as static output, and static files are matched before `rewrites`. That
  would publish `apps/api/src/**`, `dist/**`, `tsconfig.json` and `package.json` on the API's
  public domain. It is source disclosure, not a breach and not a secret leak: `.env` is
  gitignored, only `.env.example` is committed and it carries placeholders, and no API route
  collides with those filenames, so routes and webhook delivery are unaffected either way.
  Whether that fallback actually applies to this project is unverified - it cannot be measured
  from this repository, and nobody has been able to test it without the Vercel account - so an
  empty static root is cheap insurance: it costs nothing, changes no request behaviour, and is
  correct whether the fallback applies or not. Keep the `.gitkeep` that holds the directory in
  git. Not a `.vercelignore`: that also removes files from the build source, and the build needs
  `src/`. Step 7 checks the deployed answer; the mitigation and the check are belt and braces,
  not alternatives.
- Leave the Install Command on its default. If the build cannot find the workspace packages,
  that is the setting to look at first.
- Node.js version 22.x, to match local.
- **Region: the same one as the database.** Every request opens or borrows a database
  connection; a function in `iad1` talking to a database in Frankfurt pays that latency twice on
  every call.

#### 2. Database: use the pooled connection string

This is the one setting that will not announce itself when it is wrong. Each function instance
runs its own Prisma client with its own connection pool, and instances come and go with traffic.

Measured locally against Postgres 17, on this repository's own code:

| Configuration                                   | Instances                  | Postgres backends       |
| ----------------------------------------------- | -------------------------- | ----------------------- |
| Direct URL, no `connection_limit`               | 1                          | **21** (`cpus x 2 + 1`) |
| PgBouncer, `?pgbouncer=true&connection_limit=1` | 3 (90 concurrent requests) | **3**                   |

So `DATABASE_URL` on the Vercel project must be the **pooled** endpoint, with both parameters:

```
postgresql://USER:PASSWORD@POOLED-HOST:PORT/DB?schema=public&pgbouncer=true&connection_limit=1
```

- Supabase: the pooler host on port `6543` (transaction mode), not `5432`.
- Neon: the `-pooler` hostname.
- Anything else: PgBouncer or RDS Proxy in transaction pooling mode.

`connection_limit=1` caps each instance; the pooler is what stops the number of instances from
becoming the number of database connections. Neither alone is enough. No application code
depends on this - it is entirely the connection string.

**Migrations do not go through the pooler.** Run them yourself, before the deploy, against the
direct `5432` endpoint:

```bash
DATABASE_URL='postgresql://USER:PASSWORD@DIRECT-HOST:5432/DB?schema=public' \
  pnpm --filter @diaz/db exec prisma migrate deploy --schema prisma/schema.prisma
```

#### The migration deploy gate

Nothing runs migrations on deploy, on purpose, so "migrate first, then deploy" was until now
enforced by nobody. It shipped the wrong way round once: `Entitlement.source` was added by
`20260801095656_stripe_billing_lifecycle` on 1 August and never applied to the production Neon
database. Every read path kept working, because reads only touch older stable schema, so the
deployment looked healthy for weeks. The first _write_ - the first sign-in ever attempted
against it - answered 500 with Prisma `P2022`, "The column `source` does not exist in the
current database".

`packages/db/prisma/check-migrations.ts` is the gate that now refuses that deploy. Run it by
hand as `pnpm db:check`; the API build runs it first, from the `buildCommand` in
`apps/api/vercel.json`.

- **It is read only.** It runs `prisma migrate status` and nothing else. It never applies a
  migration and never creates `_prisma_migrations` - applying stays `prisma migrate deploy`,
  run by a human against a named database, as above.
- **Failing the production build is the desired outcome.** A rejected deploy leaves the
  previous, schema-matching deployment live, and a service that keeps working beats a service
  that ships and 500s.
- **It is deliberately not part of `apps/api`'s `build` script.** That script is a turbo task,
  and turbo replays a cache hit rather than running it: `turbo run build --filter=api` on an
  unchanged tree answers `api:build: cache hit, replaying logs` and executes nothing. A check
  inside that script is therefore skipped exactly when nothing in the code changed - which is
  when the database is most likely to be the thing that moved. Whether a Vercel deploy restores
  `.turbo` across builds is not verifiable from this repository, so the gate does not depend on
  the answer: `buildCommand` runs on every build either way.
- **Severity depends on the environment, and must.** Production refuses; a preview only warns,
  or a pull request carrying a schema change could not produce a preview anyone could open;
  a local build with no `DATABASE_URL` skips, because that is a contributor without Postgres
  rather than a deploy. `SKIP_MIGRATION_CHECK=1` turns it off, and only "1" or "true" do -
  anything else is ignored with a warning and the gate stays on.
- **When it fires it names the pending migrations and the remedy**, including that the remedy
  needs the direct connection string rather than the pooled one this project is configured
  with.
- **The web project has no gate and should not get one.** `apps/diaz-ondemand-web` imports
  neither `@diaz/db` nor `PrismaClient` - it reaches the API over HTTP - and `DATABASE_URL` is
  API-only by policy, so a gate there would skip in every environment. The API is the half that
  crashed and the only half that talks to Postgres.

Measured on Prisma 6.19.2 against Postgres 17, applying six of the seven migrations to a local
database and holding the seventh back:

| Situation                                                 | Gate                                                                                   |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Behind by one, `VERCEL_ENV=production`                    | names `20260901090000_lesson_mux_awaiting_playback`, exits 1, turbo never runs         |
| Behind by one, preview                                    | same message as a warning, build continues                                             |
| Up to date                                                | `migration check ok`, build proceeds                                                   |
| No `DATABASE_URL`, off Vercel                             | skips                                                                                  |
| No `DATABASE_URL`, production                             | refuses - a Production-only variable is absent from previews, and that is worth saying |
| Database unreachable, or migrations directory not visible | refuses in production, warns in preview                                                |
| Histories diverged                                        | refuses in production, warns in preview - reported as its own state, not as a backlog  |

The diverged case is separated because `prisma migrate status` prints the same "have not yet
been applied" header for it as for a plain backlog, while meaning something else: the database
holds a migration this checkout does not, usually one renamed or squashed after it was applied.
Reproduced by applying all seven and then renaming the last one in `_prisma_migrations`. Reported
as a backlog it would hand the reader `prisma migrate deploy` and drop the "not found locally in
prisma/migrations" list that says what happened - so the gate prints Prisma's output whole and
points at <https://pris.ly/d/migrate-resolve> instead.

For that one state this gate is not a second opinion, it is the only opinion. Measured on Prisma
6.19.2 against Postgres 17 with the recipe just above: the gate refused, and
`prisma migrate deploy` against that same database then applied `20260901090000_lesson_mux_awaiting_playback` and
**exited 0**, leaving that migration recorded under both names. Prisma does not refuse a diverged
history on deploy, so removing this branch as redundant would let that state ship. Re-measure it
on a Prisma upgrade rather than trusting this paragraph - it is a claim about someone else's
tool, and an unpinned one rots into exactly the kind of record this gate exists to prevent.
Diverged history is not hypothetical here: the incident that caused this gate ended with a
migration recorded as applied whose constraint had never existed, repaired by hand.

Three details that are easy to assume and were checked instead: `prisma migrate status` works
through a PgBouncer transaction pooler, so the gate reads the same pooled `DATABASE_URL` the
functions use and needs no second connection string; it leaves an empty database with no tables
at all, and answers correctly as a role holding only `CONNECT`/`USAGE`/`SELECT` in a read-only
transaction; and it reports only _pending_ migrations, so a database **ahead** of the checkout
is "up to date" and a deliberate rollback still deploys.

CI asserts both directions - it runs `pnpm db:check` against the service container before
migrations, requiring a refusal, and again after, requiring a pass. A gate's only failure mode
is silence, and one that has stopped refusing looks exactly like one with nothing to refuse.
The refusal is checked for its reason rather than its exit code: the gate also refuses a
database it cannot verify, so a non-zero exit alone would stay green with the pending names and
the remedy gone. The step requires the output to name a pending migration and to still carry the
direct-connection trap - the part that cost real time during the incident.

#### 3. Environment variables

Set these on the API project (Production, and Preview if you use it). The API **refuses to
start** without the first group, and names the one it is missing in the build log - see the
pre-deploy checklist above for why each exists.

| Variable                                        | Notes                                                                    |
| ----------------------------------------------- | ------------------------------------------------------------------------ |
| `DATABASE_URL`                                  | The pooled URL from step 2.                                              |
| `DIAZ_INTERNAL_API_KEY`                         | Required on any deployment.                                              |
| `MUX_WEBHOOK_SECRET`                            | Required on any deployment. From the Mux webhook you create in step 6.   |
| `MUX_SIGNING_KEY_ID`, `MUX_SIGNING_KEY_PRIVATE` | Required on any deployment, as a pair.                                   |
| `STRIPE_WEBHOOK_SECRET`                         | Required whenever `STRIPE_SECRET_KEY` is set, which it is.               |
| `CLERK_SECRET_KEY`, `CLERK_JWT_ISSUER`          | Required whenever `DEV_BYPASS_AUTH` is false.                            |
| `CLERK_AUTHORIZED_PARTIES`                      | Required whenever `DEV_BYPASS_AUTH` is false. See below.                 |
| `STRIPE_SECRET_KEY`, `STRIPE_PRICE_ID_MONTHLY`  | Billing is built in, so both.                                            |
| `CORS_ORIGIN`                                   | See step 4.                                                              |
| `WEB_APP_URL`                                   | Where Stripe checkout returns the member to.                             |
| `VOD_COMING_SOON`                               | `true` on production until launch.                                       |
| `DEV_BYPASS_AUTH`                               | `false`. It cannot be anything else against a non-loopback database.     |
| `MUX_TOKEN_ID`, `MUX_TOKEN_SECRET`              | Only as a pair, or not at all.                                           |
| `CLERK_WEBHOOK_SIGNING_SECRET`                  | Required on any deployment. From the Clerk webhook you create in step 6. |

Do not set `NODE_ENV`. Every deployment check keys on `isDeployment`, which is already true
because `DATABASE_URL` is not loopback.

The two Clerk token settings fail at request time, not at boot, when they are present but wrong,
and either mistake refuses **every** signed-in request with `401`:

- `CLERK_JWT_ISSUER` must be exactly the Frontend API URL of the Clerk instance the deployed web
  and mobile apps sign in to - the `iss` claim of its session tokens, such as
  `https://clerk.your-domain.com` for a production instance or `https://<name>.clerk.accounts.dev`
  for a development one. Only a trailing slash is ignored. If in doubt, sign in on the deployed
  web app, run `await window.Clerk.session.getToken()` in the browser console, and copy the
  `iss` from the decoded token.
- `CLERK_AUTHORIZED_PARTIES` lists the web origins allowed to call the API, comma-separated,
  matched exactly against each token's `azp` claim, which is the origin of the page the token
  was minted on: `https://your-web-domain.com,https://www.your-web-domain.com`. Scheme
  included, no path, no trailing slash; the API refuses to start on an entry that is not a bare
  origin. It is usually the web origins already in `CORS_ORIGIN`, without `localhost`. Add a Vercel preview
  domain only if previews sign in against this API. The Expo app needs no entry: a native
  request to Clerk sends no `Origin`, so its tokens carry no `azp`, and the API accepts a token
  without one (see `AuthService` in `apps/api/src/auth/auth.service.ts`).

#### 4. CORS - the most likely first failure

`CORS_ORIGIN` is a comma-separated list, matched exactly. It must contain the web project's
origin, scheme included and with no trailing slash:

```
CORS_ORIGIN=https://your-web-domain.com,https://www.your-web-domain.com
```

Getting this wrong is invisible from the API side - `curl` keeps working, `/health` is green,
and only a browser fails, in the console rather than on the page. If the web app suddenly cannot
reach the API after a deploy, check this before anything else. Add the Vercel preview domain too
if you test against previews. The Expo app is not a browser and is unaffected.

#### 5. Point the clients at the new URL

- Web project: `NEXT_PUBLIC_API_URL` = the API project's URL.
- Mobile: `EXPO_PUBLIC_API_URL` = the same URL. **This one is baked into the built app.**
  Changing it later means rebuilding and redistributing the mobile app, so choose a URL you
  intend to keep - a custom domain on the API project rather than a generated `*.vercel.app`
  hostname.

#### 6. Wire the webhooks

- Mux: Settings > Webhooks, new webhook to `https://YOUR-API/webhooks/mux`. Copy the signing
  secret into `MUX_WEBHOOK_SECRET` and redeploy.
- Stripe: Developers > Webhooks, new endpoint at `https://YOUR-API/webhooks/stripe`. Copy the
  signing secret into `STRIPE_WEBHOOK_SECRET` and redeploy. Events are listed under
  "Stripe + Webhooks" above.
- Clerk: Configure > Webhooks, new endpoint at `https://YOUR-API/webhooks/clerk` subscribed to
  `user.deleted`. Copy the signing secret into `CLERK_WEBHOOK_SIGNING_SECRET` and redeploy. The
  steps and the test delivery are under "Member Journal" above.

All three secrets are read at request time, but the API refuses to boot without them, so set them
before the first deploy or expect the first one to fail loudly. Booting proves only that a Clerk
secret is set, not that it belongs to the endpoint, so still confirm it with the test delivery.

#### 7. After deploying, confirm it actually works

In order, because each step rules out the next one's causes:

```bash
# 1. The function boots and routing reaches Nest. Answers even behind the coming-soon wall.
curl -s -o /dev/null -w '%{http_code}\n' https://YOUR-API/health            # 200

# 2. The wall is up (production only).
curl -s https://YOUR-API/programs                                            # coming soon 503

# 3. Webhook routes exist, and the secrets are loaded. A deliberately wrong signature
#    must be REJECTED - a 404 means routing, a 500 means the secret is missing.
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://YOUR-API/webhooks/mux \
  -H 'content-type: application/json' -H 'mux-signature: t=1,v1=deadbeef' -d '{}'   # 400
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://YOUR-API/webhooks/stripe \
  -H 'content-type: application/json' -H 'stripe-signature: t=1,v1=deadbeef' -d '{}' # 400

# 4. The project root is not being served as static output. Any non-200 passes - it means
#    the path reached Nest rather than matching a file. 503 is the coming-soon wall
#    (production, while VOD_COMING_SOON=true), 404 once the wall is off. A 200 is the failure.
curl -s -o /dev/null -w '%{http_code}\n' https://YOUR-API/package.json    # 503, or 404
curl -s -o /dev/null -w '%{http_code}\n' https://YOUR-API/tsconfig.json   # 503, or 404
```

A 200 on either of those, carrying the file's actual contents, is the only failing outcome, and
it means Vercel is serving the project root as static output after all - publishing this app's
TypeScript source on a public domain. That is source disclosure rather than a breach: no secrets
are involved, since `.env` is gitignored and only `.env.example` is committed with placeholders,
and no API route collides with those filenames, so routes and webhook delivery are unaffected
either way. The empty `public/` directory from step 1 is meant to prevent it and is unverified,
so the two stand together as belt and braces rather than as alternatives - tell the owner the
moment a 200 comes back rather than eventually.

Then the part that actually matters, which `curl` cannot do because you cannot forge a
signature:

5. **Mux**: in the Mux dashboard, redeliver a `video.asset.ready` event to the new webhook (or
   upload a short test asset). The delivery must show **201** in Mux's own webhook log - neither
   handler sets `@HttpCode`, so Nest answers a POST with 201, not 200. A 400 there means the
   signature did not verify - `MUX_WEBHOOK_SECRET` does not match the webhook you copied it
   from. A 500 means it verified and then something failed server-side; the reason is in the
   Vercel function logs.
6. **Stripe**: `stripe trigger checkout.session.completed` with the CLI pointed at the deployed
   endpoint, or "Resend" an existing event from the dashboard. Same rule: 201 in Stripe's own
   log, not just a 201 from `curl`.
7. **Confirm a row changed.** A 201 only says the request was accepted. For Mux, the lesson
   matching the asset should now hold the playback id the event carried.

Read the Vercel function logs alongside all of this. Startup refusals name the missing variable
verbatim.

#### Troubleshooting

- **Every webhook answers 400 "Missing signature or raw body".** The runtime read the request
  body before Express and did not replay it, so the signed bytes are gone.
  `restoreReadableBody` covers the replayed case; if this still happens, set `NODEJS_HELPERS=0`
  as a project environment variable, which turns Vercel's request helpers off at build time.
- **Build fails resolving `@diaz/shared` or `@diaz/db`.** The install did not run at the
  workspace root - check "Include source files outside of the Root Directory".
- **Runtime error about the Prisma query engine.** `prisma generate` runs during the Vercel
  build, on the same platform the function runs on, so the right engine should be produced and
  traced. If it is not, add `binaryTargets = ["native", "rhel-openssl-3.0.x"]` to the
  `generator client` block in `packages/db/prisma/schema.prisma`.
- **Cold starts time out.** Nest initialises the whole application on the first request to a new
  instance. Raise the function's max duration.

#### What is proven, and what is not

Everything below was measured on this branch, against the built API, driven through a local
stand-in for Vercel's launcher transcribed from `@vercel/node`'s own source, with `NODE_ENV`
unset throughout and a non-loopback `DATABASE_URL` so every deployment check was live.

**Proven locally:**

- Nest boots inside the function entrypoint and maps every route.
- A signed Mux `video.asset.ready` round trip returns 201 and writes the playback id and
  duration to the lesson row; a signed Stripe event returns 201; a tampered signature is
  rejected with 400. All of it holds both when the runtime leaves the body stream alone and when
  it reads it first.
- Pooled connections behave as the table in step 2 says.
- Startup validation survives the conversion: a missing `MUX_WEBHOOK_SECRET`,
  `CLERK_WEBHOOK_SIGNING_SECRET`, `DIAZ_INTERNAL_API_KEY` or Mux signing key, or `DEV_BYPASS_AUTH=true` against a non-loopback
  database, makes the module fail to load with the same named error, and no request is served.
- `pnpm dev` and `pnpm start` are unchanged and still serve.
- Swagger at `/docs` renders and `/docs-json` returns the spec.

**Not proven, because it needs the Vercel account:**

- Whether Vercel's production launcher skips its request helpers the way its dev server does.
  The `restoreReadableBody` middleware exists so the answer does not matter, and both answers
  were tested locally - but which one is live is unverified.
- Cold start duration, and whether the plan's default function timeout accommodates it.
- Whether Vercel would have served the Root Directory as static output with no `outputDirectory`
  set. `outputDirectory` now points at an empty committed `public/`, which settles it either way,
  but the fallback itself has never been observed on this project. Step 7's `/package.json` and
  `/tsconfig.json` checks are what confirm it on the real deployment.
- **Swagger UI's static assets.** Run against `@vercel/nft` 1.10.0 - the tracer Vercel uses -
  `swagger-ui-dist` contributes only `absolute-path.js` and `package.json` to the traced file
  list; `swagger-ui.css` and `swagger-ui-bundle.js` are resolved at runtime and are not
  followed. Expect `/docs` to return its HTML and then fail to style or script itself. The
  OpenAPI document at `/docs-json` is generated in-process and is unaffected, so point any
  Swagger viewer at that. This is not worked around in code, because the fix is an
  `includeFiles` glob into a pnpm store path that cannot be verified without deploying.

### Scripts

- `pnpm dev` -> API + web
- `pnpm dev:mobile` -> Expo mobile
- `pnpm start` -> built API as a long-running server, with `NODE_ENV=production`. Not what
  Vercel runs - see [API Deploy Runbook](#api-deploy-runbook-vercel-serverless).
- `pnpm lint`
- `pnpm format` -> rewrite files with Prettier; `pnpm format:check` is the read-only check CI runs
- `pnpm typecheck`
- `pnpm test` (see [Tests](#tests))
- `pnpm db:generate`
- `pnpm db:migrate`
- `pnpm db:check` -> read-only check that the database in `DATABASE_URL` has every migration in
  `packages/db/prisma/migrations`. Runs ahead of the API's Vercel build - see
  [The migration deploy gate](#the-migration-deploy-gate).
- `pnpm db:seed`

### Tests

`pnpm test` runs everything: vitest in `apps/api`, `packages/shared` and `apps/diaz-ondemand-web`,
and Jest with the `jest-expo` preset in `apps/mobile`, because vitest does not carry React Native's
transform. The remaining workspaces still have no runner at all. The web suite covers
`middleware.ts`, the Next and Tailwind configs, helpers in `lib/`, and three page behaviors: the admin
lesson, course, program, programs-list and member pages when the reload after a save fails; the
lesson editor when a save is refused, by the page or by the API; and the lesson, favorites and
not-found pages when something is missing or does not load. For `middleware.ts`: with the coming-soon
wall on, every path but `/` must redirect there rather than answer 500, which it did while the
redirect was a `Response.redirect` whose headers Clerk could not append to. The mobile suite is deliberately small, nine
tests. Six are from the sign-in entry in "Security Invariants": an unknown address
reaching the same screen a member reaches, the one deliberate asymmetry for a failure the
provider never answered, the regression path the enumeration defect came back through, the code
step answering a rejected code in the app's own words, a failed sign-out reporting that the user
is still signed in, and the guard that refuses a second revoke while one is in flight. The other
three cover the launch gate in `src/clerk-app-gate.tsx`: a Clerk load that failed shows the
unreachable screen rather than the sign-in form, a load still in progress keeps the spinner, and
Retry reloads Clerk, refuses a second press while one is in flight, and stays on that screen if
the reload fails. None of them needs a simulator, an emulator or a device. Run the suite alone with
`pnpm --filter mobile test`.

Most of the API suite mocks Prisma. Four suites deliberately do not, because what they cover is
invisible to a mocked client:

- `apps/api/src/tests/billing-lifecycle.db.test.ts` - the resubscribe and double-subscription
  defects were unique-constraint violations that a mocked client cannot raise.
- `apps/api/src/tests/mux-ingestion.db.test.ts` - the state "uploaded, still encoding" was
  refused by a CHECK constraint, `lesson_video_provider_consistency_chk`, which Prisma does not
  model and mocks do not enforce. Against the mocks the ingestion chain looked like it worked
  while every real save answered 500. The same suite covers the admin FREE -> PAID transition,
  which takes an identifier off a row that constraint has an opinion about, and which needs the
  real database to show that Postgres would otherwise store a premium lesson holding its public
  playback id without complaint. The same suite drives the direct-upload lifecycle -
  `video.upload.asset_created`, the two upload failures, `video.asset.errored`, a ready event that
  overtakes the binding, and a replacement over a playing lesson - because the binding sets MUX on
  a row that may have been NONE and the replacement clears a playback id in the same write that
  sets the asset id. `mux-direct-upload.test.ts` is the mocked half: what the API asks Mux for.
- `apps/api/src/tests/journal.db.test.ts` - the Trends threshold is a distinct-member count in raw
  SQL, and a member's delete reaching the staff views or an account removal reaching the journal
  are cascades. It also drives the Clerk `user.deleted` handler, which must delete that member's
  journal and nothing else. `clerk-webhook.test.ts` is the mocked half: the signature over HTTP.
- `apps/api/src/tests/admin-members.db.test.ts` - an access change and its audit row have to commit
  together or not at all, and a refund restore has to land on what the webhook derives from the
  stored rows. It also drives each admin-versus-webhook race on separate connections, because the
  member access lock is a Postgres advisory lock that a mocked client cannot take.
  `member-access.test.ts` is the pure half.

All four run the real services against a real Postgres, and all four have the same contract: they
**skip** unless `TEST_DATABASE_URL` is set, so `pnpm test` still works with no database
around - except on CI, where a missing `TEST_DATABASE_URL` fails the run rather than silently
dropping the coverage. CI provides a Postgres service container.

To run them locally, using the same digest-pinned image CI runs:

```bash
docker run -d --name diaz-test-pg -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=diaz \
  -p 55433:5432 postgres@sha256:57c72fd2a128e416c7fcc499958864df5301e940bca0a56f58fddf30ffc07777
DATABASE_URL='postgresql://postgres:postgres@localhost:55433/diaz?schema=public' \
  pnpm --filter @diaz/db exec prisma migrate deploy --schema prisma/schema.prisma
TEST_DATABASE_URL='postgresql://postgres:postgres@localhost:55433/diaz?schema=public' pnpm test
```

### MVP TODO / Roadmap

- Better admin UX for content ordering and bulk operations
- Offline-safe mobile progress queueing
- CI pipeline for lint/typecheck/test + deploy previews

### Entitlements Endpoints

#### GET /me/entitlements (Clerk-authenticated)

Returns current user entitlements using Clerk auth (or `DEV_BYPASS_AUTH=true` in local dev).

Example response:

```json
{
  "gymMember": true,
  "vod": true,
  "tier": "VOD",
  "validUntil": "2026-12-31T23:59:59.000Z"
}
```

MVP truth mapping:

- `gymMember`: true if a `User` row exists (endpoint upserts user on first request)
- `vod`: true when `Entitlement.tier === PREMIUM` and `validUntil` is null or in the future
- `tier`: `VOD` if `vod=true`, else `GYM_MEMBER` if `gymMember=true`, else `FREE`

#### GET /users/:clerkUserId/entitlements (Server-to-server)

Internal endpoint for external website redirect logic.
Not for browser/client use - server-to-server only.

Security:

- Requires header `x-diaz-api-key`
- Must match API env var `DIAZ_INTERNAL_API_KEY`
- Returns `401` if missing/invalid

Example:

```bash
curl -H "x-diaz-api-key: $DIAZ_INTERNAL_API_KEY" \
  http://localhost:4000/users/user_123/entitlements
```
