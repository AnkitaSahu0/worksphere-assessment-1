import request from 'supertest';
import type { Express } from 'express';
import { createApp } from '../app';
import { loadConfig } from '../config/env';
import { createDatabase, type SqliteDb } from '../db/sqlite';

describe('WorkSphere Core API — Auth, RBAC, Validation & Tenant Isolation', () => {
  let db: SqliteDb;
  let app: Express;

  beforeEach(() => {
    const config = {
      ...loadConfig(),
      nodeEnv: 'test' as const,
      sqlitePath: ':memory:',
      cookieSecure: false,
    };
    db = createDatabase(':memory:');
    app = createApp(config, db);
  });

  afterEach(() => {
    db.close();
  });

  async function signIn(email: string, password = 'WorkSphere!2026') {
    const res = await request(app).post('/api/v1/auth/login').send({ email, password });
    expect(res.status).toBe(200);
    return res.body.data as {
      user: { id: string; role: string; organizationId: string | null };
      accessToken: string;
      refreshToken: string;
    };
  }

  it('returns liveness and readiness probes with X-Request-Id header', async () => {
    const health = await request(app).get('/api/v1/health');
    expect(health.status).toBe(200);
    expect(health.headers['x-request-id']).toBeTruthy();
    expect(health.body.data.status).toBe('ok');

    const ready = await request(app).get('/api/v1/ready');
    expect(ready.status).toBe(200);
    expect(ready.body.data.database).toBe('connected');
  });

  it('rejects invalid login input with structured 400 validation errors and no stack trace', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({
      email: 'not-an-email',
      password: '123',
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details.email).toBeDefined();
    expect(res.body.error.details.password).toBeDefined();
    expect(res.body.stack).toBeUndefined();
  });

  it('handles wrong password safely without leaking account metadata (failure path)', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({
      email: 'owner@bharatcloud.in',
      password: 'WrongPassword!99',
    });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('rotates refresh tokens and blocks reuse of revoked tokens (failure path)', async () => {
    const session = await signIn('owner@bharatcloud.in');

    const refreshed = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: session.refreshToken });
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.data.refreshToken).not.toBe(session.refreshToken);

    // Reusing the already-rotated refresh token must fail with REFRESH_REVOKED
    const reused = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: session.refreshToken });
    expect(reused.status).toBe(401);
    expect(reused.body.error.code).toBe('REFRESH_REVOKED');

    // Subsequent refresh using the second token is also invalidated due to family revocation
    const secondAfterReuse = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: refreshed.body.data.refreshToken });
    expect(secondAfterReuse.status).toBe(401);
  });

  it('enforces RBAC across platform admin, org owner, project manager, and team member', async () => {
    const member = await signIn('member@bharatcloud.in');
    const pm = await signIn('pm@bharatcloud.in');
    const owner = await signIn('owner@bharatcloud.in');
    const platformAdmin = await signIn('admin@worksphere.io');

    // Team member cannot access platform admin routes
    const memberPlatformRes = await request(app)
      .get('/api/v1/platform/organizations')
      .set('Authorization', `Bearer ${member.accessToken}`);
    expect(memberPlatformRes.status).toBe(403);
    expect(memberPlatformRes.body.error.code).toBe('ROLE_FORBIDDEN');

    // Team member cannot create projects or invite users
    const memberCreateProj = await request(app)
      .post('/api/v1/projects')
      .set('Authorization', `Bearer ${member.accessToken}`)
      .send({
        projectKey: 'TEST',
        name: 'Unauthorized Project',
        description: '',
        status: 'active',
        leadUserId: 'usr-bharat-pm-001',
        targetDate: '2027-01-10',
      });
    expect(memberCreateProj.status).toBe(403);

    const pmInviteRes = await request(app)
      .post('/api/v1/org/invitations')
      .set('Authorization', `Bearer ${pm.accessToken}`)
      .send({
        email: 'pooja.kulkarni@bharatcloud.in',
        fullName: 'Pooja Kulkarni',
        role: 'team_member',
      });
    expect(pmInviteRes.status).toBe(403);

    // Org owner CAN invite users
    const ownerInviteRes = await request(app)
      .post('/api/v1/org/invitations')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        email: 'pooja.kulkarni@bharatcloud.in',
        fullName: 'Pooja Kulkarni',
        role: 'team_member',
      });
    expect(ownerInviteRes.status).toBe(201);
    expect(ownerInviteRes.body.data.status).toBe('pending');

    // Platform admin CAN provision a new organization atomically
    const createOrgRes = await request(app)
      .post('/api/v1/platform/organizations')
      .set('Authorization', `Bearer ${platformAdmin.accessToken}`)
      .send({
        name: 'Suryadev Logistics',
        slug: 'suryadev-logistics',
        plan: 'enterprise',
        ownerEmail: 'nikhil@suryadev.in',
        ownerName: 'Nikhil Kapoor',
      });
    expect(createOrgRes.status).toBe(201);
    expect(createOrgRes.body.data.slug).toBe('suryadev-logistics');
  });

  it('strictly isolates tenant data between BharatCloud Tech and Nakshatra Health', async () => {
    const bharatOwner = await signIn('owner@bharatcloud.in');
    const nakOwner = await signIn('owner@nakshatra.in');

    // BharatCloud owner sees only BharatCloud projects, never Nakshatra Health projects
    const bharatProjects = await request(app)
      .get('/api/v1/projects')
      .set('Authorization', `Bearer ${bharatOwner.accessToken}`);
    expect(bharatProjects.status).toBe(200);
    expect(
      bharatProjects.body.data.some((p: { id: string }) => p.id === 'prj-nak-001'),
    ).toBe(false);

    // Direct cross-tenant lookup is explicitly blocked with 403 TENANT_FORBIDDEN
    const crossTenantGet = await request(app)
      .get('/api/v1/projects/prj-nak-001')
      .set('Authorization', `Bearer ${bharatOwner.accessToken}`);
    expect(crossTenantGet.status).toBe(403);
    expect(crossTenantGet.body.error.code).toBe('TENANT_FORBIDDEN');

    // Nakshatra owner attempting to create a task inside BharatCloud's project is blocked
    const crossTenantTask = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${nakOwner.accessToken}`)
      .send({
        projectId: 'prj-bharat-001',
        title: 'Cross-tenant write attempt',
        description: '',
        status: 'todo',
        priority: 'high',
        dueDate: '2026-12-30',
      });
    expect(crossTenantTask.status).toBe(403);
    expect(crossTenantTask.body.error.code).toBe('TENANT_FORBIDDEN');
  });

  it('restricts team members to status/description updates on their own assigned tasks only', async () => {
    const priya = await signIn('member@bharatcloud.in'); // usr-bharat-member-001

    // tsk-bharat-001 is assigned to Priya -> status update succeeds
    const validUpdate = await request(app)
      .patch('/api/v1/tasks/tsk-bharat-001')
      .set('Authorization', `Bearer ${priya.accessToken}`)
      .send({ status: 'in_review' });
    expect(validUpdate.status).toBe(200);
    expect(validUpdate.body.data.status).toBe('in_review');

    // tsk-bharat-001 priority edit by team_member is rejected
    const forbiddenField = await request(app)
      .patch('/api/v1/tasks/tsk-bharat-001')
      .set('Authorization', `Bearer ${priya.accessToken}`)
      .send({ priority: 'low' });
    expect(forbiddenField.status).toBe(403);
    expect(forbiddenField.body.error.code).toBe('ROLE_FIELD_FORBIDDEN');

    // tsk-bharat-002 is assigned to Rohan -> Priya cannot modify it
    const otherMemberTask = await request(app)
      .patch('/api/v1/tasks/tsk-bharat-002')
      .set('Authorization', `Bearer ${priya.accessToken}`)
      .send({ status: 'done' });
    expect(otherMemberTask.status).toBe(403);
    expect(otherMemberTask.body.error.code).toBe('TASK_ASSIGNEE_FORBIDDEN');
  });

  it('blocks suspended organization users from signing in or mutating resources', async () => {
    const platformAdmin = await signIn('admin@worksphere.io');
    const suspendRes = await request(app)
      .patch('/api/v1/platform/organizations/org-nakshatra-002/status')
      .set('Authorization', `Bearer ${platformAdmin.accessToken}`)
      .send({ status: 'suspended' });
    expect(suspendRes.status).toBe(200);

    const loginSuspended = await request(app).post('/api/v1/auth/login').send({
      email: 'owner@nakshatra.in',
      password: 'WorkSphere!2026',
    });
    expect(loginSuspended.status).toBe(403);
    expect(loginSuspended.body.error.code).toBe('ORG_SUSPENDED');
  });

  it('registers a new organization self-service, activates an invitation, and enforces task delete RBAC', async () => {
    const regRes = await request(app).post('/api/v1/auth/register-organization').send({
      organizationName: 'Kaveri Mobility',
      slug: 'kaveri-mobility',
      plan: 'growth',
      fullName: 'Deepak Nair',
      email: 'deepak@kaveri.in',
      password: 'StrongPassword!99',
    });
    expect(regRes.status).toBe(201);
    expect(regRes.body.data.user.role).toBe('organization_owner');
    expect(regRes.body.data.user.organizationSlug).toBe('kaveri-mobility');

    const ownerToken = regRes.body.data.accessToken as string;

    const inviteRes = await request(app)
      .post('/api/v1/org/invitations')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        email: 'swati@kaveri.in',
        fullName: 'Swati Kulkarni',
        role: 'project_manager',
      });
    expect(inviteRes.status).toBe(201);
    const inviteId = inviteRes.body.data.id as string;

    // Invalid invitation code fails cleanly
    const badAccept = await request(app).post('/api/v1/auth/accept-invite').send({
      invitationId: 'inv-does-not-exist',
      email: 'swati@kaveri.in',
      password: 'StrongPassword!99',
    });
    expect(badAccept.status).toBe(404);

    // Valid invitation activation signs user into organization as project_manager
    const acceptRes = await request(app).post('/api/v1/auth/accept-invite').send({
      invitationId: inviteId,
      email: 'swati@kaveri.in',
      password: 'StrongPassword!99',
    });
    expect(acceptRes.status).toBe(201);
    expect(acceptRes.body.data.user.role).toBe('project_manager');
    expect(acceptRes.body.data.user.organizationSlug).toBe('kaveri-mobility');

    // Team member cannot delete tasks, while project manager can
    const member = await signIn('member@bharatcloud.in');
    const memberDel = await request(app)
      .delete('/api/v1/tasks/tsk-bharat-001')
      .set('Authorization', `Bearer ${member.accessToken}`);
    expect(memberDel.status).toBe(403);

    const pm = await signIn('pm@bharatcloud.in');
    const pmDel = await request(app)
      .delete('/api/v1/tasks/tsk-bharat-006')
      .set('Authorization', `Bearer ${pm.accessToken}`);
    expect(pmDel.status).toBe(200);
    expect(pmDel.body.data.deleted).toBe(true);
  });

  it('supports teams, milestones, task comments, and activity history with validation and tenant isolation', async () => {
    const pm = await signIn('pm@bharatcloud.in');
    const priya = await signIn('member@bharatcloud.in');
    const rohan = await signIn('rohan@bharatcloud.in');
    const auditor = await signIn('auditor@bharatcloud.in');
    const nakOwner = await signIn('owner@nakshatra.in');

    // 1. Teams CRUD & cross-tenant guard
    const invalidTeam = await request(app)
      .post('/api/v1/teams')
      .set('Authorization', `Bearer ${pm.accessToken}`)
      .send({ name: 'A' });
    expect(invalidTeam.status).toBe(400);

    const createdTeam = await request(app)
      .post('/api/v1/teams')
      .set('Authorization', `Bearer ${pm.accessToken}`)
      .send({
        name: 'Quality Assurance',
        description: 'Release verification and test automation.',
        leadUserId: 'usr-bharat-pm-001',
      });
    expect(createdTeam.status).toBe(201);
    const teamId = createdTeam.body.data.id as string;

    const addMemberRes = await request(app)
      .post(`/api/v1/teams/${teamId}/members`)
      .set('Authorization', `Bearer ${pm.accessToken}`)
      .send({ userId: 'usr-bharat-member-001' });
    expect(addMemberRes.status).toBe(200);
    expect(addMemberRes.body.data.memberCount).toBe(2);

    // Cross-tenant team access is rejected
    const crossTeam = await request(app)
      .get(`/api/v1/teams/${teamId}`)
      .set('Authorization', `Bearer ${nakOwner.accessToken}`);
    expect(crossTeam.status).toBe(403);
    expect(crossTeam.body.error.code).toBe('TENANT_FORBIDDEN');

    // 2. Milestones CRUD & role boundary
    const memberMilestoneAttempt = await request(app)
      .post('/api/v1/projects/prj-bharat-001/milestones')
      .set('Authorization', `Bearer ${priya.accessToken}`)
      .send({ title: 'Unauthorized Milestone', dueDate: '2026-12-20' });
    expect(memberMilestoneAttempt.status).toBe(403);

    const createdMilestone = await request(app)
      .post('/api/v1/projects/prj-bharat-001/milestones')
      .set('Authorization', `Bearer ${pm.accessToken}`)
      .send({
        title: 'Phase 3: Final QA Sign-off',
        description: 'Complete regression checks before release.',
        dueDate: '2026-12-22',
        status: 'open',
      });
    expect(createdMilestone.status).toBe(201);
    const milestoneId = createdMilestone.body.data.id as string;

    const completedMilestone = await request(app)
      .patch(`/api/v1/milestones/${milestoneId}`)
      .set('Authorization', `Bearer ${pm.accessToken}`)
      .send({ status: 'completed' });
    expect(completedMilestone.status).toBe(200);
    expect(completedMilestone.body.data.status).toBe('completed');

    // 3. Comments & author/auditor boundaries
    const auditorComment = await request(app)
      .post('/api/v1/tasks/tsk-bharat-001/comments')
      .set('Authorization', `Bearer ${auditor.accessToken}`)
      .send({ body: 'Auditor should remain read-only' });
    expect(auditorComment.status).toBe(403);

    const createdComment = await request(app)
      .post('/api/v1/tasks/tsk-bharat-001/comments')
      .set('Authorization', `Bearer ${priya.accessToken}`)
      .send({ body: 'Completed mobile breakpoint testing across iOS and Android widths.' });
    expect(createdComment.status).toBe(201);
    const commentId = createdComment.body.data.id as string;

    // Another team member cannot delete Priya's comment
    const otherMemberDelete = await request(app)
      .delete(`/api/v1/comments/${commentId}`)
      .set('Authorization', `Bearer ${rohan.accessToken}`);
    expect(otherMemberDelete.status).toBe(403);
    expect(otherMemberDelete.body.error.code).toBe('COMMENT_DELETE_FORBIDDEN');

    // 4. Activity history reflects the real actions recorded above
    const activityRes = await request(app)
      .get('/api/v1/activity?page=1&pageSize=20')
      .set('Authorization', `Bearer ${priya.accessToken}`);
    expect(activityRes.status).toBe(200);
    expect(
      activityRes.body.data.some((e: { eventType: string }) => e.eventType === 'milestone.completed'),
    ).toBe(true);
    expect(
      activityRes.body.data.some((e: { eventType: string }) => e.eventType === 'comment.created'),
    ).toBe(true);
  });
});
