/**
 * Database-backed tests for the writes that have to satisfy the `Lesson` CHECK
 * constraint: a lesson saved as "uploaded, still encoding", the
 * `video.asset.ready` webhook that completes it, and the admin FREE -> PAID
 * transition that retires a publicly-served playback id.
 *
 * These run against a real Postgres for the same reason the billing ones do.
 * What made the awaiting state unstorable was a CHECK constraint,
 * `lesson_video_provider_consistency_chk`, which no mocked Prisma enforces - so
 * against the mocks the chain looked like it worked while every real save
 * answered 500 and every Mux delivery logged "No lesson matches Mux asset
 * <id>; skipping sync". The paid-access clear is in the same position: it takes
 * an identifier off a row the constraint has an opinion about, and only the
 * database can say whether what is left is storable.
 *
 * Point TEST_DATABASE_URL at a throwaway database with the migrations applied;
 * see the header of billing-lifecycle.db.test.ts for the exact commands.
 * Without it the suite skips, except on CI where a skip would silently drop the
 * only coverage this constraint has.
 */
import { BadRequestException } from '@nestjs/common';
import { AccessLevel, PrismaClient, VideoProvider } from '@diaz/db';
import { LessonVideoState, isAwaitingMuxPlayback, resolveLessonVideoState } from '@diaz/shared';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { AdminService } from '../admin/admin.service.js';
import type { MuxDirectUploadService } from '../mux/mux-direct-upload.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { WebhooksService } from '../webhooks/webhooks.service.js';

const databaseUrl = process.env.TEST_DATABASE_URL;

if (!databaseUrl && process.env.CI) {
  throw new Error(
    'TEST_DATABASE_URL is required on CI: these Mux ingestion tests must not silently skip.',
  );
}

const prismaClient = databaseUrl
  ? new PrismaClient({ datasources: { db: { url: databaseUrl } }, log: ['error'] })
  : null;

const prisma = { client: prismaClient } as unknown as PrismaService;

const PUBLIC_PLAYBACK_ID = 'DS00Spx1CV902MCtPj5WknGlR102V5HFkDe';
const SIGNED_PLAYBACK_ID = 'signed00Spx1CV902MCtPj5WknGlR102V5HF';

/**
 * A fresh asset id per test. `syncMuxAsset` looks a lesson up by asset id alone,
 * so a shared one would let a row left behind by another test - or by whatever
 * else lives in the database this suite is pointed at - answer instead of the
 * lesson under test.
 */
let assetCounter = 0;

function nextAssetId() {
  assetCounter += 1;
  return `mux00ingestion00test00asset0000000${assetCounter}`;
}

beforeAll(async () => {
  await prismaClient?.$connect();
});

afterAll(async () => {
  await prismaClient?.$disconnect();
});

describe.skipIf(!prismaClient)('Mux ingestion (database-backed)', () => {
  const service = new WebhooksService(prisma);

  async function createCourse() {
    const program = await prismaClient!.program.create({
      data: { title: 'mux-ingestion-test program', orderIndex: 0 },
    });

    return prismaClient!.course.create({
      data: { programId: program.id, title: 'mux-ingestion-test course', orderIndex: 0 },
    });
  }

  /** A lesson in the state an upload leaves behind: the asset, and no playback id. */
  async function createAwaitingLesson(overrides: Record<string, unknown> = {}) {
    const course = await createCourse();

    return prismaClient!.lesson.create({
      data: {
        courseId: course.id,
        title: 'mux-ingestion-test lesson',
        orderIndex: 0,
        videoProvider: VideoProvider.MUX,
        muxAssetId: nextAssetId(),
        ...overrides,
      },
    });
  }

  function assetReady(assetId: string) {
    return {
      type: 'video.asset.ready',
      data: {
        id: assetId,
        duration: 723.4,
        playback_ids: [{ id: PUBLIC_PLAYBACK_ID, policy: 'public' }],
      },
    };
  }

  afterEach(async () => {
    await prismaClient!.lesson.deleteMany({ where: { title: 'mux-ingestion-test lesson' } });
    await prismaClient!.course.deleteMany({ where: { title: 'mux-ingestion-test course' } });
    await prismaClient!.program.deleteMany({ where: { title: 'mux-ingestion-test program' } });
  });

  // The entrance. Before the constraint was widened this insert failed with
  // `lesson_video_provider_consistency_chk`, which is why nothing in the
  // database was ever waiting for an asset.
  it('stores a lesson as a Mux video with an asset id and no playback id', async () => {
    const lesson = await createAwaitingLesson();

    expect(lesson.videoProvider).toBe(VideoProvider.MUX);
    expect(lesson.muxAssetId).toMatch(/^mux00ingestion00test00asset/);
    expect(lesson.muxPlaybackId).toBeNull();
  });

  // The widening is narrow on purpose: a MUX lesson pointing at nothing at all
  // is still refused, because that is a misconfigured row rather than one
  // waiting for something.
  it('still refuses a Mux lesson holding neither identifier', async () => {
    const course = await createCourse();

    await expect(
      prismaClient!.lesson.create({
        data: {
          courseId: course.id,
          title: 'mux-ingestion-test lesson',
          orderIndex: 0,
          videoProvider: VideoProvider.MUX,
        },
      }),
    ).rejects.toThrow(/lesson_video_provider_consistency_chk/);
  });

  it('completes the awaiting lesson when the asset is ready', async () => {
    const lesson = await createAwaitingLesson();

    await service.handleMuxWebhook(assetReady(lesson.muxAssetId!));

    const synced = await prismaClient!.lesson.findUniqueOrThrow({ where: { id: lesson.id } });

    expect(synced.muxPlaybackId).toBe(PUBLIC_PLAYBACK_ID);
    expect(synced.durationSeconds).toBe(723);
    expect(synced.videoProvider).toBe(VideoProvider.MUX);
  });

  // A lesson can be parked with the asset id before anyone decides it is a Mux
  // lesson, so the webhook writes the provider too - otherwise it would leave
  // a playback id no read path ever consults.
  it('sets the provider on a lesson that was not marked as Mux yet', async () => {
    const lesson = await createAwaitingLesson({ videoProvider: VideoProvider.NONE });

    await service.handleMuxWebhook(assetReady(lesson.muxAssetId!));

    const synced = await prismaClient!.lesson.findUniqueOrThrow({ where: { id: lesson.id } });

    expect(synced.videoProvider).toBe(VideoProvider.MUX);
    expect(synced.muxPlaybackId).toBe(PUBLIC_PLAYBACK_ID);
  });

  // Mux retries, so the same event arrives more than once. The second one has
  // to leave the row alone rather than merely rewrite the same values -
  // `updatedAt` is the witness that no write happened at all.
  it('changes nothing on a redelivery of the same event', async () => {
    const lesson = await createAwaitingLesson();

    await service.handleMuxWebhook(assetReady(lesson.muxAssetId!));
    const afterFirst = await prismaClient!.lesson.findUniqueOrThrow({ where: { id: lesson.id } });

    await service.handleMuxWebhook(assetReady(lesson.muxAssetId!));
    const afterSecond = await prismaClient!.lesson.findUniqueOrThrow({ where: { id: lesson.id } });

    expect(afterSecond).toEqual(afterFirst);
  });

  // The reason `isStoredIdentifierAbsent` exists, proved against the real
  // constraint rather than argued. Postgres TRIM() strips U+0020 only, so a
  // tab-only youtubeVideoId is PRESENT to
  // `lesson_video_provider_consistency_chk` - the row stores as YOUTUBE, and
  // setting videoProvider to MUX beside it is rejected. JavaScript's own trim()
  // reads that same tab as blank, and the guard that used it waved the write
  // straight into the violation, which Mux then retries forever.
  it('refuses a tab-only YouTube id rather than letting the constraint reject the write', async () => {
    const course = await createCourse();
    const assetId = nextAssetId();
    const lesson = await prismaClient!.lesson.create({
      data: {
        courseId: course.id,
        title: 'mux-ingestion-test lesson',
        orderIndex: 0,
        videoProvider: VideoProvider.YOUTUBE,
        youtubeVideoId: '\t',
        muxAssetId: assetId,
      },
    });

    // The database accepted the tab as a real YouTube id, which is the whole
    // premise: this row exists.
    expect(lesson.youtubeVideoId).toBe('\t');
    // Field by field rather than the whole row: Prisma's VideoProvider and the
    // one in @diaz/shared are distinct types to TypeScript, and this predicate
    // does not read the provider anyway.
    expect(
      isAwaitingMuxPlayback({
        muxAssetId: lesson.muxAssetId,
        muxPlaybackId: lesson.muxPlaybackId,
        youtubeVideoId: lesson.youtubeVideoId,
      }),
    ).toBe(false);

    await expect(service.handleMuxWebhook(assetReady(assetId))).rejects.toThrow(
      /still holds a YouTube video id/,
    );

    // And the refusal is not merely tidy - the write it prevented is one the
    // constraint rejects, so without it the delivery fails on a database error
    // and Mux retries it forever.
    await expect(
      prismaClient!.lesson.update({
        where: { id: lesson.id },
        data: { videoProvider: VideoProvider.MUX, muxPlaybackId: PUBLIC_PLAYBACK_ID },
      }),
    ).rejects.toThrow(/lesson_video_provider_consistency_chk/);
  });

  // The "never arrives" case: an upload that failed at Mux, an event delivered
  // before any lesson held the asset id, a webhook nobody configured. Nothing
  // times out and nothing alerts, so the only thing that saves those lessons is
  // being findable - which they are, from the same fields `isAwaitingMuxPlayback`
  // reads, with no status column to fall out of step.
  //
  // The query does not ask about the provider, because `syncMuxAsset` does not
  // either: it matches on the asset id alone and writes MUX itself. A row that
  // lost its provider - re-running the seed writes exactly that shape - is still
  // a row the webhook will complete, so it is still one of these.
  it('leaves an uncompleted lesson findable by the fields alone', async () => {
    const lesson = await createAwaitingLesson();
    const withoutProvider = await createAwaitingLesson({ videoProvider: VideoProvider.NONE });

    const awaiting = await prismaClient!.lesson.findMany({
      where: {
        muxAssetId: { not: null },
        muxPlaybackId: null,
        youtubeVideoId: null,
      },
      select: { id: true },
    });

    expect(awaiting).toContainEqual({ id: lesson.id });
    expect(awaiting).toContainEqual({ id: withoutProvider.id });
  });

  /**
   * The other write that has to respect this constraint, and the leak it closes.
   *
   * A FREE lesson publishes its playback id to anonymous callers of `/programs`
   * once it is published, and on a public-policy asset that id plays at
   * `stream.mux.com/<id>.m3u8` for anyone who read the catalogue, forever.
   * Flipping the lesson to PAID stops the API publishing it and takes nothing
   * back.
   */
  describe('the FREE -> PAID access transition', () => {
    const admin = new AdminService(prisma);

    async function createFreeMuxLesson(overrides: Record<string, unknown> = {}) {
      const course = await createCourse();

      return prismaClient!.lesson.create({
        data: {
          courseId: course.id,
          title: 'mux-ingestion-test lesson',
          orderIndex: 0,
          accessLevel: AccessLevel.FREE,
          videoProvider: VideoProvider.MUX,
          muxAssetId: nextAssetId(),
          muxPlaybackId: PUBLIC_PLAYBACK_ID,
          ...overrides,
        },
      });
    }

    /** The body the lesson editor PATCHes: every field, including the id it loaded. */
    function editorSave(
      lesson: {
        title: string;
        videoProvider: string;
        muxAssetId: string | null;
        muxPlaybackId: string | null;
      },
      overrides: Record<string, unknown> = {},
    ) {
      return {
        title: lesson.title,
        accessLevel: AccessLevel.PAID,
        videoProvider: lesson.videoProvider as VideoProvider,
        muxAssetId: lesson.muxAssetId,
        muxPlaybackId: lesson.muxPlaybackId,
        youtubeVideoId: null,
        ...overrides,
      };
    }

    // The premise, measured rather than assumed. Postgres stores a PAID lesson
    // still holding its public playback id without a murmur, so nothing under
    // the service refuses the carry-over and the guard is the only thing that
    // can.
    it('is a row Postgres accepts, so nothing below the guard refuses the carry-over', async () => {
      const lesson = await createFreeMuxLesson();

      const carried = await prismaClient!.lesson.update({
        where: { id: lesson.id },
        data: { accessLevel: AccessLevel.PAID },
      });

      expect(carried.accessLevel).toBe(AccessLevel.PAID);
      expect(carried.muxPlaybackId).toBe(PUBLIC_PLAYBACK_ID);
    });

    it('clears the playback id and leaves a row the constraint accepts', async () => {
      const lesson = await createFreeMuxLesson();

      const saved = await admin.updateLesson(lesson.id, editorSave(lesson));

      expect(saved.muxPlaybackIdClearedForPaidAccess).toBe(true);
      expect(saved.accessLevel).toBe(AccessLevel.PAID);
      expect(saved.muxPlaybackId).toBeNull();
      // The asset id survives, so the lesson lands in the state the
      // "Waiting for Mux" badge already describes rather than nowhere.
      expect(saved.muxAssetId).toBe(lesson.muxAssetId);
      expect(saved.videoProvider).toBe(VideoProvider.MUX);
      expect(
        isAwaitingMuxPlayback({
          muxAssetId: saved.muxAssetId,
          muxPlaybackId: saved.muxPlaybackId,
          youtubeVideoId: saved.youtubeVideoId,
        }),
      ).toBe(true);
    });

    // A MUX row must hold a playback id or an asset id. Clearing the only
    // identifier a lesson has would violate the constraint, so the row becomes
    // the honest not-filmed state instead of a failed save.
    it('drops the provider to NONE when the lesson has no asset id to fall back on', async () => {
      const lesson = await createFreeMuxLesson({ muxAssetId: null });

      const saved = await admin.updateLesson(lesson.id, editorSave(lesson));

      expect(saved.muxPlaybackId).toBeNull();
      expect(saved.videoProvider).toBe(VideoProvider.NONE);
      expect(saved.muxPlaybackIdClearedForPaidAccess).toBe(true);
    });

    // The reverse transition, and the ordinary save, both against the real
    // constraint: a premium lesson that never published its id keeps it.
    it('leaves the reverse PAID -> FREE transition alone', async () => {
      const lesson = await createFreeMuxLesson({ accessLevel: AccessLevel.PAID });

      const saved = await admin.updateLesson(
        lesson.id,
        editorSave(lesson, { accessLevel: AccessLevel.FREE }),
      );

      expect(saved.accessLevel).toBe(AccessLevel.FREE);
      expect(saved.muxPlaybackId).toBe(PUBLIC_PLAYBACK_ID);
      expect(saved.muxPlaybackIdClearedForPaidAccess).toBe(false);
    });

    it('leaves a lesson that was premium from the start alone', async () => {
      const lesson = await createFreeMuxLesson({ accessLevel: AccessLevel.PAID });

      const saved = await admin.updateLesson(lesson.id, editorSave(lesson));

      expect(saved.muxPlaybackId).toBe(PUBLIC_PLAYBACK_ID);
      expect(saved.muxPlaybackIdClearedForPaidAccess).toBe(false);
    });

    // The clear is only half a rotation. The other half is that the same asset
    // cannot be reattached: it is public, the lesson is now paid, and
    // `syncMuxAsset` fails the delivery in the Mux dashboard naming the remedy.
    it('refuses to re-attach the same public asset to the now-paid lesson', async () => {
      const lesson = await createFreeMuxLesson();
      await admin.updateLesson(lesson.id, editorSave(lesson));

      await expect(service.handleMuxWebhook(assetReady(lesson.muxAssetId!))).rejects.toThrow(
        /has a public playback id/,
      );

      const after = await prismaClient!.lesson.findUniqueOrThrow({ where: { id: lesson.id } });

      expect(after.muxPlaybackId).toBeNull();
    });
  });

  /**
   * Direct-to-Mux upload from the lesson editor, driven through the same
   * service the real deliveries reach, against the real constraint.
   *
   * The API stores the upload id when the editor asks for an upload; the
   * webhooks do the rest. Every one of these writes lands on a row
   * `lesson_video_provider_consistency_chk` has an opinion about - the binding
   * sets MUX on a row that may have been NONE, the replacement clears a
   * playback id in the same write that sets the asset id - so they are proved
   * here rather than against a mock that would accept anything.
   */
  describe('a direct upload from the lesson editor', () => {
    let uploadCounter = 0;

    function nextUploadId() {
      uploadCounter += 1;
      return `mux00ingestion00test00upload0000000${uploadCounter}`;
    }

    /** A Mux that always issues the upload; the request to it is covered in the mocked suite. */
    const mux = {
      async createDirectUpload(input: { lessonId: string }) {
        return {
          id: nextUploadId(),
          url: `https://storage.googleapis.com/upload/${input.lessonId}`,
          timeout: 3600,
        };
      },
    } as unknown as MuxDirectUploadService;
    const admin = new AdminService(prisma, mux);

    async function createLesson(overrides: Record<string, unknown> = {}) {
      const course = await createCourse();

      return prismaClient!.lesson.create({
        data: {
          courseId: course.id,
          title: 'mux-ingestion-test lesson',
          orderIndex: 0,
          videoProvider: VideoProvider.NONE,
          ...overrides,
        },
      });
    }

    function uploadAssetCreated(uploadId: string, assetId: string) {
      return { type: 'video.upload.asset_created', data: { id: uploadId, asset_id: assetId } };
    }

    function assetReadyFromUpload(assetId: string, uploadId: string, policy: 'public' | 'signed') {
      return {
        type: 'video.asset.ready',
        data: {
          id: assetId,
          upload_id: uploadId,
          duration: 61.2,
          playback_ids: [
            { id: policy === 'signed' ? SIGNED_PLAYBACK_ID : PUBLIC_PLAYBACK_ID, policy },
          ],
        },
      };
    }

    async function reload(id: string) {
      return prismaClient!.lesson.findUniqueOrThrow({ where: { id } });
    }

    it('starts by storing the upload id on a lesson that holds no video at all', async () => {
      const lesson = await createLesson();

      const answer = await admin.createLessonUpload(lesson.id);
      const stored = await reload(lesson.id);

      expect(stored.muxUploadId).toBe(answer.uploadId);
      expect(stored.videoProvider).toBe(VideoProvider.NONE);
      expect(resolveLessonVideoState(stored).state).toBe(LessonVideoState.UPLOADING);
    });

    // The whole chain for a free lesson: upload id -> asset id -> playback id,
    // the provider set along the way, the measured duration written over the
    // planned one.
    it('binds the asset, then completes it, on a free lesson', async () => {
      const lesson = await createLesson({ durationSeconds: 900 });
      const { uploadId } = await admin.createLessonUpload(lesson.id);
      const assetId = nextAssetId();

      await service.handleMuxWebhook(uploadAssetCreated(uploadId, assetId));
      const bound = await reload(lesson.id);

      expect(bound.muxUploadId).toBeNull();
      expect(bound.muxAssetId).toBe(assetId);
      expect(bound.videoProvider).toBe(VideoProvider.MUX);
      expect(resolveLessonVideoState(bound).state).toBe(LessonVideoState.PROCESSING);

      await service.handleMuxWebhook(assetReadyFromUpload(assetId, uploadId, 'public'));
      const ready = await reload(lesson.id);

      expect(ready.muxPlaybackId).toBe(PUBLIC_PLAYBACK_ID);
      expect(ready.durationSeconds).toBe(61);
      expect(resolveLessonVideoState(ready).state).toBe(LessonVideoState.READY);
    });

    // Mux orders nothing. A fast encode can deliver `video.asset.ready` before
    // `video.upload.asset_created`; the lesson is then found by the upload id
    // the asset names, and the late binding event has nothing left to do.
    it('completes a lesson whose ready event overtook the asset_created event', async () => {
      const lesson = await createLesson({ accessLevel: AccessLevel.PAID });
      const { uploadId } = await admin.createLessonUpload(lesson.id);
      const assetId = nextAssetId();

      await service.handleMuxWebhook(assetReadyFromUpload(assetId, uploadId, 'signed'));
      const ready = await reload(lesson.id);

      expect(ready.muxAssetId).toBe(assetId);
      expect(ready.muxUploadId).toBeNull();
      expect(ready.muxPlaybackId).toBe(SIGNED_PLAYBACK_ID);
      expect(ready.videoProvider).toBe(VideoProvider.MUX);

      await service.handleMuxWebhook(uploadAssetCreated(uploadId, assetId));
      const after = await reload(lesson.id);

      expect(after).toEqual(ready);
    });

    // The tier rule is checked at the end as well as chosen at the start. An
    // upload created for a PAID lesson asks Mux for a signed-only asset, but the
    // operator can flip the lesson FREE while it encodes, and a signed-only
    // asset cannot back a free lesson - so the delivery is refused with the
    // remedy, exactly as a pasted asset id is.
    it('still refuses an asset whose policy the lesson no longer accepts', async () => {
      const lesson = await createLesson({ accessLevel: AccessLevel.PAID });
      const { uploadId } = await admin.createLessonUpload(lesson.id);
      const assetId = nextAssetId();
      await service.handleMuxWebhook(uploadAssetCreated(uploadId, assetId));
      await prismaClient!.lesson.update({
        where: { id: lesson.id },
        data: { accessLevel: AccessLevel.FREE },
      });

      await expect(
        service.handleMuxWebhook(assetReadyFromUpload(assetId, uploadId, 'signed')),
      ).rejects.toThrow(/has no public playback id/);

      expect((await reload(lesson.id)).muxPlaybackId).toBeNull();
    });

    /**
     * Replacing a video that plays. Nothing changes for members until Mux has
     * the file; the moment it does, the old playback id is retired the way the
     * FREE -> PAID flip retires it, and the lesson waits for the new one.
     */
    it('retires the old playback id only once the new asset exists', async () => {
      const lesson = await createLesson({
        videoProvider: VideoProvider.MUX,
        muxAssetId: nextAssetId(),
        muxPlaybackId: PUBLIC_PLAYBACK_ID,
      });
      const oldAssetId = lesson.muxAssetId!;

      const { uploadId } = await admin.createLessonUpload(lesson.id);
      const pending = await reload(lesson.id);

      expect(pending.muxAssetId).toBe(oldAssetId);
      expect(pending.muxPlaybackId).toBe(PUBLIC_PLAYBACK_ID);
      expect(resolveLessonVideoState(pending)).toEqual({
        state: LessonVideoState.UPLOADING,
        previousVideoStillPlays: true,
      });

      const newAssetId = nextAssetId();
      await service.handleMuxWebhook(uploadAssetCreated(uploadId, newAssetId));
      const replaced = await reload(lesson.id);

      expect(replaced.muxAssetId).toBe(newAssetId);
      expect(replaced.muxPlaybackId).toBeNull();
      expect(replaced.muxUploadId).toBeNull();
      expect(replaced.videoProvider).toBe(VideoProvider.MUX);
      expect(resolveLessonVideoState(replaced).state).toBe(LessonVideoState.PROCESSING);

      // The old asset's own ready event, redelivered or late, no longer finds
      // this lesson: it is bound to the new asset now.
      await service.handleMuxWebhook(assetReady(oldAssetId));
      expect((await reload(lesson.id)).muxPlaybackId).toBeNull();
    });

    // Mux may redeliver the playing asset's own ready event at any time, and a
    // lesson found by that asset id can be waiting on a replacement upload the
    // event knows nothing about. Dropping the upload id there orphaned the
    // replacement: its asset_created then matched no lesson and it never bound.
    it('keeps a pending replacement upload when the playing asset is redelivered', async () => {
      const oldUploadId = nextUploadId();
      const lesson = await createLesson({
        videoProvider: VideoProvider.MUX,
        muxAssetId: nextAssetId(),
        muxPlaybackId: PUBLIC_PLAYBACK_ID,
        durationSeconds: 61,
      });
      const oldAssetId = lesson.muxAssetId!;

      const { uploadId } = await admin.createLessonUpload(lesson.id);
      const pending = await reload(lesson.id);

      await service.handleMuxWebhook(assetReadyFromUpload(oldAssetId, oldUploadId, 'public'));
      const redelivered = await reload(lesson.id);

      expect(redelivered.muxUploadId).toBe(uploadId);
      expect(redelivered.muxAssetId).toBe(oldAssetId);
      expect(redelivered.updatedAt).toEqual(pending.updatedAt);
      expect(resolveLessonVideoState(redelivered).state).toBe(LessonVideoState.UPLOADING);

      const newAssetId = nextAssetId();
      await service.handleMuxWebhook(uploadAssetCreated(uploadId, newAssetId));
      await service.handleMuxWebhook(assetReadyFromUpload(newAssetId, uploadId, 'public'));
      const replaced = await reload(lesson.id);

      expect(replaced.muxAssetId).toBe(newAssetId);
      expect(replaced.muxUploadId).toBeNull();
      expect(resolveLessonVideoState(replaced).state).toBe(LessonVideoState.READY);
    });

    it('keeps a failed replacement on record when the playing asset is redelivered', async () => {
      const lesson = await createLesson({
        videoProvider: VideoProvider.MUX,
        muxAssetId: nextAssetId(),
        muxPlaybackId: PUBLIC_PLAYBACK_ID,
      });
      const { uploadId } = await admin.createLessonUpload(lesson.id);
      await service.handleMuxWebhook({ type: 'video.upload.cancelled', data: { id: uploadId } });

      await service.handleMuxWebhook(
        assetReadyFromUpload(lesson.muxAssetId!, nextUploadId(), 'public'),
      );
      const redelivered = await reload(lesson.id);

      expect(redelivered.muxVideoError).toMatch(/cancelled/);
      expect(resolveLessonVideoState(redelivered)).toEqual({
        state: LessonVideoState.FAILED,
        previousVideoStillPlays: true,
      });
    });

    it('records an upload Mux could not accept, leaving the current video intact', async () => {
      const lesson = await createLesson({
        videoProvider: VideoProvider.MUX,
        muxAssetId: nextAssetId(),
        muxPlaybackId: PUBLIC_PLAYBACK_ID,
      });
      const { uploadId } = await admin.createLessonUpload(lesson.id);

      await service.handleMuxWebhook({
        type: 'video.upload.errored',
        data: {
          id: uploadId,
          error: { type: 'invalid_input', message: 'Input file is not a video' },
        },
      });
      const failed = await reload(lesson.id);

      expect(failed.muxUploadId).toBeNull();
      expect(failed.muxVideoError).toBe(
        'Mux could not accept the upload: Input file is not a video',
      );
      expect(failed.muxPlaybackId).toBe(PUBLIC_PLAYBACK_ID);
      expect(resolveLessonVideoState(failed)).toEqual({
        state: LessonVideoState.FAILED,
        previousVideoStillPlays: true,
      });
    });

    it('records a cancelled upload', async () => {
      const lesson = await createLesson();
      const { uploadId } = await admin.createLessonUpload(lesson.id);

      await service.handleMuxWebhook({ type: 'video.upload.cancelled', data: { id: uploadId } });
      const cancelled = await reload(lesson.id);

      expect(cancelled.muxUploadId).toBeNull();
      expect(cancelled.muxVideoError).toMatch(/cancelled/);
      expect(resolveLessonVideoState(cancelled).state).toBe(LessonVideoState.FAILED);
    });

    it('records an asset Mux could not process', async () => {
      const lesson = await createLesson();
      const { uploadId } = await admin.createLessonUpload(lesson.id);
      const assetId = nextAssetId();
      await service.handleMuxWebhook(uploadAssetCreated(uploadId, assetId));

      await service.handleMuxWebhook({
        type: 'video.asset.errored',
        data: {
          id: assetId,
          upload_id: uploadId,
          errors: { type: 'invalid_input', messages: ['The input file is corrupt.'] },
        },
      });
      const failed = await reload(lesson.id);

      expect(failed.muxAssetId).toBe(assetId);
      expect(failed.muxVideoError).toBe(
        'Mux could not process the video: The input file is corrupt.',
      );
      expect(resolveLessonVideoState(failed).state).toBe(LessonVideoState.FAILED);
    });

    it('records the same failure once, so a redelivered asset errored event changes nothing', async () => {
      const lesson = await createLesson();
      const { uploadId } = await admin.createLessonUpload(lesson.id);
      const assetId = nextAssetId();
      await service.handleMuxWebhook(uploadAssetCreated(uploadId, assetId));
      const errored = {
        type: 'video.asset.errored',
        data: { id: assetId, upload_id: uploadId, errors: { messages: ['bad'] } },
      };

      await service.handleMuxWebhook(errored);
      const failed = await reload(lesson.id);
      await service.handleMuxWebhook(errored);
      const redelivered = await reload(lesson.id);

      expect(redelivered.updatedAt).toEqual(failed.updatedAt);
      expect(resolveLessonVideoState(redelivered).state).toBe(LessonVideoState.FAILED);
    });

    it('does not re-raise a failure over a retry the operator already started', async () => {
      const lesson = await createLesson();
      const first = await admin.createLessonUpload(lesson.id);
      const assetId = nextAssetId();
      await service.handleMuxWebhook(uploadAssetCreated(first.uploadId, assetId));
      const errored = {
        type: 'video.asset.errored',
        data: { id: assetId, upload_id: first.uploadId, errors: { messages: ['bad'] } },
      };
      await service.handleMuxWebhook(errored);

      const second = await admin.createLessonUpload(lesson.id);
      await service.handleMuxWebhook(errored);
      const retrying = await reload(lesson.id);

      expect(retrying.muxUploadId).toBe(second.uploadId);
      expect(retrying.muxVideoError).toBeNull();
      expect(resolveLessonVideoState(retrying).state).toBe(LessonVideoState.UPLOADING);
    });

    // A YouTube row has nothing for the upload columns to describe, and the
    // editor offers no upload control on one to clear them from - so the save
    // that makes the lesson a YouTube lesson is what retires them.
    it('clears the upload state when the lesson is saved as a YouTube lesson', async () => {
      const lesson = await createLesson({
        muxUploadId: nextUploadId(),
        muxVideoError: 'Mux could not accept the upload.',
      });

      await admin.updateLesson(lesson.id, {
        videoProvider: VideoProvider.YOUTUBE,
        youtubeVideoId: 'dQw4w9WgXcQ',
        muxAssetId: null,
        muxPlaybackId: null,
      });
      const saved = await reload(lesson.id);

      expect(saved.muxUploadId).toBeNull();
      expect(saved.muxVideoError).toBeNull();
      expect(resolveLessonVideoState(saved).state).toBe(LessonVideoState.READY);
    });

    // A new attempt is what clears a failure, and a ready asset is what settles
    // it - so the error never outlives the thing it describes.
    it('clears the failure on the next upload and on a ready asset', async () => {
      const lesson = await createLesson();
      const first = await admin.createLessonUpload(lesson.id);
      await service.handleMuxWebhook({
        type: 'video.upload.cancelled',
        data: { id: first.uploadId },
      });

      const second = await admin.createLessonUpload(lesson.id);
      const retried = await reload(lesson.id);

      expect(retried.muxVideoError).toBeNull();
      expect(retried.muxUploadId).toBe(second.uploadId);

      const assetId = nextAssetId();
      await service.handleMuxWebhook(uploadAssetCreated(second.uploadId, assetId));
      await service.handleMuxWebhook({
        type: 'video.asset.errored',
        data: { id: assetId, errors: { messages: ['bad'] } },
      });
      expect((await reload(lesson.id)).muxVideoError).not.toBeNull();

      // Mux re-ran the asset, or the operator redelivered a ready event for it.
      await service.handleMuxWebhook(assetReadyFromUpload(assetId, second.uploadId, 'public'));
      const ready = await reload(lesson.id);

      expect(ready.muxVideoError).toBeNull();
      expect(ready.muxPlaybackId).toBe(PUBLIC_PLAYBACK_ID);
    });

    it('refuses to start an upload for a lesson still holding a YouTube video id', async () => {
      const lesson = await createLesson({
        videoProvider: VideoProvider.YOUTUBE,
        youtubeVideoId: 'dQw4w9WgXcQ',
      });

      await expect(admin.createLessonUpload(lesson.id)).rejects.toThrow(/video source to Mux/);
      expect((await reload(lesson.id)).muxUploadId).toBeNull();
    });

    // An upload event for an upload no lesson holds - one this app never
    // created, or one whose ready event already consumed it - is answered
    // quietly, so Mux does not retry it forever.
    it('ignores upload events that match no lesson', async () => {
      await expect(
        service.handleMuxWebhook(uploadAssetCreated('unknown-upload', nextAssetId())),
      ).resolves.toBeUndefined();
      await expect(
        service.handleMuxWebhook({ type: 'video.upload.errored', data: { id: 'unknown-upload' } }),
      ).resolves.toBeUndefined();
    });
  });

  /**
   * A free lesson's video is public, so a premium and a free lesson never hold
   * the same one. Database-backed because the refusal has to roll the write
   * back, and because two saves at once are settled by a Postgres advisory lock.
   */
  describe('a video shared by a premium and a free lesson', () => {
    const admin = new AdminService(prisma);
    let videoCounter = 0;

    const identifiers: Record<string, () => Record<string, unknown>> = {
      'Mux playback ID': () => ({
        videoProvider: VideoProvider.MUX,
        muxPlaybackId: `sharedVideoPlaybackId${(videoCounter += 1)}`,
      }),
      'Mux asset ID': () => ({ videoProvider: VideoProvider.MUX, muxAssetId: nextAssetId() }),
      'YouTube video ID': () => ({
        videoProvider: VideoProvider.YOUTUBE,
        youtubeVideoId: `shared-${String((videoCounter += 1)).padStart(4, '0')}`,
      }),
    };

    async function save(
      accessLevel: AccessLevel,
      video: Record<string, unknown> = { videoProvider: VideoProvider.NONE },
      isPublished = true,
    ) {
      const course = await createCourse();

      return admin.createLesson({
        title: 'mux-ingestion-test lesson',
        accessLevel,
        isPublished,
        ...video,
        course: { connect: { id: course.id } },
      });
    }

    function stored(id: string) {
      return prismaClient!.lesson.findUniqueOrThrow({ where: { id } });
    }

    const PREMIUM_REFUSAL =
      'The free lesson "mux-ingestion-test lesson" (course "mux-ingestion-test course") uses this ' +
      "video, and a free lesson's video is public. Choose a different video for this premium " +
      'lesson, or change Access level to Free lesson.';
    const FREE_REFUSAL =
      'The premium lesson "mux-ingestion-test lesson" (course "mux-ingestion-test course") uses ' +
      'this video, and saving it on a free lesson would make it public. Choose a different video ' +
      'for this free lesson, or change Access level to Premium lesson.';

    describe.each([
      [AccessLevel.PAID, AccessLevel.FREE, PREMIUM_REFUSAL],
      [AccessLevel.FREE, AccessLevel.PAID, FREE_REFUSAL],
    ])('saving a %s lesson with the video of a %s one', (accessLevel, other, refusal) => {
      it.each(Object.keys(identifiers))('is refused on create, by %s', async (kind) => {
        const video = identifiers[kind]!();
        await save(other, video);

        const attempt = save(accessLevel, video);
        await expect(attempt).rejects.toThrow(BadRequestException);
        await expect(attempt).rejects.toThrow(refusal);
        expect(await prismaClient!.lesson.count({ where: { accessLevel, ...video } })).toBe(0);
      });

      it.each(Object.keys(identifiers))('is refused on a video edit, by %s', async (kind) => {
        const video = identifiers[kind]!();
        await save(other, video);
        const lesson = await save(accessLevel);

        await expect(admin.updateLesson(lesson.id, video)).rejects.toThrow(refusal);
        expect(await stored(lesson.id)).toMatchObject({
          videoProvider: VideoProvider.NONE,
          muxAssetId: null,
          muxPlaybackId: null,
          youtubeVideoId: null,
        });
      });

      // The asset and YouTube ids stay on the row through an access change.
      it.each(['Mux asset ID', 'YouTube video ID'])(
        'is refused on an access level change, by %s',
        async (kind) => {
          const video = identifiers[kind]!();
          await save(other, video);
          const lesson = await save(other, video);

          await expect(admin.updateLesson(lesson.id, { accessLevel })).rejects.toThrow(refusal);
          expect((await stored(lesson.id)).accessLevel).toBe(other);
        },
      );

      it('is refused when the other lesson is a draft', async () => {
        const video = identifiers['Mux playback ID']!();
        await save(other, video, false);

        await expect(save(accessLevel, video)).rejects.toThrow(refusal);
      });
    });

    it('is refused when a premium lesson holding a Mux playback ID becomes free', async () => {
      const video = identifiers['Mux playback ID']!();
      await save(AccessLevel.PAID, video);
      const lesson = await save(AccessLevel.PAID, video);

      await expect(
        admin.updateLesson(lesson.id, { accessLevel: AccessLevel.FREE }),
      ).rejects.toThrow(FREE_REFUSAL);
    });

    // The flip to premium clears the playback id, so nothing is shared after it.
    it('lets a free lesson become premium when the save clears the shared playback ID', async () => {
      const video = identifiers['Mux playback ID']!();
      await save(AccessLevel.FREE, video);
      const lesson = await save(AccessLevel.FREE, video);

      const saved = await admin.updateLesson(lesson.id, { accessLevel: AccessLevel.PAID });
      expect(saved).toMatchObject({ accessLevel: AccessLevel.PAID, muxPlaybackId: null });
    });

    it('saves only one of the two when both arrive at once', async () => {
      for (let round = 0; round < 10; round += 1) {
        const video = identifiers['Mux playback ID']!();
        const results = await Promise.allSettled([
          save(AccessLevel.FREE, video),
          save(AccessLevel.PAID, video),
        ]);

        const refused = results.filter((result) => result.status === 'rejected');
        expect(refused).toHaveLength(1);
        expect(refused[0]!.reason).toBeInstanceOf(BadRequestException);
        expect([PREMIUM_REFUSAL, FREE_REFUSAL]).toContain(refused[0]!.reason.message);
        expect(await prismaClient!.lesson.count({ where: video })).toBe(1);
      }
    });

    it('is allowed between lessons on the same access level', async () => {
      for (const accessLevel of [AccessLevel.FREE, AccessLevel.PAID]) {
        const video = identifiers['Mux playback ID']!();
        const lesson = await save(accessLevel, video);
        await save(accessLevel, video);

        await expect(
          admin.updateLesson(lesson.id, { accessLevel, ...video }),
        ).resolves.toMatchObject(video);
      }
    });

    // A pair stored by another writer: reordering or unpublishing either lesson
    // changes nothing about the video, and publishing one does.
    it('refuses publishing such a pair, not reordering or unpublishing it', async () => {
      const video = identifiers['Mux playback ID']!();
      await save(AccessLevel.PAID, video);
      const course = await createCourse();
      const { id } = await prismaClient!.lesson.create({
        data: { courseId: course.id, title: 'mux-ingestion-test lesson', ...video },
      });

      await expect(admin.updateLesson(id, { isPublished: true })).rejects.toThrow(FREE_REFUSAL);
      await expect(admin.updateLesson(id, { isPublished: { set: true } })).rejects.toThrow(
        FREE_REFUSAL,
      );
      await expect(admin.updateLesson(id, { orderIndex: 3 })).resolves.toBeDefined();
      await expect(admin.updateLesson(id, { isPublished: false })).resolves.toBeDefined();
    });
  });
});
