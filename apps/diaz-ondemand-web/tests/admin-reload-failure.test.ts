// @vitest-environment jsdom
import { act, createElement, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const apiFetch = vi.hoisted(() => vi.fn());
const params = vi.hoisted(() => ({ id: '' }));
vi.mock('@/lib/api-client', () => ({ useApiClient: () => apiFetch }));
vi.mock('next/navigation', () => ({ useParams: () => params }));
vi.mock('@/components/app-shell', () => ({
  AppShell: ({ children }: { children: unknown }) => children,
}));

import AdminCourseDetailPage from '../app/admin/courses/[id]/page';
import AdminMemberPage from '../app/admin/members/[id]/page';
import AdminProgramDetailPage from '../app/admin/programs/[id]/page';
import AdminProgramsPage from '../app/admin/programs/page';
import { ApiError } from '../lib/api-shared';

const STALE = 'This page could not be refreshed, so it may be out of date.';
const lesson = (id: string, title: string, orderIndex: number) => ({
  id,
  title,
  orderIndex,
  accessLevel: 'FREE',
  videoProvider: 'NONE',
  muxAssetId: null,
  muxPlaybackId: null,
  youtubeVideoId: null,
  isPublished: false,
  curriculum: null,
});
const storedPrograms = () => [
  {
    id: 'program-1',
    title: 'Guard Basics',
    description: 'Frames first.',
    discipline: 'BJJ',
    isFeaturedDemo: false,
    isPublished: false,
    courses: [
      {
        id: 'course-1',
        title: 'Closed Guard',
        isPublished: false,
        lessons: [lesson('lesson-1', 'Posture', 1), lesson('lesson-2', 'Breaking', 2)],
      },
    ],
  },
];
const storedMember = {
  id: 'member-1',
  clerkUserId: 'user_member',
  role: 'STUDENT',
  access: { kind: 'none' },
  hasAccess: false,
  stripeAccess: null,
  canRemove: false,
  accessAfterRemove: null,
  accessVersion: 'v1',
  subscriptions: [],
  history: [],
};

let root: Root;
let container: HTMLElement;
let reload: () => Promise<unknown>;
let save: (path: string, body: Record<string, unknown>) => Promise<unknown>;

const failToFetch = async () => {
  throw new TypeError('Failed to fetch');
};
const refuse = (status: number, message: string) => async () => {
  throw new ApiError('Refused', status, JSON.stringify({ message }));
};
const text = () => container.textContent ?? '';
const alerts = () =>
  [...container.querySelectorAll('[role="alert"]')].map((entry) => entry.textContent);
const button = (label: string) =>
  [...container.querySelectorAll('button')].find((entry) => entry.textContent === label)!;
const click = (label: string) => act(async () => button(label).click());
const field = (selector: string) =>
  container.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!;
const type = (selector: string, value: string) =>
  act(async () => {
    const input = field(selector);
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
const open = (page: ComponentType, id = '') => {
  params.id = id;
  return act(async () => root.render(createElement(page)));
};

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  reload = async () => storedPrograms();
  save = async (_path, body) => body;
  apiFetch.mockReset().mockImplementation((path: string, init?: RequestInit) => {
    if (path === '/me') return Promise.resolve({ role: 'ADMIN' });
    if (!init?.method) return reload();
    return save(path, JSON.parse(String(init.body)));
  });
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe('programs list', () => {
  it('confirms the new program and keeps the form when the reload fails', async () => {
    save = async (_path, body) => ({ ...body, id: 'program-2' });
    await open(AdminProgramsPage);
    await type('#program-title', 'Half Guard');
    reload = failToFetch;
    await click('Create program');

    expect(text()).toContain('Program created.');
    expect(text()).toContain('2 programs');
    expect(text()).toContain('Half Guard');
    expect(field('#program-title').value).toBe('');
    expect(alerts()).toEqual([expect.stringContaining(STALE)]);
  });

  it('keeps the refusal, the typed title and the notice when the reload failed too', async () => {
    save = async (_path, body) => ({ ...body, id: 'program-2' });
    await open(AdminProgramsPage);
    await type('#program-title', 'Half Guard');
    reload = failToFetch;
    await click('Create program');
    save = failToFetch;
    await type('#program-title', 'Open Guard');
    await click('Create program');
    await click('Try again');

    expect(alerts()).toEqual([
      expect.stringContaining(STALE),
      'Program could not be created right now. Try again.',
    ]);
    expect(text()).not.toContain('Program created.');
    expect(field('#program-title').value).toBe('Open Guard');
  });

  it('replaces the page when the first load fails', async () => {
    reload = failToFetch;
    await open(AdminProgramsPage);

    expect(text()).toContain('Programs could not be loaded right now.');
    expect(container.querySelector('form')).toBeNull();
  });

  it('says the area needs admin access when the first load is refused', async () => {
    reload = refuse(403, 'Forbidden');
    await open(AdminProgramsPage);

    expect(text()).toContain('You do not have admin access for this area.');
  });
});

describe('program detail', () => {
  it('shows what was saved beside the notice when the reload fails', async () => {
    await open(AdminProgramDetailPage, 'program-1');
    await type('#program-title', 'Guard Retention');
    reload = failToFetch;
    await click('Save program');

    expect(text()).toContain('Program details saved.');
    expect(container.querySelector('h1')?.textContent).toBe('Guard Retention');
    expect(alerts()).toEqual([expect.stringContaining(STALE)]);
  });

  it('shows the new course and the new published state when the reload fails', async () => {
    save = async (path, body) =>
      path === '/admin/courses' ? { ...body, id: 'course-2' } : { ...body };
    await open(AdminProgramDetailPage, 'program-1');
    reload = failToFetch;
    await type('#new-course-title', 'Sweeps');
    await click('Add course');

    expect(text()).toContain('Course created.');
    expect(text()).toContain('Sweeps');

    await click('Publish program');

    expect(text()).toContain('Program published.');
    expect(button('Move to draft')).toBeDefined();
  });

  it('keeps an unsaved edit through another save and a retry that works', async () => {
    await open(AdminProgramDetailPage, 'program-1');
    await type('#program-title', 'Guard Retention');
    reload = failToFetch;
    await click('Publish program');
    reload = async () => [
      { ...storedPrograms()[0], isPublished: true, description: 'Changed elsewhere.' },
    ];
    await click('Try again');

    expect(alerts()).toEqual([]);
    expect(text()).toContain('Program published.');
    expect(field('#program-title').value).toBe('Guard Retention');
    expect(field('#program-description').value).toBe('Changed elsewhere.');
  });

  it('shows the refusal beside the notice when the reload failed too', async () => {
    await open(AdminProgramDetailPage, 'program-1');
    reload = failToFetch;
    await click('Publish program');
    save = refuse(404, 'Program not found');
    await click('Save program');
    await click('Try again');

    expect(alerts()).toEqual([expect.stringContaining(STALE), 'Program not found']);
    expect(text()).not.toContain('Program published.');
  });

  it('says the program could not be loaded when the first load fails', async () => {
    reload = failToFetch;
    await open(AdminProgramDetailPage, 'program-1');

    expect(text()).toContain('This program could not be loaded right now.');
    expect(container.querySelector('form')).toBeNull();
  });
});

describe('course detail', () => {
  const lessonOrder = () =>
    ['Posture', 'Breaking'].sort((left, right) => text().indexOf(left) - text().indexOf(right));

  it('shows the new lesson and the new published state when the reload fails', async () => {
    save = async (path, body) =>
      path === '/admin/lessons' ? { ...body, id: 'lesson-3' } : { ...body };
    await open(AdminCourseDetailPage, 'course-1');
    reload = failToFetch;
    await type('#new-lesson-title', 'Armbar');
    await click('Add lesson');

    expect(text()).toContain('Lesson created.');
    expect(text()).toContain('Armbar');
    expect(alerts()).toEqual([expect.stringContaining(STALE)]);

    await click('Publish course');

    expect(text()).toContain('Course published.');
    expect(button('Move to draft')).toBeDefined();
  });

  it('shows the new lesson order when the reload fails', async () => {
    await open(AdminCourseDetailPage, 'course-1');
    reload = failToFetch;
    await act(async () =>
      [...container.querySelectorAll('button')]
        .filter((entry) => entry.textContent === 'Down')[0]!
        .click(),
    );

    expect(text()).toContain('Lesson order updated.');
    expect(lessonOrder()).toEqual(['Breaking', 'Posture']);
  });

  it.each(['lesson-1', 'lesson-2'])(
    'sends the whole swap again after only the save of %s was refused',
    async (refusedId) => {
      const stored: Record<string, unknown> = { 'lesson-1': 1, 'lesson-2': 2 };
      const store = async (path: string, body: Record<string, unknown>) => {
        stored[path.split('/').pop()!] = body.orderIndex;
        return body;
      };
      save = (path, body) =>
        path.endsWith(refusedId) ? refuse(500, 'Try later')() : store(path, body);
      await open(AdminCourseDetailPage, 'course-1');
      reload = failToFetch;
      await click('Down');

      expect(alerts()).toEqual(['Try later']);
      expect(text()).not.toContain('Lesson order updated.');
      expect(lessonOrder()).toEqual(['Posture', 'Breaking']);

      save = store;
      await click('Down');

      expect(stored).toEqual({ 'lesson-1': 2, 'lesson-2': 1 });
      expect(text()).toContain('Lesson order updated.');
      expect(lessonOrder()).toEqual(['Breaking', 'Posture']);
    },
  );

  it('shows the refusal beside the notice, and keeps the typed title', async () => {
    await open(AdminCourseDetailPage, 'course-1');
    reload = failToFetch;
    await click('Publish course');
    save = failToFetch;
    await type('#new-lesson-title', 'Armbar');
    await click('Add lesson');
    await click('Try again');

    expect(alerts()).toEqual([expect.stringContaining(STALE), 'Lesson could not be created.']);
    expect(text()).not.toContain('Course published.');
    expect(field('#new-lesson-title').value).toBe('Armbar');
  });

  it('says the course could not be loaded when the first load fails', async () => {
    reload = failToFetch;
    await open(AdminCourseDetailPage, 'course-1');

    expect(text()).toContain('This course could not be loaded right now.');
    expect(container.querySelector('form')).toBeNull();
  });
});

describe('member detail', () => {
  const refusal = 'This member has changed since you opened this page.';
  const grant = async () => {
    await click('Grant access');
    await click('Confirm');
  };

  beforeEach(() => {
    reload = async () => storedMember;
  });

  it('keeps the reason for a 409 and the member when the reload fails', async () => {
    save = refuse(409, refusal);
    await open(AdminMemberPage, 'member-1');
    reload = failToFetch;
    await grant();

    expect(alerts()).toEqual([expect.stringContaining(STALE), refusal]);
    expect(text()).toContain('user_member');
  });

  it('keeps the reason once a retry works, and closes an open confirmation', async () => {
    save = refuse(409, refusal);
    await open(AdminMemberPage, 'member-1');
    reload = failToFetch;
    await grant();
    await click('Grant access');
    reload = async () => ({ ...storedMember, accessVersion: 'v2' });
    await click('Try again');

    expect(alerts()).toEqual([refusal]);
    expect(button('Confirm')).toBeUndefined();
  });

  it('drops the notice when a save answers with the member as they now stand', async () => {
    save = refuse(409, refusal);
    await open(AdminMemberPage, 'member-1');
    reload = failToFetch;
    await grant();
    save = async () => ({ ...storedMember, hasAccess: true });
    await grant();

    expect(text()).toContain('Access granted.');
    expect(alerts()).toEqual([]);
  });

  it('ignores a retry that answers after a newer save', async () => {
    save = refuse(409, refusal);
    await open(AdminMemberPage, 'member-1');
    reload = failToFetch;
    await grant();
    let answer = (_member: unknown) => {};
    reload = () => new Promise((resolve) => (answer = resolve));
    await click('Try again');
    save = async () => ({ ...storedMember, hasAccess: true });
    await grant();
    await act(async () => answer(storedMember));

    expect(text()).toContain('Premium access');
  });

  it('replaces the page when the first load fails', async () => {
    reload = failToFetch;
    await open(AdminMemberPage, 'member-1');

    expect(text()).toContain('This member could not be loaded right now.');
    expect(button('Grant access')).toBeUndefined();
  });
});
