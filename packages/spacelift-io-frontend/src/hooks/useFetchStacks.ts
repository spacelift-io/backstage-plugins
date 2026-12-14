import { useApi } from '@backstage/frontend-plugin-api';
import { useCallback, useEffect, useRef, useState } from 'react';

import {
  ISpaceliftApi,
  isSpaceliftNotConnectedError,
  spaceliftApiRef,
} from '../api/SpaceliftApiClient';
import { POLL_INTERVAL } from '../constants';
import { Stack, StackState } from '../types';

const OPTIMISTIC_STATE_TTL_MS = 30 * 1000;

type PendingState = {
  previousState: StackState;
  optimisticState: StackState;
  expiresAt: number;
};

export const useFetchStacks = () => {
  const spaceliftApi = useApi<ISpaceliftApi>(spaceliftApiRef);
  const [stacks, setStacks] = useState<Stack[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const pendingStatesRef = useRef<Map<string, PendingState>>(new Map());

  const reconcilePendingStates = useCallback((incoming: Stack[]): Stack[] => {
    const pending = pendingStatesRef.current;
    if (pending.size === 0) {
      return incoming;
    }

    const now = Date.now();
    return incoming.map(stack => {
      const entry = pending.get(stack.id);
      if (!entry) {
        return stack;
      }
      if (now < entry.expiresAt && stack.state === entry.previousState) {
        return { ...stack, state: entry.optimisticState };
      }
      pending.delete(stack.id);
      return stack;
    });
  }, []);

  const fetchStacks = useCallback(async () => {
    try {
      const response = await spaceliftApi.getStacks();
      setStacks(reconcilePendingStates(response));
      setError(null);
    } catch (err) {
      setError(err as Error);
      setStacks([]);
    } finally {
      setLoading(false);
    }
  }, [reconcilePendingStates, spaceliftApi]);

  const notConnected = isSpaceliftNotConnectedError(error);

  useEffect(() => {
    fetchStacks();
  }, [fetchStacks]);

  useEffect(() => {
    if (notConnected) {
      return undefined;
    }

    const poll = setInterval(() => {
      fetchStacks();
    }, POLL_INTERVAL);

    return () => {
      clearInterval(poll);
    };
  }, [fetchStacks, notConnected]);

  const updateStackState = useCallback((stackId: string, state: StackState) => {
    setStacks(prev =>
      prev.map(stack => {
        if (stack.id !== stackId) {
          return stack;
        }
        pendingStatesRef.current.set(stackId, {
          previousState: stack.state,
          optimisticState: state,
          expiresAt: Date.now() + OPTIMISTIC_STATE_TTL_MS,
        });
        return { ...stack, state };
      })
    );
  }, []);

  const clear = useCallback(() => setError(null), []);

  return {
    stacks,
    loading,
    error,
    retry: fetchStacks,
    updateStackState,
    clear,
  };
};
