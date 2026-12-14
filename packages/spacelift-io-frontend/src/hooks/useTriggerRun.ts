import { useApi } from '@backstage/frontend-plugin-api';
import { useCallback, useState } from 'react';
import { ISpaceliftApi, spaceliftApiRef } from '../api/SpaceliftApiClient';

export const useTriggerRun = () => {
  const [triggeringStackId, setTriggeringStackId] = useState<string | null>(null);
  const [error, setError] = useState<Error | null>(null);

  const spaceliftApi = useApi<ISpaceliftApi>(spaceliftApiRef);

  const triggerRun = useCallback(
    async (stackId: string) => {
      setTriggeringStackId(stackId);
      setError(null);
      try {
        const response = await spaceliftApi.triggerRun(stackId);
        return response;
      } catch (err) {
        setError(err as Error);
        return null;
      } finally {
        setTriggeringStackId(null);
      }
    },
    [spaceliftApi]
  );

  const clear = useCallback(() => setError(null), []);

  return {
    triggerRun,
    triggeringStackId,
    loading: triggeringStackId !== null,
    error,
    clear,
  };
};
