import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { AuthUser, MemberDto, TaskDto } from '@worksphere/shared';
import { LoginForm } from '@/components/forms/LoginForm';
import { CreateProjectForm } from '@/components/forms/CreateProjectForm';
import { RoleShell } from '@/components/layout/RoleShell';
import { MemberWorkspaceClient } from '@/components/workspaces/MemberWorkspaceClient';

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
    await user.type(screen.getByLabelText(/work email/i), 'owner@acme.io');
    await user.type(screen.getByLabelText(/password/i), 'WrongPass123');
    await user.click(screen.getByRole('button', { name: /sign in to workspace/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/invalid email or password/i);

    fetchMock.mockResolvedValueOnce(
      mockJsonResponse(200, {
        data: {
          user: {
            id: 'usr-1',
            role: 'organization_owner',
            email: 'owner@acme.io',
            fullName: 'Elena Rostova',
            organizationId: 'org-1',
            organizationName: 'Acme Cloud Systems',
            organizationSlug: 'acme-cloud',
            jobTitle: 'VP Engineering',
          },
        },
        requestId: 'req-2',
      }),
    );

    await user.clear(screen.getByLabelText(/password/i));
    await user.type(screen.getByLabelText(/password/i), 'WorkSphere!2026');
    await user.click(screen.getByRole('button', { name: /sign in to workspace/i }));

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith('/owner');
    });
  });

  it('renders accessible role navigation shell with active route indicator and mobile drawer', async () => {
    const user = userEvent.setup();
    const mockUser: AuthUser = {
      id: 'usr-pm',
      organizationId: 'org-1',
      organizationName: 'Acme Cloud Systems',
      organizationSlug: 'acme-cloud',
      email: 'pm@acme.io',
      fullName: 'Marcus Vance',
      role: 'project_manager',
      jobTitle: 'Technical Program Manager',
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
    expect(screen.getAllByText('Acme Cloud Systems').length).toBeGreaterThan(0);

    const openBtn = screen.getByRole('button', { name: /open navigation menu/i });
    expect(openBtn).toHaveAttribute('aria-expanded', 'false');
    await user.click(openBtn);
    expect(openBtn).toHaveAttribute('aria-expanded', 'true');
  });

  it('validates CreateProjectForm inputs and surfaces backend conflict error safely', async () => {
    const user = userEvent.setup();
    const members: MemberDto[] = [
      {
        id: 'usr-pm',
        organizationId: 'org-1',
        email: 'pm@acme.io',
        fullName: 'Marcus Vance',
        role: 'project_manager',
        status: 'active',
        jobTitle: 'TPM',
        createdAt: '2026-10-01T00:00:00.000Z',
      },
    ];

    fetchMock.mockResolvedValueOnce(
      mockJsonResponse(409, {
        error: {
          code: 'PROJECT_KEY_EXISTS',
          message: "Project key 'CORE' already exists in this organization",
          requestId: 'req-9',
        },
      }),
    );

    renderWithQuery(<CreateProjectForm members={members} onSuccess={jest.fn()} />);

    await user.type(screen.getByLabelText(/project key/i), 'CORE');
    await user.type(screen.getByLabelText(/project name/i), 'Duplicate Key Test');
    await user.click(screen.getByRole('button', { name: /create project/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /project key 'CORE' already exists/i,
    );
  });

  it('allows team members to update assigned task status and displays backend 403 errors safely', async () => {
    const user = userEvent.setup();
    const tasks: TaskDto[] = [
      {
        id: 'tsk-1',
        organizationId: 'org-1',
        projectId: 'prj-1',
        projectKey: 'CORE',
        projectName: 'Gateway Migration',
        title: 'Verify token rotation',
        description: 'Check cookie rotation',
        status: 'todo',
        priority: 'high',
        assigneeId: 'usr-priya',
        assigneeName: 'Priya Nair',
        dueDate: '2026-12-10',
        createdByName: 'Marcus Vance',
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

    const select = screen.getByLabelText(/status for verify token rotation/i);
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
});
