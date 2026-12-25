import { BadRequestException } from '@nestjs/common';
import { AccessLevel, type Lesson, type Prisma, type PrismaClient } from '@diaz/db';
import {
  isStoredIdentifierAbsent,
  isValidMuxPlaybackId,
  isValidYouTubeVideoId,
} from '@diaz/shared';

/**
 * Runs an admin lesson save in a transaction that no other admin lesson save
 * overlaps, so the check below and the write it judges cannot interleave with
 * another lesson taking the same video.
 *
 * A transaction-scoped Postgres advisory lock taken as the first statement, for
 * the reasons on `withMemberAccessLock`. One lock covers every lesson, because
 * the rule is about pairs of them and one lesson can hold several identifiers.
 */
export function withLessonVideoLock<T>(
  client: PrismaClient,
  run: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  return client.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('lesson-video'), 0)`;
    return run(tx);
  });
}

/**
 * Whether a save can change which lessons share a video, or publishes one. Only
 * a plain `false` counts as not publishing, so any other spelling is checked.
 */
export function affectsSharedVideo(data: Prisma.LessonUpdateInput): boolean {
  return (
    (data.isPublished !== undefined && data.isPublished !== false) ||
    [
      data.accessLevel,
      data.videoProvider,
      data.muxAssetId,
      data.muxPlaybackId,
      data.youtubeVideoId,
    ].some((field) => field !== undefined)
  );
}

/**
 * Refuses a save that leaves a PAID and a FREE lesson holding the same video.
 * Called with the row as written, inside `withLessonVideoLock`, so throwing
 * rolls that write back.
 *
 * Every FREE lesson counts, a draft included: publishing one is a single click,
 * and nothing on a draft says whether it was published before. The FREE -> PAID
 * clear treats a free lesson the same way. A playback id the read path refuses
 * is never handed out, so it is not a shared video.
 */
export async function refuseVideoSharedAcrossAccess(tx: Prisma.TransactionClient, lesson: Lesson) {
  const { muxAssetId, muxPlaybackId, youtubeVideoId } = lesson;
  const sameVideo: Prisma.LessonWhereInput[] = [
    ...(isStoredIdentifierAbsent(muxAssetId) ? [] : [{ muxAssetId }]),
    ...(isValidMuxPlaybackId(muxPlaybackId) ? [{ muxPlaybackId }] : []),
    ...(isValidYouTubeVideoId(youtubeVideoId) ? [{ youtubeVideoId }] : []),
  ];

  if (sameVideo.length === 0) {
    return;
  }

  const isPaid = lesson.accessLevel === AccessLevel.PAID;
  const other = await tx.lesson.findFirst({
    where: {
      id: { not: lesson.id },
      accessLevel: isPaid ? AccessLevel.FREE : AccessLevel.PAID,
      OR: sameVideo,
    },
    orderBy: { createdAt: 'asc' },
    select: { title: true, course: { select: { title: true } } },
  });

  if (!other) {
    return;
  }

  // Shown to the operator as written, after the lesson editor's own "Lesson
  // could not be saved.", so it uses the labels that page uses.
  const name = `lesson "${other.title}" (course "${other.course.title}")`;

  throw new BadRequestException(
    isPaid
      ? `The free ${name} uses this video, and a free lesson's video is public. Choose a ` +
          'different video for this premium lesson, or change Access level to Free lesson.'
      : `The premium ${name} uses this video, and saving it on a free lesson would make it ` +
          'public. Choose a different video for this free lesson, or change Access level to ' +
          'Premium lesson.',
  );
}
