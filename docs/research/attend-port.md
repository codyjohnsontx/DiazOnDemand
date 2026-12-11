# Attend port: inbox, consent ledger, single send path and Twilio into the DiazOnDemand API

Research for issue #81 (part of map #80). Read on 2026-12-11.

Path prefixes used below:
- `attend:` = `/Users/codypjohnson/firstmate/projects/ctxconnect` (Attend, read only)
- `diaz:` = `/Users/codypjohnson/.treehouse/DiazOnDemand-d4bb0b/1/DiazOnDemand` (this repo, at `0285517`)

## Summary

- **Most of the core can be ported nearly as is, because Attend already keeps it apart from Next.js.** The consent rules (`attend:src/lib/consent.ts`), the gate (`send-gate.ts`) and the settlement rule (`send-settlement.ts`) are pure modules that don't touch the database. The ledger writer (`consent-ledger.ts`) and the send flow (`sms-send.ts`) take a Prisma transaction client. All of them go into a **messaging** module, with the pure rules shareable through `packages/shared`. The Next.js routes are thin wrappers, so they become Nest controllers.
- **The invariants live in Postgres, not in Prisma's schema, so the port needs its own real-database suite.** They are: CHECK constraints that pair each consent method with a kind and require a named recorder plus evidence for staff entries; append-only and no-TRUNCATE triggers on `ConsentEvent`; `ON DELETE RESTRICT` from `Message.consentEventId`; and a partial unique index that allows one `SENDING` row per thread. The suite would be a fifth `*.db.test.ts`, because the API suite mocks Prisma and cannot see any of these.
- **Twilio signs decoded form fields plus the exact URL, not raw bytes.** So the parsed form is enough in principle. Even so, the Nest handler should rebuild the fields from `req.rawBody` with `URLSearchParams`, as Attend does. Nest's urlencoded parser uses `qs` (`extended: true`), which reshapes keys. The URL is the hard part: Express only has the path, and the API sets no `trust proxy`, so the API needs a configured public base URL plus `req.originalUrl`. The same base URL builds the per-message status callback that carries `?messageId=`.
- **Attend assumes one business, and that shows in five places:** a globally unique `Customer.phone`; one Twilio sender from env; a singleton `DealershipSettings` row; one `DEALERSHIP_TIME_ZONE`; and an inbound handler that ignores the `To` number. For gyms, inbound must resolve the gym from `To` before anything else. Phone and consent become unique per gym. Time zone moves to the school, and the sender moves to the gym (or school).
- **Attend has no consent method for a web form, and this slice's main lead source is one.** Attend only grants consent when the customer texts first or texts START, or when staff record it. A `WEBSITE_FORM` grant (with the consent wording shown as evidence) is the one new method slice 1 needs before staff can text a website lead first.
- **Leave behind:** AI briefs and product events, coverage, tasks, templates, tags, departments and roles, notifications/SLA alerts, NextAuth sessions, vehicles, demo mode, and the legacy backfill machinery (the SQL classifier copy and the `BACKFILL_*` methods). Lead stage plus the follow-up-by date replaces tasks.
- **Proposed split:**
  - **gyms:** Gym, School, sender config, staff membership and the access guard.
  - **leads:** Lead, stages, follow-up-by date, the public form endpoint and manual add.
  - **messaging:** contact, consent ledger, conversation, message, send gate, the single send path and the Twilio webhooks.
  - The ownership of the consent-bearing "contact" row is a data-model decision for the owner (options in section 4).
- **STOP and HELP: Attend sends no reply of its own.** It relies on Twilio's own STOP reply. It also turns Twilio error 21610 into a recorded `PROVIDER_BLOCK` revocation. Attend has no HELP handling anywhere, so whether Twilio answers HELP for a hosted-SMS number has to be confirmed before the spec claims carrier-required answers are covered.

---

## 1. Data model and the invariants that hold it

### 1.1 Tables

| Attend model | Purpose | Key fields | Source |
|---|---|---|---|
| `Customer` | The person behind a phone number | `phone @unique`, `smsConsent` (cache, default `NONE`), `smsConsentEventId @unique` | `attend:prisma/schema.prisma:222-243` |
| `Conversation` | One thread | `customerId`, `assignedUserId`, `coveredForUserId`, `department`, `status`, `priority`, `unread`, `lastMessageAt` | `attend:prisma/schema.prisma:263-295` |
| `Message` | One text or internal note | `direction` (INBOUND/OUTBOUND/INTERNAL), `kind` (SMS/MMS/NOTE), `deliveryStatus`, `errorMessage`, `twilioSid @unique`, `systemGenerated`, `consentEventId` | `attend:prisma/schema.prisma:297-325` |
| `ConsentEvent` | Append-only consent ledger | `customerId`, `phone` (copied at write), `channel`, `kind` (GRANTED/REVOKED), `method`, `messageId`, `recordedByUserId`, `evidence`, `occurredAt`, `providerRef` | `attend:prisma/schema.prisma:399-435` |
| `AuditLog` | Generic audit; holds `sms.send.blocked` rows | `action`, `entity`, `entityId`, `metadata` | `attend:prisma/schema.prisma:385-397`, written at `attend:src/lib/sms-send.ts:261-282` |

Enums:
- `DeliveryStatus` = QUEUED, SENDING, SENT, DELIVERED, FAILED, RECEIVED, INTERNAL (`attend:prisma/schema.prisma:51-62`).
- `SmsConsentStatus` = NONE / GRANTED / REVOKED (`:93-97`).
- `ConsentMethod` has 11 values (`:108-120`).

Unique indexes from the init migration: `Customer.phone` (`attend:prisma/migrations/20260509170000_init/migration.sql:245`) and `Message.twilioSid` (`:263`).

### 1.2 Consent ledger invariants (migration `20260925090000_consent_ledger`)

- **Consent is a ledger, not a flag, and there is no default of consented.** A customer is textable only when an event says why (`attend:prisma/migrations/20260925090000_consent_ledger/migration.sql:1-6`; `attend:src/lib/consent.ts:18-19`).
- **Each method is tied to a kind by a CHECK constraint.** For example, KEYWORD_STOP may only be REVOKED, and STAFF_CORRECTION may be either (`migration.sql:80-94`). The same table exists in code as `consentMethodRules` (`attend:src/lib/consent.ts:119-143`), and a database test fails if the two disagree (`attend:tests/consent-cache.test.ts:218`).
- **Staff-recorded methods must name a recorder and carry non-blank evidence** (`migration.sql:99-102`). The recorder FK is RESTRICT for that reason (`migration.sql:73`, comment `:96-98`). The TypeScript input type enforces the same rule at compile time (`attend:src/lib/consent-ledger.ts:20-31`).
- **The ledger is append-only.** A trigger refuses UPDATE and DELETE, except the `ON DELETE SET NULL` of `messageId` when the evidencing text is deleted (`migration.sql:108-126`). A statement trigger refuses TRUNCATE, including one that cascades from `Customer` (`migration.sql:128-140`). Tested at `attend:tests/consent-cache.test.ts:267` and `:513`.
- **A customer the ledger holds evidence about cannot be deleted** (FK RESTRICT at `migration.sql:67`; test `attend:tests/consent-cache.test.ts:253`). The phone is copied onto the event so the evidence survives a phone edit (`attend:prisma/schema.prisma:399-410`).
- **The status cache is the ledger's own answer, never the kind just written.** The order is `occurredAt`, then `createdAt`, then `id` (`attend:src/lib/consent.ts:40-98`). Only `recordConsentEvent` writes events or the cache, and it does both in the caller's transaction under a `SELECT ... FOR UPDATE` on the customer row (`attend:src/lib/consent-ledger.ts:33-99`). Tests: `attend:tests/consent-cache.test.ts:152,158,194,657`.
- **An inbound text is classified under the same lock, and dated by the database clock read under it**, so an ordinary text racing a STOP can't outrank it (`attend:src/lib/inbound-text.ts:29-61`; race test `attend:tests/consent-cache.test.ts:533-551`).

### 1.3 Message names the consent it was sent on (`20261025090000_message_names_the_consent_it_was_sent_on`)

- `Message.consentEventId` is an FK with `ON DELETE RESTRICT` (`attend:prisma/migrations/20261025090000_message_names_the_consent_it_was_sent_on/migration.sql:1-5`).
- It is set only by the send path, from the gate's permit (`attend:src/lib/sms-send.ts:575-585`). The permit carries `consentEventId` (`attend:src/lib/send-gate.ts:61-68,159-165`).
- Tests: `attend:tests/send-gate.test.ts:188` ("issues a permit naming the grant it rests on"), `:519` ("records on a sent text the grant it relied on") and `:541`.

### 1.4 A send in flight is its own state (`20261101090000_a_send_in_flight_is_its_own_state`)

- `SENDING` was added before `SENT` (`attend:prisma/migrations/20261101090000_a_send_in_flight_is_its_own_state/migration.sql:2`).
- A partial unique index `Message_one_send_in_flight_per_thread ON "Message"("conversationId") WHERE "deliveryStatus" = 'SENDING'` holds each thread to one in-flight text (`migration.sql:23-28`). Prisma cannot express it (`attend:prisma/schema.prisma:53-56`). Tests: `attend:tests/send-in-flight.test.ts:125,139`.
- Lines 4-21 only repair Attend's historical orphans, so they don't port.
- Why it exists: sending is not idempotent and the Messages API takes no idempotency key (`attend:src/lib/send-settlement.ts:5-10`). The gate refuses `SEND_UNCONFIRMED` while a SENDING row stands (`attend:src/lib/send-gate.ts:137-139`).

### 1.5 The single send path

- `sendCustomerText` is the only way a text leaves (`attend:src/lib/sms-send.ts:1-33,548-709`). In order:
  1. Settle any stale SENDING row, outside the transaction (`:556`).
  2. In one transaction: lock the customer, read the ledger and thread, `decideSend`, then either write an audit row and refuse, or create the `SENDING` row naming the grant (`:558-588`).
  3. Spend the permit through private `sendSms`, which re-checks the brand at runtime (`:355-385`).
  4. Settle the outcome (`:614-708`).
- **The gate fails closed.** If the ledger can't be read, the route answers 503 and nothing is sent (`:589-596`; test `attend:tests/send-gate.test.ts:850`).
- **A refusal writes no `Message`**, only an `AuditLog` row with the reason and the body length, never the body (`attend:src/lib/sms-send.ts:17-21,261-282`; test `attend:tests/send-gate.test.ts:449`).
- **Uncertainty is never reported as failure.** A 4xx or a connection that never opened is a definite refusal. A timeout or 5xx leaves the row SENDING and returns `deliveryUnknown` (`attend:src/lib/sms-send.ts:335-353,643-673`). Tests: `attend:tests/send-gate.test.ts:634,690,725,769,812`.
- **Twilio 21610 (carrier holds a STOP)** deletes the SENDING row, records a `PROVIDER_BLOCK` revocation under the lock, and audits it (`attend:src/lib/sms-send.ts:75-76,387-407,675-704`). Tests: `attend:tests/send-gate.test.ts:553,588`.
- **Settlement:** after 30 s, Twilio's message list is read with a 5 s deadline. The oldest unclaimed match becomes SENT. No match after 2 minutes becomes FAILED. Otherwise the row waits (`attend:src/lib/send-settlement.ts:23-90`; `attend:src/lib/sms-send.ts:489-542`). Table test `attend:tests/send-settlement.test.ts:40-119`. DB tests `attend:tests/send-in-flight.test.ts:413-529`.
- **The gate takes no model input.** Its only imports are the Prisma enums and `consent.ts` (`attend:src/lib/send-gate.ts:1-25`, pinned at `attend:tests/single-send-path.test.ts:102-106`).
- **A textual test pins the single path** (`attend:tests/single-send-path.test.ts:80-113`):
  - only three files import `twilio`: sender, webhook verifier, replay script;
  - one module builds a client or calls `messages.create`/`list`;
  - `sendCustomerText` is reached from the send route alone;
  - `sendSms` is not exported;
  - nothing casts to `SendPermit`;
  - only `env.ts` reads `TWILIO_ACCOUNT_SID`/`TWILIO_AUTH_TOKEN`.
- **A send racing a STOP:** "waits for a STOP that holds the customer's lock, then refuses" (`attend:tests/send-gate.test.ts:879`). "Lets one of two presses landing together through, and refuses the other" (`:741`).

### 1.6 Gate rules

`decideSend` (`attend:src/lib/send-gate.ts:126-168`) checks in this order:
1. REVOKED.
2. Not GRANTED -> NO_CONSENT.
3. Send in flight -> SEND_UNCONFIRMED.
4. For an `INITIATED` text only (anything not answering an unanswered customer text from the last 24 h, `:96-113`):
   - LAPSED if neither the grant nor a customer text is within 18 months (`:52-57,143-150`);
   - QUIET_HOURS from a policy that is `ALWAYS_OPEN` today (`:41-47,152-156`).

### 1.7 STOP handling

- `classifyConsentReply` (`attend:src/lib/consent.ts:190-348`) returns one of:
  - REVOKE: an FCC per-se word, or Twilio's STOPALL/OPTOUT, as the whole message after canonicalisation;
  - GRANT: START or UNSTOP;
  - YES: re-subscribes only from REVOKED;
  - REVIEW: a stop request in other words, which blocks texting until a person decides;
  - NONE.
- Canonicalisation (NFKC, invisible characters, apostrophes, separators) is at `:276-306`. Case tables: `attend:tests/consent-reply-cases.ts`, `attend:tests/consent-keywords.test.ts:22`.
- `inboundConsentEffect` (`attend:src/lib/consent.ts:358-387`) maps the classification to an event:
  - a stop word always revokes;
  - an ordinary text from NONE counts as `CUSTOMER_TEXTED_FIRST`;
  - an ordinary text after STOP restores nothing.
- **Attend sends nothing in answer to STOP.** "Twilio's own STOP reply is the one confirmation the FCC allows" (`attend:src/lib/inbound-text.ts:93-96`).
- A grep of `attend:src/lib`, `attend:src/app/api` and `attend:README.md` finds no HELP handling.

## 2. Twilio webhook signatures, and what changes on Vercel-serverless Nest

### 2.1 What Attend does

- `verifyTwilioWebhook` (`attend:src/lib/twilio.ts:32-106`) runs these checks in order:
  1. Missing `TWILIO_AUTH_TOKEN`: 503, no write (`:35-45`).
  2. Missing `X-Twilio-Signature`: 403 (`:47-59`).
  3. Content type not `application/x-www-form-urlencoded`: 415 (`:61-74`).
  4. Reads `request.text()`, parses it with `URLSearchParams`, and calls `twilio.validateRequest(authToken, signature, request.url, fields)` (`:76-79`).
  5. Mismatch: 403 (`:81-92`).
- It verifies against "the exact incoming `request.url`. There is no separate signing URL env" (`attend:README.md:362-366`). The deploy doc warns that a changing preview hostname breaks signatures (`attend:docs/vercel-twilio-deploy.md:9-11`). It also says the signature covers the query string of the per-message callback `<NEXT_PUBLIC_APP_URL>/api/twilio/status?messageId=<id>` (`:92`). That URL is built in `attend:src/lib/sms-send.ts:94-116`.
- **Inbound route** (`attend:src/app/api/twilio/inbound/route.ts:8-67`):
  - reads `From`, `Body`, `MessageSid`, `MediaUrl0`, `NumMedia` (`:15-19`); never `To`;
  - deduplicates by `MessageSid`, both before the write and by catching P2002 on `twilioSid` (`:29-36,49-64`);
  - answers a signed but unusable payload with `200 ignored` (`:21-27,38-47`).
- **Status route** (`attend:src/app/api/twilio/status/route.ts:8-109`):
  - finds the row by `?messageId=`, trusted only if the row's sid is unset or the same, and otherwise by sid (`:39-48`);
  - returns early when nothing changed (`:60-68`);
  - settles an unconfirmed SENDING row as the SENT write would have (`:74-82`);
  - maps statuses through `twilioStatusMap` (`attend:src/lib/twilio.ts:7-13`).
  - Tests: `attend:tests/send-in-flight.test.ts:305,321,341,367,570`.
- Tests build signed requests with `twilio.getExpectedTwilioSignature(AUTH_TOKEN, url, fields)` (`attend:tests/send-in-flight.test.ts:290-302`). There is also a replay script with valid, missing and invalid signature modes (`attend:docs/twilio-local-verification.md:29-46`).

### 2.2 How the signature is computed

- In twilio 6.0.0, `getExpectedTwilioSignature` is HMAC-SHA1 over the URL followed by each param name and value, in sorted key order. Array values are de-duplicated and sorted (`attend:node_modules/.pnpm/twilio@6.0.0/node_modules/twilio/lib/webhooks/webhooks.js:74-104`).
- `validateRequest` tries the URL with and without the port, and with a legacy querystring form (`:124-146`). It never varies the protocol.
- **So for form posts the signature covers the decoded fields and the exact URL, not the raw bytes.** (Only the JSON `bodySHA256` variant hashes the body, `:157-168`; Twilio's SMS webhooks are form posts.)
- Twilio's own Express helper rebuilds the URL from `request.protocol` + `Host` + `request.originalUrl` (`:180-206`).

### 2.3 What that means in this API

- **Raw body versus parsed form.**
  - `createApiApp` builds Nest with `rawBody: true` (`diaz:apps/api/src/create-app.ts:78`).
  - Nest registers both `express.json` and `express.urlencoded({ extended: true })` with a `verify` hook that stores `req.rawBody` (`diaz:node_modules/.pnpm/@nestjs+platform-express@11.1.14_.../adapters/express-adapter.js:200-211`; `.../adapters/utils/get-body-parser-options.util.js:4-18`).
  - A Twilio form post therefore arrives with both `req.body` (parsed by `qs`) and `req.rawBody`.
  - Recommendation: verify from `new URLSearchParams(req.rawBody.toString('utf8'))`, exactly as Attend does (`attend:src/lib/twilio.ts:76-79`), and never from `req.body`. `extended: true` turns bracketed keys into nested objects and repeated keys into arrays, so `req.body` is not guaranteed to be the flat map Twilio signed.
  - Keep Attend's 415 check, so a JSON body (which leaves `req.body` as an object Twilio never signed) is refused before verification.
  - One caveat, inherited from Attend: `Object.fromEntries(params.entries())` keeps only the last of any repeated key (`attend:src/lib/twilio.ts:78`), while twilio-node signs arrays (`webhooks.js:74-81`). It is harmless for SMS payloads. A port can avoid it by grouping repeated keys into arrays.
- **`restoreReadableBody` matters to Twilio as much as to Stripe and Mux.** If the runtime drained the stream, the urlencoded parser sees nothing and `rawBody` is never set (`diaz:apps/api/src/serverless-raw-body.ts:4-24`; `diaz:AGENTS.md:916-928`). It is registered before `init()` (`diaz:apps/api/src/serverless.ts:33-37`), so it already covers a new route. Its test only exercises `application/json` (`diaz:apps/api/src/tests/serverless-raw-body.test.ts:121`), so a form-encoded case should be added when the Twilio routes land.
- **The URL is the real difference.**
  - In Next.js on Vercel, `request.url` is the full public URL, which is what Attend signs against.
  - In Express, `req.originalUrl` is only the path and query. `req.protocol` reads `X-Forwarded-Proto` only when `trust proxy` is set, and nothing in `diaz:apps/api/src` sets it (grep for `trust proxy`, `originalUrl` and `x-forwarded` finds nothing).
  - Vercel terminates TLS, so a URL rebuilt from `req.protocol` would read `http://` and fail every signature, because `validateRequest` varies the port but not the protocol (`webhooks.js:124-146`).
  - Recommendation: add a configured public base URL for the API (one env var, validated as a URL in `diaz:apps/api/src/config/env.ts:126-153`). Sign against `base + req.originalUrl`, and build the status callback from the same value, as Attend builds it from `NEXT_PUBLIC_APP_URL` (`attend:src/lib/sms-send.ts:101-116`). One value for both means the callback Twilio is told and the URL the API checks cannot drift apart. It is also what Attend's deploy doc says must be true (`attend:docs/vercel-twilio-deploy.md:92,109`).
  - Unverified from here: whether Vercel's catch-all rewrite to `/api` (`diaz:apps/api/vercel.json:6`) hands Express the original path and query string unchanged. The existing `/webhooks/stripe` routing shows the path survives, but the query string (`?messageId=`) is untested. A signed replay against a preview settles it (`attend:docs/twilio-local-verification.md:29-46`).
- **Coming-soon wall.** `useComingSoonWall` allows only `/health`, the three webhook paths and the internal entitlements path (`diaz:apps/api/src/create-app.ts:42-63`). The Twilio routes, and the public leads endpoint, must be added there, or every delivery answers 503 while `VOD_COMING_SOON=true`.
- **Startup requirement.**
  - Attend checks for the auth token at request time and answers 503 (`attend:src/lib/twilio.ts:35-45`).
  - This repo's rule is that a secret the deployment needs is refused at boot through `isDeployment` (`diaz:apps/api/src/config/env.ts:72-77,278-298`; `diaz:AGENTS.md:291-306`).
  - `TWILIO_AUTH_TOKEN` (which signs webhooks) should join that list. The condition must be the variable the runtime actually reads, not a proxy (`diaz:AGENTS.md:306-314`). Since the messaging module receives inbound texts on any deployment once it ships, it should be required unconditionally on a deployment.
  - Account SID plus a sender becomes a pair rule, like `STRIPE_PRICE_ID_MONTHLY` with `STRIPE_SECRET_KEY` (`diaz:apps/api/src/config/env.ts:213-219`).
- **Status codes.**
  - The existing controllers answer 400 for a signature failure and let a persistence failure surface as 5xx (`diaz:apps/api/src/webhooks/webhooks.controller.ts:12-73`).
  - Attend answers 403 for a bad signature, `200 ignored` for an authenticated but unusable payload, and rethrows (500) any database error other than a duplicate sid (`attend:src/app/api/twilio/inbound/route.ts:53-64`; `attend:README.md:365-367`).
  - Either is defensible. Pick one for the spec. Attend's 403/200-ignored split has the replay runbook behind it.
- **Signature verification has no direct unit test in Attend.** The routes are exercised with valid signatures only, inside DB suites (`attend:tests/send-in-flight.test.ts:290-302`; `attend:tests/a-reply-answers-the-alert.test.ts:140`). Rejection cases are covered only by the manual replay runbook (`attend:docs/twilio-local-verification.md:102-120`). The port should add mocked-Prisma tests for 403 (missing or invalid signature), 415 (wrong content type), wrong-protocol URL, and a query-string callback.

## 3. What is tied to Attend's single-business shape

| Single-business assumption | Where | What changes for gym + school |
|---|---|---|
| `Customer.phone @unique` globally; inbound upserts by phone alone | `attend:prisma/schema.prisma:225`; `attend:prisma/migrations/20260509170000_init/migration.sql:245`; `attend:src/lib/inbound-text.ts:45-55` | Unique per gym: `@@unique([gymId, phone])` on whichever row carries consent. The same parent can be a lead at two gyms. |
| Inbound ignores the `To` number | `attend:src/app/api/twilio/inbound/route.ts:15-19` | Read `To` (and `MessagingServiceSid` if a service is used) and resolve the gym (and school, if numbers are per school) **before** the upsert. An unknown `To` is logged and answered `200 ignored`, never written. |
| One Twilio sender from env: one account SID, auth token, phone number or messaging service | `attend:src/lib/env.ts:11-16,46-59`; transport `attend:src/lib/sms-send.ts:294-309` | The sender (`From` number or `messagingServiceSid`) moves onto the gym (or school) row. The account SID and auth token can stay in env for slice 1 (one account). Twilio subaccounts per gym would mean picking the token from the payload's `AccountSid` before verifying: a later decision, not slice 1. |
| `DealershipSettings` singleton with `id @default("default")` | `attend:prisma/schema.prisma:211-220` | Becomes `Gym` (name, sender), and `School` (name, time zone, maybe its own number later). |
| One `DEALERSHIP_TIME_ZONE` for the gate and the day | `attend:src/lib/sms-send.ts:198` (`recipientTimeZone: dealershipTimeZone()`); `attend:README.md:146` | Per school. The gate's `recipientTimeZone` input already exists (`attend:src/lib/send-gate.ts:78-94`), so only its source changes. |
| Consent keyed on `customerId`; the lock is the customer row | `attend:prisma/schema.prisma:406-435`; `attend:src/lib/consent-ledger.ts:97-99` | Consent belongs to (gym, phone). A STOP sent to Diaz's number must not decide another gym's texts, and must outlive the deletion of a lost lead (see the retention open question in #80). The lock target becomes that (gym, phone) row. |
| Access by `Role` (ADMIN/MANAGER see all) and `Department` | `attend:src/lib/conversation-access.ts:22-57`; `attend:src/lib/permissions.ts:29-80` | Slice 1: every staff member of the gym sees every lead of the gym (#80 "Users"). The guard becomes "caller is staff of this record's gym". Department and role scoping go. This repo's `Role` (ADMIN/COACH/STUDENT, `diaz:packages/db/prisma/schema.prisma:10-14`) describes Diaz on Demand members, and #80 leaves gym staff roles to the gym-and-staff ticket. |
| Inbound picks the latest non-closed conversation or creates a GENERAL one | `attend:src/lib/inbound-text.ts:63-78` | Depends on the open question "one thread per lead or per phone" (#80). With gym scoping, at minimum: `where: { gymId, contactId, status != CLOSED }`. |
| Unknown number is named `Unknown 1234` | `attend:src/lib/customer-identity.ts:25-31` | Policy question for #80: does an unknown number create a lead (stage New, source "text"), or a bare conversation? |
| Status callback built from one `NEXT_PUBLIC_APP_URL` | `attend:src/lib/sms-send.ts:101-116` | The API's public base URL (section 2.3). One per deployment, not per gym. |
| Notifications fan out to "managers" by role/department | `attend:src/lib/inbound-text.ts:118-139`; `attend:src/app/api/twilio/status/route.ts:93-105` | No equivalent in slice 1. How staff learn of a new lead is still open (#80). |
| Generic `AuditLog` | `attend:prisma/schema.prisma:385-397` | This repo keeps specific audit tables (`MemberAccessAudit`, `diaz:packages/db/prisma/schema.prisma:318`). A messaging audit (blocked sends, consent recorded by staff) would follow that pattern and carry `gymId`. |
| US-only phone normalisation | `attend:src/lib/phone.ts:1-13` | Fine for El Paso and Amarillo. Ports as is. |
| Consent methods named for a dealership counter; no web form | `attend:src/lib/consent.ts:119-143`; `attend:prisma/schema.prisma:108-120` | Add `WEBSITE_FORM` (GRANTED only, evidence = the consent wording and version shown, plus the submission time). Keep `VERBAL_AT_COUNTER` (a walk-in, renamed if the glossary wants) and `WRITTEN_FORM`. Drop `BACKFILL_FIRST_INBOUND`, `BACKFILL_LEGACY_FLAG`, and probably `SEED`. Not staff-recorded, so no recorder. Whether this is enough for 10DLC campaign review is for the 10DLC research ticket, not this one. |

Every new table (Gym, School, Lead, Contact, Conversation, Message, ConsentEvent) carries `gymId`. Lead (and Conversation, if a thread belongs to a school) carries `schoolId`, so that every row belongs to a gym and every lead to a school from day one (#80 Notes).

## 4. Proposed module split

This repo has no feature modules yet. `AppModule` registers every controller and provider flat (`diaz:apps/api/src/app.module.ts:28-56`). These three would be the first `@Module`s with explicit exports, which is what "strict modules" in #80 implies. Global wiring stays in `create-app.ts` (`diaz:AGENTS.md:892-897`).

### 4.1 Data-model options for where consent lives (needs owner agreement)

- **A. Lead carries consent** (Attend's `Customer` becomes `Lead`).
  - Simplest, and closest to Attend.
  - Downsides: a second request from the same phone is a second lead with a second ledger, and deleting a lost lead's data is blocked by the RESTRICT that keeps a STOP alive (`attend:prisma/migrations/20260925090000_consent_ledger/migration.sql:67`).
- **B. Messaging owns a `Contact` per (gymId, phone)**, holding the consent cache and serving as the lock row (Attend's `Customer` minus profile fields). Leads reference it.
  - One ledger per number per gym, which is what carriers enforce.
  - A lead can be deleted while the STOP stays.
  - Duplicate requests from one phone share a consent record.
  - Recommended.
- **C. Ledger keyed on (gymId, phone) with no row**, locking with `pg_advisory_xact_lock`.
  - Avoids a table, but loses the FK-backed cache and the `smsConsentEventId` pointer.
  - Diverges most from the tested Attend code.

### 4.2 gyms

| Piece | Disposition | From |
|---|---|---|
| `Gym` (name, sender number or messaging service SID), `School` (name, time zone) | New, replacing an Attend idea | `attend:prisma/schema.prisma:211-220`, `attend:README.md:146` |
| Staff membership plus a guard "caller is staff of this gym" | Idea only (replaces role/department scoping) | `attend:src/lib/conversation-access.ts:22-57`, `attend:src/lib/permissions.ts:29-46` |
| Resolve gym/school from a Twilio `To` number | New (Attend never needed it) | `attend:src/app/api/twilio/inbound/route.ts:15-19` |

### 4.3 leads

| Piece | Disposition | From |
|---|---|---|
| `Lead` (adult contact, child first name and age group, stage, follow-up-by, school, source) | New; replaces `Task` and Attend's conversation `status`/`priority` as the work queue | `attend:prisma/schema.prisma:340-363` (left behind) |
| Public form endpoint; records a `WEBSITE_FORM` grant through messaging's ledger writer in the same transaction | New, using the ported writer | `attend:src/lib/consent-ledger.ts:45-91` |
| Manual add lead; staff-recorded consent (`VERBAL_AT_COUNTER` / `WRITTEN_FORM`) with recorder and evidence | Port nearly as is (the method rules) | `attend:src/lib/consent.ts:119-143`, `attend:src/lib/consent-ledger.ts:20-31` |
| Name validation limits | Idea only | `attend:src/lib/customer-identity.ts:12-23` |

### 4.4 messaging

| Piece | Disposition | From |
|---|---|---|
| `ConsentEvent` table, CHECK constraints, append-only and no-TRUNCATE triggers | **Port nearly as is**, plus `gymId`, `WEBSITE_FORM`, without the backfill section | `attend:prisma/migrations/20260925090000_consent_ledger/migration.sql:20-140` |
| `consentState`, `consentMethodRules`, `classifyConsentReply`, `canonicalConsentText`, `inboundConsentEffect`, `describeConsent` | **Port nearly as is**; pure, so `packages/shared` lets the web inbox render the same badge | `attend:src/lib/consent.ts:1-387` |
| `recordConsentEvent`, `lockCustomerConsent`, `lockedConsentStatus` | **Port nearly as is**; lock target per section 4.1 | `attend:src/lib/consent-ledger.ts:1-111` |
| `Conversation`, `Message` (direction, kind, deliveryStatus incl. SENDING, `twilioSid @unique`, `consentEventId` RESTRICT) | **Port nearly as is**, minus department/priority/coverage/`systemGenerated` | `attend:prisma/schema.prisma:263-325`; `attend:prisma/migrations/20261025090000_message_names_the_consent_it_was_sent_on/migration.sql:1-5` |
| One-SENDING-per-thread partial unique index | **Port nearly as is** (only lines 1-2 and 23-28; skip the orphan repair) | `attend:prisma/migrations/20261101090000_a_send_in_flight_is_its_own_state/migration.sql` |
| `decideSend`, `SendPermit` brand, `classifyOutbound`, `describeRefusal` | **Port nearly as is** | `attend:src/lib/send-gate.ts:1-250` |
| `settleSend` and its bounds | **Port nearly as is** | `attend:src/lib/send-settlement.ts:1-90` |
| `sendCustomerText`, `settleSendInFlight`, `recordCarrierBlock`, `recordFailedSend` as a Nest `MessagingSendService`; transport and lookup injected as providers instead of `SendTestHooks` | **Port nearly as is**; drop the notification calls | `attend:src/lib/sms-send.ts:133-143,489-709` |
| `previewSendBlock` as a GET the inbox calls before the composer opens | Port nearly as is | `attend:src/lib/sms-send.ts:232-259` |
| Twilio verifier adapted to Express (`req.rawBody`, base URL + `originalUrl`) | Port with the section 2.3 changes | `attend:src/lib/twilio.ts:1-117` |
| Inbound and status handlers, in a messaging-owned controller at `/webhooks/twilio/inbound` and `/webhooks/twilio/status` (beside the existing `/webhooks/*` paths, and allow-listed in the wall) | Port nearly as is, plus `To` -> gym resolution | `attend:src/app/api/twilio/inbound/route.ts`, `attend:src/app/api/twilio/status/route.ts` |
| `recordInboundText` | Port with gym scoping; notifications removed | `attend:src/lib/inbound-text.ts:44-142` |
| Send route body validation and SMS length rule | Port nearly as is (Nest DTO plus `smsTooLong`) | `attend:src/app/api/messages/send/route.ts:11-40`; `attend:src/lib/sms-length.ts` |
| `normalizePhone` | Port as is | `attend:src/lib/phone.ts:1-13` |
| Single-send-path textual test, re-pointed at `apps/api/src/messaging/*` | **Port nearly as is** | `attend:tests/single-send-path.test.ts:1-114` |
| Pure test tables (keywords, consent, gate, settlement) to vitest | Port nearly as is | `attend:tests/consent-reply-cases.ts`, `attend:tests/consent-keywords.test.ts`, `attend:tests/consent.test.ts`, `attend:tests/send-gate.test.ts:91-345`, `attend:tests/send-settlement.test.ts` |
| A fifth real-database suite (`messaging.db.test.ts`): CHECKs, triggers, RESTRICTs, partial index, STOP-vs-send race, two presses | Port the ideas of `attend:tests/consent-cache.test.ts:152-616` (minus backfill parity, `:305-512`), `attend:tests/send-gate.test.ts:358-912`, `attend:tests/send-in-flight.test.ts:100-601` | Required because `diaz:AGENTS.md:257-265` lists what mocked Prisma cannot see |
| Delivery-state helpers (`isUndelivered`, `newestReply`) and the composer's `sendOutcome` | Idea only, for the web inbox (`packages/shared` / web) | `attend:src/lib/message-delivery.ts`, `attend:src/lib/send-answer.ts` |
| Quiet hours (`CONTACT_WINDOW`) and the 18-month LAPSED rule | Port the mechanism; the values are owner decisions | `attend:src/lib/send-gate.ts:41-57` |
| Blocked-send audit row | Idea only (messaging-specific table, not a generic `AuditLog`) | `attend:src/lib/sms-send.ts:261-282` |
| Integration health card | Idea only | `attend:src/lib/env.ts:65-152` |
| Replay script and local verification runbook | Idea only (rewrite for this API's URLs) | `attend:scripts/twilio-replay.ts`, `attend:docs/twilio-local-verification.md` |

### 4.5 Leave behind (not slice 1)

- **AI:** `ConversationAiInsight`, `ProductEvent`, `attend:src/lib/ai/*`, the AI routes (`attend:prisma/schema.prisma:122-140,473-518`; `attend:ARCHITECTURE.md:36-45`).
- **Coverage:** `User.coveredByUserId/coveredSince`, `Conversation.coveredForUserId`, `coverage.ts` (`attend:prisma/schema.prisma:179-199,267-270`).
- **Tasks, templates, tags:** replaced by lead stage and follow-up-by date. With no automatic texts there is no template need (`attend:prisma/schema.prisma:327-383`).
- **Notifications, SLA, the one-active-copy-of-an-alert index** (`attend:prisma/schema.prisma:437-471`; `attend:src/lib/notifications.ts`). Revisit when #80 settles how staff learn of a new lead.
- **Department, Role, NextAuth sessions** and `accessEndedAt` (this repo uses Clerk) (`attend:prisma/schema.prisma:15-29,159-209`; `attend:ARCHITECTURE.md:13-34`).
- **Vehicles** (`attend:prisma/schema.prisma:245-261`).
- **Demo mode** (`attend:src/app/api/messages/send/route.ts:23-28`).
- **Drafts** in the browser (`attend:src/lib/drafts.ts`).
- **The backfill machinery:** the SQL copy of the classifier, the `BACKFILL_*` methods, and the parity tests (`attend:prisma/migrations/20260925090000_consent_ledger/migration.sql:142-387`; `attend:tests/consent-cache.test.ts:305-512`). This repo has no legacy texting data. With no SQL copy, the classifier lives only in TypeScript.

## 5. Smaller port notes

- Attend runs on Prisma 7 with the `prisma-client` generator (`attend:prisma/schema.prisma:6-9`). This repo runs on Prisma 6 with `prisma-client-js` (`diaz:packages/db/package.json:27,30`; `diaz:packages/db/prisma/schema.prisma:2`). Imports change from `@/generated/prisma/*`. `$queryRaw`/`$executeRaw` with `clock_timestamp()` and `FOR UPDATE` port unchanged.
- Attend tests use `node:test` (`attend:package.json`, `"test"` script). The API suite uses vitest (`diaz:AGENTS.md:492-495`).
- `twilio` is not yet a dependency here (no match in `diaz:apps/api/package.json`). #80 records the owner accepting it. Attend pins `twilio` `^6.0.0` (`attend:package.json`).
- The settlement lookup calls Twilio in front of every send and on every thread-page load, with a 5 s cap (`attend:src/lib/send-settlement.ts:32-37`). On Vercel serverless that latency counts toward the function duration, so the spec should keep that cap.
- The send path needs no background worker. Settlement runs on the next send or thread view, and Twilio's callback settles the rest (`attend:src/lib/sms-send.ts:25-32`). That answers part of #80's "does slice 1 need the worker" question: not for texting.
