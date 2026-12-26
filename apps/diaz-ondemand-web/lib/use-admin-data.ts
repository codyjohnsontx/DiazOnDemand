'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useApiClient } from './api-client';

/**
 * What an admin page shows, and whether its last reload failed. A failed reload
 * leaves `data` alone, so the page keeps its forms and the message about the
 * save that came before it. Only a first load that fails leaves `data` null.
 */
export function useAdminData<T>(path: string) {
  const apiFetch = useApiClient();
  const [data, setData] = useState<T | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const latestData = useRef<T | null>(null);
  const latestLoad = useRef(0);

  /** Everything the page shows, newly answered by the API. Outdates any reload in flight. */
  const replace = useCallback((next: T) => {
    latestLoad.current += 1;
    latestData.current = next;
    setData(next);
    setLoadError(null);
  }, []);

  /** Puts what a save answered into the held data, which is all there is if the reload fails. */
  const patch = useCallback((change: (held: T) => T) => {
    if (latestData.current === null) return;
    latestData.current = change(latestData.current);
    setData(latestData.current);
  }, []);

  const load = useCallback(async () => {
    // A reload answers with the data as it was when it was asked. If a save has
    // changed it since, or a later reload was asked, that answer is the older one.
    const asked = ++latestLoad.current;
    const heldWhenAsked = latestData.current;
    try {
      const next = await apiFetch<T>(path);
      if (asked === latestLoad.current && latestData.current === heldWhenAsked) replace(next);
    } catch (requestError) {
      if (asked === latestLoad.current) setLoadError(requestError);
    }
  }, [apiFetch, path, replace]);

  useEffect(() => {
    void load();
  }, [load]);

  return { data, loadError, load, patch, replace };
}
