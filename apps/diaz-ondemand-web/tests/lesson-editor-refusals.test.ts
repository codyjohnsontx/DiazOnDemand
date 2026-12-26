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
import { ApiError } from '../lib/api-shared';

const storedLesson = {
  id: 'lesson-1',
  title: 'Frame Fundamentals',
  description: '',
  accessLevel: 'FREE',
  videoProvider: 'MUX',
  muxAssetId: 'asset-1',
  muxPlaybackId: 'playback-1',
  youtubeVideoId: null,
  durationSeconds: 300,
  isPublished: false,
};

/** What the API answers a refused request with, as `requestApi` throws it. */
const refusedWith = (status: number, message: string) => {
  const detail = JSON.stringify({ message, error: 'Refused', statusCode: status });
  return new ApiError(`${status} ${detail}`, status, detail);
};

let row: Record<string, unknown>;
let refuseSaveWith: ApiError | null;
let root: Root;
let container: HTMLElement;

const text = () => container.textContent ?? '';
const alerts = () => [...container.querySelectorAll('[role="alert"]')];
const saved = () =>
  container.querySelector('p[aria-live="polite"].text-foreground-success')?.textContent ?? null;
const patches = () =>
  apiFetch.mock.calls
    .filter(([, init]) => (init as RequestInit | undefined)?.method === 'PATCH')
    .map(([path, init]) => ({
      path: path as string,
      body: JSON.parse(String((init as RequestInit).body)) as Record<string, unknown>,
    }));
const click = (label: string) =>
  act(async () =>
    [...container.querySelectorAll('button')].find((entry) => entry.textContent === label)!.click(),
  );
const type = (selector: string, value: string) =>
  act(async () => {
    const input = container.querySelector<HTMLInputElement>(selector)!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
const choose = (selector: string, value: string) =>
  act(async () => {
    const select = container.querySelector<HTMLSelectElement>(selector)!;
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  row = { ...storedLesson };
  refuseSaveWith = null;
  apiFetch.mockReset().mockImplementation(async (path: string, init?: RequestInit) => {
    if (path === '/admin/programs') {
      return [
        { id: 'program-1', discipline: 'BJJ', courses: [{ id: 'course-1', lessons: [row] }] },
      ];
    }
    if (init?.method !== 'PATCH') return row;
    if (refuseSaveWith) throw refuseSaveWith;

    row = { ...row, ...(JSON.parse(String(init.body)) as Record<string, unknown>) };
    return { ...row, muxPlaybackIdClearedForPaidAccess: false };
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

describe('a lesson length that is not a number of seconds', () => {
  it.each(['5 min', '90.5', '-30', '1e3'])(
    'refuses %s and keeps the stored length',
    async (typed) => {
      await open();
      await type('#lesson-duration-seconds', typed);
      await click('Save lesson');

      expect(patches()).toEqual([]);
      expect(row.durationSeconds).toBe(300);
      expect(alerts().map((entry) => entry.textContent)).toEqual([
        'Duration seconds must be a whole number, such as 300. Leave it empty for no length.',
      ]);
      expect(text()).not.toContain('Lesson saved.');
    },
  );

  it('still saves an empty length as no length', async () => {
    await open();
    await type('#lesson-duration-seconds', '  ');
    await click('Save lesson');

    expect(patches().map((entry) => entry.body.durationSeconds)).toEqual([null]);
    expect(saved()).toBe('Lesson saved.');
    expect(alerts()).toEqual([]);
  });

  it('saves a whole number as the length', async () => {
    await open();
    await type('#lesson-duration-seconds', ' 420 ');
    await click('Save lesson');

    expect(row.durationSeconds).toBe(420);
    expect(saved()).toBe('Lesson saved.');
  });
});

describe('a save the lesson editor could not make', () => {
  it('shows what the API refused as an error, announced at once, and not as a save', async () => {
    await open();
    refuseSaveWith = refusedWith(400, 'Enter a title.');
    await click('Save lesson');

    const refusal = container.querySelector('[role="alert"]')!;
    expect(refusal.textContent).toBe('Lesson could not be saved. Enter a title.');
    expect(refusal.className).toContain('text-foreground-critical');
    expect(refusal.getAttribute('aria-live')).toBe('assertive');
    expect(saved()).toBeNull();
  });

  it('takes "Lesson saved." away when the next save is refused', async () => {
    await open();
    await click('Save lesson');
    expect(saved()).toBe('Lesson saved.');

    refuseSaveWith = refusedWith(400, 'Enter the length as a whole number of seconds.');
    await click('Save lesson');

    expect(saved()).toBeNull();
    expect(alerts().map((entry) => entry.textContent)).toEqual([
      'Lesson could not be saved. Enter the length as a whole number of seconds.',
    ]);
  });

  it('takes the refusal away when the next save goes through', async () => {
    await open();
    refuseSaveWith = refusedWith(400, 'Enter a title.');
    await click('Save lesson');
    refuseSaveWith = null;
    await click('Save lesson');

    expect(alerts()).toEqual([]);
    expect(saved()).toBe('Lesson saved.');
  });

  it('shows a save it stopped before sending as an error too', async () => {
    await open();
    await choose('#video-provider', 'YOUTUBE');
    await click('Save lesson');

    expect(patches()).toEqual([]);
    expect(alerts().map((entry) => entry.textContent)).toEqual([
      'YouTube video ID is required when the lesson uses YouTube.',
    ]);
    expect(saved()).toBeNull();
  });

  it('shows a refused publish as an error', async () => {
    await open();
    refuseSaveWith = refusedWith(400, 'This video is already on a premium lesson.');
    await click('Publish lesson');

    expect(alerts().map((entry) => entry.textContent)).toEqual([
      'Lesson could not be updated. This video is already on a premium lesson.',
    ]);
    expect(saved()).toBeNull();
  });
});

describe('a lesson editor that could not load', () => {
  it('tells someone without admin access so, in a sentence', async () => {
    apiFetch.mockReset().mockRejectedValue(refusedWith(403, 'Forbidden resource'));
    await open();

    expect(text()).toBe('Lesson editor unavailableYou do not have admin access for this area.');
  });

  it('never prints the status or the body of any other failure', async () => {
    apiFetch.mockReset().mockRejectedValue(refusedWith(500, 'Internal server error'));
    await open();

    expect(text()).toBe('Lesson editor unavailableLesson editor could not be loaded right now.');
  });
});
