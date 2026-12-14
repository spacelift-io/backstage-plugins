import { InfoCard } from '@backstage/core-components';
import { Avatar, Box, Button, Chip, Typography } from '@material-ui/core';
import { Alert } from '@material-ui/lab';
import { useSpaceliftAuth } from '../../hooks/useSpaceliftAuth';

export const SpaceliftSettings = () => {
  const { oauthEnabled, connected, viewer, connecting, error, connect, disconnect, clearError } =
    useSpaceliftAuth();

  return (
    <Box px={3} display="flex" flexDirection="column" style={{ gap: '16px' }}>
      {error && (
          <Alert variant="outlined" severity="error" onClose={clearError}>
            Spacelift authentication failed: {error.message}
          </Alert>
        )}
        <InfoCard title="Spacelift">
          <Box display="flex" flexDirection="column" alignItems="flex-start" style={{ gap: '16px' }}>
            {!oauthEnabled ? (
              <Typography variant="body1">
                This Backstage instance uses a shared Spacelift API key. Per-user authentication is
                not enabled.
              </Typography>
            ) : connected ? (
              <>
                {viewer ? (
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
                    Your Spacelift account is connected. Disconnect to revoke this Backstage
                    session.
                  </Typography>
                )}
                <Button variant="outlined" color="secondary" onClick={disconnect}>
                  Disconnect
                </Button>
              </>
            ) : (
              <>
                <Typography variant="body1">
                  Connect your Spacelift account to view stacks and trigger runs with your own
                  Spacelift permissions.
                </Typography>
                <Button
                  variant="contained"
                  color="primary"
                  disabled={connecting}
                  onClick={connect}
                >
                  {connecting ? 'Connecting...' : 'Connect with Spacelift'}
                </Button>
              </>
            )}
          </Box>
        </InfoCard>
      </Box>
  );
};
