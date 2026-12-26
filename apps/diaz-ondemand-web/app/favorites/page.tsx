'use client';

import { useEffect, useState } from 'react';
import type { FavoriteDto } from '@diaz/shared';
import { AppShell } from '@/components/app-shell';
import { EmptyState } from '@/components/empty-state';
import { FavoriteRow } from '@/components/favorite-row';
import { PageHeader } from '@/components/page-header';
import { List } from '@/components/ui/list';
import { useApiClient } from '@/lib/api-client';
import { ApiError } from '@/lib/api-shared';

export default function FavoritesPage() {
  const apiFetch = useApiClient();
  const [favorites, setFavorites] = useState<FavoriteDto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [requiresSignIn, setRequiresSignIn] = useState(false);

  const loadFavorites = async () => {
    try {
      const data = await apiFetch<FavoriteDto[]>('/favorites');
      setFavorites(data);
      setError(null);
      setRequiresSignIn(false);
    } catch (requestError) {
      if (requestError instanceof ApiError && requestError.status === 401) {
        setFavorites([]);
        setRequiresSignIn(true);
        setError('Sign in to keep a short list of the lessons you want to revisit.');
        return;
      }

      setRequiresSignIn(false);
      setError('Favorites could not be loaded right now.');
    }
  };

  useEffect(() => {
    void loadFavorites();
    // Mount-only load, kept as-is: loadFavorites is a new closure on every render, so listing it would
    // re-run this effect after every render, and since loadFavorites sets state that is an endless fetch loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const removeFavorite = async (lessonId: string) => {
    try {
      await apiFetch(`/favorites/${lessonId}`, { method: 'DELETE' });
      await loadFavorites();
    } catch (requestError) {
      if (requestError instanceof ApiError && requestError.status === 401) {
        setFavorites([]);
        setRequiresSignIn(true);
        setError('Sign in to keep a short list of the lessons you want to revisit.');
        return;
      }

      setRequiresSignIn(false);
      setError('Could not remove favorite. Please try again.');
    }
  };

  // A list that failed to load is not an empty one: saying "No saved lessons yet"
  // beside the error tells a member their saved lessons are gone. Signed out is
  // different, because the empty state is where the sign-in link is.
  const showEmptyState = favorites.length === 0 && (requiresSignIn || !error);

  return (
    <AppShell>
      <PageHeader title="Favorites" />

      {error ? (
        <p className="text-body-200 text-foreground-critical" role="alert">
          {error}
        </p>
      ) : null}

      {showEmptyState ? (
        <EmptyState
          ctaHref={requiresSignIn ? '/sign-in' : '/library'}
          ctaLabel={requiresSignIn ? 'Sign in' : 'Browse library'}
          title={requiresSignIn ? 'Sign in to use favorites' : 'No saved lessons yet'}
        />
      ) : null}

      {favorites.length > 0 ? (
        <List>
          {favorites.map((favorite) => (
            <FavoriteRow favorite={favorite} key={favorite.id} onRemove={removeFavorite} />
          ))}
        </List>
      ) : null}
    </AppShell>
  );
}
