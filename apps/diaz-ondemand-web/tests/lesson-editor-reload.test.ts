// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api-client', () => ({ useApiClient: () => apiFetch }));
vi.mock('next/navigation', () => ({ useParams: () => ({ id: 'lesson-1' }) }));
vi.mock('@/components/app-shell', () => ({
  AppShell: ({ children }: { children: unknown }) => children,
}));

import AdminLessonDetailPage from '../app/admin/lessons/[id]/page';

const storedLesson = {
  id: 'lesson-1',
  title: 'Frame Fundamentals',
  description: '',
  accessLevel: 'FREE',
  videoProvider: 'MUX',
  muxAssetId: 'asset-1',
  muxPlaybackId: 'playback-1',
  youtubeVideoId: null,
  durationSeconds: 60,
  isPublished: false,
};

let row: typeof storedLesson | Record<string, unknown>;
let catalogueFails: boolean;
let root: Root;
let container: HTMLElement;

const catalogue = () => [
  { id: 'program-1', discipline: 'BJJ', courses: [{ id: 'course-1', lessons: [row] }] },
];
const holdNextRequest = () => {
  const held = { answer: (_value: unknown) => {}, fail: (_error: Error) => {} };
  apiFetch.mockImplementationOnce(
    () =>
      new Promise((resolve, reject) => {
        held.answer = resolve;
        held.fail = reject;
      }),
  );
  return held;
};
const text = () => container.textContent ?? '';
const alertText = () => container.querySelector('[role="alert"]')?.textContent ?? null;
const accessLevel = () => container.querySelector<HTMLSelectElement>('#lesson-access-level')!;
const button = (label: string) =>
  [...container.querySelectorAll('button')].find((entry) => entry.textContent === label)!;
const click = (label: string) => act(async () => button(label).click());

const chooseAccessLevel = (value: string) =>
  act(async () => {
    accessLevel().value = value;
    accessLevel().dispatchEvent(new Event('change', { bubbles: true }));
  });

const titleInput = () => container.querySelector<HTMLInputElement>('#lesson-title')!;
const typeTitle = (value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
      titleInput(),
      value,
    );
    titleInput().dispatchEvent(new Event('input', { bubbles: true }));
  });

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  row = { ...storedLesson };
  catalogueFails = false;
  apiFetch.mockReset().mockImplementation(async (path: string, init?: RequestInit) => {
    if (path === '/admin/programs') {
      if (catalogueFails) throw new TypeError('Failed to fetch');
      return catalogue();
    }
    if (init?.method !== 'PATCH') return row;

    const sent = JSON.parse(String(init.body)) as Record<string, unknown>;
    const cleared =
      row.accessLevel === 'FREE' && sent.accessLevel === 'PAID' && Boolean(row.muxPlaybackId);
    row = { ...row, ...sent, ...(cleared ? { muxPlaybackId: null } : {}) };
    return { ...row, muxPlaybackIdClearedForPaidAccess: cleared };
  });
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const open = () => act(async () => root.render(createElement(AdminLessonDetailPage)));

describe('lesson editor when the reload after a save fails', () => {
  it('keeps the cleared playback ID notice and the form, and reports the failed reload', async () => {
    await open();
    await chooseAccessLevel('PAID');
    catalogueFails = true;
    await click('Save lesson');

    expect(row).toMatchObject({ accessLevel: 'PAID', muxPlaybackId: null });
    expect(text()).toContain('Lesson saved as premium, and the Mux playback ID was cleared.');
    expect(text()).toContain('Redeliver video.asset.ready from the Mux dashboard first');
    expect(accessLevel().value).toBe('PAID');
    expect(alertText()).toContain('could not be refreshed');
  });

  it('drops the banner and keeps the save status once a retry succeeds', async () => {
    await open();
    await chooseAccessLevel('PAID');
    catalogueFails = true;
    await click('Save lesson');
    catalogueFails = false;
    await click('Try again');

    expect(alertText()).toBeNull();
    expect(text()).toContain('Lesson saved as premium, and the Mux playback ID was cleared.');
  });

  it('saves the video Mux restored before the retry, and keeps an unsaved edit', async () => {
    await open();
    await chooseAccessLevel('PAID');
    catalogueFails = true;
    await click('Save lesson');
    row = { ...row, muxPlaybackId: 'playback-2', durationSeconds: 95 };
    await typeTitle('Frames and Posts');
    catalogueFails = false;
    await click('Try again');

    expect(titleInput().value).toBe('Frames and Posts');

    await click('Save lesson');

    expect(row).toMatchObject({
      title: 'Frames and Posts',
      accessLevel: 'PAID',
      muxPlaybackId: 'playback-2',
      durationSeconds: 95,
    });
  });

  it('ignores a reload that answers after a newer save', async () => {
    await open();
    catalogueFails = true;
    await click('Publish lesson');
    catalogueFails = false;
    const retry = holdNextRequest();
    const beforeSave = catalogue();
    await click('Try again');
    await chooseAccessLevel('PAID');
    await click('Save lesson');
    await act(async () => retry.answer(beforeSave));

    expect(accessLevel().value).toBe('PAID');
    expect(container.querySelector<HTMLInputElement>('#mux-playback-id')!.value).toBe('');
  });

  it('keeps the banner when a reload asked before the failed one answers late', async () => {
    await open();
    catalogueFails = true;
    await click('Publish lesson');
    const retry = holdNextRequest();
    const beforeSave = catalogue();
    await click('Try again');
    await click('Save lesson');
    await act(async () => retry.answer(beforeSave));

    expect(alertText()).toContain('could not be refreshed');
  });

  it('applies the newest of two overlapping retries, whichever answers first', async () => {
    await open();
    catalogueFails = true;
    await click('Publish lesson');
    const older = holdNextRequest();
    const beforeWebhook = catalogue();
    await click('Try again');
    row = { ...row, durationSeconds: 95 };
    const newer = holdNextRequest();
    await click('Try again');
    await act(async () => older.answer(beforeWebhook));
    await act(async () => newer.answer(catalogue()));

    expect(container.querySelector<HTMLInputElement>('#lesson-duration-seconds')!.value).toBe('95');
    expect(alertText()).toBeNull();
  });

  it('does not raise the banner for an older retry that fails after a newer one', async () => {
    await open();
    catalogueFails = true;
    await click('Publish lesson');
    const older = holdNextRequest();
    await click('Try again');
    catalogueFails = false;
    await click('Try again');
    await act(async () => older.fail(new TypeError('Failed to fetch')));

    expect(alertText()).toBeNull();
  });

  it('sends an access level changed back after the failed reload', async () => {
    await open();
    await chooseAccessLevel('PAID');
    catalogueFails = true;
    await click('Save lesson');
    await chooseAccessLevel('FREE');
    await click('Save lesson');

    expect(row).toMatchObject({ accessLevel: 'FREE' });
  });

  it('shows the new published state beside the publish status', async () => {
    await open();
    catalogueFails = true;
    await click('Publish lesson');

    expect(text()).toContain('Lesson published.');
    expect(button('Move to draft')).toBeDefined();
  });

  it('still replaces the page when the first load fails', async () => {
    catalogueFails = true;
    await open();

    expect(text()).toContain('Lesson editor unavailable');
    expect(container.querySelector('form')).toBeNull();
  });
});
