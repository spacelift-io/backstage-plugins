import { useApi } from '@backstage/core-plugin-api';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ISpaceliftApi, spaceliftApiRef, SpaceliftViewer } from '../api/SpaceliftApiClient';

const OAUTH_POLL_INTERVAL_MS = 1500;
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
  const [oauthEnabled, setOAuthEnabled] = useState(false);
  const [connected, setConnected] = useState(false);
  const [viewer, setViewer] = useState<SpaceliftViewer | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const messageListenerRef = useRef<((event: MessageEvent) => void) | null>(null);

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
    let active = true;
    spaceliftApi
      .getOAuthStatus()
      .then(status => {
        if (!active) return;
        setOAuthEnabled(status.enabled);
        setConnected(status.connected);
        setViewer(status.viewer ?? null);
      })
      .catch(err => {
        if (!active) return;
        setError(err as Error);
      });

    return () => {
      active = false;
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
            .then(status => setViewer(status.viewer ?? null))
            .catch(() => {});
        }
        if (!popup.closed) {
          popup.close();
        }
        onConnected?.();
      };

      const onMessage = (event: MessageEvent) => {
        if (event.source !== popup || event.data?.type !== OAUTH_CONNECTED_MESSAGE) {
          return;
        }
        finishConnection();
      };
      messageListenerRef.current = onMessage;
      window.addEventListener('message', onMessage);

      pollRef.current = setInterval(async () => {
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
  }, [onConnected, spaceliftApi, stopPolling]);

  const disconnect = useCallback(async () => {
    stopPolling();
    setError(null);
    try {
      await spaceliftApi.disconnectOAuth();
      setConnected(false);
      setViewer(null);
      onDisconnected?.();
    } catch (err) {
      setError(err as Error);
    }
  }, [onDisconnected, spaceliftApi, stopPolling]);

  return {
    oauthEnabled,
    connected,
    viewer,
    connecting,
    error,
    connect,
    disconnect,
    clearError: () => setError(null),
  };
};
