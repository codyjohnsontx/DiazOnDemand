/**
 * The FREE -> PAID transition, which is the one ordinary admin action that can
 * carry a publicly-served Mux playback id into paid content.
 *
 * Reproduced end to end against the built API and a real Postgres before this
 * was written: an anonymous `GET /programs` handed out
 * `reproPublicPlaybackId000000000001` and `GET /lessons/:id` handed out
 * `https://stream.mux.com/reproPublicPlaybackId000000000001.m3u8`; the admin
 * PATCH then set `accessLevel` to PAID; `/programs` correctly stopped publishing
 * the id, and the row still held that exact id - so the url the anonymous caller
 * already had went on playing. Withholding is not retiring.
 *
 * These are the mocked half. `mux-ingestion.db.test.ts` carries the half that
 * needs a real database, because what the clear must not do is leave a row
 * `lesson_video_provider_consistency_chk` refuses, and no mocked Prisma can say.
 */
import { BadRequestException } from '@nestjs/common';
import { AccessLevel, VideoProvider } from '@diaz/db';
import { lessonEditorFieldsAfterSave } from '@diaz/shared';
import { describe, expect, it, vi } from 'vitest';
import { AdminController } from '../admin/admin.controller.js';
import { AdminService, planPaidAccessTransition } from '../admin/admin.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';

const PUBLIC_PLAYBACK_ID = 'freePlaybackId00000000000000000001';
const SIGNED_PLAYBACK_ID = 'signedPlaybackId0000000000000001';

/** The video columns of a stored lesson; a Prisma row carries every one of them. */
type LessonRow = {
  accessLevel: AccessLevel;
  videoProvider: VideoProvider;
  muxAssetId: string | null;
  muxPlaybackId: string | null;
  youtubeVideoId: string | null;
  retiredMuxPlaybackIds: string[];
};

function freeMuxLesson(overrides: Partial<LessonRow> = {}): LessonRow {
  return {
    accessLevel: AccessLevel.FREE,
    videoProvider: VideoProvider.MUX,
    muxAssetId: 'asset-free',
    muxPlaybackId: PUBLIC_PLAYBACK_ID,
    youtubeVideoId: null,
    retiredMuxPlaybackIds: [],
    ...overrides,
  };
}

/** The body the lesson editor sends: every field, including the id it loaded. */
function editorSave(overrides: Record<string, unknown> = {}) {
  return {
    title: 'Lesson',
    accessLevel: AccessLevel.PAID,
    videoProvider: VideoProvider.MUX,
    muxAssetId: 'asset-free',
    muxPlaybackId: PUBLIC_PLAYBACK_ID,
    youtubeVideoId: null,
    ...overrides,
  };
}

describe('the FREE -> PAID transition', () => {
  it('clears the playback id the lesson was serving publicly', () => {
    const plan = planPaidAccessTransition(freeMuxLesson(), editorSave());

    expect(plan.data.muxPlaybackId).toBeNull();
    expect(plan.muxPlaybackIdClearedForPaidAccess).toBe(true);
  });

  // The asset id is the operator's record of which upload this lesson came
  // from, it addresses no stream, and keeping it puts the lesson in the state
  // the "Waiting for Mux" badge already describes.
  it('keeps the asset id, so the lesson lands in the waiting-for-Mux state', () => {
    const plan = planPaidAccessTransition(freeMuxLesson(), editorSave());

    // The clear itself is asserted alongside, or a guard that did nothing at
    // all would satisfy this test by leaving both fields exactly as they were.
    expect(plan.data.muxPlaybackId).toBeNull();
    expect(plan.data.muxAssetId).toBe('asset-free');
    expect(plan.data.videoProvider).toBe(VideoProvider.MUX);
  });

  // `lesson_video_provider_consistency_chk` requires a MUX row to hold a
  // playback id or an asset id. Clearing the only identifier a lesson has would
  // answer 500 on the save instead of protecting anything.
  it('drops the provider to NONE when clearing leaves no Mux identifier at all', () => {
    const plan = planPaidAccessTransition(
      freeMuxLesson({ muxAssetId: null }),
      editorSave({ muxAssetId: null }),
    );

    expect(plan.data.muxPlaybackId).toBeNull();
    expect(plan.data.videoProvider).toBe(VideoProvider.NONE);
    expect(plan.muxPlaybackIdClearedForPaidAccess).toBe(true);
  });

  // Blank is the database's definition of blank. Postgres TRIM() strips U+0020
  // only, so a tab-only id is *present* to the constraint - clearing it is a
  // real change, and the row it leaves behind still has to be storable.
  it('treats a tab-only stored id as present, the way the CHECK constraint does', () => {
    const plan = planPaidAccessTransition(
      freeMuxLesson({ muxAssetId: null, muxPlaybackId: '\t' }),
      editorSave({ muxAssetId: null, muxPlaybackId: '\t' }),
    );

    expect(plan.data.muxPlaybackId).toBeNull();
    expect(plan.data.videoProvider).toBe(VideoProvider.NONE);
  });

  it('has nothing to clear when the free lesson never held a playback id', () => {
    const plan = planPaidAccessTransition(
      freeMuxLesson({ muxPlaybackId: null }),
      editorSave({ muxPlaybackId: null }),
    );

    expect(plan.muxPlaybackIdClearedForPaidAccess).toBe(false);
    expect(plan.data.videoProvider).toBe(VideoProvider.MUX);
  });

  // The operator re-created the asset in Mux and is pasting the new id in the
  // same save. That is the rotation this guard exists to force, so it must not
  // eat the value they just typed.
  it('keeps a different playback id supplied by the same write', () => {
    const plan = planPaidAccessTransition(
      freeMuxLesson(),
      editorSave({ muxPlaybackId: SIGNED_PLAYBACK_ID }),
    );

    expect(plan.data.muxPlaybackId).toBe(SIGNED_PLAYBACK_ID);
    expect(plan.muxPlaybackIdClearedForPaidAccess).toBe(false);
  });

  // A YouTube video id is the video's permanent address on YouTube: re-ingesting
  // yields the same id, premium playback embeds that same public id, and the
  // lesson has no second handle - so clearing it would break a working lesson
  // while retiring nothing. The remedy is in YouTube Studio, and the editor
  // says so.
  it('leaves a YouTube video id alone', () => {
    const plan = planPaidAccessTransition(
      {
        accessLevel: 'FREE',
        videoProvider: VideoProvider.YOUTUBE,
        muxAssetId: null,
        muxPlaybackId: null,
        retiredMuxPlaybackIds: [],
      },
      { accessLevel: 'PAID', videoProvider: VideoProvider.YOUTUBE, youtubeVideoId: 'dQw4w9WgXcQ' },
    );

    expect(plan.data.youtubeVideoId).toBe('dQw4w9WgXcQ');
    expect(plan.muxPlaybackIdClearedForPaidAccess).toBe(false);
  });

  it('reads the { set } spelling of an update the same as the bare value', () => {
    const plan = planPaidAccessTransition(freeMuxLesson(), {
      accessLevel: { set: 'PAID' },
      muxPlaybackId: { set: PUBLIC_PLAYBACK_ID },
    });

    expect(plan.data.muxPlaybackId).toBeNull();
    expect(plan.muxPlaybackIdClearedForPaidAccess).toBe(true);
  });
});

describe('transitions that must not clear anything', () => {
  it('leaves the reverse PAID -> FREE transition alone', () => {
    const plan = planPaidAccessTransition(
      freeMuxLesson({ accessLevel: AccessLevel.PAID }),
      editorSave({ accessLevel: AccessLevel.FREE }),
    );

    expect(plan.data.muxPlaybackId).toBe(PUBLIC_PLAYBACK_ID);
    expect(plan.muxPlaybackIdClearedForPaidAccess).toBe(false);
  });

  // A lesson that was premium from the start never published its id, so there
  // is nothing to retire and an ordinary edit must not blank the video.
  it('leaves an already-paid lesson alone on an ordinary save', () => {
    const plan = planPaidAccessTransition(
      freeMuxLesson({ accessLevel: AccessLevel.PAID, muxPlaybackId: SIGNED_PLAYBACK_ID }),
      editorSave({ muxPlaybackId: SIGNED_PLAYBACK_ID }),
    );

    expect(plan.data.muxPlaybackId).toBe(SIGNED_PLAYBACK_ID);
    expect(plan.muxPlaybackIdClearedForPaidAccess).toBe(false);
  });

  it('leaves a free lesson saved as free alone', () => {
    const plan = planPaidAccessTransition(
      freeMuxLesson(),
      editorSave({ accessLevel: AccessLevel.FREE }),
    );

    expect(plan.data.muxPlaybackId).toBe(PUBLIC_PLAYBACK_ID);
    expect(plan.muxPlaybackIdClearedForPaidAccess).toBe(false);
  });

  // PATCH /admin/lessons/:id/publish sends isPublished and nothing else, so the
  // access level is not mentioned and the row keeps whatever it had.
  it('leaves a publish toggle alone, which never mentions the access level', () => {
    const plan = planPaidAccessTransition(freeMuxLesson(), { isPublished: true });

    expect(plan.data).toEqual({ isPublished: true });
    expect(plan.muxPlaybackIdClearedForPaidAccess).toBe(false);
  });
});

describe('AdminService.updateLesson', () => {
  function adminService(lesson: Record<string, unknown>) {
    const update = vi.fn().mockResolvedValue({ id: 'lesson-1' });
    const prisma = {
      client: {
        lesson: {
          findUnique: vi.fn().mockResolvedValue(lesson),
          update,
          findUniqueOrThrow: vi.fn().mockResolvedValue({ id: 'lesson-1', tags: [] }),
        },
      },
    } as unknown as PrismaService;

    return { service: new AdminService(prisma), update };
  }

  it('writes the cleared playback id and reports the clear on the response', async () => {
    const { service, update } = adminService({ id: 'lesson-1', ...freeMuxLesson() });

    const saved = await service.updateLesson('lesson-1', editorSave());

    expect(update).toHaveBeenCalledWith({
      where: { id: 'lesson-1' },
      data: expect.objectContaining({ muxPlaybackId: null }),
    });
    expect(saved.muxPlaybackIdClearedForPaidAccess).toBe(true);
  });

  it('reports no clear on an ordinary save', async () => {
    const { service, update } = adminService({ id: 'lesson-1', ...freeMuxLesson() });

    const saved = await service.updateLesson('lesson-1', editorSave({ accessLevel: 'FREE' }));

    expect(update).toHaveBeenCalledWith({
      where: { id: 'lesson-1' },
      data: expect.objectContaining({ muxPlaybackId: PUBLIC_PLAYBACK_ID }),
    });
    expect(saved.muxPlaybackIdClearedForPaidAccess).toBe(false);
  });
});

/**
 * The clear survives a second click on Save.
 *
 * Between the PATCH answering and the editor reloading, the form can still hold
 * the playback id the save just retired. The API refuses that id on its own;
 * `lessonEditorFieldsAfterSave` is what keeps the editor from sending it, so the
 * operator is not told a save failed over an id they never typed. The web app's
 * page test mocks the API, so this is where the two halves are driven together.
 */
describe('a second save before the editor reloads', () => {
  /** `prisma.lesson.update` semantics: an undefined field leaves the column alone. */
  function applyUpdate(row: LessonRow, data: Record<string, unknown>): LessonRow {
    const next: Record<string, unknown> = { ...row };
    for (const [key, value] of Object.entries(data)) {
      if (value !== undefined) next[key] = value;
    }
    return next as LessonRow;
  }

  function save(row: LessonRow, body: Record<string, unknown>) {
    const plan = planPaidAccessTransition(row, body as never);
    return { row: applyUpdate(row, plan.data as Record<string, unknown>) };
  }

  it('refuses the retired playback id when the form was not reconciled', () => {
    const first = save(freeMuxLesson(), editorSave());
    expect(first.row.muxPlaybackId).toBeNull();

    // The form as it stood before the API answered - unchanged, because nothing
    // had reconciled it.
    expect(() => save(first.row, editorSave())).toThrow(/video link was retired/);
  });

  it('sends no retired playback id once the form adopts the saved row', () => {
    const first = save(freeMuxLesson(), editorSave());
    const reconciled = lessonEditorFieldsAfterSave(first.row);

    // Exactly what the editor builds from its form: blank is sent as null.
    const secondBody = editorSave({
      accessLevel: reconciled.accessLevel,
      videoProvider: reconciled.videoProvider,
      muxAssetId: reconciled.muxAssetId || null,
      muxPlaybackId: reconciled.muxPlaybackId || null,
    });

    expect(secondBody.muxPlaybackId).toBeNull();

    const second = save(first.row, secondBody);

    expect(second.row.muxPlaybackId).toBeNull();
    expect(second.row.accessLevel).toBe(AccessLevel.PAID);
  });
});

/**
 * Sequences of PATCH bodies through the real controller, request schema and
 * service, against one stored row, so nothing the lesson editor guards is in the
 * way. `mux-ingestion.db.test.ts` drives the same rules against Postgres.
 */
describe('PATCH /admin/lessons/:id, one save after another', () => {
  function lessonApi(initial: Partial<LessonRow> = {}) {
    const row: Record<string, unknown> = { id: 'lesson-1', tags: [], ...freeMuxLesson(initial) };
    const read = async () => ({ ...row });
    const prisma = {
      client: {
        lesson: {
          findUnique: read,
          findUniqueOrThrow: read,
          // Prisma reads an undefined field as "leave this column alone".
          update: async ({ data }: { data: Record<string, unknown> }) => {
            for (const [key, value] of Object.entries(data)) {
              if (value !== undefined) row[key] = value;
            }
            return { ...row };
          },
        },
      },
    } as unknown as PrismaService;
    const controller = new AdminController(new AdminService(prisma), null as never);

    return { row, patch: (body: object) => controller.updateLesson('lesson-1', body) };
  }

  /** The refusal exactly as the lesson editor receives it. */
  async function refusal(save: Promise<unknown>) {
    const error = await save.then(
      () => null,
      (reason: unknown) => reason,
    );
    expect(error).toBeInstanceOf(BadRequestException);
    return (error as BadRequestException).message;
  }

  const RETIRED =
    "This lesson's old video link was retired because it was in use while the lesson was free, " +
    'and it cannot be restored while the lesson is premium. Upload the video again to get a new ' +
    'link, or change Access level back to Free lesson to use the old one.';
  const NO_IDENTIFIER =
    'A lesson that uses Mux as its video source needs a Mux playback ID or a Mux asset ID, and ' +
    'this save would leave it with neither. Enter one of them, or change Video source to No ' +
    'video source.';

  it('refuses to put the retired link back on the paid lesson, and says why', async () => {
    const { row, patch } = lessonApi();
    await patch({ accessLevel: 'PAID', muxPlaybackId: PUBLIC_PLAYBACK_ID });
    const afterFlip = { ...row };

    expect(await refusal(patch(editorSave()))).toBe(RETIRED);
    // With no access level in the body the stored one decides.
    expect(await refusal(patch({ muxPlaybackId: PUBLIC_PLAYBACK_ID }))).toBe(RETIRED);
    expect(await refusal(patch({ muxPlaybackId: ` ${PUBLIC_PLAYBACK_ID} ` }))).toBe(RETIRED);
    expect(row).toEqual(afterFlip);
  });

  it('gives the link back once the lesson is free, and retires it again when it is paid', async () => {
    const { row, patch } = lessonApi();
    await patch({ accessLevel: 'PAID' });

    await patch({ accessLevel: 'FREE', muxPlaybackId: PUBLIC_PLAYBACK_ID });
    expect(row).toMatchObject({ accessLevel: 'FREE', muxPlaybackId: PUBLIC_PLAYBACK_ID });

    const saved = await patch(editorSave());
    expect(saved.muxPlaybackIdClearedForPaidAccess).toBe(true);
    expect(row).toMatchObject({ accessLevel: 'PAID', muxPlaybackId: null });
    expect(await refusal(patch({ muxPlaybackId: PUBLIC_PLAYBACK_ID }))).toBe(RETIRED);
  });

  it('refuses a flip to paid that brings a retired link with it', async () => {
    const { row, patch } = lessonApi();
    await patch({ accessLevel: 'PAID' });
    await patch({ accessLevel: 'FREE' });

    expect(await refusal(patch(editorSave()))).toBe(RETIRED);
    expect(row.accessLevel).toBe('FREE');
  });

  it('refuses a flip to paid that sends a padded copy of the link it retires', async () => {
    const { row, patch } = lessonApi();

    expect(await refusal(patch(editorSave({ muxPlaybackId: `${PUBLIC_PLAYBACK_ID} ` })))).toBe(
      RETIRED,
    );
    expect(row.accessLevel).toBe('FREE');
  });

  it('retires a link replaced by the save that made the lesson paid', async () => {
    const { row, patch } = lessonApi();
    await patch({ accessLevel: 'PAID', muxPlaybackId: SIGNED_PLAYBACK_ID });

    expect(await refusal(patch({ muxPlaybackId: PUBLIC_PLAYBACK_ID }))).toBe(RETIRED);
    expect(row.muxPlaybackId).toBe(SIGNED_PLAYBACK_ID);
  });

  it.each([null, 'secondFreePlaybackId000000000001'])(
    'retires a link the lesson lost while it was still free (replaced by %s)',
    async (replacement) => {
      const { patch } = lessonApi();
      await patch({ muxPlaybackId: replacement });
      await patch({ accessLevel: 'PAID' });

      expect(await refusal(patch({ muxPlaybackId: PUBLIC_PLAYBACK_ID }))).toBe(RETIRED);
    },
  );

  it('remembers every retired link, not only the last one', async () => {
    const { patch } = lessonApi();
    await patch({ accessLevel: 'PAID' });
    await patch({ accessLevel: 'FREE', muxPlaybackId: 'secondFreePlaybackId000000000001' });
    await patch({ accessLevel: 'PAID' });

    for (const muxPlaybackId of [PUBLIC_PLAYBACK_ID, 'secondFreePlaybackId000000000001']) {
      expect(await refusal(patch({ muxPlaybackId }))).toBe(RETIRED);
    }
  });

  it('accepts a new link on the paid lesson, and an old paid-only link again', async () => {
    const { row, patch } = lessonApi();
    await patch({ accessLevel: 'PAID' });
    await patch({ muxPlaybackId: SIGNED_PLAYBACK_ID });
    await patch({ muxPlaybackId: 'secondSignedPlaybackId0000000001' });
    await patch({ muxPlaybackId: SIGNED_PLAYBACK_ID });

    expect(row.muxPlaybackId).toBe(SIGNED_PLAYBACK_ID);
  });

  it('refuses a save that leaves a Mux lesson with neither identifier, and says what to do', async () => {
    const { row, patch } = lessonApi({ muxAssetId: null });
    const before = { ...row };

    expect(await refusal(patch({ accessLevel: 'PAID', muxPlaybackId: null }))).toBe(NO_IDENTIFIER);
    // Blank is stored as null, so it is the same save.
    expect(await refusal(patch({ accessLevel: 'PAID', muxPlaybackId: '' }))).toBe(NO_IDENTIFIER);
    expect(await refusal(patch({ muxPlaybackId: null }))).toBe(NO_IDENTIFIER);
    expect(row).toEqual(before);
  });

  it('accepts an explicit null on the flip when the asset id remains, and still retires the link', async () => {
    const { row, patch } = lessonApi();
    await patch({ accessLevel: 'PAID', muxPlaybackId: null });

    expect(row).toMatchObject({ accessLevel: 'PAID', videoProvider: 'MUX', muxPlaybackId: null });
    expect(await refusal(patch({ muxPlaybackId: PUBLIC_PLAYBACK_ID }))).toBe(RETIRED);
  });
});
