import { describe, expect, it } from 'vitest';
import { AccessLevel, VideoProvider } from './enums.js';
import {
  formatVideoRemedy,
  missingMuxIdentifierRemedy,
  muxAssetRefusal,
  POLLING_EXPIRED_REMEDIES,
  PREMIUM_WARNINGS,
  premiumClearStatus,
  UNSAVED_YOUTUBE_REMEDY,
  unsavedAccessLevelRemedy,
  videoRemedy,
  youTubeToMuxRemedy,
  type VideoRemedy,
} from './video-remedy.js';
import { LessonVideoState, resolveLessonVideoState } from './video-source.js';

const present = [false, true];

/** Every row the database can hold: a lesson never stores both playback identifiers. */
const rows = Object.values(AccessLevel).flatMap((accessLevel) =>
  present.flatMap((asset) =>
    present.flatMap((upload) =>
      present.flatMap((error) =>
        (['none', 'mux', 'youtube'] as const).map((video) => ({
          accessLevel,
          muxAssetId: asset ? 'asset-1' : null,
          muxUploadId: upload ? 'upload-1' : null,
          muxVideoError: error ? 'Mux could not process the video.' : null,
          muxPlaybackId: video === 'mux' ? 'a1B2c3D4e5F6g7H8i9' : null,
          youtubeVideoId: video === 'youtube' ? 'M7lc1UVf-VE' : null,
        })),
      ),
    ),
  ),
);

const name = (row: (typeof rows)[number]) =>
  [
    row.accessLevel,
    row.muxPlaybackId ? 'mux video' : row.youtubeVideoId ? 'youtube video' : 'no video',
    row.muxAssetId ? 'asset' : 'no asset',
    row.muxUploadId ? 'upload' : 'no upload',
    row.muxVideoError ? 'error' : 'no error',
  ].join(', ');

function expectShape({ rule, shortcut, fallback }: VideoRemedy) {
  expect(rule).not.toBe('');
  if (shortcut !== null) expect(shortcut).toMatch(/\bif\b/i);
  expect(fallback).not.toBe('');
  expect(fallback).not.toMatch(/\b(if|otherwise|unless)\b/i);
}

const UPLOAD_AGAIN = {
  PAID: 'Upload the video again in the lesson editor, which creates an asset with a signed-only playback policy.',
  FREE: 'Upload the video again in the lesson editor, which creates an asset with a public playback policy.',
};

describe('videoRemedy', () => {
  it('covers every video state', () => {
    expect(new Set(rows.map((row) => resolveLessonVideoState(row).state))).toEqual(
      new Set(Object.values(LessonVideoState)),
    );
  });

  it.each(rows.map((row) => [name(row), row] as const))('%s', (_name, row) => {
    const remedy = videoRemedy(row);
    const { state } = resolveLessonVideoState(row);
    const pending = state === LessonVideoState.FAILED || state === LessonVideoState.UPLOADING;

    expectShape(remedy);

    if (row.youtubeVideoId) {
      // No upload control on a YouTube lesson, so no remedy may start with one.
      expect(remedy.fallback).toMatch(pending ? /^Save the lesson/ : /No video source.*and save/);
    } else if (pending) {
      expect(remedy.fallback).toContain('hoose the file again in the lesson editor');
    } else {
      expect(remedy.fallback).toBe(UPLOAD_AGAIN[row.accessLevel]);
      expect(remedy.shortcut).toContain(
        row.muxAssetId ? 'if the stored asset' : 'paste its asset ID and save',
      );
      expect(remedy.shortcut).toContain(
        row.accessLevel === AccessLevel.PAID ? 'signed-only' : 'public playback ID',
      );
    }
  });
});

describe('formatVideoRemedy', () => {
  it('offers the fallback as an alternative to a shortcut, and alone without one', () => {
    const remedy = { rule: 'Rule.', shortcut: 'Try this if it fits.', fallback: 'Do that.' };

    expect(formatVideoRemedy(remedy)).toBe('Rule. Try this if it fits. Or do that.');
    expect(formatVideoRemedy({ ...remedy, shortcut: null })).toBe('Rule. Do that.');
  });
});

describe('muxAssetRefusal', () => {
  it.each([
    [AccessLevel.PAID, 'PUBLIC', 'has a public playback id'],
    [AccessLevel.PAID, 'SIGNED_ONLY', null],
    [AccessLevel.PAID, 'NONE', 'has no signed playback id'],
    [AccessLevel.FREE, 'PUBLIC', null],
    [AccessLevel.FREE, 'SIGNED_ONLY', 'has no public playback id'],
    [AccessLevel.FREE, 'NONE', 'has no public playback id'],
  ] as const)('%s lesson, %s asset: %s', (accessLevel, policy, problem) => {
    const refusal = muxAssetRefusal(accessLevel, policy);

    expect(refusal?.problem ?? null).toBe(problem);
    if (refusal) {
      expectShape(refusal.remedy);
      expect(refusal.remedy.shortcut).toBeNull();
      expect(refusal.remedy.fallback).toBe(UPLOAD_AGAIN[accessLevel]);
    }
  });
});

describe('youTubeToMuxRemedy', () => {
  it.each(rows.filter((row) => row.youtubeVideoId).map((row) => [name(row), row] as const))(
    '%s',
    (_name, row) => {
      const remedy = youTubeToMuxRemedy(row);

      expectShape(remedy);
      // Saving as Mux is refused without an asset ID, so only a stored one offers it.
      expect(remedy.shortcut !== null).toBe(row.muxAssetId !== null);
      expect(remedy.fallback).toContain('Set Video source to No video source');
    },
  );
});

describe('the texts around a save', () => {
  it('keep the same shape', () => {
    for (const warning of Object.values(PREMIUM_WARNINGS)) {
      if (warning) expectShape(warning);
    }
    expectShape(UNSAVED_YOUTUBE_REMEDY);
    for (const remedy of Object.values(POLLING_EXPIRED_REMEDIES)) expectShape(remedy);
    for (const missing of present) expectShape(unsavedAccessLevelRemedy(missing));
  });

  it('offers an existing asset by the access level being saved', () => {
    const paid = missingMuxIdentifierRemedy(AccessLevel.PAID);
    const free = missingMuxIdentifierRemedy(AccessLevel.FREE);

    expectShape(paid);
    expectShape(free);
    expect(paid.shortcut).toContain('signed-only');
    expect(free.shortcut).toContain('public playback ID');
  });

  it('never asks for a save the editor refuses before an upload', () => {
    expect(unsavedAccessLevelRemedy(false).fallback).toMatch(/^Save the lesson first/);
    expect(unsavedAccessLevelRemedy(true).fallback).toMatch(/No video source.*and save/);
  });

  it('never tells a lesson waiting for its file that Mux is processing it, or to just reload', () => {
    const uploading = POLLING_EXPIRED_REMEDIES[LessonVideoState.UPLOADING];

    expect(formatVideoRemedy(uploading)).not.toMatch(/process/i);
    expect(uploading.fallback).not.toMatch(/reload/i);
    expect(POLLING_EXPIRED_REMEDIES[LessonVideoState.PROCESSING].fallback).toMatch(/reload/i);
  });

  it.each([['asset-1'], [null]])('explain the clear once, before the save (asset %s)', (asset) => {
    const saved = { accessLevel: AccessLevel.PAID, muxAssetId: asset, muxPlaybackId: null };
    const status = premiumClearStatus(saved);

    expect(PREMIUM_WARNINGS[VideoProvider.MUX].rule).toContain('it cannot be recalled');
    expect(status).not.toContain('cannot be recalled');
    // With an asset kept, the waiting note on the same page carries the remedy.
    expect(status.includes(formatVideoRemedy(videoRemedy(saved)))).toBe(asset === null);
    expect(status.includes('under Lesson video')).toBe(asset !== null);
    expect(status.includes('was reset to No video source')).toBe(asset === null);
  });
});
