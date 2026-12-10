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

// Saving a favorite or marking a lesson complete needs a session, and the page
// must show what that session holds. While Clerk has not loaded, the request
// would wait on it; once it settles, the reload for the new status is still in
// flight and applying its snapshot would revert the write. So both actions stay
// unavailable until auth has settled and the snapshot on screen was loaded for it.
export function areMemberActionsAvailable(
  status: AuthStatus,
  loadedFor: AuthStatus | null,
): boolean {
  return status !== 'loading' && loadedFor === status;
}
