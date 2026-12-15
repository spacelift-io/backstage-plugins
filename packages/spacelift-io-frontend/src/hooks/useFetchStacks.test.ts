import { useApi } from '@backstage/frontend-plugin-api';
import { act, renderHook } from '@testing-library/react';
import { generateMockStacks } from '../__test__/mocks/stacks';
import {
  SPACELIFT_NOT_CONNECTED_CODE,
  SpaceliftApiError,
} from '../api/SpaceliftApiClient';
import { POLL_INTERVAL } from '../constants';
import { useFetchStacks } from './useFetchStacks';

// Mock dependencies
jest.mock('@backstage/frontend-plugin-api', () => ({
  ...jest.requireActual('@backstage/frontend-plugin-api'),
  useApi: jest.fn(),
}));

const mockSpaceliftApi = {
  getStacks: jest.fn(),
  triggerRun: jest.fn(),
};

const mockUseApi = useApi as jest.Mock;

describe('useFetchStacks', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockUseApi.mockReturnValue(mockSpaceliftApi);
    mockSpaceliftApi.getStacks.mockClear();
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  it('should initialize with loading true, empty stacks, and null error', () => {
    const { result, unmount } = renderHook(() => useFetchStacks());

    // Ensure no stacks are fetched initially
    // clears interval immediately
    act(() => {
      unmount();
    });

    expect(result.current.loading).toBe(true);
    expect(result.current.stacks).toEqual([]);
    expect(result.current.error).toBeNull();
    expect(mockSpaceliftApi.getStacks).toHaveBeenCalledTimes(1);
  });

  it('should fetch stacks successfully and update state', async () => {
    const mockStacks = generateMockStacks(3);
    mockSpaceliftApi.getStacks.mockResolvedValue(mockStacks);

    const { result } = renderHook(() => useFetchStacks());

    expect(result.current.loading).toBe(true);

    await act(async () => {
      jest.advanceTimersByTime(1000);
    });

    expect(result.current.loading).toBe(false);
    expect(result.current.stacks).toEqual(mockStacks);
    expect(result.current.error).toBeNull();
    expect(mockSpaceliftApi.getStacks).toHaveBeenCalledTimes(1);
  });

  it('should handle errors when fetching stacks', async () => {
    const mockError = new Error('Failed to fetch');
    mockSpaceliftApi.getStacks.mockRejectedValue(mockError);

    const { result } = renderHook(() => useFetchStacks());

    expect(result.current.loading).toBe(true);

    await act(async () => {
      jest.advanceTimersByTime(1000);
    });

    expect(result.current.loading).toBe(false);
    expect(result.current.stacks).toEqual([]);
    expect(result.current.error).toEqual(mockError);
    expect(mockSpaceliftApi.getStacks).toHaveBeenCalledTimes(1);
  });

  it('should keep existing stacks on transient poll errors and clear them on not-connected errors', async () => {
    const mockStacks = generateMockStacks(2);
    const transientError = new Error('Temporary network error');
    const notConnectedError = new SpaceliftApiError(
      'Connect your Spacelift account to continue',
      401,
      SPACELIFT_NOT_CONNECTED_CODE
    );
    mockSpaceliftApi.getStacks
      .mockResolvedValueOnce(mockStacks)
      .mockRejectedValueOnce(transientError)
      .mockRejectedValueOnce(notConnectedError);

    const { result } = renderHook(() => useFetchStacks());

    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(result.current.stacks).toEqual(mockStacks);

    await act(async () => {
      jest.advanceTimersByTime(POLL_INTERVAL);
    });
    expect(result.current.error).toEqual(transientError);
    expect(result.current.stacks).toEqual(mockStacks);

    await act(async () => {
      jest.advanceTimersByTime(POLL_INTERVAL);
    });
    expect(result.current.error).toEqual(notConnectedError);
    expect(result.current.stacks).toEqual([]);
  });

  it('should skip overlapping polls while a fetch is already in flight', async () => {
    let resolveFirst!: (value: ReturnType<typeof generateMockStacks>) => void;
    mockSpaceliftApi.getStacks.mockReturnValueOnce(
      new Promise(resolve => {
        resolveFirst = resolve;
      })
    );

    renderHook(() => useFetchStacks());
    expect(mockSpaceliftApi.getStacks).toHaveBeenCalledTimes(1);

    await act(async () => {
      jest.advanceTimersByTime(POLL_INTERVAL);
    });
    expect(mockSpaceliftApi.getStacks).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveFirst(generateMockStacks(1));
      await Promise.resolve();
    });
  });

  it('should poll for stacks at the defined interval', async () => {
    const mockStacks1 = generateMockStacks(2);
    const mockStacks2 = generateMockStacks(3);

    mockSpaceliftApi.getStacks
      .mockResolvedValueOnce(mockStacks1)
      .mockResolvedValueOnce(mockStacks2);

    const { result } = renderHook(() => useFetchStacks());

    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(result.current.stacks).toEqual(mockStacks1);
    expect(mockSpaceliftApi.getStacks).toHaveBeenCalledTimes(1);

    await act(async () => {
      jest.advanceTimersByTime(POLL_INTERVAL);
    });

    expect(result.current.stacks).toEqual(mockStacks2);
    expect(mockSpaceliftApi.getStacks).toHaveBeenCalledTimes(2);
  });

  it('should clear interval on unmount', async () => {
    mockSpaceliftApi.getStacks.mockResolvedValue([]);
    const clearIntervalSpy = jest.spyOn(global, 'clearInterval');

    const { unmount } = renderHook(() => useFetchStacks());
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });

    expect(mockSpaceliftApi.getStacks).toHaveBeenCalledTimes(1);

    unmount();

    expect(clearIntervalSpy).toHaveBeenCalledTimes(1);
    clearIntervalSpy.mockRestore();
  });

  it('should retry fetching when retry function is called', async () => {
    const mockError = new Error('Fetch failed initially');
    const mockStacks = generateMockStacks(2);

    mockSpaceliftApi.getStacks.mockRejectedValueOnce(mockError).mockResolvedValueOnce(mockStacks);

    const { result } = renderHook(() => useFetchStacks());

    // Initial fetch (fails)
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });

    expect(result.current.error).toEqual(mockError);
    expect(mockSpaceliftApi.getStacks).toHaveBeenCalledTimes(1);

    // Call retry
    await act(async () => {
      result.current.retry();
      jest.advanceTimersByTime(1000);
    });

    expect(result.current.loading).toBe(false);
    expect(result.current.stacks).toEqual(mockStacks);
    expect(result.current.error).toBeNull();
    expect(mockSpaceliftApi.getStacks).toHaveBeenCalledTimes(2);
  });

  it('should clear error when clear function is called', async () => {
    const mockError = new Error('Fetch failed');
    mockSpaceliftApi.getStacks.mockRejectedValueOnce(mockError);

    const { result } = renderHook(() => useFetchStacks());

    // Initial fetch (fails)
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(result.current.error).toEqual(mockError);

    // Call clear
    act(() => {
      result.current.clear();
    });

    expect(result.current.error).toBeNull();
  });

  it('should pause polling when the user is not connected and resume after retry', async () => {
    const notConnectedError = new SpaceliftApiError(
      'Connect your Spacelift account to continue',
      401,
      SPACELIFT_NOT_CONNECTED_CODE
    );
    const mockStacks = generateMockStacks(1);
    mockSpaceliftApi.getStacks
      .mockRejectedValueOnce(notConnectedError)
      .mockResolvedValue(mockStacks);

    const { result } = renderHook(() => useFetchStacks());

    await act(async () => {
      await Promise.resolve();
    });
    expect(mockSpaceliftApi.getStacks).toHaveBeenCalledTimes(1);

    // Polling should be paused while not connected
    await act(async () => {
      jest.advanceTimersByTime(POLL_INTERVAL * 3);
    });
    expect(mockSpaceliftApi.getStacks).toHaveBeenCalledTimes(1);

    // After connecting and retrying, polling resumes
    await act(async () => {
      await result.current.retry();
    });
    expect(mockSpaceliftApi.getStacks).toHaveBeenCalledTimes(2);

    await act(async () => {
      jest.advanceTimersByTime(POLL_INTERVAL);
    });
    expect(mockSpaceliftApi.getStacks).toHaveBeenCalledTimes(3);
  });

  it('should update a single stack state in memory and preserve it across stale polls', async () => {
    const mockStacks = generateMockStacks(2);
    const updatedStacks = [
      { ...mockStacks[0], state: 'PLANNING' as const },
      mockStacks[1],
    ];
    mockSpaceliftApi.getStacks
      .mockResolvedValueOnce(mockStacks)
      .mockResolvedValueOnce(mockStacks)
      .mockResolvedValueOnce(updatedStacks);

    const { result } = renderHook(() => useFetchStacks());
    await act(async () => {
      await Promise.resolve();
    });

    act(() => {
      result.current.updateStackState(mockStacks[0].id, 'READY');
    });

    expect(result.current.stacks[0].state).toBe('READY');
    expect(result.current.stacks[1].state).toBe(mockStacks[1].state);

    // Poll still returns pre-trigger state: keep optimistic READY
    await act(async () => {
      jest.advanceTimersByTime(POLL_INTERVAL);
    });
    expect(result.current.stacks[0].state).toBe('READY');

    // Next poll returns transitioned server state: adopt PLANNING
    await act(async () => {
      jest.advanceTimersByTime(POLL_INTERVAL);
    });
    expect(result.current.stacks[0].state).toBe('PLANNING');
  });
});
