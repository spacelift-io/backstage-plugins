import { coreApis } from '@backstage/frontend-plugin-api';
import { mockApis, renderInTestApp, TestApiProvider } from '@backstage/test-utils';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React, { act } from 'react';

import { generateMockStacks } from '../../__test__/mocks/stacks.ts';
import { SPACELIFT_NOT_CONNECTED_CODE, SpaceliftApiError } from '../../api/SpaceliftApiClient';
import { useFetchStacks } from '../../hooks/useFetchStacks';
import { useSpaceliftAuth } from '../../hooks/useSpaceliftAuth';
import { useTriggerRun } from '../../hooks/useTriggerRun';
import { StacksPage } from './Stacks.tsx';

// Mock the hooks
jest.mock('../../hooks/useFetchStacks');
jest.mock('../../hooks/useSpaceliftAuth');
jest.mock('../../hooks/useTriggerRun');

// Mock SpaceliftStacksTable for specific tests
jest.mock('../SpaceliftStacksTable', () => ({
  SpaceliftStacksTable: jest.fn(() => <div data-testid="mock-spacelift-stacks-table"></div>),
}));

const mockUseFetchStacks = useFetchStacks as jest.Mock;
const mockUseSpaceliftAuth = useSpaceliftAuth as jest.Mock;
const mockUseTriggerRun = useTriggerRun as jest.Mock;

const mockGetStacks = jest.fn();
const mockUpdateStackState = jest.fn();
const mockClearStacksError = jest.fn();
const mockTriggerRun = jest.fn();
const mockClearTriggerRunError = jest.fn();
const mockConnect = jest.fn();
const mockDisconnect = jest.fn();
const mockClearAuthError = jest.fn();

const mockConfig = mockApis.config({
  data: {
    spacelift: { hostUrl: 'test.spacelift.io' },
  },
});

const mockReadOnlyConfig = mockApis.config({
  data: {
    spacelift: { hostUrl: 'test.spacelift.io', readOnly: true },
  },
});

const renderInTestEnv = async (children: React.ReactNode) => {
  return renderInTestApp(
    <TestApiProvider apis={[[coreApis.config, mockConfig]]}>{children}</TestApiProvider>
  );
};

describe('StacksPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseFetchStacks.mockReturnValue({
      stacks: [],
      loading: false,
      error: null,
      retry: mockGetStacks,
      updateStackState: mockUpdateStackState,
      clear: mockClearStacksError,
    });
    mockUseSpaceliftAuth.mockReturnValue({
      oauthEnabled: false,
      connected: false,
      connecting: false,
      error: null,
      connect: mockConnect,
      disconnect: mockDisconnect,
      clearError: mockClearAuthError,
    });
    mockUseTriggerRun.mockReturnValue({
      triggerRun: mockTriggerRun,
      loading: false,
      error: null,
      clear: mockClearTriggerRunError,
    });
  });

  it('renders stacks table content', async () => {
    await renderInTestEnv(<StacksPage />);

    expect(await screen.findByTestId('mock-spacelift-stacks-table')).toBeInTheDocument();
  });

  it('displays stacks error alert when stacksError is present', async () => {
    const errorMessage = 'Failed to load stacks';
    mockUseFetchStacks.mockReturnValue({
      stacks: [],
      loading: false,
      error: new Error(errorMessage),
      retry: mockGetStacks,
      clear: mockClearStacksError,
    });

    await renderInTestEnv(<StacksPage />);
    expect(
      await screen.findByText(`Failed to load Spacelift stacks: ${errorMessage}`)
    ).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: /RETRY/i }));
    expect(mockGetStacks).toHaveBeenCalledTimes(1);
  });

  it('displays trigger run error alert when errorTriggerRun is present and no stacksError', async () => {
    const errorMessage = 'Failed to trigger run';
    mockUseTriggerRun.mockReturnValue({
      triggerRun: mockTriggerRun,
      loading: false,
      error: new Error(errorMessage),
      clear: mockClearTriggerRunError,
    });

    await renderInTestEnv(<StacksPage />);
    expect(await screen.findByText(`Spacelift action failed: ${errorMessage}`)).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: /close/i }));
    expect(mockClearTriggerRunError).toHaveBeenCalledTimes(1);
  });

  it('renders SpaceliftStacksTable with correct props', async () => {
    const mockStacksData = generateMockStacks(1);
    mockUseFetchStacks.mockReturnValue({
      stacks: mockStacksData,
      loading: false,
      error: null,
      retry: mockGetStacks,
      clear: mockClearStacksError,
    });
    await renderInTestEnv(<StacksPage />);

    expect(screen.getByTestId('mock-spacelift-stacks-table')).toBeInTheDocument();

    // Verify props passed to the mock
    const MockSpaceliftStacksTable = require('../SpaceliftStacksTable')
      .SpaceliftStacksTable as jest.Mock;
    expect(MockSpaceliftStacksTable).toHaveBeenCalledWith(
      expect.objectContaining({
        stacks: mockStacksData,
        loading: false,
      }),
      expect.anything() // Second argument for component context if any
    );
  });

  it('calls triggerRun and updates stack state in memory on successful run trigger', async () => {
    mockTriggerRun.mockResolvedValue({ id: 'run123', state: 'QUEUED' });
    await renderInTestEnv(<StacksPage />);

    const MockSpaceliftStacksTable = require('../SpaceliftStacksTable')
      .SpaceliftStacksTable as jest.Mock;
    // Ensure the mock was called (i.e., the component rendered)
    expect(MockSpaceliftStacksTable).toHaveBeenCalled();

    // Get the props from the latest call to the mock
    const lastCallIndex = MockSpaceliftStacksTable.mock.calls.length - 1;
    const tableProps = MockSpaceliftStacksTable.mock.calls[lastCallIndex][0];

    // Check if tableProps and triggerRun are defined before calling
    if (tableProps && typeof tableProps.triggerRun === 'function') {
      await act(async () => {
        tableProps.triggerRun('stack1');
      });
      await waitFor(() => expect(mockTriggerRun).toHaveBeenCalledWith('stack1'));
      await waitFor(() =>
        expect(mockUpdateStackState).toHaveBeenCalledWith('stack1', 'READY')
      );
      expect(mockGetStacks).not.toHaveBeenCalled();
    } else {
      throw new Error('SpaceliftStacksTable mock not called with expected triggerRun prop');
    }
  });

  it('calls triggerRun and do not trigger getStacks on an error call', async () => {
    mockTriggerRun.mockResolvedValue(null);
    await renderInTestEnv(<StacksPage />);

    const MockSpaceliftStacksTable = require('../SpaceliftStacksTable')
      .SpaceliftStacksTable as jest.Mock;
    // Ensure the mock was called (i.e., the component rendered)
    expect(MockSpaceliftStacksTable).toHaveBeenCalled();

    // Get the props from the latest call to the mock
    const lastCallIndex = MockSpaceliftStacksTable.mock.calls.length - 1;
    const tableProps = MockSpaceliftStacksTable.mock.calls[lastCallIndex][0];

    // Check if tableProps and triggerRun are defined before calling
    if (tableProps && typeof tableProps.triggerRun === 'function') {
      await act(async () => {
        tableProps.triggerRun('stack1');
      });
      await waitFor(() => expect(mockTriggerRun).toHaveBeenCalledWith('stack1'));
      await waitFor(() => expect(mockGetStacks).toHaveBeenCalledTimes(0));
    } else {
      throw new Error('SpaceliftStacksTable mock not called with expected triggerRun prop');
    }
  });

  it('shows loading state correctly by passing loading prop', async () => {
    mockUseFetchStacks.mockReturnValue({
      stacks: [],
      loading: true, // Set loading to true
      error: null,
      retry: mockGetStacks,
      clear: mockClearStacksError,
    });
    await renderInTestEnv(<StacksPage />);

    const MockSpaceliftStacksTable = require('../SpaceliftStacksTable')
      .SpaceliftStacksTable as jest.Mock;
    expect(MockSpaceliftStacksTable).toHaveBeenCalledWith(
      expect.objectContaining({
        loading: true,
      }),
      expect.anything()
    );
  });

  it('does not display trigger run error alert when readOnly is enabled', async () => {
    const errorMessage = 'Failed to trigger run';
    mockUseTriggerRun.mockReturnValue({
      triggerRun: mockTriggerRun,
      loading: false,
      error: new Error(errorMessage),
      clear: mockClearTriggerRunError,
    });

    await renderInTestApp(
      <TestApiProvider apis={[[coreApis.config, mockReadOnlyConfig]]}>
        <StacksPage />
      </TestApiProvider>
    );

    expect(screen.queryByText(`Spacelift action failed: ${errorMessage}`)).not.toBeInTheDocument();
  });

  it('passes undefined triggerRun prop when readOnly is enabled', async () => {
    await renderInTestApp(
      <TestApiProvider apis={[[coreApis.config, mockReadOnlyConfig]]}>
        <StacksPage />
      </TestApiProvider>
    );

    const MockSpaceliftStacksTable = require('../SpaceliftStacksTable')
      .SpaceliftStacksTable as jest.Mock;
    expect(MockSpaceliftStacksTable).toHaveBeenCalledWith(
      expect.objectContaining({
        triggerRun: undefined,
      }),
      expect.anything()
    );
  });

  it('renders Connect with Spacelift card when user is not connected', async () => {
    mockUseFetchStacks.mockReturnValue({
      stacks: [],
      loading: false,
      error: new SpaceliftApiError(
        'Connect your Spacelift account to continue',
        401,
        SPACELIFT_NOT_CONNECTED_CODE
      ),
      retry: mockGetStacks,
      clear: mockClearStacksError,
    });
    mockUseSpaceliftAuth.mockReturnValue({
      oauthEnabled: true,
      connected: false,
      connecting: false,
      error: null,
      connect: mockConnect,
      disconnect: mockDisconnect,
      clearError: mockClearAuthError,
    });

    await renderInTestEnv(<StacksPage />);

    expect(await screen.findByText('Connect your Spacelift account')).toBeInTheDocument();
    expect(screen.queryByTestId('mock-spacelift-stacks-table')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Connect with Spacelift/i }));
    expect(mockConnect).toHaveBeenCalledTimes(1);
  });

  it('disables connect button while connecting', async () => {
    mockUseFetchStacks.mockReturnValue({
      stacks: [],
      loading: false,
      error: new SpaceliftApiError('Not connected', 401, SPACELIFT_NOT_CONNECTED_CODE),
      retry: mockGetStacks,
      clear: mockClearStacksError,
    });
    mockUseSpaceliftAuth.mockReturnValue({
      oauthEnabled: true,
      connected: false,
      connecting: true,
      error: null,
      connect: mockConnect,
      disconnect: mockDisconnect,
      clearError: mockClearAuthError,
    });

    await renderInTestEnv(<StacksPage />);

    expect(await screen.findByRole('button', { name: /Connecting\.\.\./i })).toBeDisabled();
  });

  it('renders Connect with Spacelift card when triggerRun returns SPACELIFT_NOT_CONNECTED', async () => {
    mockUseTriggerRun.mockReturnValue({
      triggerRun: mockTriggerRun,
      loading: false,
      error: new SpaceliftApiError(
        'Connect your Spacelift account to continue',
        401,
        SPACELIFT_NOT_CONNECTED_CODE
      ),
      clear: mockClearTriggerRunError,
    });
    mockUseSpaceliftAuth.mockReturnValue({
      oauthEnabled: true,
      connected: true,
      connecting: false,
      error: null,
      connect: mockConnect,
      disconnect: mockDisconnect,
      clearError: mockClearAuthError,
    });

    await renderInTestEnv(<StacksPage />);

    expect(await screen.findByText('Connect your Spacelift account')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Disconnect/i })).not.toBeInTheDocument();
  });

  it('displays auth error alert when authError is present', async () => {
    mockUseSpaceliftAuth.mockReturnValue({
      oauthEnabled: true,
      connected: false,
      connecting: false,
      error: new Error('Popup blocked'),
      connect: mockConnect,
      disconnect: mockDisconnect,
      clearError: mockClearAuthError,
    });

    await renderInTestEnv(<StacksPage />);

    expect(
      await screen.findByText('Spacelift authentication failed: Popup blocked')
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /close/i }));
    expect(mockClearAuthError).toHaveBeenCalledTimes(1);
  });
});
