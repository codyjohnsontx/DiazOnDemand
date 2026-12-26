/**
 * What the admin content routes answer for a body their schema refuses.
 *
 * A bare `schema.parse` throws a ZodError, which Nest answers as a 500, and the
 * admin pages then print "Internal server error" where the reason belongs. All
 * six routes go through one check in `admin.controller.ts`; these drive each of
 * them through the real controller and request schema.
 */
import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { AdminController } from '../admin/admin.controller.js';
import type { AdminService } from '../admin/admin.service.js';

const PROGRAM_ID = '11111111-1111-4111-8111-111111111111';
const COURSE_ID = '22222222-2222-4222-8222-222222222222';

function adminApi() {
  const service = {
    createProgram: vi.fn(),
    updateProgram: vi.fn(),
    createCourse: vi.fn(),
    updateCourse: vi.fn(),
    createLesson: vi.fn(),
    updateLesson: vi.fn(),
  };
  const controller = new AdminController(service as unknown as AdminService, null as never);

  return { controller, service };
}

/** The refusal exactly as an admin page receives it. */
function refusal(request: () => unknown) {
  let thrown: unknown = null;
  try {
    request();
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toBeInstanceOf(BadRequestException);
  return (thrown as BadRequestException).message;
}

describe('an empty title on an admin content route', () => {
  const { controller, service } = adminApi();
  const requests: Array<[string, () => unknown]> = [
    ['POST /admin/programs', () => controller.createProgram({ title: '' })],
    ['PATCH /admin/programs/:id', () => controller.updateProgram('program', { title: '' })],
    ['POST /admin/courses', () => controller.createCourse({ programId: PROGRAM_ID, title: '' })],
    ['PATCH /admin/courses/:id', () => controller.updateCourse('course', { title: '' })],
    ['POST /admin/lessons', () => controller.createLesson({ courseId: COURSE_ID, title: '' })],
    ['PATCH /admin/lessons/:id', () => controller.updateLesson('lesson', { title: '' })],
  ];

  it.each(requests)('%s answers a 400 that says to enter one', (_route, request) => {
    expect(refusal(request)).toBe('Enter a title.');
  });

  it('reaches no service', () => {
    for (const [, request] of requests) refusal(request);

    for (const method of Object.values(service)) expect(method).not.toHaveBeenCalled();
  });
});

describe('a lesson length the API cannot store', () => {
  it('refuses a fraction of a second and says what a length is', () => {
    const { controller, service } = adminApi();

    expect(refusal(() => controller.updateLesson('lesson', { durationSeconds: 90.5 }))).toBe(
      'Enter the length as a whole number of seconds.',
    );
    expect(
      refusal(() =>
        controller.createLesson({ courseId: COURSE_ID, title: 'Frames', durationSeconds: 90.5 }),
      ),
    ).toBe('Enter the length as a whole number of seconds.');
    expect(service.updateLesson).not.toHaveBeenCalled();
    expect(service.createLesson).not.toHaveBeenCalled();
  });

  it('refuses text and a negative length', () => {
    const { controller, service } = adminApi();

    expect(refusal(() => controller.updateLesson('lesson', { durationSeconds: '5 min' }))).toBe(
      'durationSeconds: Expected number, received string',
    );
    expect(refusal(() => controller.updateLesson('lesson', { durationSeconds: -5 }))).toBe(
      'The length cannot be negative.',
    );
    expect(service.updateLesson).not.toHaveBeenCalled();
  });

  it('still takes null as no length, and a whole number as the length', () => {
    const { controller, service } = adminApi();

    controller.updateLesson('lesson', { durationSeconds: null });
    controller.updateLesson('lesson', { durationSeconds: 300 });

    expect(service.updateLesson).toHaveBeenNthCalledWith(
      1,
      'lesson',
      { durationSeconds: null },
      undefined,
    );
    expect(service.updateLesson).toHaveBeenNthCalledWith(
      2,
      'lesson',
      { durationSeconds: 300 },
      undefined,
    );
  });
});

describe('a refused admin body', () => {
  it('names the field for a problem the schema has no sentence for, and lists every problem', () => {
    const { controller } = adminApi();

    expect(refusal(() => controller.createCourse({ title: '' }))).toBe(
      'programId: Required; Enter a title.',
    );
  });

  it('carries nothing but the reasons', () => {
    const { controller } = adminApi();
    const message = refusal(() => controller.createLesson({ courseId: 'nope', title: '' }));

    expect(message).toBe('courseId: Invalid uuid; Enter a title.');
    expect(message).not.toMatch(/zod|issues|\{|\n/i);
  });
});
