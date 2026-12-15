import { renderInTestApp, TestApiProvider } from '@backstage/test-utils';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { spaceliftApiRef } from '../../api/SpaceliftApiClient';
import { useSpaceliftAuth } from '../../hooks/useSpaceliftAuth';
import { SpaceliftSettings } from './SpaceliftSettings';

jest.mock('../../hooks/useSpaceliftAuth');

const mockUseSpaceliftAuth = useSpaceliftAuth as jest.Mock;
const mockGetViewer = jest.fn();
const mockConnect = jest.fn();
const mockDisconnect = jest.fn();
const mockClearError = jest.fn();

const renderSettings = () =>
  renderInTestApp(
    <TestApiProvider apis={[[spaceliftApiRef, { getViewer: mockGetViewer }]]}>
      <SpaceliftSettings />
    </TestApiProvider>
  );

describe('SpaceliftSettings', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseSpaceliftAuth.mockReturnValue({
      loading: false,
      oauthEnabled: true,
      connected: false,
      connecting: false,
      error: null,
      connect: mockConnect,
      disconnect: mockDisconnect,
      clearError: mockClearError,
    });
  });

  it('shows a loading indicator while checking OAuth status', async () => {
    mockUseSpaceliftAuth.mockReturnValue({
      loading: true,
      oauthEnabled: true,
      connected: false,
      connecting: false,
      error: null,
      connect: mockConnect,
      disconnect: mockDisconnect,
      clearError: mockClearError,
    });

    await renderSettings();

    expect(
      await screen.findByLabelText('Checking Spacelift connection')
    ).toBeInTheDocument();
    expect(screen.queryByText(/uses a shared Spacelift API key/i)).not.toBeInTheDocument();
  });

  it('shows shared API key message when OAuth is not enabled', async () => {
    mockUseSpaceliftAuth.mockReturnValue({
      loading: false,
      oauthEnabled: false,
      connected: false,
      connecting: false,
      error: null,
      connect: mockConnect,
      disconnect: mockDisconnect,
      clearError: mockClearError,
    });

    await renderSettings();

    expect(
      await screen.findByText(/uses a shared Spacelift API key/i)
    ).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('shows Connect button when OAuth is enabled and not connected', async () => {
    await renderSettings();

    const button = await screen.findByRole('button', { name: /Connect with Spacelift/i });
    await userEvent.click(button);
    expect(mockConnect).toHaveBeenCalledTimes(1);
  });

  it('disables Connect button while connecting', async () => {
    mockUseSpaceliftAuth.mockReturnValue({
      oauthEnabled: true,
      connected: false,
      connecting: true,
      error: null,
      connect: mockConnect,
      disconnect: mockDisconnect,
      clearError: mockClearError,
    });

    await renderSettings();

    expect(await screen.findByRole('button', { name: /Connecting\.\.\./i })).toBeDisabled();
  });

  it('shows Disconnect button and viewer details when connected', async () => {
    mockGetViewer.mockResolvedValueOnce({
      id: 'alice',
      name: 'Alice Example',
      email: 'alice@example.com',
      admin: false,
      teams: ['platform', 'devops'],
      identityProvider: 'GitHub',
      avatarURL: 'https://example.com/alice.png',
      validUntil: 1800000000,
    });
    mockUseSpaceliftAuth.mockReturnValue({
      loading: false,
      oauthEnabled: true,
      connected: true,
      connecting: false,
      error: null,
      connect: mockConnect,
      disconnect: mockDisconnect,
      clearError: mockClearError,
    });

    await renderSettings();

    expect(await screen.findByText('Alice Example')).toBeInTheDocument();
    expect(screen.getByText('alice@example.com')).toBeInTheDocument();
    expect(screen.getByText(/Role: Member/)).toBeInTheDocument();
    expect(screen.getByText(/Provider: GitHub/)).toBeInTheDocument();
    expect(screen.getByText('platform')).toBeInTheDocument();
    expect(screen.getByText('devops')).toBeInTheDocument();
    expect(screen.getByText(/Session valid until:/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /Disconnect/i }));
    expect(mockDisconnect).toHaveBeenCalledTimes(1);
  });

  it('shows error alert and clears it on close', async () => {
    mockUseSpaceliftAuth.mockReturnValue({
      oauthEnabled: true,
      connected: false,
      connecting: false,
      error: new Error('Logout failed'),
      connect: mockConnect,
      disconnect: mockDisconnect,
      clearError: mockClearError,
    });

    await renderSettings();

    expect(
      await screen.findByText('Spacelift authentication failed: Logout failed')
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /close/i }));
    expect(mockClearError).toHaveBeenCalledTimes(1);
  });
});
