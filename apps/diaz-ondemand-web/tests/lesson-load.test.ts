import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../lib/api-shared';
import { areMemberActionsAvailable, loadLesson, type ApiFetcher } from '../lib/lesson-load';

const course = { id: 'course-1', programId: 'program-1', lessons: [] };
const programs = [{ id: 'program-1', courses: [] }];
const freeLesson = { id: 'lesson-free', courseId: 'course-1', accessLevel: 'FREE' };
const paidLesson = { id: 'lesson-paid', courseId: 'course-1', accessLevel: 'PAID' };

// The API as a visitor with no session sees it: free content, a 402 for a paid
// lesson, a 401 for anything that belongs to a member.
function anonymousApi(lessons: Record<string, object>): ApiFetcher {
  return vi.fn(async (path: string) => {
    const lessonId = path.match(/^\/lessons\/(.+)$/)?.[1];
    if (lessonId) {
      const lesson = lessons[lessonId];
      if (!lesson) throw new ApiError('404 Not Found', 404, 'Lesson not found');
      if ((lesson as { accessLevel: string }).accessLevel === 'PAID') {
        throw new ApiError('402 Payment Required', 402, 'Premium subscription required');
      }
      return lesson;
    }
    if (path === '/courses/course-1') return course;
    if (path === '/programs') return programs;
    if (path === '/progress' || path === '/favorites') {
      throw new ApiError('401 Unauthorized', 401, 'Missing Bearer token');
    }
    throw new Error(`unexpected request ${path}`);
  }) as unknown as ApiFetcher;
}

// What getToken does while Clerk has not loaded, and forever when Clerk refuses
// the host: it never settles.
const clerkNeverLoads: ApiFetcher = vi.fn(() => new Promise<never>(() => {}));

describe('loadLesson', () => {
  it('loads a free lesson with no session while Clerk has not loaded', async () => {
    const result = await loadLesson('lesson-free', {
      status: 'loading',
      fetchWithSession: clerkNeverLoads,
      fetchWithoutSession: anonymousApi({ 'lesson-free': freeLesson }),
    });

    expect(result).toEqual({
      lesson: freeLesson,
      course,
      programs,
      progress: [],
      favorites: [],
    });
    expect(clerkNeverLoads).not.toHaveBeenCalled();
  });

  it('keeps a paid lesson waiting for auth instead of answering without a session', async () => {
    const fetchWithoutSession = anonymousApi({ 'lesson-paid': paidLesson });

    const result = await loadLesson('lesson-paid', {
      status: 'loading',
      fetchWithSession: clerkNeverLoads,
      fetchWithoutSession,
    });

    expect(result).toBeNull();
    expect(fetchWithoutSession).toHaveBeenCalledTimes(1);
    expect(clerkNeverLoads).not.toHaveBeenCalled();
  });

  it('does not render a paid lesson without a session even if the API served one', async () => {
    const driftedApi = vi.fn(async () => paidLesson) as unknown as ApiFetcher;

    const result = await loadLesson('lesson-paid', {
      status: 'loading',
      fetchWithSession: clerkNeverLoads,
      fetchWithoutSession: driftedApi,
    });

    expect(result).toBeNull();
  });

  it('sends every request with the session once auth has settled', async () => {
    const fetchWithSession = anonymousApi({ 'lesson-free': freeLesson });
    const fetchWithoutSession = vi.fn() as unknown as ApiFetcher;

    const result = await loadLesson('lesson-free', {
      status: 'signed-out',
      fetchWithSession,
      fetchWithoutSession,
    });

    expect(result?.lesson).toEqual(freeLesson);
    expect(result?.progress).toEqual([]);
    expect(result?.favorites).toEqual([]);
    expect(fetchWithSession).toHaveBeenCalledTimes(5);
    expect(fetchWithoutSession).not.toHaveBeenCalled();
  });

  it('leaves the 402 on a paid lesson to the page once auth has settled', async () => {
    await expect(
      loadLesson('lesson-paid', {
        status: 'signed-out',
        fetchWithSession: anonymousApi({ 'lesson-paid': paidLesson }),
        fetchWithoutSession: clerkNeverLoads,
      }),
    ).rejects.toMatchObject({ status: 402 });
  });
});

describe('loadLesson once the member is signed in', () => {
  it("returns the session's progress and favorites exactly as the API answered them", async () => {
    const progress = [
      {
        id: 'progress-1',
        userId: 'member',
        lessonId: 'lesson-free',
        lastPositionSeconds: 200,
        completed: false,
        updatedAt: '2026-12-10T00:00:00.000Z',
      },
      {
        id: 'progress-2',
        userId: 'member',
        lessonId: 'lesson-other',
        lastPositionSeconds: 360,
        completed: true,
        updatedAt: '2026-12-09T00:00:00.000Z',
      },
    ];
    const favorites = [{ id: 'favorite-1', userId: 'member', lessonId: 'lesson-free' }];
    const memberApi = vi.fn(async (path: string) => {
      if (path === '/lessons/lesson-free') return freeLesson;
      if (path === '/courses/course-1') return course;
      if (path === '/programs') return programs;
      if (path === '/progress') return progress;
      if (path === '/favorites') return favorites;
      throw new Error(`unexpected request ${path}`);
    }) as unknown as ApiFetcher;

    const result = await loadLesson('lesson-free', {
      status: 'signed-in',
      fetchWithSession: memberApi,
      fetchWithoutSession: clerkNeverLoads,
    });

    expect(result).toEqual({ lesson: freeLesson, course, programs, progress, favorites });
  });
});

describe('areMemberActionsAvailable', () => {
  it('keeps saving a favorite and marking complete unavailable while Clerk has not loaded', () => {
    expect(areMemberActionsAvailable('loading', null)).toBe(false);
    expect(areMemberActionsAvailable('loading', 'loading')).toBe(false);
  });

  it('keeps them unavailable once auth has settled until the reload for it has been applied', () => {
    expect(areMemberActionsAvailable('signed-in', 'loading')).toBe(false);
    expect(areMemberActionsAvailable('signed-in', null)).toBe(false);
    expect(areMemberActionsAvailable('signed-out', 'signed-in')).toBe(false);
  });

  it('makes them available once the snapshot on screen was loaded for the settled status', () => {
    expect(areMemberActionsAvailable('signed-in', 'signed-in')).toBe(true);
    expect(areMemberActionsAvailable('signed-out', 'signed-out')).toBe(true);
  });
});
