import type {
  CourseDto,
  FavoriteDto,
  LessonDetailDto,
  ProgramWithContentDto,
  ProgressDto,
} from '@diaz/shared';
import { ApiError } from './api-shared';

// What the client knows about the visitor's session. 'loading' means Clerk has
// not loaded yet, which may never change: Clerk refusing the host leaves it
// there for good.
export type AuthStatus = 'loading' | 'signed-in' | 'signed-out';

export type ApiFetcher = <T>(path: string) => Promise<T>;

export type LessonLoad = {
  lesson: LessonDetailDto;
  course: CourseDto;
  programs: ProgramWithContentDto[];
  progress: ProgressDto[];
  favorites: FavoriteDto[];
};

function emptyOnUnauthorized<T>(request: Promise<T[]>): Promise<T[]> {
  return request.catch((error: unknown) => {
    if (error instanceof ApiError && error.status === 401) {
      return [];
    }
    throw error;
  });
}

/**
 * Loads everything the lesson page shows.
 *
 * Once auth has settled, every request goes through `fetchWithSession`, as it
 * always has. While it has not, `fetchWithSession` waits on Clerk and may never
 * return, so the lesson is asked for without a session instead. The API serves
 * a FREE lesson to anyone and answers 402 for a PAID one without a premium
 * session, so a free lesson renders at once and a paid one answers null: the
 * caller waits for auth and asks again, and the 402 gate decides exactly as it
 * did before. Progress and favorites belong to a session, so they stay empty
 * until there is one.
 */
export async function loadLesson(
  lessonId: string,
  {
    status,
    fetchWithSession,
    fetchWithoutSession,
  }: {
    status: AuthStatus;
    fetchWithSession: ApiFetcher;
    fetchWithoutSession: ApiFetcher;
  },
): Promise<LessonLoad | null> {
  if (status !== 'loading') {
    const lesson = await fetchWithSession<LessonDetailDto>(`/lessons/${lessonId}`);
    const [course, programs, progress, favorites] = await Promise.all([
      fetchWithSession<CourseDto>(`/courses/${lesson.courseId}`),
      fetchWithSession<ProgramWithContentDto[]>('/programs'),
      emptyOnUnauthorized(fetchWithSession<ProgressDto[]>('/progress')),
      emptyOnUnauthorized(fetchWithSession<FavoriteDto[]>('/favorites')),
    ]);

    return { lesson, course, programs, progress, favorites };
  }

  let lesson: LessonDetailDto;
  try {
    lesson = await fetchWithoutSession<LessonDetailDto>(`/lessons/${lessonId}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 402) {
      return null;
    }
    throw error;
  }

  // Only a free lesson skips the wait for auth, whatever the API answered.
  if (lesson.accessLevel !== 'FREE') {
    return null;
  }

  const [course, programs] = await Promise.all([
    fetchWithoutSession<CourseDto>(`/courses/${lesson.courseId}`),
    fetchWithoutSession<ProgramWithContentDto[]>('/programs'),
  ]);

  return { lesson, course, programs, progress: [], favorites: [] };
}

// A favorite or progress write the member completed while a load was in
// flight. The load's snapshot may have been read before the write landed.
export type MemberWrite = { kind: 'favorite' | 'progress'; lessonId: string };

// A free lesson is interactive before Clerk loads, so a member can save a
// favorite or mark it complete while the session load is still running. That
// load's snapshot can predate the write, and applying it as-is would revert the
// button or progress the member just changed. So whatever was written during
// the load keeps its current value, and everything else takes the snapshot.

export function reconcileFavorite({
  lessonId,
  snapshot,
  current,
  writesDuringLoad,
}: {
  lessonId: string;
  snapshot: boolean;
  current: boolean;
  writesDuringLoad: MemberWrite[];
}): boolean {
  const written = writesDuringLoad.some(
    (write) => write.kind === 'favorite' && write.lessonId === lessonId,
  );
  return written ? current : snapshot;
}

export function reconcileProgress({
  snapshot,
  current,
  writesDuringLoad,
}: {
  snapshot: ProgressDto[];
  current: ProgressDto[];
  writesDuringLoad: MemberWrite[];
}): ProgressDto[] {
  const written = new Set(
    writesDuringLoad.filter((write) => write.kind === 'progress').map((write) => write.lessonId),
  );

  return [
    ...current.filter((entry) => written.has(entry.lessonId)),
    ...snapshot.filter((entry) => !written.has(entry.lessonId)),
  ];
}
