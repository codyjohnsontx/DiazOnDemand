/**
 * The operator remedies live in `@diaz/shared` and are wrong the moment they name
 * a step this API refuses. So each one is checked against the code that carries it
 * out: redelivery against the webhook, a new upload against the upload route.
 */
import { AccessLevel, VideoProvider } from '@diaz/db';
import { muxAssetRemedy, videoRemedy, youTubeToMuxRemedy } from '@diaz/shared';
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
    // Not a column yet; the ready handler reads it once lessons record retired ids.
    retiredMuxPlaybackIds: [] as string[],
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

const cases = Object.values(AccessLevel).flatMap((accessLevel) =>
  (Object.keys(PLAYBACK_IDS) as (keyof typeof PLAYBACK_IDS)[]).map(
    (policy) => [accessLevel, policy] as const,
  ),
);

describe('operator remedies against the API that carries them out', () => {
  it.each(cases)(
    '%s lesson, %s asset: redelivery is offered exactly when it is accepted',
    async (accessLevel, policy) => {
      const remedy = muxAssetRemedy(accessLevel, policy);
      const delivery = new WebhooksService(prismaFor(lessonRow({ accessLevel }))).handleMuxWebhook({
        type: 'video.asset.ready',
        data: { id: 'asset-1', playback_ids: PLAYBACK_IDS[policy] },
      });

      if (remedy.shortcut) {
        await expect(delivery).resolves.toBeUndefined();
      } else {
        await expect(delivery).rejects.toThrow(remedy.fallback.slice(1));
      }
    },
  );

  it.each(Object.values(AccessLevel))(
    '%s lesson: a new upload gets an accepted policy',
    (accessLevel) => {
      const policy =
        playbackPolicyForAccessLevel(accessLevel) === 'signed' ? 'SIGNED_ONLY' : 'PUBLIC';

      expect(muxAssetRemedy(accessLevel, policy).shortcut).not.toBeNull();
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
