import { AccessLevel } from '@diaz/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LessonVideoStateNote } from '@/components/lesson-video-state';

// Rendered through LessonVideoStateNote, which is how both admin surfaces show it.
function renderNote(accessLevel: AccessLevel, muxPlaybackId: string | null = null) {
  return renderToStaticMarkup(
    <LessonVideoStateNote
      className="note"
      lesson={{
        accessLevel,
        muxUploadId: null,
        muxVideoError: null,
        muxAssetId: 'asset-1',
        muxPlaybackId,
        youtubeVideoId: null,
      }}
    />,
  );
}

describe('the awaiting-playback note', () => {
  it('tells staff a premium lesson needs a signed-only asset', () => {
    const html = renderNote(AccessLevel.PAID);

    expect(html).toContain('No playback ID yet.');
    expect(html).toContain('A premium lesson needs a signed-only asset');
    expect(html).not.toContain('A free lesson');
  });

  it('tells staff a free lesson needs a public playback ID', () => {
    const html = renderNote(AccessLevel.FREE);

    expect(html).toContain('No playback ID yet.');
    expect(html).toContain('asset carrying a public playback ID');
    expect(html).not.toContain('A premium lesson');
  });

  it('is gone once the playback ID has arrived', () => {
    expect(renderNote(AccessLevel.PAID, 'a1B2c3D4e5F6g7H8i9')).toBe('');
  });
});
