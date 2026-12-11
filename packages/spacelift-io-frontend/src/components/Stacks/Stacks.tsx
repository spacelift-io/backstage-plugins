import { Content, Header, HeaderLabel, InfoCard, Page } from '@backstage/core-components';
import { configApiRef, useApi } from '@backstage/core-plugin-api';
import { Box, Button, Typography } from '@material-ui/core';
import { Alert } from '@material-ui/lab';
import { isSpaceliftNotConnectedError } from '../../api/SpaceliftApiClient';
import { useFetchStacks } from '../../hooks/useFetchStacks';
import { useSpaceliftAuth } from '../../hooks/useSpaceliftAuth';
import { useTriggerRun } from '../../hooks/useTriggerRun';
import { SpaceliftStacksTable } from '../SpaceliftStacksTable';

export const StacksPage = () => {
  const config = useApi(configApiRef);
  const readOnly = config.getOptionalBoolean('spacelift.readOnly') ?? false;

  const { stacks, loading: stacksLoading, error: stacksError, retry: getStacks } = useFetchStacks();
  const {
    oauthEnabled,
    connected,
    connecting,
    error: authError,
    connect,
    disconnect,
    clearError: clearAuthError,
  } = useSpaceliftAuth({
    onConnected: getStacks,
    onDisconnected: getStacks,
  });
  const {
    triggerRun,
    loading: loadingTriggerRun,
    error: errorTriggerRun,
    clear: clearTriggerRunError,
  } = useTriggerRun();

  const handleTriggerRun = async (stackId: string) => {
    const res = await triggerRun(stackId);
    if (res?.id) {
      getStacks();
    }
  };

  const notConnected = isSpaceliftNotConnectedError(stacksError);
  const isLoading = stacksLoading || loadingTriggerRun;

  return (
    <Page themeId="tool">
      <Header title="Spacelift" subtitle="Manage your stacks">
        <HeaderLabel label="Stacks" value="List of stacks" />
        {oauthEnabled && connected && !notConnected && (
          <Button variant="outlined" color="inherit" size="small" onClick={disconnect}>
            Disconnect
          </Button>
        )}
      </Header>
      <Content>
        <Box display="flex" flexDirection="column" style={{ gap: '16px' }}>
          {authError && (
            <Alert variant="outlined" severity="error" onClose={clearAuthError}>
              Spacelift authentication failed: {authError.message}
            </Alert>
          )}
          {notConnected ? (
            <InfoCard title="Connect your Spacelift account">
              <Box display="flex" flexDirection="column" alignItems="flex-start" style={{ gap: '16px' }}>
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
              </Box>
            </InfoCard>
          ) : (
            <>
              {stacksError && (
                <Alert
                  variant="outlined"
                  severity="error"
                  action={
                    <Button color="inherit" size="small" onClick={getStacks}>
                      RETRY
                    </Button>
                  }
                >
                  Failed to load Spacelift stacks: {stacksError.message}
                </Alert>
              )}
              {!stacksError && !readOnly && errorTriggerRun && (
                <Alert variant="outlined" severity="warning" onClose={clearTriggerRunError}>
                  Spacelift action failed: {errorTriggerRun.message}
                </Alert>
              )}
              <SpaceliftStacksTable
                stacks={stacks}
                loading={isLoading}
                triggerRun={readOnly ? undefined : handleTriggerRun}
              />
            </>
          )}
        </Box>
      </Content>
    </Page>
  );
};
