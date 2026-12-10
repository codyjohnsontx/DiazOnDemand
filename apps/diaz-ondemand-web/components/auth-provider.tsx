'use client';

import { ClerkProvider, useAuth } from '@clerk/nextjs';
import type { ReactNode } from 'react';
import { createContext, useContext } from 'react';
import { clerkEnabled, devUserId } from '@/lib/config';
import type { AuthStatus } from '@/lib/lesson-load';

type AuthTokenContextValue = {
  getToken: () => Promise<string | null>;
  // 'loading' lasts for as long as Clerk has not loaded, which is forever when
  // Clerk refuses the host or its script never arrives. getToken waits on that
  // load, so anything that must work signed out has to read this instead of
  // awaiting a token.
  status: AuthStatus;
};

const AuthTokenContext = createContext<AuthTokenContextValue>({
  getToken: async () => null,
  status: 'signed-out',
});
// Without Clerk the token is always null, and the dev bypass is a session in
// all but name: requestApi sends its user id instead of a token.
const BYPASS_AUTH_TOKEN_VALUE: AuthTokenContextValue = {
  getToken: async () => null,
  status: devUserId ? 'signed-in' : 'signed-out',
};

export function useAuthToken() {
  return useContext(AuthTokenContext);
}

function ClerkTokenProvider({ children }: { children: ReactNode }) {
  const { getToken, isLoaded, isSignedIn } = useAuth();
  const status: AuthStatus = !isLoaded ? 'loading' : isSignedIn ? 'signed-in' : 'signed-out';

  return (
    <AuthTokenContext.Provider value={{ getToken, status }}>{children}</AuthTokenContext.Provider>
  );
}

export function AuthProvider({ children }: { children: ReactNode }) {
  if (!clerkEnabled) {
    return (
      <AuthTokenContext.Provider value={BYPASS_AUTH_TOKEN_VALUE}>
        {children}
      </AuthTokenContext.Provider>
    );
  }

  return (
    <ClerkProvider>
      <ClerkTokenProvider>{children}</ClerkTokenProvider>
    </ClerkProvider>
  );
}
