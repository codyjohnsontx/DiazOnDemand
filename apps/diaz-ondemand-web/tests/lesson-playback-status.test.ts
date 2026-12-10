import { describe, expect, it } from 'vitest';
import { VideoProvider } from '@diaz/shared';
import { getPlaybackStatusMessage } from '../lib/lesson-playback-status';

const signInMessage = 'Sign in to save your progress.';

function messageFor(overrides: Partial<Parameters<typeof getPlaybackStatusMessage>[0]>) {
  return getPlaybackStatusMessage({
    authStatus: 'signed-in',
    provider: VideoProvider.MUX,
    currentCompleted: false,
    lastSavedAt: null,
    saveState: 'idle',
    ...overrides,
  });
}

describe('getPlaybackStatusMessage', () => {
  it('asks a signed-out visitor to sign in instead of promising a sync that never runs', () => {
    expect(messageFor({ authStatus: 'signed-out' })).toBe(signInMessage);
    expect(messageFor({ authStatus: 'signed-out', provider: VideoProvider.YOUTUBE })).toBe(
      signInMessage,
    );
  });

  it('asks a visitor to sign in while Clerk has not loaded, which may never end', () => {
    expect(messageFor({ authStatus: 'loading' })).toBe(signInMessage);
    expect(messageFor({ authStatus: 'loading', provider: VideoProvider.YOUTUBE })).toBe(
      signInMessage,
    );
  });

  it('keeps the sync copy for a signed-in member', () => {
    expect(messageFor({})).toBe('Progress sync starts once playback begins.');
    expect(messageFor({ saveState: 'saving' })).toBe('Saving progress...');
    expect(messageFor({ saveState: 'saved', lastSavedAt: '9:05 AM' })).toBe(
      'Progress saved at 9:05 AM.',
    );
    expect(messageFor({ saveState: 'error' })).toBe(
      'Progress save failed. We will retry automatically.',
    );
    expect(messageFor({ provider: VideoProvider.YOUTUBE })).toBe(
      'Demo video progress is not time-synced. Mark this lesson complete when you finish the walkthrough.',
    );
  });
});
