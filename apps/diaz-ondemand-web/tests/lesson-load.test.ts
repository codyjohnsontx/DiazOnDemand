import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../lib/api-shared';
import {
  loadLesson,
  reconcileFavorite,
  reconcileProgress,
  type ApiFetcher,
  type MemberWrite,
} from '../lib/lesson-load';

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

function progressEntry(lessonId: string, lastPositionSeconds: number, completed: boolean) {
  return {
    id: `progress-${lessonId}`,
    userId: 'member',
    lessonId,
    lastPositionSeconds,
    completed,
    updatedAt: '2026-12-10T00:00:00.000Z',
  };
}

describe('reconciling a load with what the member did while it ran', () => {
  it('keeps a favorite saved after the favorites snapshot was read', async () => {
    // ReadSnapshot -> Mutate -> FinishLoad: /favorites answers before the
    // member's POST lands, and /programs is still pending when it does.
    let releasePrograms: (value: unknown) => void = () => {};
    const programsPending = new Promise((resolve) => {
      releasePrograms = resolve;
    });
    const serverFavorites = new Set<string>();
    const memberApi = vi.fn(async (path: string) => {
      if (path === '/lessons/lesson-free') return freeLesson;
      if (path === '/courses/course-1') return course;
      if (path === '/programs') return programsPending.then(() => programs);
      if (path === '/progress') return [];
      if (path === '/favorites') return [...serverFavorites].map((lessonId) => ({ lessonId }));
      throw new Error(`unexpected request ${path}`);
    }) as unknown as ApiFetcher;

    const writesDuringLoad: MemberWrite[] = [];
    const loading = loadLesson('lesson-free', {
      status: 'signed-in',
      fetchWithSession: memberApi,
      fetchWithoutSession: clerkNeverLoads,
    });
    await vi.waitFor(() => expect(memberApi).toHaveBeenCalledWith('/favorites'));

    // The member's save lands: the server and the page both hold it now.
    serverFavorites.add('lesson-free');
    writesDuringLoad.push({ kind: 'favorite', lessonId: 'lesson-free' });
    const pageShows = true;

    releasePrograms(undefined);
    const loaded = await loading;
    const snapshot = loaded!.favorites.some((favorite) => favorite.lessonId === 'lesson-free');

    expect(snapshot).toBe(false);
    expect(
      reconcileFavorite({
        lessonId: 'lesson-free',
        snapshot,
        current: pageShows,
        writesDuringLoad,
      }),
    ).toBe(true);
  });

  it('takes the snapshot when nothing was written during the load', () => {
    // The anonymous render showed no favorite; the member's session says otherwise.
    expect(
      reconcileFavorite({
        lessonId: 'lesson-free',
        snapshot: true,
        current: false,
        writesDuringLoad: [],
      }),
    ).toBe(true);
  });

  it('only keeps the favorite of the lesson that was written', () => {
    expect(
      reconcileFavorite({
        lessonId: 'lesson-free',
        snapshot: true,
        current: false,
        writesDuringLoad: [{ kind: 'favorite', lessonId: 'another-lesson' }],
      }),
    ).toBe(true);
  });

  it('keeps a lesson marked complete during the load and takes the rest from the snapshot', () => {
    const markedComplete = progressEntry('lesson-free', 360, true);
    const staleSnapshotEntry = progressEntry('lesson-free', 0, false);
    const otherLesson = progressEntry('lesson-other', 120, false);

    const progress = reconcileProgress({
      snapshot: [staleSnapshotEntry, otherLesson],
      current: [markedComplete],
      writesDuringLoad: [{ kind: 'progress', lessonId: 'lesson-free' }],
    });

    expect(progress).toHaveLength(2);
    expect(progress).toContainEqual(markedComplete);
    expect(progress).toContainEqual(otherLesson);
  });

  it('replaces the anonymous empty progress with the member snapshot when nothing was written', () => {
    const saved = progressEntry('lesson-free', 200, false);

    expect(reconcileProgress({ snapshot: [saved], current: [], writesDuringLoad: [] })).toEqual([
      saved,
    ]);
  });
});
