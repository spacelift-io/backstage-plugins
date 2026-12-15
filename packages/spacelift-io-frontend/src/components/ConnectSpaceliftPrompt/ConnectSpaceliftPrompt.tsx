import { Button, Typography } from '@material-ui/core';

type ConnectSpaceliftPromptProps = {
  connecting: boolean;
  onConnect: () => void;
};

export const ConnectSpaceliftPrompt = ({
  connecting,
  onConnect,
}: ConnectSpaceliftPromptProps) => (
  <>
    <Typography variant="body1">
      Connect your Spacelift account to view stacks and trigger runs with your own Spacelift
      permissions.
    </Typography>
    <Button variant="contained" color="primary" disabled={connecting} onClick={onConnect}>
      {connecting ? 'Connecting...' : 'Connect with Spacelift'}
    </Button>
  </>
);
