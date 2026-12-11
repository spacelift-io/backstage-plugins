import { useApi } from '@backstage/core-plugin-api';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ISpaceliftApi, spaceliftApiRef } from '../api/SpaceliftApiClient';

const OAUTH_POLL_INTERVAL_MS = 1500;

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
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopPolling = useCallback(() => {
    if (pollRef.current !== null) {
      clearInterval(pollRef.current);
      pollRef.current = null;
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

      pollRef.current = setInterval(async () => {
        const popupClosed = popup.closed;
        try {
          const status = await spaceliftApi.getOAuthStatus();
          if (status.connected) {
            stopPolling();
            setOAuthEnabled(status.enabled);
            setConnected(true);
            setConnecting(false);
            if (!popup.closed) {
              popup.close();
            }
            onConnected?.();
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
      onDisconnected?.();
    } catch (err) {
      setError(err as Error);
    }
  }, [onDisconnected, spaceliftApi, stopPolling]);

  return {
    oauthEnabled,
    connected,
    connecting,
    error,
    connect,
    disconnect,
    clearError: () => setError(null),
  };
};
