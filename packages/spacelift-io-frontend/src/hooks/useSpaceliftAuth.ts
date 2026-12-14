import { useApi } from '@backstage/frontend-plugin-api';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ISpaceliftApi, spaceliftApiRef, SpaceliftViewer } from '../api/SpaceliftApiClient';

const OAUTH_POLL_INTERVAL_MS = 1500;
const OAUTH_POLL_TIMEOUT_MS = 10 * 60 * 1000;
const OAUTH_CONNECTED_MESSAGE = 'spacelift-oauth-connected';

export type UseSpaceliftAuthOptions = {
  onConnected?: () => void;
  onDisconnected?: () => void;
};

export const useSpaceliftAuth = ({
  onConnected,
  onDisconnected,
}: UseSpaceliftAuthOptions = {}) => {
  const spaceliftApi = useApi<ISpaceliftApi>(spaceliftApiRef);
  const [loading, setLoading] = useState(true);
  const [oauthEnabled, setOAuthEnabled] = useState(true);
  const [connected, setConnected] = useState(false);
  const [viewer, setViewer] = useState<SpaceliftViewer | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const mountedRef = useRef(true);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const messageListenerRef = useRef<((event: MessageEvent) => void) | null>(null);
  const onConnectedRef = useRef(onConnected);
  const onDisconnectedRef = useRef(onDisconnected);
  onConnectedRef.current = onConnected;
  onDisconnectedRef.current = onDisconnected;

  const stopPolling = useCallback(() => {
    if (pollRef.current !== null) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
    if (messageListenerRef.current !== null) {
      window.removeEventListener('message', messageListenerRef.current);
      messageListenerRef.current = null;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    spaceliftApi
      .getOAuthStatus()
      .then(status => {
        if (!mountedRef.current) return;
        setOAuthEnabled(status.enabled);
        setConnected(status.connected);
        setViewer(status.viewer ?? null);
      })
      .catch(err => {
        if (!mountedRef.current) return;
        setError(err as Error);
      })
      .finally(() => {
        if (!mountedRef.current) return;
        setLoading(false);
      });

    return () => {
      mountedRef.current = false;
      stopPolling();
    };
  }, [spaceliftApi, stopPolling]);

  const connect = useCallback(async () => {
    stopPolling();
    setError(null);
    setConnecting(true);

    try {
      const { authorizationUrl } = await spaceliftApi.startOAuth();
      const popup = window.open(
        authorizationUrl,
        'spacelift-oauth',
        'width=600,height=700,popup=yes'
      );

      if (!popup) {
        setConnecting(false);
        setError(new Error('Popup was blocked by the browser. Allow popups and try again.'));
        return;
      }

      const finishConnection = (nextViewer?: SpaceliftViewer | null) => {
        stopPolling();
        setOAuthEnabled(true);
        setConnected(true);
        setConnecting(false);
        if (nextViewer !== undefined) {
          setViewer(nextViewer);
        } else {
          spaceliftApi
            .getOAuthStatus()
            .then(status => {
              if (mountedRef.current) {
                setViewer(status.viewer ?? null);
              }
            })
            .catch(() => {});
        }
        if (!popup.closed) {
          popup.close();
        }
        onConnectedRef.current?.();
      };

      const onMessage = (event: MessageEvent) => {
        if (event.source !== popup || event.data?.type !== OAUTH_CONNECTED_MESSAGE) {
          return;
        }
        finishConnection();
      };
      messageListenerRef.current = onMessage;
      window.addEventListener('message', onMessage);

      const startedAt = Date.now();
      pollRef.current = setInterval(async () => {
        if (Date.now() - startedAt >= OAUTH_POLL_TIMEOUT_MS) {
          stopPolling();
          setConnecting(false);
          setError(new Error('Spacelift sign-in timed out. Please try again.'));
          return;
        }
        const popupClosed = popup.closed;
        try {
          const status = await spaceliftApi.getOAuthStatus();
          if (status.connected) {
            finishConnection(status.viewer ?? null);
            return;
          }
          if (popupClosed) {
            stopPolling();
            setConnecting(false);
          }
        } catch (err) {
          stopPolling();
          setConnecting(false);
          setError(err as Error);
        }
      }, OAUTH_POLL_INTERVAL_MS);
    } catch (err) {
      setConnecting(false);
      setError(err as Error);
    }
  }, [spaceliftApi, stopPolling]);

  const disconnect = useCallback(async () => {
    stopPolling();
    setError(null);
    try {
      await spaceliftApi.disconnectOAuth();
      setConnected(false);
      setViewer(null);
      onDisconnectedRef.current?.();
    } catch (err) {
      setError(err as Error);
    }
  }, [spaceliftApi, stopPolling]);

  const clearError = useCallback(() => setError(null), []);

  return {
    loading,
    oauthEnabled,
    connected,
    viewer,
    connecting,
    error,
    connect,
    disconnect,
    clearError,
  };
};
