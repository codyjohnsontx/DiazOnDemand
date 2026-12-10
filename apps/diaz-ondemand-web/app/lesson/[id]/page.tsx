'use client';

import MuxPlayer from '@mux/mux-player-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import {
  LESSON_COMPLETION_MARGIN_SECONDS,
  VideoProvider,
  getCurriculumPhaseLabel,
  getDisciplineLabel,
  getResumePositionSeconds,
  hasPlayableVideo,
  type CourseDto,
  type LessonDetailDto,
  type ProgramWithContentDto,
  type ProgressDto,
} from '@diaz/shared';
import { AppShell } from '@/components/app-shell';
import { EmptyState } from '@/components/empty-state';
import { LessonRow } from '@/components/lesson-row';
import { LockedStateCard } from '@/components/locked-state-card';
import { SectionHeader } from '@/components/section-header';
import { Badge } from '@/components/ui/badge';
import { Button, ButtonLink } from '@/components/ui/button';
import { Card, CardActions } from '@/components/ui/card';
import { List } from '@/components/ui/list';
import { Progress } from '@/components/ui/progress';
import { useAuthToken } from '@/components/auth-provider';
import { useApiClient } from '@/lib/api-client';
import { ApiError, requestApi } from '@/lib/api-shared';
import { tokenLiteral } from '@/lib/design-tokens';
import {
  loadLesson,
  reconcileFavorite,
  reconcileProgress,
  type MemberWrite,
} from '@/lib/lesson-load';
import { getPlaybackStatusMessage, type SaveState } from '@/lib/lesson-playback-status';
import {
  buildCourseProgress,
  buildLessonQueue,
  findProgramForCourse,
  formatCurriculumLabel,
  formatDuration,
  getLessonProgressPercent,
} from '@/lib/student-ui';

type PlayerHandle = {
  currentTime: number;
  duration: number;
};

function isTrustedYouTubeEmbed(url: string) {
  try {
    const parsedUrl = new URL(url);
    const host = parsedUrl.hostname.toLowerCase();
    const isTrustedHost = [
      'www.youtube.com',
      'youtube.com',
      'www.youtube-nocookie.com',
      'youtube-nocookie.com',
    ].includes(host);

    return isTrustedHost && parsedUrl.pathname.startsWith('/embed/');
  } catch {
    return false;
  }
}

function isSignedPlaybackUrl(playbackUrl: string | null | undefined) {
  if (!playbackUrl) {
    return false;
  }

  try {
    return new URL(playbackUrl).searchParams.has('token');
  } catch {
    return true;
  }
}

export default function LessonPage() {
  const params = useParams<{ id: string }>();
  const lessonId = params.id;
  const apiFetch = useApiClient();
  const { status: authStatus } = useAuthToken();
  const [lesson, setLesson] = useState<LessonDetailDto | null>(null);
  const [course, setCourse] = useState<CourseDto | null>(null);
  const [program, setProgram] = useState<ProgramWithContentDto | null>(null);
  const [progress, setProgress] = useState<ProgressDto[]>([]);
  // Captured once per lesson load, not derived from `progress`: that list is
  // rewritten every ten seconds while the lesson plays, and the player's start
  // time is a load-time setting that must not track it.
  const [resumeStartTime, setResumeStartTime] = useState(0);
  const [isFavorite, setIsFavorite] = useState(false);
  const [error, setError] = useState<ApiError | Error | null>(null);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const playerRef = useRef<PlayerHandle | null>(null);
  const playerLessonIdRef = useRef<string | null>(null);
  const lessonRef = useRef<LessonDetailDto | null>(null);
  const lessonIdRef = useRef<string>(lessonId);
  const apiFetchRef = useRef(apiFetch);
  const authStatusRef = useRef(authStatus);
  // The favorite and progress writes completed while the current load is in
  // flight, so its snapshot cannot revert them. null when no load is running.
  const loadWritesRef = useRef<MemberWrite[] | null>(null);

  useEffect(() => {
    lessonRef.current = lesson;
    lessonIdRef.current = lessonId;
    apiFetchRef.current = apiFetch;
    authStatusRef.current = authStatus;
  }, [lesson, lessonId, apiFetch, authStatus]);

  async function saveProgress() {
    const currentLesson = lessonRef.current;
    const currentLessonId = lessonIdRef.current;

    // Progress belongs to a session. Without one the save is refused, or, while
    // Clerk has not loaded, never sent, which would read "Saving progress..."
    // for good.
    if (
      authStatusRef.current !== 'signed-in' ||
      !playerRef.current ||
      !currentLessonId ||
      !currentLesson ||
      playerLessonIdRef.current !== currentLessonId
    ) {
      return;
    }

    const current = Math.floor(playerRef.current.currentTime || 0);
    const duration = playerRef.current.duration;
    const complete =
      Number.isFinite(duration) && duration > 0
        ? duration - current < LESSON_COMPLETION_MARGIN_SECONDS
        : false;

    try {
      setSaveState('saving');
      await apiFetchRef.current(`/progress/${currentLessonId}`, {
        method: 'POST',
        body: JSON.stringify({
          lastPositionSeconds: current,
          completed: complete,
        }),
      });
      loadWritesRef.current?.push({ kind: 'progress', lessonId: currentLessonId });
      setSaveState('saved');
      setLastSavedAt(new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }));
      setProgress((currentProgress) => {
        const existing = currentProgress.find((entry) => entry.lessonId === currentLessonId);
        const nextEntry = {
          id: existing?.id ?? `local-${currentLessonId}`,
          userId: existing?.userId ?? 'pending',
          lessonId: currentLessonId,
          lastPositionSeconds: current,
          completed: complete,
          updatedAt: new Date().toISOString(),
        };

        return existing
          ? currentProgress.map((entry) => (entry.lessonId === currentLessonId ? nextEntry : entry))
          : [nextEntry, ...currentProgress];
      });
    } catch {
      setSaveState('error');
    }
  }

  useEffect(() => {
    let active = true;

    const writesDuringLoad: MemberWrite[] = [];
    loadWritesRef.current = writesDuringLoad;

    async function load() {
      setError(null);
      setPlaybackError(null);

      try {
        const loaded = await loadLesson(lessonId, {
          status: authStatus,
          fetchWithSession: apiFetch,
          fetchWithoutSession: requestApi,
        });

        // null: a paid lesson while Clerk is still loading. Keep showing the
        // loading state; this effect runs again once auth settles.
        if (!active || !loaded) {
          return;
        }

        const { lesson: nextLesson, course: nextCourse, programs, progress: nextProgress } = loaded;
        setLesson(nextLesson);
        setCourse(nextCourse);
        setProgram(findProgramForCourse(programs, nextCourse.programId));
        setProgress((currentProgress) =>
          reconcileProgress({ snapshot: nextProgress, current: currentProgress, writesDuringLoad }),
        );
        // A free lesson can be playing before Clerk loads and this load runs
        // again with the member's progress. Moving the start time then would
        // restart the player under them, so it only moves before playback.
        if (playerLessonIdRef.current !== nextLesson.id) {
          setResumeStartTime(
            getResumePositionSeconds(
              nextLesson,
              nextProgress.find((entry) => entry.lessonId === nextLesson.id),
            ),
          );
        }
        setIsFavorite((currentFavorite) =>
          reconcileFavorite({
            lessonId: nextLesson.id,
            snapshot: loaded.favorites.some((favorite) => favorite.lessonId === nextLesson.id),
            current: currentFavorite,
            writesDuringLoad,
          }),
        );
      } catch (requestError) {
        if (!active) {
          return;
        }

        setError(requestError instanceof Error ? requestError : new Error('Unknown lesson error.'));
      } finally {
        if (loadWritesRef.current === writesDuringLoad) {
          loadWritesRef.current = null;
        }
      }
    }

    void load();

    return () => {
      active = false;
    };
  }, [lessonId, apiFetch, authStatus]);

  useEffect(() => {
    // This effect intentionally reads from refs so the interval and unload handler
    // stay stable while lessonRef, lessonIdRef, and apiFetchRef are updated elsewhere.
    setSaveState('idle');
    setLastSavedAt(null);
    const interval = setInterval(() => {
      void saveProgress();
    }, 10000);
    const handleBeforeUnload = () => {
      void saveProgress();
    };

    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      clearInterval(interval);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      void saveProgress();
    };
  }, [lessonId]);

  const toggleFavorite = async () => {
    if (!lesson) {
      return;
    }

    if (isFavorite) {
      await apiFetch(`/favorites/${lesson.id}`, { method: 'DELETE' });
      loadWritesRef.current?.push({ kind: 'favorite', lessonId: lesson.id });
      setIsFavorite(false);
      return;
    }

    await apiFetch(`/favorites/${lesson.id}`, { method: 'POST' });
    loadWritesRef.current?.push({ kind: 'favorite', lessonId: lesson.id });
    setIsFavorite(true);
  };

  const markLessonComplete = async () => {
    if (!lesson) {
      return;
    }

    if (video.provider === VideoProvider.MUX && playerLessonIdRef.current !== lesson.id) {
      return;
    }

    const lastPositionSeconds =
      lesson.durationSeconds ??
      Math.max(progress.find((entry) => entry.lessonId === lesson.id)?.lastPositionSeconds ?? 0, 1);

    try {
      setSaveState('saving');
      await apiFetch(`/progress/${lesson.id}`, {
        method: 'POST',
        body: JSON.stringify({
          lastPositionSeconds,
          completed: true,
        }),
      });

      loadWritesRef.current?.push({ kind: 'progress', lessonId: lesson.id });
      setSaveState('saved');
      setLastSavedAt(new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }));
      setProgress((currentProgress) => {
        const existing = currentProgress.find((entry) => entry.lessonId === lesson.id);
        const nextEntry = {
          id: existing?.id ?? `manual-${lesson.id}`,
          userId: existing?.userId ?? 'pending',
          lessonId: lesson.id,
          lastPositionSeconds,
          completed: true,
          updatedAt: new Date().toISOString(),
        };

        return existing
          ? currentProgress.map((entry) => (entry.lessonId === lesson.id ? nextEntry : entry))
          : [nextEntry, ...currentProgress];
      });
    } catch {
      setSaveState('error');
    }
  };

  if (error instanceof ApiError && error.status === 402) {
    return (
      <AppShell>
        <LockedStateCard />
      </AppShell>
    );
  }

  if (error instanceof ApiError && error.status === 401) {
    return (
      <AppShell>
        <EmptyState ctaHref="/sign-in" ctaLabel="Sign in" title="Sign in to keep training" />
      </AppShell>
    );
  }

  if (error) {
    return (
      <AppShell>
        <EmptyState
          ctaHref="/library"
          ctaLabel="Back to library"
          description={`The lesson could not be loaded right now. ${error.message}`}
          title="Lesson unavailable"
        />
      </AppShell>
    );
  }

  if (!lesson) {
    return (
      <AppShell>
        <Card>
          <p className="type-display-400 text-foreground-faint">Loading lesson...</p>
        </Card>
      </AppShell>
    );
  }

  const video = lesson.video;
  const currentProgress = progress.find((entry) => entry.lessonId === lesson.id);
  const currentProgressPercent = getLessonProgressPercent(lesson, currentProgress);
  const queue = course ? buildLessonQueue(course, progress, lesson.id) : [];
  const courseProgress = course ? buildCourseProgress(course, progress) : null;
  const currentLessonIndex = course?.lessons?.findIndex((entry) => entry.id === lesson.id) ?? -1;
  const previousLesson =
    currentLessonIndex > 0 ? (course?.lessons?.[currentLessonIndex - 1] ?? null) : null;
  const nextLesson =
    currentLessonIndex >= 0 && course?.lessons
      ? (course.lessons[currentLessonIndex + 1] ?? null)
      : null;
  const curriculumLabel = formatCurriculumLabel(lesson);
  const durationLabel = hasPlayableVideo(lesson) ? formatDuration(lesson.durationSeconds) : null;
  const currentCompleted = Boolean(currentProgress?.completed);
  const trustedYoutubeEmbedUrl =
    video.provider === VideoProvider.YOUTUBE &&
    video.embedUrl &&
    isTrustedYouTubeEmbed(video.embedUrl)
      ? video.embedUrl
      : null;

  const lessonMeta = [
    program ? getDisciplineLabel(program.discipline) : null,
    program?.title,
    course?.title,
    lesson.curriculum
      ? getCurriculumPhaseLabel(lesson.curriculum.discipline, lesson.curriculum.phase)
      : null,
    curriculumLabel,
    durationLabel,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <AppShell>
      <div className="grid gap-800 xl:grid-cols-split">
        <section className="flex flex-col gap-600">
          <div className="flex flex-col gap-400">
            <div className="flex flex-wrap items-center gap-200">
              <Badge
                label={lesson.accessLevel === 'PAID' ? 'Premium lesson' : 'Free lesson'}
                variant={lesson.accessLevel === 'PAID' ? 'premium' : 'neutral'}
              />
              {program?.isFeaturedDemo ? <Badge label="Demo video" /> : null}
            </div>
            <div className="flex flex-col gap-300">
              <h1 className="type-display-700">{lesson.title}</h1>
              {lessonMeta ? (
                <p className="text-body-200 text-foreground-faint">{lessonMeta}</p>
              ) : null}
              {lesson.description ? (
                <p className="max-w-reading text-body-300 text-foreground-faint">
                  {lesson.description}
                </p>
              ) : null}
            </div>
          </div>

          <Card padding="none">
            {video.provider === VideoProvider.MUX && (video.muxPlaybackId || video.playbackUrl) ? (
              <MuxPlayer
                // The start time is read when the player loads, so a resume
                // position that arrives later needs a fresh player.
                key={resumeStartTime}
                ref={playerRef as never}
                accentColor={tokenLiteral['color-surface-accent']}
                className="aspect-video w-full"
                metadata={{ video_id: lesson.id, video_title: lesson.title }}
                // `playbackId` and `src` are alternatives, and `playbackId`
                // wins: measured in Chrome against @mux/mux-player 3.11.4, a
                // player given both requests
                // `stream.mux.com/<id>.m3u8?redundant_streams=true` and drops
                // the signed token on `src` altogether. So the id goes only to
                // a player whose `src` carries no token for it to drop, which
                // is every FREE lesson, and they keep the poster frame,
                // storyboard scrubbing and redundant-stream delivery the
                // player derives from an id. This is not the both-passed
                // hazard: a signed source is never one of the two.
                // `publicVideoIdentifiers` in
                // apps/api/src/content/lesson-presentation.ts nulls
                // `muxPlaybackId` exactly when it mints a signed `playbackUrl`,
                // so a payload holding both is that separately deployed API
                // having drifted, and the signed source wins. A `playbackUrl`
                // that will not parse counts as signed for the same reason.
                playbackId={
                  isSignedPlaybackUrl(video.playbackUrl)
                    ? undefined
                    : (video.muxPlaybackId ?? undefined)
                }
                preferPlayback="mse"
                src={video.playbackUrl ?? undefined}
                // Resume from the saved progress record. 0 means start from
                // the beginning; see `getResumePositionSeconds` in @diaz/shared
                // for what counts as nothing to resume.
                startTime={resumeStartTime > 0 ? resumeStartTime : undefined}
                streamType="on-demand"
                onError={() =>
                  setPlaybackError(
                    'Playback failed. Verify the Mux playback ID and signed playback configuration.',
                  )
                }
                onTimeUpdate={(event) => {
                  playerRef.current = event.currentTarget as unknown as PlayerHandle;
                  playerLessonIdRef.current = lesson.id;
                }}
              />
            ) : video.provider === VideoProvider.YOUTUBE && trustedYoutubeEmbedUrl ? (
              <div className="aspect-video w-full bg-surface-page">
                <iframe
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowFullScreen
                  className="h-full w-full"
                  referrerPolicy="strict-origin-when-cross-origin"
                  src={trustedYoutubeEmbedUrl}
                  title={lesson.title}
                />
              </div>
            ) : (
              <div className="flex aspect-video items-end bg-surface-raised p-600">
                {/*
                  The no-source state is what a member sees on a lesson that
                  has not been filmed, and it is the state the API now resolves
                  a lesson to when its stored playback identifier cannot address
                  a video. So it has to read as "not filmed yet" to a member,
                  not as a fault: the copy here used to tell them to "add a
                  valid Mux playback ID in admin", which is an instruction to
                  staff and reads to everyone else as something broken.
                */}
                <div className="flex flex-col gap-300">
                  <h2 className="type-display-500">
                    {video.provider === VideoProvider.YOUTUBE
                      ? 'YouTube embed unavailable'
                      : 'This lesson has not been filmed'}
                  </h2>
                  <p className="max-w-reading text-body-200 text-foreground-faint">
                    {video.provider === VideoProvider.YOUTUBE
                      ? 'The configured YouTube embed URL is not trusted. Update the lesson video settings in admin to restore playback.'
                      : 'It is listed here so you can see what the curriculum covers. It will play as soon as Diaz has recorded it.'}
                  </p>
                </div>
              </div>
            )}
          </Card>

          {playbackError ? (
            <p className="text-body-200 text-foreground-critical" role="alert">
              {playbackError}
            </p>
          ) : null}

          <Card className="flex flex-col gap-500">
            <div className="flex flex-wrap items-center justify-between gap-300">
              <p className="text-body-200 text-foreground-faint">
                {getPlaybackStatusMessage({
                  authStatus,
                  provider: video.provider,
                  currentCompleted,
                  lastSavedAt,
                  saveState,
                })}
              </p>
              <CardActions>
                {video.provider === VideoProvider.YOUTUBE ? (
                  <Button onClick={() => void markLessonComplete()} variant="primary">
                    {currentCompleted ? 'Completed' : 'Mark lesson complete'}
                  </Button>
                ) : null}
                <Button
                  aria-pressed={isFavorite}
                  onClick={() => void toggleFavorite()}
                  variant="secondary"
                >
                  {isFavorite ? 'Saved to favorites' : 'Save to favorites'}
                </Button>
              </CardActions>
            </div>
            <Progress label="Lesson progress" value={currentProgressPercent} />
            {courseProgress ? (
              <Progress label="Course progress" value={courseProgress.percent} />
            ) : null}
            <div className="grid gap-300 md:grid-cols-split">
              {previousLesson ? (
                <Link
                  className="flex items-center justify-between gap-300 rounded-300 border border-border-strong bg-surface-raised p-400 transition-colors duration-fast hover:bg-surface-interactive-hover"
                  href={`/lesson/${previousLesson.id}`}
                >
                  <div className="flex min-w-0 flex-col gap-100">
                    <p className="type-kicker">Previous</p>
                    <p className="text-body-200 font-semibold">{previousLesson.title}</p>
                  </div>
                  <span className="text-body-200 font-semibold text-foreground-faint">Open</span>
                </Link>
              ) : (
                <div className="rounded-300 border border-border-strong bg-surface-raised p-400 text-body-200 text-foreground-faint">
                  Start of course.
                </div>
              )}

              {nextLesson ? (
                <Link
                  className="flex items-center justify-between gap-300 rounded-300 border border-border-strong bg-surface-raised p-400 transition-colors duration-fast hover:bg-surface-interactive-hover"
                  href={`/lesson/${nextLesson.id}`}
                >
                  <div className="flex min-w-0 flex-col gap-100">
                    <p className="type-kicker">Next</p>
                    <p className="text-body-200 font-semibold">{nextLesson.title}</p>
                  </div>
                  <span className="text-body-200 font-semibold text-foreground-faint">Open</span>
                </Link>
              ) : (
                <div className="rounded-300 border border-border-strong bg-surface-raised p-400 text-body-200 text-foreground-faint">
                  End of course.
                </div>
              )}
            </div>
          </Card>
        </section>

        <aside className="flex flex-col gap-400">
          <SectionHeader
            detail={
              <ButtonLink
                href={course ? `/course/${course.id}` : '/library'}
                size="sm"
                variant="ghost"
              >
                Open course
              </ButtonLink>
            }
            title={course?.title ?? 'Current course'}
          />

          <List>
            {queue.map((queueItem) => (
              <LessonRow
                accessLabel={queueItem.accessLabel}
                curriculumLabel={queueItem.curriculumLabel}
                durationLabel={queueItem.durationLabel}
                href={queueItem.href}
                isCompleted={queueItem.isCompleted}
                isCurrent={queueItem.isCurrent}
                isNext={queueItem.isNext}
                key={queueItem.id}
                orderLabel={queueItem.orderLabel}
                title={queueItem.title}
              />
            ))}
          </List>
        </aside>
      </div>
    </AppShell>
  );
}
