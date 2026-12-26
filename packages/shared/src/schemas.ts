import { z } from 'zod';
import { curriculumMetadataSchema } from './curriculum.js';
import {
  AccessLevel,
  Discipline,
  EntitlementTier,
  MemberAccessAction,
  Role,
  VideoProvider,
} from './enums.js';
import { isStoredIdentifierAbsent } from './video-source.js';

export const curriculumSchema = curriculumMetadataSchema;
/**
 * What a lesson's video may look like, including while Mux is still encoding it.
 *
 * `muxAssetId` counts as a Mux source, because Mux issues the playback id later,
 * on `video.asset.ready`, and a lesson holding only the asset id is a complete
 * description of "uploaded, not playable yet". See `isAwaitingMuxPlayback`.
 *
 * This rule is **not** on the write path and never refused a save. It types
 * `lessonDetailSchema`, which exists only to produce the `LessonDetailDto` type;
 * nothing parses either at runtime, and the admin PATCH validates with
 * `adminUpdateLessonSchema`, which has never consulted this schema. Widening it
 * keeps the DTO type honest about a state the API can now emit, and that is all
 * it does. What actually refused the save was the client-side guard in
 * `apps/diaz-ondemand-web/app/admin/lessons/[id]/page.tsx` and the Postgres
 * CHECK constraint `lesson_video_provider_consistency_chk`, added in migration
 * `20260307235900_three_discipline_demo`. An earlier framing called this Zod
 * rule the blocker; that was wrong, and the record is corrected here rather than
 * restated.
 *
 * The NONE rule still rejects every *playback* identifier and deliberately says
 * nothing about `muxAssetId`. An asset id addresses no video - it is an
 * ingestion handle, useless without the Mux API credentials - and the read path
 * resolves a lesson awaiting its playback id to NONE, so forbidding it here
 * would reject the very state this schema was widened to accept.
 */
export const videoSchema = z
  .object({
    provider: z.nativeEnum(VideoProvider),
    playbackUrl: z.string().url().nullable().optional(),
    muxAssetId: z.string().nullable().optional(),
    muxPlaybackId: z.string().nullable().optional(),
    youtubeVideoId: z.string().nullable().optional(),
    embedUrl: z.string().url().nullable().optional(),
  })
  .superRefine((video, ctx) => {
    const hasMuxPlaybackSource = Boolean(video.muxPlaybackId || video.playbackUrl);
    const hasMuxSource = hasMuxPlaybackSource || Boolean(video.muxAssetId);
    const hasYoutubeSource = Boolean(video.youtubeVideoId || video.embedUrl);

    if (video.provider === VideoProvider.MUX && !hasMuxSource) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['muxPlaybackId'],
        message:
          'Mux videos must include an asset identifier, a playback identifier or a playback URL.',
      });
    }

    if (video.provider === VideoProvider.YOUTUBE && !hasYoutubeSource) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['youtubeVideoId'],
        message: 'YouTube videos must include a video identifier or embed URL.',
      });
    }

    if (video.provider === VideoProvider.NONE && (hasMuxPlaybackSource || hasYoutubeSource)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['provider'],
        message: 'Video provider NONE cannot include playback identifiers.',
      });
    }
  });

export const lessonSummarySchema = z.object({
  id: z.string().uuid(),
  courseId: z.string().uuid(),
  title: z.string().min(1),
  description: z.string().nullable().optional(),
  orderIndex: z.number().int().nonnegative(),
  isPublished: z.boolean(),
  accessLevel: z.nativeEnum(AccessLevel),
  videoProvider: z.nativeEnum(VideoProvider).default(VideoProvider.MUX),
  muxPlaybackId: z.string().nullable().optional(),
  youtubeVideoId: z.string().nullable().optional(),
  durationSeconds: z.number().int().nonnegative().nullable().optional(),
  curriculum: curriculumSchema.nullable().optional(),
});

export const courseSchema = z.object({
  id: z.string().uuid(),
  programId: z.string().uuid(),
  title: z.string().min(1),
  description: z.string().nullable().optional(),
  orderIndex: z.number().int().nonnegative(),
  isPublished: z.boolean(),
  lessons: z.array(lessonSummarySchema).optional(),
});

export const programSchema = z.object({
  id: z.string().uuid(),
  title: z.string().min(1),
  description: z.string().nullable().optional(),
  orderIndex: z.number().int().nonnegative(),
  discipline: z.nativeEnum(Discipline),
  isFeaturedDemo: z.boolean().default(false),
  isPublished: z.boolean(),
  courses: z.array(courseSchema).optional(),
});

export const lessonDetailSchema = lessonSummarySchema.extend({
  muxAssetId: z.string().nullable().optional(),
  tags: z
    .array(
      z.object({
        id: z.string().uuid(),
        name: z.string().min(1),
      }),
    )
    .default([]),
  video: videoSchema,
});

export const programWithContentSchema = programSchema.extend({
  courses: z.array(
    courseSchema.extend({
      lessons: z.array(lessonSummarySchema),
    }),
  ),
});

// Admin-only projections. `muxAssetId` is the join key the Mux `video.asset.ready`
// webhook matches on, so admins need to set it - and it stays off the public
// *summary* payloads, which are built from lessonSummarySchema and are what
// `/programs`, `/programs/:id` and `/courses/:id` answer.
//
// The lesson *detail* payload keeps the field on its type but no longer carries
// a value: `mapLessonDetail` takes it from `publicVideoIdentifiers`, the same
// gate the two playback identifiers go through, and that gate answers null for
// the asset id at every access level. It used to be read straight off the row
// outside the gate, so a FREE published lesson's asset id reached an
// unauthenticated caller of `GET /lessons/:id` (`getOptionalUser`, 402 only for
// PAID). The exposure was narrow - an asset id is an ingestion handle that
// addresses no video and does nothing without Mux API credentials - but "one
// rule for every provider identifier" was false as a property, and that was the
// defect worth closing.
export const adminLessonSummarySchema = lessonSummarySchema.extend({
  muxAssetId: z.string().nullable().optional(),
  // The direct upload the lesson is waiting on and the last Mux failure it
  // reported. API-owned: the upload route and the Mux webhooks are their only
  // writers, and neither appears on `adminBaseLessonSchema`, so a PATCH cannot
  // set or clear them. They are read by `resolveLessonVideoState`.
  muxUploadId: z.string().nullable().optional(),
  muxVideoError: z.string().nullable().optional(),
});

/**
 * What `POST /admin/lessons/:id/mux-upload` answers: the direct upload Mux
 * issued, and the lesson row as it stands now that it holds the upload id. The
 * `url` is the only thing the browser needs to send the file - it is a
 * time-limited signed URL scoped to one upload, and no Mux credential is ever
 * on this payload.
 */
export const adminLessonUploadSchema = z.object({
  uploadId: z.string().min(1),
  url: z.string().url(),
  lesson: adminLessonSummarySchema,
});

export const adminProgramWithContentSchema = programSchema.extend({
  courses: z.array(
    courseSchema.extend({
      lessons: z.array(adminLessonSummarySchema),
    }),
  ),
});

export const progressUpsertSchema = z.object({
  lastPositionSeconds: z.number().int().nonnegative(),
  completed: z.boolean(),
});

export const progressSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
  lessonId: z.string().uuid(),
  lastPositionSeconds: z.number().int().nonnegative(),
  completed: z.boolean(),
  updatedAt: z.string().datetime().or(z.date()),
});

export const favoriteToggleSchema = z.object({
  lessonId: z.string().uuid(),
});

export const favoriteSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
  lessonId: z.string().uuid(),
  createdAt: z.string().datetime().or(z.date()),
  lesson: lessonSummarySchema.optional(),
});

/**
 * The messages on these admin schemas are shown to staff as written: the API
 * answers them in a 400, and the admin pages print that answer beside the form.
 */
const adminTitle = z.string().min(1, 'Enter a title.');

const adminBaseProgramSchema = z.object({
  title: adminTitle,
  description: z.string().optional().nullable(),
  orderIndex: z.number().int().default(0),
  discipline: z.nativeEnum(Discipline).default(Discipline.BJJ),
  isFeaturedDemo: z.boolean().default(false),
  isPublished: z.boolean().default(false),
});

const adminBaseCourseSchema = z.object({
  programId: z.string().uuid(),
  title: adminTitle,
  description: z.string().optional().nullable(),
  orderIndex: z.number().int().default(0),
  isPublished: z.boolean().default(false),
});

/**
 * A stored video identifier on an admin write, with blank normalised to NULL.
 *
 * "No identifier yet" needs one spelling in the database, because that is what
 * the query for stalled uploads asks for:
 * `where: { muxAssetId: { not: null }, muxPlaybackId: null, youtubeVideoId: null }`.
 * An empty string is a second spelling of the same fact, and it makes that query
 * miss exactly the rows an operator is looking for. The admin lesson editor
 * already sends `|| null`, but it is one writer of three columns behind one
 * PATCH route - `adminUpdateLessonSchema` is the boundary every writer passes,
 * so the rule lives here rather than in the browser.
 *
 * Blank is `isStoredIdentifierAbsent`, the repository's single definition of it,
 * mirroring Postgres `TRIM()`. Do not spell a second one out here: a tab-only
 * value is *present* to the CHECK constraint, so it is kept verbatim, and a
 * local `.trim()` that disagreed about that is the bug the branch this sits on
 * exists to fix.
 *
 * The `undefined` case is the one that has to be exactly right.
 * `adminUpdateLessonSchema` is this schema `.partial()`, so a PATCH that does
 * not mention a column must leave it alone: `undefined` stays `undefined`, which
 * Prisma reads as "do not update". Mapping it to null instead would blank every
 * unmentioned identifier on every partial save - data loss far worse than the
 * empty string this exists to prevent.
 */
const adminStoredVideoIdentifier = z
  .string()
  .optional()
  .nullable()
  .transform((value) => {
    if (value === undefined) return undefined;
    return isStoredIdentifierAbsent(value) ? null : value;
  });

const adminBaseLessonSchema = z.object({
  courseId: z.string().uuid(),
  title: adminTitle,
  description: z.string().optional().nullable(),
  orderIndex: z.number().int().default(0),
  isPublished: z.boolean().default(false),
  accessLevel: z.nativeEnum(AccessLevel).default(AccessLevel.FREE),
  videoProvider: z.nativeEnum(VideoProvider).default(VideoProvider.MUX),
  muxAssetId: adminStoredVideoIdentifier,
  muxPlaybackId: adminStoredVideoIdentifier,
  youtubeVideoId: adminStoredVideoIdentifier,
  durationSeconds: z
    .number()
    .int('Enter the length as a whole number of seconds.')
    .nonnegative('The length cannot be negative.')
    .optional()
    .nullable(),
  curriculum: curriculumSchema.optional().nullable(),
});

export const adminCreateProgramSchema = adminBaseProgramSchema;
export const adminUpdateProgramSchema = adminBaseProgramSchema.partial();

export const adminCreateCourseSchema = adminBaseCourseSchema;
export const adminUpdateCourseSchema = adminBaseCourseSchema.partial();

export const adminCreateLessonSchema = adminBaseLessonSchema;
export const adminUpdateLessonSchema = adminBaseLessonSchema.partial();

export const meSchema = z.object({
  userId: z.string().uuid(),
  clerkUserId: z.string(),
  role: z.nativeEnum(Role),
  entitlementTier: z.nativeEnum(EntitlementTier),
  subscriptionStatus: z.string().nullable().optional(),
  currentPeriodEnd: z.string().datetime().nullable().optional(),
  /** True when the member has a Stripe customer, so the billing portal can open. */
  canManageBilling: z.boolean().optional(),
  /** True while the member is banned, so checkout refuses them. */
  checkoutBlocked: z.boolean().optional(),
});

export const billingPortalSessionSchema = z.object({
  url: z.string().url().nullable().optional(),
});

export const entitlementsResponseSchema = z.object({
  gymMember: z.boolean(),
  vod: z.boolean(),
  tier: z.enum(['FREE', 'GYM_MEMBER', 'VOD']),
  validUntil: z.string().datetime().nullable().optional(),
});

export const checkoutSessionSchema = z.object({
  url: z.string().url().nullable().optional(),
});

/**
 * Why checkout answered 409. Every refusal shares the status, so the client
 * needs this to tell them apart: sending a member who merely double-clicked to
 * an account page that shows no subscription produces a support message rather
 * than a payment.
 */
export const CHECKOUT_CONFLICT_CODES = {
  subscriptionExists: 'subscription_exists',
  checkoutInFlight: 'checkout_in_flight',
  accessRevoked: 'access_revoked',
} as const;

/** What a banned member sees in place of checkout. */
export const CHECKOUT_BLOCKED_MESSAGE =
  'Premium is not available on this account. Please contact us.';

export type CheckoutConflictCode =
  (typeof CHECKOUT_CONFLICT_CODES)[keyof typeof CHECKOUT_CONFLICT_CODES];

export const checkoutConflictSchema = z.object({
  code: z.enum([
    CHECKOUT_CONFLICT_CODES.subscriptionExists,
    CHECKOUT_CONFLICT_CODES.checkoutInFlight,
    CHECKOUT_CONFLICT_CODES.accessRevoked,
  ]),
  message: z.string(),
});

/**
 * The optional reason an admin gives for changing a member's access. Blank is
 * stored as null, so the audit trail never shows an empty reason as if one had
 * been given.
 */
const adminAccessReason = z
  .string()
  .trim()
  .max(500)
  .nullish()
  .transform((reason) => (reason ? reason : null));

/**
 * The `accessVersion` of the member detail the admin confirmed against. The API
 * refuses the change with a 409 when the member's access has changed since.
 */
const adminAccessVersion = z.string().min(1);

/** `validUntil` null is a grant with no end date. */
export const adminGrantMemberAccessSchema = z.object({
  validUntil: z.string().datetime().nullable(),
  reason: adminAccessReason,
  accessVersion: adminAccessVersion,
});

/** "Remove access": ends a live manual grant. */
export const adminRevokeMemberAccessSchema = z.object({
  reason: adminAccessReason,
  accessVersion: adminAccessVersion,
});

/** A ban needs a reason, because the next admin to read it decides whether to lift it. */
export const adminBanMemberSchema = z.object({
  reason: z.string().trim().min(1, 'A ban needs a reason.').max(500),
  accessVersion: adminAccessVersion,
});

export const adminLiftBanSchema = z.object({
  reason: adminAccessReason,
  accessVersion: adminAccessVersion,
});

/** `subscriptionId` is the stored subscription row's id, not Stripe's. */
export const adminRestoreMemberAccessSchema = z.object({
  subscriptionId: z.string().min(1),
  reason: adminAccessReason,
  accessVersion: adminAccessVersion,
});

/**
 * What a member can watch right now and, when it is nothing, why. Every
 * no-access kind carries the date of the thing that took access away.
 */
export const memberAccessStatusSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('manual-grant'), validUntil: z.string().datetime().nullable() }),
  z.object({ kind: z.literal('stripe'), validUntil: z.string().datetime().nullable() }),
  z.object({ kind: z.literal('revoked'), reason: z.string(), at: z.string().datetime() }),
  /**
   * `actorClerkUserId` and `reason` come from the audit row that started the ban,
   * and are null when no such row survives.
   */
  z.object({
    kind: z.literal('banned'),
    at: z.string().datetime(),
    actorClerkUserId: z.string().nullable(),
    reason: z.string().nullable(),
  }),
  /** An admin removed a manual grant. */
  z.object({
    kind: z.literal('admin-revoked'),
    at: z.string().datetime(),
    actorClerkUserId: z.string(),
  }),
  /** A ban that has since been lifted, dated from the audit row that started it. */
  z.object({
    kind: z.literal('ban-lifted'),
    at: z.string().datetime(),
    actorClerkUserId: z.string(),
  }),
  z.object({ kind: z.literal('expired'), at: z.string().datetime() }),
  z.object({
    kind: z.literal('subscription-inactive'),
    status: z.string(),
    at: z.string().datetime(),
  }),
  z.object({ kind: z.literal('never') }),
]);

export const adminMemberSummarySchema = z.object({
  id: z.string(),
  clerkUserId: z.string(),
  role: z.nativeEnum(Role),
  createdAt: z.string().datetime(),
  hasAccess: z.boolean(),
  access: memberAccessStatusSchema,
});

export const adminMemberSubscriptionSchema = z.object({
  id: z.string(),
  stripeSubscriptionId: z.string(),
  stripeCustomerId: z.string(),
  status: z.string(),
  currentPeriodEnd: z.string().datetime().nullable(),
  revokedAt: z.string().datetime().nullable(),
  revokedReason: z.string().nullable(),
  /** A refund an admin can clear. */
  restorable: z.boolean(),
  /** Whether clearing it would give access back now, rather than only the record. */
  restoreGivesAccess: z.boolean(),
});

export const adminMemberAuditEntrySchema = z.object({
  id: z.string(),
  action: z.nativeEnum(MemberAccessAction),
  actorClerkUserId: z.string(),
  reason: z.string().nullable(),
  tierBefore: z.nativeEnum(EntitlementTier),
  validUntilBefore: z.string().datetime().nullable(),
  tierAfter: z.nativeEnum(EntitlementTier),
  validUntilAfter: z.string().datetime().nullable(),
  stripeSubscriptionId: z.string().nullable(),
  createdAt: z.string().datetime(),
});

export const adminMemberDetailSchema = adminMemberSummarySchema.extend({
  /** What every access change on this member sends back, so a stale confirmation is refused. */
  accessVersion: z.string(),
  /** A live manual grant on a member who is not banned, which "Remove access" ends. */
  canRemove: z.boolean(),
  /** What removing would leave: access from Stripe, or none. Null when there is nothing to remove. */
  accessAfterRemove: z
    .object({ hasAccess: z.boolean(), validUntil: z.string().datetime().nullable() })
    .nullable(),
  /**
   * What the subscriptions grant now, which a manual grant has to outlast and lifting a ban
   * gives back, and the subscription that grants it. Null when nothing.
   */
  stripeAccess: z
    .object({
      validUntil: z.string().datetime().nullable(),
      stripeSubscriptionId: z.string(),
      status: z.string(),
    })
    .nullable(),
  subscriptions: z.array(adminMemberSubscriptionSchema),
  history: z.array(adminMemberAuditEntrySchema),
});

export type LessonSummary = z.infer<typeof lessonSummarySchema>;
export type LessonDetailDto = z.infer<typeof lessonDetailSchema>;
export type CourseDto = z.infer<typeof courseSchema>;
export type ProgramDto = z.infer<typeof programSchema>;
export type ProgramWithContentDto = z.infer<typeof programWithContentSchema>;
export type AdminLessonSummary = z.infer<typeof adminLessonSummarySchema>;
export type AdminProgramWithContentDto = z.infer<typeof adminProgramWithContentSchema>;
export type AdminLessonUploadDto = z.infer<typeof adminLessonUploadSchema>;
export type ProgressUpsertPayload = z.infer<typeof progressUpsertSchema>;
export type ProgressDto = z.infer<typeof progressSchema>;
export type FavoriteTogglePayload = z.infer<typeof favoriteToggleSchema>;
export type FavoriteDto = z.infer<typeof favoriteSchema>;
export type AdminCreateProgramDto = z.infer<typeof adminCreateProgramSchema>;
export type AdminUpdateProgramDto = z.infer<typeof adminUpdateProgramSchema>;
export type AdminCreateCourseDto = z.infer<typeof adminCreateCourseSchema>;
export type AdminUpdateCourseDto = z.infer<typeof adminUpdateCourseSchema>;
export type AdminCreateLessonDto = z.infer<typeof adminCreateLessonSchema>;
export type AdminUpdateLessonDto = z.infer<typeof adminUpdateLessonSchema>;
export type MeDto = z.infer<typeof meSchema>;
export type EntitlementsResponse = z.infer<typeof entitlementsResponseSchema>;
export type CheckoutSessionDto = z.infer<typeof checkoutSessionSchema>;
export type CheckoutConflictDto = z.infer<typeof checkoutConflictSchema>;
export type BillingPortalSessionDto = z.infer<typeof billingPortalSessionSchema>;
export type AdminGrantMemberAccessDto = z.infer<typeof adminGrantMemberAccessSchema>;
export type AdminRevokeMemberAccessDto = z.infer<typeof adminRevokeMemberAccessSchema>;
export type AdminBanMemberDto = z.infer<typeof adminBanMemberSchema>;
export type AdminLiftBanDto = z.infer<typeof adminLiftBanSchema>;
export type AdminRestoreMemberAccessDto = z.infer<typeof adminRestoreMemberAccessSchema>;
export type MemberAccessStatus = z.infer<typeof memberAccessStatusSchema>;
export type AdminMemberSummary = z.infer<typeof adminMemberSummarySchema>;
export type AdminMemberSubscription = z.infer<typeof adminMemberSubscriptionSchema>;
export type AdminMemberAuditEntry = z.infer<typeof adminMemberAuditEntrySchema>;
export type AdminMemberDetail = z.infer<typeof adminMemberDetailSchema>;
