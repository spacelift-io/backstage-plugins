import { InfoCard } from '@backstage/core-components';
import { useApi } from '@backstage/frontend-plugin-api';
import { Avatar, Box, Button, Chip, CircularProgress, Typography } from '@material-ui/core';
import { Alert } from '@material-ui/lab';
import { useEffect, useState } from 'react';
import { ISpaceliftApi, spaceliftApiRef, SpaceliftViewer } from '../../api/SpaceliftApiClient';
import { useSpaceliftAuth } from '../../hooks/useSpaceliftAuth';
import { ConnectSpaceliftPrompt } from '../ConnectSpaceliftPrompt';

export const SpaceliftSettings = () => {
  const spaceliftApi = useApi<ISpaceliftApi>(spaceliftApiRef);
  const { loading, connected, connecting, error, connect, disconnect, clearError } =
    useSpaceliftAuth();
  const [viewer, setViewer] = useState<SpaceliftViewer | null>(null);
  const [viewerLoading, setViewerLoading] = useState(false);

  useEffect(() => {
    if (!connected) {
      setViewer(null);
      setViewerLoading(false);
      return undefined;
    }

    let cancelled = false;
    setViewerLoading(true);
    spaceliftApi
      .getViewer()
      .then(result => {
        if (!cancelled) {
          setViewer(result);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setViewer(null);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setViewerLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [connected, spaceliftApi]);

  return (
    <Box px={3} display="flex" flexDirection="column" style={{ gap: '16px' }}>
      {error && (
        <Alert variant="outlined" severity="error" onClose={clearError}>
          Spacelift authentication failed: {error.message}
        </Alert>
      )}
      <InfoCard title="Spacelift">
        <Box display="flex" flexDirection="column" alignItems="flex-start" style={{ gap: '16px' }}>
          {loading ? (
            <CircularProgress size={24} aria-label="Checking Spacelift connection" />
          ) : connected ? (
            <>
              {viewerLoading ? (
                <CircularProgress size={24} aria-label="Loading Spacelift account details" />
              ) : viewer ? (
                <Box display="flex" flexDirection="column" style={{ gap: '8px' }}>
                  <Box display="flex" alignItems="center" style={{ gap: '12px' }}>
                    {viewer.avatarURL && <Avatar src={viewer.avatarURL} alt={viewer.name} />}
                    <Box>
                      <Typography variant="subtitle1">{viewer.name}</Typography>
                      <Typography variant="body2" color="textSecondary">
                        {viewer.email || viewer.id}
                      </Typography>
                    </Box>
                  </Box>
                  <Typography variant="body2" color="textSecondary">
                    Role: {viewer.admin ? 'Admin' : 'Member'}
                    {viewer.identityProvider ? ` · Provider: ${viewer.identityProvider}` : ''}
                  </Typography>
                  {viewer.teams.length > 0 && (
                    <Box display="flex" flexWrap="wrap" style={{ gap: '6px' }}>
                      {viewer.teams.map(team => (
                        <Chip key={team} label={team} size="small" />
                      ))}
                    </Box>
                  )}
                  <Typography variant="body2" color="textSecondary">
                    Session valid until: {new Date(viewer.validUntil * 1000).toLocaleString()}
                  </Typography>
                </Box>
              ) : (
                <Typography variant="body1">
                  Your Spacelift account is connected. Disconnect to revoke this Backstage session.
                </Typography>
              )}
              <Button variant="outlined" color="secondary" onClick={disconnect}>
                Disconnect
              </Button>
            </>
          ) : (
            <ConnectSpaceliftPrompt connecting={connecting} onConnect={connect} />
          )}
        </Box>
      </InfoCard>
    </Box>
  );
};
