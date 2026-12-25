// @vitest-environment jsdom
import { AccessLevel, VideoProvider, type AdminLessonSummary } from '@diaz/shared';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AdminLessonDetailPage from '@/app/admin/lessons/[id]/page';

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));

vi.mock('@/lib/api-client', () => ({ useApiClient: () => apiFetch }));
vi.mock('next/navigation', () => ({ useParams: () => ({ id: 'lesson-1' }) }));

const CLEAR_WARNING = 'Saving will clear the Mux playback ID.';
const YOUTUBE_NOTE = 'Premium does not protect a YouTube video.';

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  apiFetch.mockReset();
  vi.unstubAllGlobals();
});

async function openEditor(video: Partial<AdminLessonSummary>) {
  const lesson = {
    id: 'lesson-1',
    title: 'Closed guard',
    description: null,
    accessLevel: AccessLevel.FREE,
    videoProvider: VideoProvider.NONE,
    muxUploadId: null,
    muxVideoError: null,
    muxAssetId: null,
    muxPlaybackId: null,
    youtubeVideoId: null,
    durationSeconds: null,
    isPublished: true,
    ...video,
  };
  apiFetch.mockResolvedValue([
    { id: 'program-1', discipline: 'BJJ', courses: [{ id: 'course-1', lessons: [lesson] }] },
  ]);
  await act(async () => root.render(<AdminLessonDetailPage />));
}

async function setAccessLevel(accessLevel: AccessLevel) {
  const select = container.querySelector<HTMLSelectElement>('#lesson-access-level')!;
  await act(async () => {
    select.value = accessLevel;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

describe('the lesson editor, before saving', () => {
  it('warns that switching a free Mux lesson to premium clears its playback ID', async () => {
    await openEditor({
      videoProvider: VideoProvider.MUX,
      muxAssetId: 'asset-1',
      muxPlaybackId: 'a1B2c3D4e5F6g7H8i9',
    });
    expect(container.textContent).not.toContain(CLEAR_WARNING);

    await setAccessLevel(AccessLevel.PAID);
    expect(container.textContent).toContain(CLEAR_WARNING);

    await setAccessLevel(AccessLevel.FREE);
    expect(container.textContent).not.toContain(CLEAR_WARNING);
  });

  it('says premium does not protect a YouTube lesson', async () => {
    await openEditor({ videoProvider: VideoProvider.YOUTUBE, youtubeVideoId: 'dQw4w9WgXcQ' });
    expect(container.textContent).not.toContain(YOUTUBE_NOTE);

    await setAccessLevel(AccessLevel.PAID);
    expect(container.textContent).toContain(YOUTUBE_NOTE);
    expect(container.textContent).not.toContain(CLEAR_WARNING);
  });
});
