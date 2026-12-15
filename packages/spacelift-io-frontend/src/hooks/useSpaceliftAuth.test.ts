import { useApi } from '@backstage/frontend-plugin-api';
import { act, renderHook } from '@testing-library/react';
import { useSpaceliftAuth } from './useSpaceliftAuth';

jest.mock('@backstage/frontend-plugin-api', () => ({
  ...jest.requireActual('@backstage/frontend-plugin-api'),
  useApi: jest.fn(),
}));

const mockSpaceliftApi = {
  getStacks: jest.fn(),
  triggerRun: jest.fn(),
  getOAuthStatus: jest.fn(),
  startOAuth: jest.fn(),
  disconnectOAuth: jest.fn(),
  getBackendOrigin: jest.fn(),
};

const mockUseApi = useApi as jest.Mock;
const backendOrigin = 'http://localhost:7007';

describe('useSpaceliftAuth', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockUseApi.mockReturnValue(mockSpaceliftApi);
    mockSpaceliftApi.getOAuthStatus.mockResolvedValue({ connected: false });
    mockSpaceliftApi.getBackendOrigin.mockResolvedValue(backendOrigin);
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('should start with loading true until initial status resolves', async () => {
    mockSpaceliftApi.getOAuthStatus.mockResolvedValueOnce({ connected: true });

    const { result } = renderHook(() => useSpaceliftAuth());
    expect(result.current.loading).toBe(true);

    await act(async () => {
      await Promise.resolve();
    });

    expect(result.current.loading).toBe(false);
    expect(result.current.connected).toBe(true);
    expect(result.current.error).toBeNull();
  });

  it('should capture errors from initial status check', async () => {
    const err = new Error('Status failed');
    mockSpaceliftApi.getOAuthStatus.mockRejectedValueOnce(err);

    const { result } = renderHook(() => useSpaceliftAuth());
    await act(async () => {
      await Promise.resolve();
    });

    expect(result.current.error).toEqual(err);

    act(() => {
      result.current.clearError();
    });
    expect(result.current.error).toBeNull();
  });

  it('should open popup, poll until connected, close popup, and invoke onConnected', async () => {
    const onConnected = jest.fn();
    const popup = { closed: false, close: jest.fn() };
    jest.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);
    mockSpaceliftApi.startOAuth.mockResolvedValueOnce({
      authorizationUrl: 'https://ishdril.app.spacelift.tf/oauth2/authorize',
    });

    const { result } = renderHook(() => useSpaceliftAuth({ onConnected }));
    await act(async () => {
      await Promise.resolve();
    });

    await act(async () => {
      await result.current.connect();
    });

    expect(result.current.connecting).toBe(true);
    expect(window.open).toHaveBeenCalledWith(
      'https://ishdril.app.spacelift.tf/oauth2/authorize',
      'spacelift-oauth',
      'width=600,height=700,popup=yes'
    );

    mockSpaceliftApi.getOAuthStatus.mockResolvedValueOnce({ enabled: true, connected: true });
    await act(async () => {
      jest.advanceTimersByTime(1500);
      await Promise.resolve();
    });

    expect(result.current.connecting).toBe(false);
    expect(result.current.connected).toBe(true);
    expect(popup.close).toHaveBeenCalledTimes(1);
    expect(onConnected).toHaveBeenCalledTimes(1);
  });

  it('should finish immediately when the popup posts spacelift-oauth-connected', async () => {
    const onConnected = jest.fn();
    const popup = { closed: false, close: jest.fn() };
    jest.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);
    mockSpaceliftApi.startOAuth.mockResolvedValueOnce({
      authorizationUrl: 'https://ishdril.app.spacelift.tf/oauth2/authorize',
    });

    const { result } = renderHook(() => useSpaceliftAuth({ onConnected }));
    await act(async () => {
      await Promise.resolve();
    });

    await act(async () => {
      await result.current.connect();
    });

    // Unrelated messages or messages from another origin are ignored.
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: backendOrigin,
          data: { type: 'other-message' },
          source: popup as unknown as Window,
        })
      );
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: 'https://evil.example',
          data: { type: 'spacelift-oauth-connected' },
          source: popup as unknown as Window,
        })
      );
    });
    expect(result.current.connecting).toBe(true);

    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: backendOrigin,
          data: { type: 'spacelift-oauth-connected' },
          source: popup as unknown as Window,
        })
      );
    });

    expect(result.current.connecting).toBe(false);
    expect(result.current.connected).toBe(true);
    expect(popup.close).toHaveBeenCalledTimes(1);
    expect(onConnected).toHaveBeenCalledTimes(1);
  });

  it('should stop polling when the popup is closed without connecting', async () => {
    const popup = { closed: true, close: jest.fn() };
    jest.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);
    mockSpaceliftApi.startOAuth.mockResolvedValueOnce({
      authorizationUrl: 'https://ishdril.app.spacelift.tf/oauth2/authorize',
    });

    const { result } = renderHook(() => useSpaceliftAuth());
    await act(async () => {
      await Promise.resolve();
    });

    await act(async () => {
      await result.current.connect();
    });

    mockSpaceliftApi.getOAuthStatus.mockResolvedValueOnce({ enabled: true, connected: false });
    await act(async () => {
      jest.advanceTimersByTime(1500);
      await Promise.resolve();
    });

    expect(result.current.connecting).toBe(false);
    expect(result.current.connected).toBe(false);
  });

  it('should report an error when the popup is blocked', async () => {
    jest.spyOn(window, 'open').mockReturnValue(null);
    mockSpaceliftApi.startOAuth.mockResolvedValueOnce({
      authorizationUrl: 'https://ishdril.app.spacelift.tf/oauth2/authorize',
    });

    const { result } = renderHook(() => useSpaceliftAuth());
    await act(async () => {
      await Promise.resolve();
    });

    await act(async () => {
      await result.current.connect();
    });

    expect(result.current.connecting).toBe(false);
    expect(result.current.error?.message).toContain('Popup was blocked');
  });

  it('should handle errors from startOAuth and polling', async () => {
    mockSpaceliftApi.startOAuth.mockRejectedValueOnce(new Error('Start failed'));

    const { result } = renderHook(() => useSpaceliftAuth());
    await act(async () => {
      await Promise.resolve();
    });

    await act(async () => {
      await result.current.connect();
    });
    expect(result.current.error?.message).toEqual('Start failed');

    const popup = { closed: false, close: jest.fn() };
    jest.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);
    mockSpaceliftApi.startOAuth.mockResolvedValueOnce({
      authorizationUrl: 'https://ishdril.app.spacelift.tf/oauth2/authorize',
    });
    await act(async () => {
      await result.current.connect();
    });

    mockSpaceliftApi.getOAuthStatus.mockRejectedValueOnce(new Error('Poll failed'));
    await act(async () => {
      jest.advanceTimersByTime(1500);
      await Promise.resolve();
    });

    expect(result.current.connecting).toBe(false);
    expect(result.current.error?.message).toEqual('Poll failed');
  });

  it('should disconnect and invoke onDisconnected', async () => {
    const onDisconnected = jest.fn();
    mockSpaceliftApi.getOAuthStatus.mockResolvedValueOnce({ enabled: true, connected: true });
    mockSpaceliftApi.disconnectOAuth.mockResolvedValueOnce(undefined);

    const { result } = renderHook(() => useSpaceliftAuth({ onDisconnected }));
    await act(async () => {
      await Promise.resolve();
    });

    await act(async () => {
      await result.current.disconnect();
    });

    expect(mockSpaceliftApi.disconnectOAuth).toHaveBeenCalledTimes(1);
    expect(result.current.connected).toBe(false);
    expect(onDisconnected).toHaveBeenCalledTimes(1);
  });

  it('should capture errors from disconnect', async () => {
    mockSpaceliftApi.disconnectOAuth.mockRejectedValueOnce(new Error('Logout failed'));

    const { result } = renderHook(() => useSpaceliftAuth());
    await act(async () => {
      await Promise.resolve();
    });

    await act(async () => {
      await result.current.disconnect();
    });

    expect(result.current.error?.message).toEqual('Logout failed');
  });

  it('should stop polling and surface an error if sign-in times out', async () => {
    mockSpaceliftApi.startOAuth.mockResolvedValueOnce({
      authorizationUrl: 'https://ishdril.app.spacelift.tf/oauth2/authorize?state=timeout',
    });
    const fakePopup = { closed: false, close: jest.fn() };
    jest.spyOn(window, 'open').mockReturnValue(fakePopup as unknown as Window);

    const { result } = renderHook(() => useSpaceliftAuth());
    await act(async () => {
      await Promise.resolve();
    });

    await act(async () => {
      await result.current.connect();
    });

    await act(async () => {
      jest.advanceTimersByTime(10 * 60 * 1000);
      await Promise.resolve();
    });

    expect(result.current.connecting).toBe(false);
    expect(result.current.error?.message).toContain('timed out');
  });
});
