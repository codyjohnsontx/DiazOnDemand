// @vitest-environment jsdom
import { act, createElement, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const apiFetch = vi.hoisted(() => vi.fn());
// One object for every render: the lesson page reloads whenever its auth status
// or its API client changes identity.
const auth = vi.hoisted(() => ({ status: 'signed-out' }));
vi.mock('@/lib/api-client', () => ({ useApiClient: () => apiFetch }));
vi.mock('@/components/auth-provider', () => ({ useAuthToken: () => auth }));
vi.mock('next/navigation', () => ({ useParams: () => ({ id: 'none' }) }));
vi.mock('@mux/mux-player-react', () => ({ default: () => null }));

import FavoritesPage from '../app/favorites/page';
import LessonPage from '../app/lesson/[id]/page';
import NotFound from '../app/not-found';
import { ApiError } from '../lib/api-shared';

const answeredWith = (status: number, message: string) => {
  const detail = JSON.stringify({ message, error: message, statusCode: status });
  return new ApiError(`${status} ${detail}`, status, detail);
};

let root: Root;
let container: HTMLElement;

const text = () => container.textContent ?? '';
const links = () =>
  [...container.querySelectorAll('a')].map((entry) => [
    entry.textContent,
    entry.getAttribute('href'),
  ]);
const open = (page: ComponentType) => act(async () => root.render(createElement(page)));

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  apiFetch.mockReset();
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe('a lesson that does not exist', () => {
  it('says so in a sentence, without the status or the JSON the API answered', async () => {
    apiFetch.mockRejectedValue(answeredWith(404, 'Lesson not found'));
    await open(LessonPage);

    expect(text()).toBe('Lesson unavailableThis lesson could not be found.Back to library');
    expect(links()).toEqual([['Back to library', '/library']]);
  });

  it('prints nothing the API or the network answered for any other failure', async () => {
    apiFetch.mockRejectedValue(new TypeError('Failed to fetch'));
    await open(LessonPage);

    expect(text()).toBe(
      'Lesson unavailableThe lesson could not be loaded right now.Back to library',
    );
  });
});

describe('favorites that could not be loaded', () => {
  it('shows the error and does not say there are no saved lessons', async () => {
    apiFetch.mockRejectedValue(new TypeError('Failed to fetch'));
    await open(FavoritesPage);

    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      'Favorites could not be loaded right now.',
    );
    expect(text()).toBe('FavoritesFavorites could not be loaded right now.');
  });

  it('still says there are none when the list loaded empty', async () => {
    apiFetch.mockResolvedValue([]);
    await open(FavoritesPage);

    expect(text()).toBe('FavoritesNo saved lessons yetBrowse library');
  });

  it('still offers sign-in to a visitor who is signed out', async () => {
    apiFetch.mockRejectedValue(answeredWith(401, 'Unauthorized'));
    await open(FavoritesPage);

    expect(text()).toContain('Sign in to use favorites');
    expect(links()).toEqual([['Sign in', '/sign-in']]);
  });
});

describe('an address the app has no page for', () => {
  it('is answered by a page of the app, with a way back', async () => {
    await open(NotFound);

    expect(container.querySelector('h2')?.textContent).toBe('Page not found');
    expect(links()).toEqual([['Back to library', '/library']]);
  });
});
