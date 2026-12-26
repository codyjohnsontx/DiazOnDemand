/**
 * The operator remedies live in `@diaz/shared` and are wrong the moment they name
 * a step this API refuses. So each one is checked against the code that carries it
 * out: redelivery against the webhook, a new upload against the upload route.
 */
import { AccessLevel, VideoProvider } from '@diaz/db';
import { videoRemedy, youTubeToMuxRemedy } from '@diaz/shared';
import { describe, expect, it, vi } from 'vitest';
import { AdminService } from '../admin/admin.service.js';
import {
  playbackPolicyForAccessLevel,
  type MuxDirectUploadService,
} from '../mux/mux-direct-upload.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { WebhooksService } from '../webhooks/webhooks.service.js';

const PLAYBACK_IDS = {
  PUBLIC: [
    { id: 'public-1', policy: 'public' },
    { id: 'signed-1', policy: 'signed' },
  ],
  SIGNED_ONLY: [{ id: 'signed-1', policy: 'signed' }],
  NONE: [],
};

function lessonRow(row: Record<string, unknown> = {}) {
  return {
    id: 'lesson-1',
    accessLevel: AccessLevel.PAID as AccessLevel,
    videoProvider: VideoProvider.MUX as VideoProvider,
    muxAssetId: 'asset-1',
    muxPlaybackId: null,
    muxUploadId: null,
    muxVideoError: null,
    youtubeVideoId: null as string | null,
    tags: [],
    ...row,
  };
}

function prismaFor(lesson: ReturnType<typeof lessonRow>) {
  return {
    client: {
      lesson: {
        findFirst: vi.fn().mockResolvedValue(lesson),
        findUnique: vi.fn().mockResolvedValue(lesson),
        update: vi.fn().mockResolvedValue(lesson),
      },
    },
  } as unknown as PrismaService;
}

function deliverReady(lesson: ReturnType<typeof lessonRow>, playbackIds: unknown[]) {
  return new WebhooksService(prismaFor(lesson)).handleMuxWebhook({
    type: 'video.asset.ready',
    data: { id: 'asset-1', upload_id: 'upload-1', playback_ids: playbackIds },
  } as Parameters<WebhooksService['handleMuxWebhook']>[0]);
}

/** The asset Mux makes from an upload requested while the lesson had this access level. */
async function assetUploadedAs(accessLevel: AccessLevel) {
  const createDirectUpload = vi.fn().mockResolvedValue({ id: 'upload-1', url: 'https://upload' });
  await new AdminService(prismaFor(lessonRow({ accessLevel })), {
    createDirectUpload,
  } as unknown as MuxDirectUploadService).createLessonUpload('lesson-1');
  const policy = playbackPolicyForAccessLevel(createDirectUpload.mock.calls[0]![0].accessLevel);

  return [{ id: `${policy}-1`, policy }];
}

describe('operator remedies against the API that carries them out', () => {
  it.each([
    [AccessLevel.PAID, 'PUBLIC', false],
    [AccessLevel.PAID, 'SIGNED_ONLY', true],
    [AccessLevel.PAID, 'NONE', false],
    [AccessLevel.FREE, 'PUBLIC', true],
    [AccessLevel.FREE, 'SIGNED_ONLY', false],
    [AccessLevel.FREE, 'NONE', false],
  ] as const)(
    '%s lesson, %s asset: redelivery accepted %s',
    async (accessLevel, policy, accepted) => {
      const delivery = deliverReady(lessonRow({ accessLevel }), PLAYBACK_IDS[policy]);

      if (accepted) {
        await expect(delivery).resolves.toBeUndefined();
      } else {
        await expect(delivery).rejects.toThrow(/upload the video again in the lesson editor/);
      }
    },
  );

  it.each([
    [AccessLevel.FREE, AccessLevel.PAID],
    [AccessLevel.PAID, AccessLevel.FREE],
  ])(
    '%s lesson saved as %s mid-upload: that file is refused, and a new upload is accepted',
    async (before, after) => {
      const uploading = { muxAssetId: null, muxUploadId: 'upload-1' };
      const unchanged = lessonRow({ ...uploading, accessLevel: before });
      const flipped = lessonRow({ ...uploading, accessLevel: after });
      const sent = await assetUploadedAs(before);

      await expect(deliverReady(unchanged, sent)).resolves.toBeUndefined();
      await expect(deliverReady(flipped, sent)).rejects.toThrow(/cannot back/);
      expect(videoRemedy(flipped).shortcut).toMatch(/^If .*access level has not changed since/);

      expect(videoRemedy(flipped).fallback).toMatch(/^Choose the file again/);
      await expect(deliverReady(flipped, await assetUploadedAs(after))).resolves.toBeUndefined();
    },
  );

  it('allows an upload for a Mux lesson in any state, and names the way out of a YouTube one', async () => {
    const mux = {
      createDirectUpload: vi.fn().mockResolvedValue({ id: 'upload-1', url: 'https://upload' }),
    } as unknown as MuxDirectUploadService;
    const start = (lesson: ReturnType<typeof lessonRow>) =>
      new AdminService(prismaFor(lesson), mux).createLessonUpload('lesson-1');

    for (const lesson of [
      lessonRow(),
      lessonRow({ videoProvider: VideoProvider.NONE, muxAssetId: null }),
      lessonRow({ muxVideoError: 'Mux could not process the video.' }),
      lessonRow({ muxUploadId: 'upload-0' }),
      lessonRow({ muxPlaybackId: 'a1B2c3D4e5F6g7H8i9' }),
    ]) {
      expect(videoRemedy(lesson).fallback).toMatch(/(upload the video|choose the file) again/i);
      await expect(start(lesson)).resolves.toMatchObject({ uploadId: 'upload-1' });
    }

    const youtube = lessonRow({
      videoProvider: VideoProvider.YOUTUBE,
      muxAssetId: null,
      youtubeVideoId: 'M7lc1UVf-VE',
    });
    await expect(start(youtube)).rejects.toThrow(youTubeToMuxRemedy(youtube).fallback);
  });
});
