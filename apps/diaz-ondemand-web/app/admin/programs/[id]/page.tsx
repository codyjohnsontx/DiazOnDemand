'use client';

import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import {
  Discipline,
  getDisciplineLabel,
  type CourseDto,
  type ProgramDto,
  type ProgramWithContentDto,
} from '@diaz/shared';
import { AppShell } from '@/components/app-shell';
import { EmptyState } from '@/components/empty-state';
import { ReloadFailedNotice } from '@/components/reload-failed-notice';
import { SectionHeader } from '@/components/section-header';
import { Badge } from '@/components/ui/badge';
import { Button, ButtonLink } from '@/components/ui/button';
import { Card, CardActions } from '@/components/ui/card';
import { Checkbox, Field, Input, Select, Textarea } from '@/components/ui/field';
import { List, ListRow } from '@/components/ui/list';
import { useApiClient } from '@/lib/api-client';
import { messageFrom } from '@/lib/api-shared';
import { useAdminData } from '@/lib/use-admin-data';

/** What the program routes answer: the stored row, without its courses. */
type SavedProgram = Omit<ProgramDto, 'courses'>;

function draftFrom(program: ProgramWithContentDto) {
  return {
    title: program.title,
    description: program.description ?? '',
    discipline: program.discipline,
    isFeaturedDemo: program.isFeaturedDemo,
  };
}

export default function AdminProgramDetailPage() {
  const params = useParams<{ id: string }>();
  const programId = params.id;
  const apiFetch = useApiClient();
  const {
    data: programs,
    loadError,
    load,
    patch,
  } = useAdminData<ProgramWithContentDto[]>('/admin/programs');
  const [newCourseTitle, setNewCourseTitle] = useState('');
  const [draft, setDraft] = useState({
    title: '',
    description: '',
    discipline: Discipline.BJJ,
    isFeaturedDemo: false,
  });
  const storedDraft = useRef<typeof draft | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const program = useMemo(
    () => programs?.find((entry) => entry.id === programId) ?? null,
    [programId, programs],
  );

  // The page outlives a failed reload, so a retry or another save can bring a new
  // row while the form holds unsaved edits. Take only the fields that changed.
  useEffect(() => {
    if (!program) {
      return;
    }

    const stored = draftFrom(program);
    const held = storedDraft.current;
    storedDraft.current = stored;
    const changed = Object.entries(stored).filter(
      ([field, value]) => value !== held?.[field as keyof typeof stored],
    );
    setDraft((prev) => ({ ...prev, ...Object.fromEntries(changed) }));
  }, [program]);

  const patchProgram = (change: (held: ProgramWithContentDto) => ProgramWithContentDto) =>
    patch((held) => held.map((entry) => (entry.id === programId ? change(entry) : entry)));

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

  const createCourse = (event: FormEvent) => {
    event.preventDefault();
    return attempt(async () => {
      const created = await apiFetch<CourseDto>('/admin/courses', {
        method: 'POST',
        body: JSON.stringify({
          programId,
          title: newCourseTitle,
          description: '',
          orderIndex: (program?.courses.length ?? 0) + 1,
          isPublished: false,
        }),
      });
      setNewCourseTitle('');
      patchProgram((held) => ({
        ...held,
        courses: [...held.courses, { ...created, lessons: [] }],
      }));
      return 'Course created.';
    }, 'Course could not be created.');
  };

  const saveProgram = (event: FormEvent) => {
    event.preventDefault();
    return attempt(async () => {
      const saved = await apiFetch<SavedProgram>(`/admin/programs/${programId}`, {
        method: 'PATCH',
        body: JSON.stringify(draft),
      });
      patchProgram((held) => ({ ...held, ...saved }));
      return 'Program details saved.';
    }, 'Program could not be saved.');
  };

  const togglePublish = async () => {
    if (!program) return;
    await attempt(
      async () => {
        const saved = await apiFetch<SavedProgram>(`/admin/programs/${program.id}/publish`, {
          method: 'PATCH',
          body: JSON.stringify({ isPublished: !program.isPublished }),
        });
        patchProgram((held) => ({ ...held, ...saved }));
        return program.isPublished ? 'Program moved to draft.' : 'Program published.';
      },
      program.isPublished
        ? 'Program could not be moved to draft.'
        : 'Program could not be published.',
    );
  };

  // Only a first load that fails has nothing to show.
  if (loadError && programs === null) {
    return (
      <AppShell>
        <EmptyState
          description="This program could not be loaded right now."
          title="Program unavailable"
        />
      </AppShell>
    );
  }

  if (programs === null) {
    return (
      <AppShell>
        <p className="text-body-200 text-foreground-faint">Loading program...</p>
      </AppShell>
    );
  }

  if (!program) {
    return (
      <AppShell>
        <EmptyState
          description="The selected program could not be found."
          title="Program unavailable"
        />
      </AppShell>
    );
  }

  const titleInputId = 'program-title';
  const descriptionInputId = 'program-description';
  const disciplineSelectId = 'program-discipline';
  const featuredDemoId = 'program-featured-demo';
  const newCourseInputId = 'new-course-title';

  return (
    <AppShell>
      <div className="grid gap-600 xl:grid-cols-split">
        <form onSubmit={saveProgram}>
          <Card className="flex flex-col gap-500">
            <div className="flex flex-col gap-300">
              <h1 className="type-display-500">{program.title}</h1>
              <div className="flex flex-wrap items-center gap-200">
                <Badge label={getDisciplineLabel(program.discipline)} />
                {program.isFeaturedDemo ? <Badge label="Demo" /> : null}
                <Badge
                  label={program.isPublished ? 'Published' : 'Draft'}
                  variant={program.isPublished ? 'success' : 'neutral'}
                />
              </div>
            </div>

            <Field htmlFor={titleInputId} label="Program title">
              <Input
                id={titleInputId}
                value={draft.title}
                onChange={(event) => setDraft((prev) => ({ ...prev, title: event.target.value }))}
              />
            </Field>
            <Field htmlFor={descriptionInputId} label="Program description">
              <Textarea
                id={descriptionInputId}
                rows={6}
                value={draft.description}
                onChange={(event) =>
                  setDraft((prev) => ({ ...prev, description: event.target.value }))
                }
              />
            </Field>
            <Field htmlFor={disciplineSelectId} label="Discipline">
              <Select
                id={disciplineSelectId}
                value={draft.discipline}
                onChange={(event) =>
                  setDraft((prev) => ({ ...prev, discipline: event.target.value as Discipline }))
                }
              >
                {Object.values(Discipline).map((discipline) => (
                  <option key={discipline} value={discipline}>
                    {getDisciplineLabel(discipline)}
                  </option>
                ))}
              </Select>
            </Field>
            <Checkbox
              checked={draft.isFeaturedDemo}
              id={featuredDemoId}
              label="Featured demo program"
              onChange={(event) =>
                setDraft((prev) => ({ ...prev, isFeaturedDemo: event.target.checked }))
              }
            />
            <CardActions>
              <Button type="submit" variant="primary">
                Save program
              </Button>
              <Button onClick={togglePublish} variant="secondary">
                {program.isPublished ? 'Move to draft' : 'Publish program'}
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
        </form>

        <section className="flex flex-col gap-400">
          <SectionHeader title="Course list" />
          <form onSubmit={createCourse}>
            <Card className="flex flex-col gap-400">
              <Field htmlFor={newCourseInputId} label="New course">
                <Input
                  id={newCourseInputId}
                  placeholder="New course title"
                  value={newCourseTitle}
                  onChange={(event) => setNewCourseTitle(event.target.value)}
                />
              </Field>
              <CardActions>
                <Button type="submit" variant="secondary">
                  Add course
                </Button>
              </CardActions>
            </Card>
          </form>

          <List>
            {program.courses.map((course) => (
              <ListRow
                badges={
                  <>
                    {program.isFeaturedDemo ? <Badge label="Demo track" /> : null}
                    <Badge
                      label={course.isPublished ? 'Published' : 'Draft'}
                      variant={course.isPublished ? 'success' : 'neutral'}
                    />
                  </>
                }
                key={course.id}
                meta={`${course.lessons.length} lessons in this course`}
                stack
                title={course.title}
                trailing={
                  <ButtonLink href={`/admin/courses/${course.id}`} size="sm" variant="secondary">
                    Manage lessons
                  </ButtonLink>
                }
              />
            ))}
          </List>
        </section>
      </div>
    </AppShell>
  );
}
