'use client';

import { FormEvent, useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import {
  VideoProvider,
  createDefaultCurriculum,
  formatCurriculumLabel,
  getDisciplineLabel,
  hasUnplayableVideoIdentifier,
  programDisciplineToCurriculumDiscipline,
  type AdminLessonSummary,
  type AdminProgramWithContentDto,
  type CourseDto,
} from '@diaz/shared';
import { AppShell } from '@/components/app-shell';
import { EmptyState } from '@/components/empty-state';
import { LessonVideoStateBadge, LessonVideoStateNote } from '@/components/lesson-video-state';
import { ReloadFailedNotice } from '@/components/reload-failed-notice';
import { SectionHeader } from '@/components/section-header';
import { Badge } from '@/components/ui/badge';
import { Button, ButtonLink } from '@/components/ui/button';
import { Card, CardActions } from '@/components/ui/card';
import { Field, Input } from '@/components/ui/field';
import { List, ListRow } from '@/components/ui/list';
import { useApiClient } from '@/lib/api-client';
import { messageFrom } from '@/lib/api-shared';
import { useAdminData } from '@/lib/use-admin-data';

const VIDEO_PROVIDER_LABELS: Record<VideoProvider, string> = {
  [VideoProvider.MUX]: 'Mux',
  [VideoProvider.YOUTUBE]: 'YouTube',
  [VideoProvider.NONE]: 'No video',
};

type AdminCourse = AdminProgramWithContentDto['courses'][number];
/** What the lesson routes answer: the stored row, with its tags not mapped to a curriculum. */
type SavedLesson = Omit<AdminLessonSummary, 'curriculum'>;

function getDefaultCurriculum(
  course: AdminCourse | null,
  program: AdminProgramWithContentDto | null,
) {
  return (
    course?.lessons[0]?.curriculum ??
    createDefaultCurriculum(
      program ? programDisciplineToCurriculumDiscipline(program.discipline) : 'bjj',
    )
  );
}

export default function AdminCourseDetailPage() {
  const params = useParams<{ id: string }>();
  const courseId = params.id;
  const apiFetch = useApiClient();
  const {
    data: programs,
    loadError,
    load,
    patch,
  } = useAdminData<AdminProgramWithContentDto[]>('/admin/programs');
  const [newLessonTitle, setNewLessonTitle] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const courseContext = useMemo(() => {
    for (const program of programs ?? []) {
      const found = program.courses.find((entry) => entry.id === courseId);
      if (found) {
        return { course: found, program };
      }
    }
    return null;
  }, [courseId, programs]);
  const course = courseContext?.course ?? null;
  const program = courseContext?.program ?? null;

  const patchCourse = (change: (held: AdminCourse) => AdminCourse) =>
    patch((held) =>
      held.map((entry) => ({
        ...entry,
        courses: entry.courses.map((item) => (item.id === courseId ? change(item) : item)),
      })),
    );

  /** Runs one save and reports it. A refusal is reported in place of the last message. */
  const attempt = async (save: () => Promise<string>, failed: string) => {
    setActionError(null);
    setStatus(null);

    try {
      setStatus(await save());
    } catch (requestError) {
      setActionError(messageFrom(requestError, failed));
      return;
    }

    await load();
  };

  const createLesson = (event: FormEvent) => {
    event.preventDefault();
    return attempt(async () => {
      const curriculum = getDefaultCurriculum(course, program);
      const created = await apiFetch<SavedLesson>('/admin/lessons', {
        method: 'POST',
        body: JSON.stringify({
          courseId,
          title: newLessonTitle,
          description: '',
          orderIndex: (course?.lessons.length ?? 0) + 1,
          isPublished: false,
          accessLevel: 'FREE',
          videoProvider: VideoProvider.NONE,
          curriculum,
        }),
      });
      setNewLessonTitle('');
      patchCourse((held) => ({ ...held, lessons: [...held.lessons, { ...created, curriculum }] }));
      return 'Lesson created.';
    }, 'Lesson could not be created.');
  };

  const togglePublish = async () => {
    if (!course) return;
    await attempt(
      async () => {
        const saved = await apiFetch<CourseDto>(`/admin/courses/${course.id}/publish`, {
          method: 'PATCH',
          body: JSON.stringify({ isPublished: !course.isPublished }),
        });
        patchCourse((held) => ({ ...held, ...saved }));
        return course.isPublished ? 'Course moved to draft.' : 'Course published.';
      },
      course.isPublished ? 'Course could not be moved to draft.' : 'Course could not be published.',
    );
  };

  const moveLesson = async (lessonId: string, direction: -1 | 1) => {
    if (!course) return;
    const sorted = [...course.lessons].sort((left, right) => left.orderIndex - right.orderIndex);
    const index = sorted.findIndex((lesson) => lesson.id === lessonId);
    const moved = sorted[index];
    const target = sorted[index + direction];

    if (!target || !moved) {
      return;
    }

    const saveOrder = (id: string, orderIndex: number) =>
      apiFetch(`/admin/lessons/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ orderIndex }),
      });

    await attempt(async () => {
      // Two saves, and one can be refused after the other went through. Wait for
      // both, and keep the held order unless both were stored, so moving the
      // lesson again sends the whole swap.
      const results = await Promise.allSettled([
        saveOrder(moved.id, target.orderIndex),
        saveOrder(target.id, moved.orderIndex),
      ]);
      const refused = results.find((result) => result.status === 'rejected');
      if (refused) throw refused.reason;
      const swapped = new Map([
        [moved.id, target.orderIndex],
        [target.id, moved.orderIndex],
      ]);
      patchCourse((held) => ({
        ...held,
        lessons: held.lessons.map((entry) => ({
          ...entry,
          orderIndex: swapped.get(entry.id) ?? entry.orderIndex,
        })),
      }));
      return 'Lesson order updated.';
    }, 'Lesson order could not be updated.');
  };

  // Only a first load that fails has nothing to show.
  if (loadError && programs === null) {
    return (
      <AppShell>
        <EmptyState
          description="This course could not be loaded right now."
          title="Course unavailable"
        />
      </AppShell>
    );
  }

  if (programs === null) {
    return (
      <AppShell>
        <p className="text-body-200 text-foreground-faint">Loading course...</p>
      </AppShell>
    );
  }

  if (!course) {
    return (
      <AppShell>
        <EmptyState
          description="The selected course could not be found."
          title="Course unavailable"
        />
      </AppShell>
    );
  }

  const publishedLessons = course.lessons.filter((lesson) => lesson.isPublished).length;

  const premiumLessons = course.lessons.filter((lesson) => lesson.accessLevel === 'PAID').length;
  const newLessonInputId = 'new-lesson-title';

  return (
    <AppShell>
      <div className="grid gap-600 xl:grid-cols-split">
        <Card className="flex flex-col gap-500 self-start">
          <div className="flex flex-col gap-300">
            <h1 className="type-display-500">{course.title}</h1>
            <div className="flex flex-wrap items-center gap-200">
              {program ? <Badge label={getDisciplineLabel(program.discipline)} /> : null}
              {program?.isFeaturedDemo ? <Badge label="Demo" /> : null}
              <Badge
                label={course.isPublished ? 'Published' : 'Draft'}
                variant={course.isPublished ? 'success' : 'neutral'}
              />
            </div>
            <p className="text-body-200 text-foreground-faint">
              {`${course.lessons.length} lessons · ${publishedLessons} published · ${premiumLessons} premium`}
            </p>
          </div>
          <CardActions>
            <Button onClick={togglePublish} variant="secondary">
              {course.isPublished ? 'Move to draft' : 'Publish course'}
            </Button>
          </CardActions>
          {loadError ? <ReloadFailedNotice onRetry={() => void load()} /> : null}
          {actionError ? (
            <p
              aria-atomic="true"
              aria-live="assertive"
              className="text-body-200 text-foreground-critical"
              role="alert"
            >
              {actionError}
            </p>
          ) : null}
          {status ? (
            <p aria-live="polite" className="text-body-200 text-foreground-success">
              {status}
            </p>
          ) : null}
        </Card>

        <section className="flex flex-col gap-400">
          <SectionHeader title="Lesson queue" />
          <form onSubmit={createLesson}>
            <Card className="flex flex-col gap-400">
              <Field htmlFor={newLessonInputId} label="New lesson">
                <Input
                  id={newLessonInputId}
                  placeholder="New lesson title"
                  value={newLessonTitle}
                  onChange={(event) => setNewLessonTitle(event.target.value)}
                />
              </Field>
              <CardActions>
                <Button type="submit" variant="primary">
                  Add lesson
                </Button>
              </CardActions>
            </Card>
          </form>

          <List>
            {[...course.lessons]
              .sort((left, right) => left.orderIndex - right.orderIndex)
              .map((lesson, index, sorted) => (
                <ListRow
                  badges={
                    <>
                      {/*
                        The provider badge names where the video comes from; the
                        state badge beside it says whether there is one. A lesson
                        with no source has nothing for the first to name, and two
                        "No video" badges in a row read as a rendering mistake.
                      */}
                      {lesson.videoProvider !== VideoProvider.NONE ? (
                        <Badge label={VIDEO_PROVIDER_LABELS[lesson.videoProvider]} />
                      ) : null}
                      {hasUnplayableVideoIdentifier(lesson) ? (
                        <Badge label="Video ID will not play" variant="critical" />
                      ) : null}
                      <LessonVideoStateBadge lesson={lesson} />
                      <Badge
                        label={lesson.accessLevel === 'PAID' ? 'Premium' : 'Free'}
                        variant={lesson.accessLevel === 'PAID' ? 'premium' : 'neutral'}
                      />
                      <Badge
                        label={lesson.isPublished ? 'Published' : 'Draft'}
                        variant={lesson.isPublished ? 'success' : 'neutral'}
                      />
                    </>
                  }
                  key={lesson.id}
                  meta={
                    lesson.curriculum
                      ? `${formatCurriculumLabel(lesson)} / ${lesson.curriculum.level}`
                      : 'Curriculum metadata not set'
                  }
                  stack
                  title={lesson.title}
                  trailing={
                    <>
                      <Button
                        disabled={index === 0}
                        onClick={() => void moveLesson(lesson.id, -1)}
                        size="sm"
                        variant="ghost"
                      >
                        Up
                      </Button>
                      <Button
                        disabled={index === sorted.length - 1}
                        onClick={() => void moveLesson(lesson.id, 1)}
                        size="sm"
                        variant="ghost"
                      >
                        Down
                      </Button>
                      <ButtonLink
                        href={`/admin/lessons/${lesson.id}`}
                        size="sm"
                        variant="secondary"
                      >
                        Edit
                      </ButtonLink>
                    </>
                  }
                >
                  {hasUnplayableVideoIdentifier(lesson) ? (
                    <p className="text-body-200 text-foreground-critical">
                      The stored video ID will not play. A published lesson with it shows the
                      not-filmed state.
                    </p>
                  ) : null}
                  <LessonVideoStateNote
                    className="text-body-200 text-foreground-faint"
                    lesson={lesson}
                  />
                </ListRow>
              ))}
          </List>
        </section>
      </div>
    </AppShell>
  );
}
