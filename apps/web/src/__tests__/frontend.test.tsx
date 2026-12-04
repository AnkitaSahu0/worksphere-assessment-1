import '@testing-library/jest-dom';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { AnalyticsSummaryDto, AuthUser, MemberDto, TaskDto } from '@worksphere/shared';
import { LoginForm } from '@/components/forms/LoginForm';
import { RegisterOrganizationForm } from '@/components/forms/RegisterOrganizationForm';
import { CreateProjectForm } from '@/components/forms/CreateProjectForm';
import { RoleShell } from '@/components/layout/RoleShell';
import { MemberWorkspaceClient } from '@/components/workspaces/MemberWorkspaceClient';
import { OperationsWorkspaceClient } from '@/components/workspaces/OperationsWorkspaceClient';
import { SecurityWorkspaceClient } from '@/components/workspaces/SecurityWorkspaceClient';

const pushMock = jest.fn();
const refreshMock = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock, refresh: refreshMock }),
  usePathname: () => '/manager/projects',
}));

function mockJsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

function renderWithQuery(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

describe('WorkSphere Frontend Architecture (Assessment 01)', () => {
  let fetchMock: jest.Mock;

  beforeEach(() => {
    fetchMock = jest.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    pushMock.mockReset();
    refreshMock.mockReset();
  });

  it('validates invalid email/password on LoginForm before submitting', async () => {
    const user = userEvent.setup();

    renderWithQuery(<LoginForm />);

    await user.type(screen.getByLabelText(/work email/i), 'invalid-email');
    await user.type(screen.getByLabelText(/password/i), 'short');
    await user.click(screen.getByRole('button', { name: /sign in to workspace/i }));

    expect(await screen.findByText(/enter a valid work email address/i)).toBeInTheDocument();
    expect(await screen.findByText(/password must be at least 8 characters/i)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('submits LoginForm, redirects to role home, and renders safe error on 401 failure path', async () => {
    const user = userEvent.setup();

    fetchMock.mockResolvedValueOnce(
      mockJsonResponse(401, {
        error: {
          code: 'INVALID_CREDENTIALS',
          message: 'Invalid email or password',
          requestId: 'req-1',
        },
      }),
    );

    renderWithQuery(<LoginForm />);
    const passwordInput = screen.getByLabelText(/password/i);
    await user.type(screen.getByLabelText(/work email/i), 'owner@bharatcloud.in');
    await user.type(passwordInput, 'WrongPass123');
    await user.click(screen.getByRole('button', { name: /sign in to workspace/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/invalid email or password/i);

    fetchMock.mockResolvedValueOnce(
      mockJsonResponse(200, {
        data: {
          user: {
            id: 'usr-1',
            role: 'organization_owner',
            email: 'owner@bharatcloud.in',
            fullName: 'Ananya Iyer',
            organizationId: 'org-1',
            organizationName: 'BharatCloud Tech',
            organizationSlug: 'bharatcloud',
            jobTitle: 'Head of Operations',
          },
        },
        requestId: 'req-2',
      }),
    );

    await user.clear(passwordInput);
    await user.type(passwordInput, 'WorkSphere!2026');
    await user.click(screen.getByRole('button', { name: /sign in to workspace/i }));

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith('/owner');
    });
  });

  it('auto-generates workspace slug and registers a new organization cleanly', async () => {
    const user = userEvent.setup();

    fetchMock.mockResolvedValueOnce(
      mockJsonResponse(201, {
        data: {
          user: {
            id: 'usr-new',
            role: 'organization_owner',
            email: 'nikhil@suryadev.in',
            fullName: 'Nikhil Kapoor',
            organizationId: 'org-new',
            organizationName: 'Suryadev Logistics',
            organizationSlug: 'suryadev-logistics',
            jobTitle: 'Organization Owner',
          },
        },
        requestId: 'req-reg',
      }),
    );

    renderWithQuery(<RegisterOrganizationForm />);

    await user.type(screen.getByLabelText(/organization name/i), 'Suryadev Logistics');
    expect(screen.getByLabelText(/workspace url slug/i)).toHaveValue('suryadev-logistics');

    await user.type(screen.getByLabelText(/your full name/i), 'Nikhil Kapoor');
    await user.type(screen.getByLabelText(/work email/i), 'nikhil@suryadev.in');
    await user.type(screen.getByPlaceholderText(/create a strong password/i), 'StrongPass!99');
    await user.click(screen.getByRole('button', { name: /create organization workspace/i }));

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith('/owner');
    });
  });

  it('renders accessible role navigation shell with active route indicator and mobile drawer', async () => {
    const user = userEvent.setup();
    const mockUser: AuthUser = {
      id: 'usr-pm',
      organizationId: 'org-1',
      organizationName: 'BharatCloud Tech',
      organizationSlug: 'bharatcloud',
      email: 'pm@bharatcloud.in',
      fullName: 'Vikram Deshmukh',
      role: 'project_manager',
      jobTitle: 'Project Delivery Manager',
    };

    renderWithQuery(
      <RoleShell
        user={mockUser}
        navItems={[
          { href: '/manager', label: 'Delivery Overview', icon: 'dashboard' },
          { href: '/manager/projects', label: 'Projects', icon: 'projects' },
        ]}
      >
        <div>Workspace Content</div>
      </RoleShell>,
    );

    expect(screen.getByRole('link', { name: /skip to main content/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /projects/i })).toHaveAttribute('aria-current', 'page');
    expect(screen.getAllByText('BharatCloud Tech').length).toBeGreaterThan(0);

    const openBtn = screen.getByRole('button', { name: /open navigation menu/i });
    expect(openBtn).toHaveAttribute('aria-expanded', 'false');
    await user.click(openBtn);
    expect(openBtn).toHaveAttribute('aria-expanded', 'true');

    fetchMock.mockResolvedValueOnce(mockJsonResponse(200, { data: { loggedOut: true }, requestId: 'req-out' }));
    const logoutBtn = screen.getByRole('button', { name: /^logout$/i });
    expect(logoutBtn).toBeInTheDocument();
    await user.click(logoutBtn);
    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith('/login');
    });
  });

  it('validates CreateProjectForm inputs and surfaces backend conflict error safely', async () => {
    const user = userEvent.setup();
    const members: MemberDto[] = [
      {
        id: 'usr-pm',
        organizationId: 'org-1',
        email: 'pm@bharatcloud.in',
        fullName: 'Vikram Deshmukh',
        role: 'project_manager',
        status: 'active',
        jobTitle: 'Project Delivery Manager',
        createdAt: '2026-10-01T00:00:00.000Z',
      },
    ];

    fetchMock.mockResolvedValueOnce(
      mockJsonResponse(409, {
        error: {
          code: 'PROJECT_KEY_EXISTS',
          message: "Project key 'WEB' already exists in this organization",
          requestId: 'req-9',
        },
      }),
    );

    renderWithQuery(<CreateProjectForm members={members} onSuccess={jest.fn()} />);

    await user.type(screen.getByLabelText(/project key/i), 'WEB');
    await user.type(screen.getByLabelText(/project name/i), 'Duplicate Key Test');
    await user.click(screen.getByRole('button', { name: /create project/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /project key 'WEB' already exists/i,
    );
  });

  it('allows team members to update assigned task status and displays backend 403 errors safely', async () => {
    const user = userEvent.setup();
    const tasks: TaskDto[] = [
      {
        id: 'tsk-1',
        organizationId: 'org-1',
        projectId: 'prj-1',
        projectKey: 'WEB',
        projectName: 'Customer Portal Redesign',
        title: 'Create responsive mobile navigation menu',
        description: 'Check phone and tablet menu drawer',
        status: 'todo',
        priority: 'high',
        assigneeId: 'usr-priya',
        assigneeName: 'Priya Nair',
        dueDate: '2026-12-10',
        createdByName: 'Vikram Deshmukh',
        version: 1,
        createdAt: '2026-11-01T00:00:00.000Z',
        updatedAt: '2026-11-01T00:00:00.000Z',
      },
    ];

    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/tasks/tsk-1')) {
        return mockJsonResponse(200, {
          data: { ...tasks[0], status: 'in_progress' },
          requestId: 'req-12',
        });
      }
      return mockJsonResponse(200, { data: tasks, requestId: 'req-13' });
    });

    renderWithQuery(<MemberWorkspaceClient initialTasks={tasks} userId="usr-priya" />);

    const select = screen.getByLabelText(/status for create responsive mobile navigation menu/i);
    await user.selectOptions(select, 'in_progress');

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/v1/tasks/tsk-1',
        expect.objectContaining({ method: 'PATCH' }),
      );
    });

    // Failure path: backend rejects transition with 403 -> safe error alert shown
    fetchMock.mockImplementationOnce(async () =>
      mockJsonResponse(403, {
        error: {
          code: 'ROLE_FIELD_FORBIDDEN',
          message: 'Team members cannot modify priority.',
          requestId: 'req-14',
        },
      }),
    );

    await user.selectOptions(select, 'done');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /team members cannot modify priority/i,
    );
  });

  it('validates password complexity and triggers sign-out-all in SecurityWorkspaceClient', async () => {
    const user = userEvent.setup();
    const mockUser: AuthUser = {
      id: 'usr-1',
      organizationId: 'org-1',
      organizationName: 'BharatCloud Tech',
      organizationSlug: 'bharatcloud',
      email: 'member@bharatcloud.in',
      fullName: 'Priya Nair',
      role: 'team_member',
      jobTitle: 'Software Engineer',
    };

    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/auth/logout-all')) {
        return mockJsonResponse(200, { data: { loggedOutAll: true }, requestId: 'req-lo' });
      }
      return mockJsonResponse(200, { data: [], requestId: 'req-s' });
    });

    renderWithQuery(
      <SecurityWorkspaceClient
        user={mockUser}
        initialSessions={[
          {
            id: 'ses-1',
            familyId: 'fam-1',
            userAgent: 'Mozilla/5.0',
            ipAddress: '127.0.0.1',
            createdAt: '2026-12-04T08:00:00.000Z',
            expiresAt: '2026-12-11T08:00:00.000Z',
            revokedAt: null,
            isCurrent: true,
          },
        ]}
      />,
    );

    expect(screen.getByText(/current session/i)).toBeInTheDocument();

    // Weak new password fails client Zod check
    await user.type(screen.getByLabelText(/current password/i), 'WorkSphere!2026');
    await user.type(screen.getByLabelText(/new password/i), 'lowercaseonly');
    await user.click(screen.getByRole('button', { name: /update password/i }));
    expect(
      await screen.findByText(/new password must include at least one uppercase letter/i),
    ).toBeInTheDocument();

    // Sign out all devices calls /auth/logout-all and redirects to /login
    await user.click(screen.getByRole('button', { name: /sign out all devices/i }));
    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith('/login');
    });
  });

  it('switches across analytics, queues, and integrations tabs in OperationsWorkspaceClient', async () => {
    const user = userEvent.setup();
    const ownerUser: AuthUser = {
      id: 'usr-owner',
      organizationId: 'org-1',
      organizationName: 'BharatCloud Tech',
      organizationSlug: 'bharatcloud',
      email: 'owner@bharatcloud.in',
      fullName: 'Ananya Iyer',
      role: 'organization_owner',
      jobTitle: 'Head of Operations',
    };
    const analytics: AnalyticsSummaryDto = {
      organizationId: 'org-1',
      asOfDate: '2026-12-04',
      source: 'fastapi',
      projectHealth: [
        {
          project_id: 'prj-1',
          project_key: 'WEB',
          name: 'Portal',
          status: 'active',
          total_tasks: 4,
          completed_tasks: 2,
          overdue_tasks: 0,
          urgent_open_tasks: 1,
          completion_pct: 50,
          health_rating: 'on_track',
          risk_score: 10,
        },
      ],
      workload: [],
      cycleTime: {
        completed_sample_size: 2,
        avg_cycle_hours: 12,
        median_cycle_hours: 12,
        p90_cycle_hours: 14,
        min_cycle_hours: 10,
        max_cycle_hours: 14,
      },
      delivery: {
        total_tasks: 4,
        completed_tasks: 2,
        open_tasks: 2,
        overdue_tasks: 0,
        completion_rate_pct: 50,
        overdue_ratio_pct: 0,
        status_breakdown: { done: 2, todo: 2 },
        priority_breakdown: { high: 4 },
      },
    };

    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/integrations/billing/checkout')) {
        return mockJsonResponse(200, {
          data: { checkoutSessionId: 'cs_1', webhookEventId: 'evt_1', plan: 'growth' },
          requestId: 'req-chk',
        });
      }
      if (url.endsWith('/analytics/summary')) {
        return mockJsonResponse(200, { data: analytics, requestId: 'req-an' });
      }
      if (url.endsWith('/integrations/overview')) {
        return mockJsonResponse(200, {
          data: { subscription: null, emails: [], webhooks: [], webhookEvents: [] },
          requestId: 'req-io',
        });
      }
      return mockJsonResponse(200, { data: [], requestId: 'req-def' });
    });

    renderWithQuery(
      <OperationsWorkspaceClient
        user={ownerUser}
        initialAnalytics={analytics}
        initialJobs={[]}
        initialNotifications={[]}
        initialIntegrations={{
          subscription: {
            organizationId: 'org-1',
            provider: 'stripe-sandbox',
            providerCustomerId: 'cus_1',
            providerSubscriptionId: 'sub_1',
            plan: 'starter',
            status: 'active',
            currentPeriodEnd: '2027-01-01T00:00:00Z',
            updatedAt: '2026-12-01T00:00:00Z',
          },
          emails: [],
          webhooks: [],
          webhookEvents: [],
        }}
      />,
    );

    expect(screen.getByText(/analytics engine \(fastapi\)/i)).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /integrations, calendar & billing/i }));
    await user.click(screen.getByRole('button', { name: /switch to growth/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/v1/integrations/billing/checkout',
        expect.objectContaining({ method: 'POST' }),
      );
    });
  });
});
