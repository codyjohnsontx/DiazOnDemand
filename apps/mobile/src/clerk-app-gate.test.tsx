/**
 * Clerk Core 3 ends a launch that cannot reach Clerk in `status: 'error'` with
 * `isLoaded` still false. Measured in Expo Go 54 against an unreachable Frontend API:
 * the gate rendered its spinner forever. These pin what replaced it: an unreachable
 * screen with a Retry that reloads Clerk, and never the sign-in form, because a
 * signed-in member launching offline would otherwise be shown it.
 */
import { ActivityIndicator } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
// Babel hoists the `jest.mock` calls below above this import.
import { ClerkAppGate } from './clerk-app-gate';
import { visibleText } from './test-support';

let mockStatus = 'loading';
let mockIsLoaded = false;
const mockReload = jest.fn<Promise<void>, []>();

jest.mock('@clerk/expo', () => ({
  useAuth: () => ({ isLoaded: mockIsLoaded, isSignedIn: false }),
  useClerk: () => ({ status: mockStatus }),
  getClerkInstance: () => ({ __internal_reloadInitialResources: mockReload }),
}));

jest.mock('./sign-in-screen', () => ({
  messages: jest.requireActual('./sign-in-screen').messages,
  SignInScreen: () => {
    const { Text } = jest.requireActual('react-native');
    return <Text>sign-in form</Text>;
  },
}));

jest.mock('./mobile-app', () => ({ MobileApp: () => null }));
jest.mock('./auth-provider', () => ({
  AuthTokenProvider: ({ children }: { children: unknown }) => children,
}));

jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual('react-native');
  return { SafeAreaView: View };
});

const unreachable = 'We could not reach the sign-in service. Check your connection and try again.';

function render(): ReactTestRenderer {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(<ClerkAppGate />);
  });
  return tree;
}

function retryButton(root: ReactTestInstance): ReactTestInstance {
  const [button] = root.findAll(
    (node) => node.props.accessibilityRole === 'button' && typeof node.props.onPress === 'function',
  );
  if (!button) throw new Error('no Retry button rendered');
  return button;
}

beforeEach(() => {
  mockStatus = 'loading';
  mockIsLoaded = false;
  mockReload.mockReset();
});

it('shows the unreachable screen, not the sign-in form, when Clerk failed to load', () => {
  mockStatus = 'error';
  const tree = render();

  expect(visibleText(tree)).toContain(unreachable);
  expect(visibleText(tree)).toContain('Retry');
  expect(visibleText(tree)).not.toContain('sign-in form');
});

it('keeps the spinner while Clerk is still loading', () => {
  const tree = render();

  expect(tree.root.findAllByType(ActivityIndicator)).toHaveLength(1);
  expect(visibleText(tree)).not.toContain(unreachable);
  expect(visibleText(tree)).not.toContain('sign-in form');
});

it('reloads Clerk on Retry, refuses a second press in flight, and stays put if it fails', async () => {
  mockStatus = 'error';
  let fail!: (error: Error) => void;
  mockReload.mockReturnValue(
    new Promise<void>((_, reject) => {
      fail = reject;
    }),
  );
  const tree = render();

  act(() => {
    retryButton(tree.root).props.onPress();
  });
  act(() => {
    retryButton(tree.root).props.onPress();
  });
  expect(mockReload).toHaveBeenCalledTimes(1);
  expect(retryButton(tree.root).props.disabled).toBe(true);

  await act(async () => {
    fail(new Error('network_error'));
  });

  expect(visibleText(tree)).toContain(unreachable);
  expect(visibleText(tree)).toContain('Retry');
  expect(retryButton(tree.root).props.disabled).toBe(false);
});
