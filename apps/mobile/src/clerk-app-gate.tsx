import { getClerkInstance, useAuth, useClerk } from '@clerk/expo';
import { useState } from 'react';
import { ActivityIndicator, Pressable, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AuthTokenProvider } from './auth-provider';
import { MobileApp } from './mobile-app';
import { messages, SignInScreen } from './sign-in-screen';

export function ClerkAppGate() {
  const clerk = useClerk();
  const { isLoaded, isSignedIn } = useAuth();

  if (!isLoaded) {
    // Clerk Core 3 ends a launch that cannot reach Clerk in `status: 'error'` with
    // `isLoaded` still false, so without this branch the user sees a spinner forever.
    // It must not fall through to the sign-in form: a signed-in member who opens the
    // app offline would be shown it.
    if (clerk.status === 'error') {
      return <ClerkUnreachableScreen />;
    }
    return <LoadingScreen />;
  }

  if (!isSignedIn) {
    return <SignInScreen />;
  }

  return (
    <AuthTokenProvider>
      <MobileApp />
    </AuthTokenProvider>
  );
}

function LoadingScreen() {
  return (
    <SafeAreaView
      style={{
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#08090b',
      }}
    >
      <ActivityIndicator color="#c44a2d" />
    </SafeAreaView>
  );
}

function ClerkUnreachableScreen() {
  const [retrying, setRetrying] = useState(false);

  // A failed load leaves the same Clerk instance in place, and reloading its
  // initial resources is how @clerk/expo itself finishes such a load (it does this
  // when Clerk stops rejecting the app's version). @clerk/react watches for the
  // instance reaching `ready` and then marks the provider loaded, so this screen
  // unmounts by itself on success. On failure the status stays `error` and the
  // screen stays. The method is typed `@internal`, which is why it is used in this
  // one place only.
  const retry = () => {
    if (retrying) {
      return;
    }
    setRetrying(true);
    getClerkInstance()
      .__internal_reloadInitialResources()
      .catch(() => undefined)
      .finally(() => setRetrying(false));
  };

  return (
    <SafeAreaView
      style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: '#08090b' }}
    >
      <Text style={{ color: '#f3f0e8', fontSize: 20, fontWeight: '700', marginBottom: 8 }}>
        Sign-in is unavailable
      </Text>
      <Text accessibilityLiveRegion="polite" style={{ color: '#9aa3af', lineHeight: 22 }}>
        {messages.unreachable}
      </Text>
      <Pressable
        accessibilityRole="button"
        disabled={retrying}
        onPress={retry}
        style={({ pressed }) => ({
          alignItems: 'center',
          backgroundColor: pressed && !retrying ? '#a63c24' : '#c44a2d',
          borderRadius: 8,
          justifyContent: 'center',
          marginTop: 24,
          minHeight: 54,
          opacity: retrying ? 0.46 : 1,
          paddingHorizontal: 18,
        })}
      >
        {retrying ? (
          <ActivityIndicator color="#f3f0e8" />
        ) : (
          <Text style={{ color: '#f3f0e8', fontSize: 15, fontWeight: '800' }}>Retry</Text>
        )}
      </Pressable>
    </SafeAreaView>
  );
}
