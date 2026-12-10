import { VideoProvider } from '@diaz/shared';
import type { AuthStatus } from './lesson-load';

export type SaveState = 'idle' | 'saving' | 'saved' | 'error';

export function getPlaybackStatusMessage({
  authStatus,
  provider,
  currentCompleted,
  lastSavedAt,
  saveState,
}: {
  authStatus: AuthStatus;
  provider: VideoProvider;
  currentCompleted: boolean;
  lastSavedAt: string | null;
  saveState: SaveState;
}) {
  // Progress belongs to a session, and 'loading' may never end when Clerk
  // refuses the host, so only a signed-in visitor is told about syncing.
  if (authStatus !== 'signed-in') {
    return 'Sign in to save your progress.';
  }

  if (provider === VideoProvider.YOUTUBE) {
    if (saveState === 'error') {
      return 'Progress save failed. Mark the lesson complete again to retry.';
    }

    return currentCompleted
      ? `Marked complete${lastSavedAt ? ` at ${lastSavedAt}` : ''}.`
      : 'Demo video progress is not time-synced. Mark this lesson complete when you finish the walkthrough.';
  }

  if (saveState === 'saving') {
    return 'Saving progress...';
  }

  if (saveState === 'saved') {
    return `Progress saved ${lastSavedAt ? `at ${lastSavedAt}` : 'just now'}.`;
  }

  if (saveState === 'error') {
    return 'Progress save failed. We will retry automatically.';
  }

  return 'Progress sync starts once playback begins.';
}
