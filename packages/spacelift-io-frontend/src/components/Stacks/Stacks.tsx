import { InfoCard } from "@backstage/core-components";
import { coreApis, useApi } from "@backstage/frontend-plugin-api";
import { Box, Button } from "@material-ui/core";
import { Alert } from "@material-ui/lab";
import { isSpaceliftNotConnectedError } from "../../api/SpaceliftApiClient";
import { useFetchStacks } from "../../hooks/useFetchStacks";
import { useSpaceliftAuth } from "../../hooks/useSpaceliftAuth";
import { useTriggerRun } from "../../hooks/useTriggerRun";
import { ConnectSpaceliftPrompt } from "../ConnectSpaceliftPrompt";
import { SpaceliftStacksTable } from "../SpaceliftStacksTable";

export const StacksPage = () => {
  const config = useApi(coreApis.config);
  const readOnly = config.getOptionalBoolean("spacelift.readOnly") ?? false;

  const {
    stacks,
    loading: stacksLoading,
    error: stacksError,
    retry: getStacks,
    updateStackState,
  } = useFetchStacks();
  const {
    triggerRun,
    triggeringStackId,
    error: errorTriggerRun,
    clear: clearTriggerRunError,
  } = useTriggerRun();
  const {
    connecting,
    error: authError,
    connect,
    clearError: clearAuthError,
  } = useSpaceliftAuth({
    onConnected: () => {
      clearTriggerRunError();
      getStacks();
    },
  });

  const handleTriggerRun = async (stackId: string) => {
    const res = await triggerRun(stackId);
    if (res?.id) {
      updateStackState(stackId, "READY");
    }
  };

  const notConnected =
    isSpaceliftNotConnectedError(stacksError) ||
    isSpaceliftNotConnectedError(errorTriggerRun);

  return (
    <Box
      px={3}
      pb={3}
      display="flex"
      flexDirection="column"
      style={{ gap: "16px" }}
    >
      {authError && (
        <Alert variant="outlined" severity="error" onClose={clearAuthError}>
          Spacelift authentication failed: {authError.message}
        </Alert>
      )}
      {notConnected ? (
        <InfoCard title="Connect your Spacelift account">
          <Box
            display="flex"
            flexDirection="column"
            alignItems="flex-start"
            style={{ gap: "16px" }}
          >
            <ConnectSpaceliftPrompt
              connecting={connecting}
              onConnect={connect}
            />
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
            <Alert
              variant="outlined"
              severity="warning"
              onClose={clearTriggerRunError}
            >
              Spacelift action failed: {errorTriggerRun.message}
            </Alert>
          )}
          <SpaceliftStacksTable
            stacks={stacks}
            loading={stacksLoading}
            triggerRun={readOnly ? undefined : handleTriggerRun}
            triggeringStackId={triggeringStackId}
          />
        </>
      )}
    </Box>
  );
};
