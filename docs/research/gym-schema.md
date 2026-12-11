# What the member, role and entitlement schema assumes about one school, and what a gym and its staff would change

- Ticket: #83 (part of map #80; feeds the grilling in #87 and the invite ticket #88)
- Date read: 2026-12-11
- Commit read: `0285517` (`main`, equal to `origin/main` at the time of reading)
- Read only. Nothing was written to GitHub or to the repository. These are options for the owner to choose between in #87. Nothing here is a decision.

## Summary

- **The schema has no gym and no school.** "One business" is never stored anywhere. It shows up as the absence of a tenant key: `User`, `Program`, `Tag`, `Entitlement`, `Subscription`, `MemberAccessAudit` and `JournalEntry` are all global (`packages/db/prisma/schema.prisma:69-340`). Every admin query reads the whole table, and the only role is one `Role` enum value on the member (`schema.prisma:10-14`, `:72`).
- **Clerk carries no tenancy and no role.** The API reads only `sub` and `iss` from the token (`apps/api/src/auth/auth.service.ts:70-83`). Role, ban and entitlement all live in Postgres. Nothing reads Clerk public, private or unsafe metadata, or Clerk Organizations, and the Clerk webhook handles only `user.deleted` (`apps/api/src/webhooks/webhooks.service.ts:785-801`). A gym can therefore be added entirely in our own schema, with no Clerk change.
- **The approval flow from #61 is not on `main`.** `GLOSSARY.md` has no Waiting, Approved, Declined or Student of a school, the schema has no status column, and the prototype is on an unpushed local branch. "Approved" was resolved as the existing manual grant with no end date. That is a global `Entitlement` row, so for the launch, "student of a school" is stored as an access fact rather than a gym fact.
- **The smallest additive shape that leaves entitlement and billing untouched** is two new tables, `Gym` and `School`, plus one migration that inserts Diaz Martial Arts and the main school. The lead tables then carry `gymId` and `schoolId`. Existing rows need no backfill unless #87 decides that existing members and lessons must carry a gym in slice 1.
- **Where staff roles live is the real fork.** Keeping them on `User.role` (option A) changes no guard. But it can only express "staff of the one gym". A leads-only staff member would also get library editing and journal reading (`apps/api/src/admin/admin.controller.ts:58-59`, `apps/api/src/journal/admin-journal.controller.ts:15-16`). A gym staff membership table (option B) leaves the existing guards untouched, adds one gym-aware guard for the leads module, and makes Diaz's existing admins and coaches staff of Diaz Martial Arts through a one-time backfill. A membership for every member (option C) is the full tenant model. It touches every place a `User` row is created and collides with #61's approval semantics.
- **The sharpest code risk is adding a value to `Role`.** `AuthService.ensureUser` (`auth.service.ts:115-120`) and `MeService.getMeByClerkId` (`apps/api/src/me/me.service.ts:45-50`) map any value they do not recognise to `STUDENT`, with no compile error. A new staff role would silently behave as a student in the guards and in `/me`. Only `ROLE_FROM_DB` in `admin-members.service.ts:65-69` is exhaustive.
- **Migration risks under the repo rules:** production is already six migrations behind, and the deploy gate refuses production builds until they are applied. A new enum value cannot be used in the transaction that adds it. `NOT NULL` on an existing table needs every writer changed (four create `User` rows). Inserting the Diaz gym inside a migration needs a deterministic id strategy. And the foreign keys and composite uniqueness can only be proved by a fifth `*.db.test.ts`, because the mocked Prisma suite cannot see them. Nothing requires a rename or a drop.
- **ADR 0001 and ADR 0002 hold under options A and B unchanged.** Under option C they hold only if a gym membership never feeds the entitlement derivation. Letting it do so later ("only Approved students of a school get the library") would be an amendment to ADR 0001 and should be decided as one.

## 1. Where the code assumes a single business

### Schema (`packages/db/prisma/schema.prisma`)

| Line | What it assumes |
| --- | --- |
| 10-14, 72 | `Role` is a single global value on the member, `@default(STUDENT)`. An ADMIN is an admin of everything, and a member cannot hold different roles in different gyms. |
| 69-89 | `User` has no gym or school. `clerkUserId` is globally unique, which matches "one sign-in". |
| 16-20 | `Discipline` is a fixed enum (BJJ, MUAY_THAI, HAGANAH): the disciplines of Diaz Martial Arts. `Program.discipline` (96) and `JournalEntry.discipline` (288) depend on it. |
| 91-102 | `Program` has no owner. The library is one shared catalogue. |
| 148-152 | `Tag.name` is globally `@unique`. Curriculum tags such as `track:...` are shared across all content. |
| 221-229 | `Entitlement.userId` is `@unique`: one tier per member, not one per gym. This matches "one bill", but it means a gym-specific approval cannot be expressed here without changing it. |
| 194-219, 242-254, 259-279 | `Subscription`, `CheckoutReservation` and `StripeWebhookEvent` assume one Stripe account and one price. |
| 318-340 | `MemberAccessAudit` has no gym. Any admin's grant or ban is global. |
| 283-310 | `JournalEntry` has no gym or school. Trends aggregate every member. |

### API (`apps/api/src`)

| File:line | What it assumes |
| --- | --- |
| `auth/auth.service.ts:97-128` | `ensureUser` upserts a `User` on any verified token with `role: STUDENT`. Every Clerk account becomes a member of "the" business on first request, with no choice of gym. Lines 115-120 map an unknown role to `STUDENT`. |
| `auth/auth.service.ts:51-58`, `config/env.ts:136-137` | There is one Clerk instance (`CLERK_JWT_ISSUER`, `CLERK_AUTHORIZED_PARTIES`). This is consistent with "one sign-in" and needs no change. |
| `auth/roles.guard.ts:12-24` | The guard compares `request.user.role` with the allowed roles. It has no gym context. With no `@Roles` metadata it allows any signed-in member (17-19), so a new controller that forgets `@Roles` is open. |
| `common/request-with-user.ts:4-9` | `AuthUser` carries one `role` and one `entitlementTier`. Nothing is gym-scoped. |
| `admin/admin.controller.ts:58-59` | All of `/admin/*` is `ADMIN` or `COACH`: library CRUD, publishing and Mux upload. |
| `admin/admin.controller.ts:182-261` | The members screen is `ADMIN` only (grant, remove access, ban, lift ban, restore). The comment at 182-188 notes that a handler without `@Roles` falls back to `ADMIN` + `COACH`. |
| `admin/admin-members.service.ts:205-242` | `listMembers` searches or lists every member. There is no gym filter. |
| `admin/admin-members.service.ts:65-69` | `ROLE_FROM_DB` is an exhaustive `Record`. It is the one place a new `Role` value fails typecheck. |
| `admin/admin.service.ts:142-173` | `listPrograms` returns the whole catalogue. `createProgram` takes no owner. |
| `journal/admin-journal.controller.ts:15-16` | The staff journal is `ADMIN` or `COACH`. |
| `journal/admin-journal.service.ts:32-58, 61-85` | The Trends SQL and the member journal list span every member, with no gym or school filter. |
| `content/content.service.ts:12-21, 106-119` | The public `/programs` returns every published program. The lesson 402 is decided by the global entitlement tier. |
| `me/me.service.ts:45-50` | Role mapping that falls through to `STUDENT` (the same risk as in `auth.service.ts`). |
| `me/me.service.ts:66-98`, `me/me.controller.ts:27-38` | `/me/entitlements` and the internal `GET /users/:clerkUserId/entitlements` hard-code `gymMember = true` ("MVP rule: gym membership is true if a User row exists", line 87). `GYM_MEMBER` is a tier in `packages/shared/src/schemas.ts:300-305`, documented in README.md:1628-1636 as being for "external website redirect logic". This is the one place the code already names gym membership, and it is a stub. |
| `billing/billing.service.ts:28-43, 269-293` | One Stripe key and one monthly price come from env. `upsertMember` is a third place that creates a `User`. |
| `billing/entitlement-sync.ts:21-60` | The entitlement is derived from the member's subscriptions plus a live manual grant plus `User.bannedAt` (ADR 0001, ADR 0002). Nothing gym-shaped feeds it. |
| `billing/member-access-lock.ts:34` | The advisory lock is keyed by member id only. That is fine for any of the options below. |
| `webhooks/webhooks.service.ts:785-801` | Clerk `user.deleted` deletes journal entries and leaves the `User` row. Any new per-member row (such as staff membership) outlives the Clerk account unless this handler learns about it. |
| `config/env.ts:139-145` | There is one Mux account and one Stripe account per deployment. |

### Shared package (`packages/shared/src`)

| File:line | What it assumes |
| --- | --- |
| `enums.ts:1-5` | `Role` is mirrored as a TypeScript enum. A new value must be added in two places. |
| `schemas.ts:283-294` | `meSchema.role` is one `Role`. The web and mobile apps decide staff UI from it. Nothing at runtime parses it (types only), so adding an optional field later is additive. |
| `schemas.ts:427-434` | The admin member summary shows one `role`. |
| `curriculum.ts:1-108` | The curriculum catalogue is code, keyed by `Discipline`: the curriculum of one school (see ADR 0003). |

### Web app (`apps/diaz-ondemand-web`)

| File:line | What it assumes |
| --- | --- |
| `middleware.ts:7-13, 50-52` | `/admin(.*)` only requires being signed in. Role is enforced by the API alone, and there is no gym segment in any route. |
| `app/admin/programs/page.tsx:62-66, 103-112` | Reads `/me` and shows Journal to ADMIN or COACH and Members to ADMIN only. `/admin/programs` is the staff home page. |
| `app/admin/journal/page.tsx:262-282` | Hides the page for `role === STUDENT`. A new role value that is neither STUDENT nor ADMIN/COACH would render the staff page, and the API would then answer 403. |
| `app/admin/members/page.tsx:99`, `app/admin/members/[id]/page.tsx:303` | Shows a role badge unless the role is STUDENT. |
| `components/top-nav.tsx:56`, `app/layout.tsx:24-25`, `components/coming-soon-view.tsx:15,23`, `app/lesson/[id]/page.tsx:483` | Hard-coded "Diaz On Demand", "Diaz Martial Arts" and "Diaz" copy. This is branding, not data, and is out of scope for slice 1. |

### Mobile, seed and docs

- `apps/mobile/src/mobile-app.tsx:468` displays `me.role`. There are no role-based decisions on mobile.
- `packages/db/prisma/seed.ts:151-163` creates one dev ADMIN with PREMIUM. `seed.ts:9`, `:31`, `:63` and `:109` seed one global catalogue and tag set. There is no seeded gym or school.
- `GLOSSARY.md:13-19` lists "the gym" as a word to avoid for Diaz Martial Arts, and "gym" as one to avoid for School. `GLOSSARY.md:31-45` defines Student as "a member who is not staff", and Staff, Coach and Admin as people who "work for the school". #61 then adds "Student of a school", which means an approved trainee. Those are two different meanings of Student. Domain-modeling in #87 has to settle both before the schema names anything.
- There is no admin UI or route that changes a member's role. Roles are set by the seed or by SQL by hand. This matters for drift in option B.

## 2. The smallest additive shape for slice 1

The shape below covers what #80 requires ("every record this slice adds belongs to a gym, and every lead belongs to a school of that gym"). It touches no existing table.

```prisma
model Gym {
  id        String   @id @default(uuid())
  slug      String   @unique          // "diaz-martial-arts"
  name      String
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
  schools   School[]
}

model School {
  id        String   @id @default(uuid())
  gymId     String
  slug      String
  name      String
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
  gym       Gym      @relation(fields: [gymId], references: [id], onDelete: Restrict)

  @@unique([gymId, slug])
  @@unique([gymId, id])               // target for composite FKs below
  @@index([gymId])
}
```

Lead tables (shaped by #81, #89 and #91) would carry `gymId String` and `schoolId String`, both NOT NULL from creation, with the relation `fields: [gymId, schoolId], references: [gymId, id]`. That composite key lets the database refuse a lead whose school belongs to another gym. This is the same category of guarantee as `lesson_video_provider_consistency_chk`, and like it, only a real-Postgres test can see it.

**Creating Diaz Martial Arts and the main school.** Production never runs `seed.ts`, so these rows have to come from a migration (or from a one-off operator step, which nothing would then check). The migration would be:

```sql
INSERT INTO "Gym" ("id", "slug", "name", "createdAt", "updatedAt")
VALUES (gen_random_uuid()::text, 'diaz-martial-arts', 'Diaz Martial Arts', NOW(), NOW());

INSERT INTO "School" ("id", "gymId", "slug", "name", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, g."id", '<main-school-slug>', '<main school name>', NOW(), NOW()
FROM "Gym" g WHERE g."slug" = 'diaz-martial-arts';
```

Notes on this:
- Ids are `TEXT` that Prisma generates client-side (`@default(uuid())`), so the SQL has to supply them. `gen_random_uuid()` is built into Postgres 13 and later. The local measurements in AGENTS.md were on Postgres 17, but the production version was not checked. The alternative is literal UUIDs written into the migration.
- Code finds the gym by `slug`, never by a hard-coded id.
- The main school's name and slug are open questions for the owner. #80 names El Paso and Amarillo as joining later and the main school as the only one in slice 1, but nothing says what the main school is called.
- `prisma migrate reset` runs this migration, so local and test databases get the rows. `seed.ts` needs no change unless dev wants extra gyms.

**Backfill of existing rows.** Under this shape, nothing existing is backfilled. #87 decides whether existing members and lessons must carry a gym in slice 1. If they must:
- **Members:** do not put `gymId` on `User`. One sign-in across the platform means a member can belong to more than one gym. Membership is a join row (options B and C below).
- **Library (`Program`):** add a nullable `gymId`, backfill it to Diaz, then `SET NOT NULL` in a later migration. Before that last step, every writer has to pass it: `admin.service.ts:171` `createProgram`, `seed.ts:9`, and `mux-ingestion.db.test.ts:71`. A column `DEFAULT` pointing at Diaz's id would avoid the writer changes, but it bakes the single-business assumption into the schema and hides a missing write once a second gym exists. Courses and lessons inherit their gym through the program.
- **`Entitlement`, `Subscription`, `CheckoutReservation`, `StripeWebhookEvent`, `MemberAccessAudit`:** leave them alone. This is the slice's own constraint, and "one bill" fits billing being per person.

## 3. Staff roles: on the member, or on a membership of a gym

### Option A: Gym and School only; staff stays on `User.role`

Schema: section 2 only.

- **Guards:** no change. A leads controller uses `@UseGuards(AuthGuard, RolesGuard)` with `@Roles(Role.ADMIN, Role.COACH)`. "Everyone sees the same leads" is true by construction while there is one gym. The service resolves the gym by slug.
- **Pros:** smallest diff. No backfill. Nothing touches the existing guard tests (`journal-access.test.ts`, `admin-members.db.test.ts`).
- **Cons:**
  - A role means "staff of whichever gym", so this model is correct only while there is one gym, and it has to be redone when gym two arrives.
  - Inviting a front-desk person to the leads inbox means making them COACH, which also lets them edit the library and upload video (`admin.controller.ts:58-59`) and read every member journal (`admin-journal.controller.ts:15-16`).
  - Avoiding that means a new `Role` value. Adding one hits the silent fall-through to `STUDENT` in `auth.service.ts:115-120` and `me.service.ts:45-50`, and the web check `role === STUDENT` in `admin/journal/page.tsx:273`.

### Option B: Gym staff membership; `User.role` keeps governing the existing VOD admin

```prisma
enum GymStaffRole {     // names for #87 to settle
  ADMIN
  STAFF
}

model GymStaff {
  id        String       @id @default(uuid())
  gymId     String
  userId    String
  role      GymStaffRole
  createdAt DateTime     @default(now())
  updatedAt DateTime     @updatedAt
  gym       Gym          @relation(fields: [gymId], references: [id], onDelete: Restrict)
  user      User         @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@unique([gymId, userId])
  @@index([userId])
}
```

Backfill (as a separate migration, following the `member_ban` / `member_ban_backfill` split):

```sql
INSERT INTO "GymStaff" ("id", "gymId", "userId", "role", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, g."id", u."id",
       CASE u."role" WHEN 'ADMIN' THEN 'ADMIN' ELSE 'STAFF' END::"GymStaffRole", NOW(), NOW()
FROM "User" u CROSS JOIN "Gym" g
WHERE g."slug" = 'diaz-martial-arts' AND u."role" IN ('ADMIN', 'COACH');
```

- **Guards:** existing `RolesGuard` and every `@Roles` stay exactly as they are, and so do the library, members and journal routes. The leads module gets its own guard: it reads `GymStaff` for (signed-in user, gym), and in slice 1 the gym is the one found by slug. Later, the gym comes from a route segment (`/gyms/:slug/leads`) or a header. `AuthUser` can gain an optional `gymStaff` field without changing `role`. `/me` can gain an optional field so the web admin area can show a Leads link. Both are additive changes to `meSchema`.
- **Pros:**
  - Leads-only staff get no library or journal power.
  - The shape survives a second gym.
  - The invite flow in #88 writes one `GymStaff` row and never touches `User.role`.
  - Entitlement and billing are untouched.
- **Cons:**
  - There are two sources of staff truth. `User.role` covers on-demand video and `GymStaff` covers the platform. Promoting someone is two writes, and because roles are set by SQL today, the drift would be invisible. #87 has to say which one wins.
  - The follow-up (variant B2) is to derive `AuthUser.role` for the VOD guards from `GymStaff` and leave `User.role` unread, as `Subscription.adminRevokedAt` was (`schema.prisma:206-209`). That keeps every `@Roles` decorator but changes the source the guards read.
  - The new guard needs a gym context that slice 1 has to fake as "the one gym".

### Option C: Every member has a membership of a gym (students and staff)

```prisma
model GymMembership {
  id        String        @id @default(uuid())
  gymId     String
  userId    String
  schoolId  String?       // "Student of a school"
  staffRole GymStaffRole? // null for a student
  ...
  @@unique([gymId, userId])
}
```

- **Backfill:** every existing `User` gets a row for Diaz Martial Arts. The four places that create a `User` would each have to create the membership in the same write, or new sign-ups land without one: `auth.service.ts:98`, `me.service.ts:67`, `billing.service.ts:277` and `seed.ts:154`. So would `admin-members.db.test.ts:87`, `billing-lifecycle.db.test.ts:140` and `journal.db.test.ts:77`, if a membership becomes required.
- **Guards:** same as option B for staff, plus every member-facing list (members screen, staff journal, Trends) can be filtered by gym.
- **Pros:**
  - It is the full model behind "every record belongs to a gym".
  - It gives "Student of a school" a real home, so `gymMember = true` (`me.service.ts:87-88`) could finally be answered for real.
- **Cons:**
  - It is the largest diff.
  - On sign-up, it has to decide which gym a new Clerk account joins. Slice 1 has one, but the general answer needs a domain, invite or form context that does not exist yet.
  - It collides with #61, which resolved approval as a manual grant on `Entitlement`. A membership status (Waiting, Approved, Declined) would be a second record of the same fact, so for the launch it must carry no status.
  - If a membership ever gates the library, the entitlement gains an input beyond subscriptions, grants and the ban. That is an amendment to ADR 0001.

### Considered and set aside: Clerk Organizations

Roles could live in Clerk organization memberships and be read from session claims. The downsides:
- It moves authorisation out of Postgres, where every other access fact lives (role, ban, entitlement, audit).
- The API reads no Clerk metadata today.
- The Clerk instance is still the development one and is being replaced (#59), so org data would need migrating.
- Clerk feature limits and pricing for organizations were not checked here.

It is listed so #87 can rule it out explicitly rather than by omission.

### Side by side

| | A: role on member | B: gym staff membership | C: membership for everyone |
| --- | --- | --- | --- |
| New tables | Gym, School | Gym, School, GymStaff | Gym, School, GymMembership |
| Existing rows backfilled | none | ADMIN and COACH users | every user |
| Existing guards | unchanged | unchanged (B2 later changes their source) | unchanged at first, then filtered by gym |
| Leads-only staff without library power | needs a new `Role` value (risky) | yes | yes |
| Survives a second gym | no, has to be redone | yes | yes |
| Writers that must change | none | invite path only | four `User` creators plus test factories |
| Touches entitlement or billing | no | no | no, as long as the membership carries no approval |
| Fits ADR 0001 and ADR 0002 | yes | yes | yes, unless the membership later gates access |

## 4. Migration risks under the repo's database rules

1. **Production is already behind.** The launch map records six pending migrations blocking every production API deploy since 2026-09-12. The deploy gate (`packages/db/prisma/check-migrations.ts`, wired into `apps/api/vercel.json:4`) refuses production builds while any are pending. New gym migrations join that queue. They have to be timestamped after `20261118120000_member_journal` and applied by `prisma migrate deploy` like the rest.
2. **Adding enum values.** Postgres cannot use a value added by `ALTER TYPE ... ADD VALUE` until the transaction that added it commits, so a backfill that writes a new `Role` value belongs in its own migration. A brand-new enum (`CREATE TYPE "GymStaffRole"`) has no such restriction. Removing or renaming `ADMIN`, `COACH` or `STUDENT` is off the table.
3. **Silent role fall-through.** Any new `Role` value is reported as `STUDENT` by `auth.service.ts:115-120` and `me.service.ts:45-50`, and passes the web journal page's `!== STUDENT` check (`admin/journal/page.tsx:273`). Only `admin-members.service.ts:65-69` fails to compile. Options B and C avoid touching `Role` at all.
4. **NOT NULL on existing tables.** Every writer has to be updated before `SET NOT NULL`, in a separate migration after a nullable add and a backfill. The sites are listed in sections 2 and 3. A `DEFAULT` pointing at the Diaz row avoids that work but hides missing writes later.
5. **Data inserts inside migrations.** The repo has backfill `UPDATE`s in migrations (`20260802120000_backfill_entitlement_source`, `20261109120001_member_ban_backfill`) but no row `INSERT`s yet. The id has to be deterministic or generated in SQL (point 2 of section 2). Code must look the gym up by slug.
6. **No renames.** `Role`, `User.role` and the glossary-backed names stay. If option B2 supersedes `User.role`, it stays as an unread column with a comment, and dropping it is a later, explicitly requested step (precedent: `Subscription.adminRevokedAt`, `schema.prisma:206-209`).
7. **Mocked tests cannot see the new guarantees.** The composite school-belongs-to-gym foreign key, `@@unique([gymId, userId])`, `onDelete: Restrict` and the backfill itself are invisible to the mocked Prisma suite. This needs a fifth `*.db.test.ts` behind `TEST_DATABASE_URL`, and the AGENTS.md section "Billing and tests", which lists exactly four, would need updating.
8. **Cascades and deleted accounts.** `GymStaff` or `GymMembership` should cascade from `User`, as `Progress` and `JournalEntry` do. `Gym` should restrict. Clerk `user.deleted` keeps the `User` row (`webhooks.service.ts:785-801`), so a deleted staff member's row survives and would still appear in a staff list. #88 should decide whether that handler also removes staff rows.
9. **Vocabulary before columns.** "Gym" is on the glossary's avoid list for both Diaz Martial Arts and School (`GLOSSARY.md:15`, `:19`). "Student" (not staff) conflicts with "Student of a school" (approved trainee). Naming tables and enums before domain-modeling settles these would lock in a word the glossary forbids.
10. **Things that need no change:** the turbo `@diaz/db#build` `cache: false` setting already regenerates the client for new models. The member access advisory lock is keyed by member id only. The Clerk issuer and authorised-party checks fit "one sign-in".

## Open questions this leaves for #87 (in addition to its own list)

- The main school's name and slug, and whether it is a separate place from El Paso and Amarillo.
- Whether invited leads staff are COACH, a new kind of staff, or (under option B) staff of the gym with no on-demand video role at all.
- If option B is chosen, which source wins when `User.role` and `GymStaff.role` disagree, and whether B2 (VOD guards read from `GymStaff`) is in slice 1 or later.
- Whether the library's `Program` gets a `gymId` in slice 1 ("every record belongs to a gym from day one") or only when video becomes a module a gym turns on.
- Whether the internal `gymMember: true` stub (`me.service.ts:87-88`) should start answering from a real gym record, and who calls that endpoint today.
