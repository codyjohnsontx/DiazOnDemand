import { AccessLevel } from '@diaz/db';
import { isStoredIdentifierAbsent } from '@diaz/shared';

/**
 * The rule every writer of `Lesson.muxPlaybackId` keeps: a PAID lesson may not
 * carry a playback id that was retired from it.
 *
 * An id is retired when a FREE lesson stops holding it, because a free lesson
 * publishes its id and nothing can recall it from whoever read it. That covers
 * the FREE -> PAID flip, a replacement or removal while still free, and the
 * webhook writes that swap one video for another. An id that only ever sat on
 * the lesson while it was PAID was never published, so it is not recorded.
 *
 * The record is only consulted while the lesson is PAID, so a lesson set back to
 * FREE may take the id again, and nothing has to be erased for that to work.
 */
type RetirementRow = {
  accessLevel: string;
  muxPlaybackId: string | null;
  retiredMuxPlaybackIds: string[];
};

/** Trimmed, so padding a retired id with whitespace does not make it a new one. */
export function isRetiredMuxPlaybackId(
  lesson: Pick<RetirementRow, 'retiredMuxPlaybackIds'>,
  muxPlaybackId: string | null,
): boolean {
  return (
    muxPlaybackId !== null &&
    !isStoredIdentifierAbsent(muxPlaybackId) &&
    lesson.retiredMuxPlaybackIds.some((retired) => retired.trim() === muxPlaybackId.trim())
  );
}

/** The column write that records what this write retires, or nothing to add. */
export function retireMuxPlaybackId(
  lesson: RetirementRow,
  next: { accessLevel: string; muxPlaybackId: string | null },
): { retiredMuxPlaybackIds?: string[] } {
  const stored = lesson.muxPlaybackId;
  const keepsIt = next.accessLevel === AccessLevel.FREE && next.muxPlaybackId === stored;

  if (
    lesson.accessLevel !== AccessLevel.FREE ||
    stored === null ||
    isStoredIdentifierAbsent(stored) ||
    keepsIt ||
    isRetiredMuxPlaybackId(lesson, stored)
  ) {
    return {};
  }

  return { retiredMuxPlaybackIds: [...lesson.retiredMuxPlaybackIds, stored] };
}
