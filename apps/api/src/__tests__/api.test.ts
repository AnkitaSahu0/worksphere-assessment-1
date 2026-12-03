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
      email: 'owner@acme.io',
      password: 'WrongPassword!99',
    });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('rotates refresh tokens and blocks reuse of revoked tokens (failure path)', async () => {
    const session = await signIn('owner@acme.io');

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
    const member = await signIn('member@acme.io');
    const pm = await signIn('pm@acme.io');
    const owner = await signIn('owner@acme.io');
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
        leadUserId: 'usr-acme-pm-001',
        targetDate: '2027-01-10',
      });
    expect(memberCreateProj.status).toBe(403);

    const pmInviteRes = await request(app)
      .post('/api/v1/org/invitations')
      .set('Authorization', `Bearer ${pm.accessToken}`)
      .send({
        email: 'new.hire@acme.io',
        fullName: 'New Hire',
        role: 'team_member',
      });
    expect(pmInviteRes.status).toBe(403);

    // Org owner CAN invite users
    const ownerInviteRes = await request(app)
      .post('/api/v1/org/invitations')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        email: 'new.hire@acme.io',
        fullName: 'New Hire',
        role: 'team_member',
      });
    expect(ownerInviteRes.status).toBe(201);
    expect(ownerInviteRes.body.data.status).toBe('pending');

    // Platform admin CAN provision a new organization atomically
    const createOrgRes = await request(app)
      .post('/api/v1/platform/organizations')
      .set('Authorization', `Bearer ${platformAdmin.accessToken}`)
      .send({
        name: 'Vanguard Logistics',
        slug: 'vanguard-logistics',
        plan: 'enterprise',
        ownerEmail: 'ops@vanguard.io',
        ownerName: 'Liam Novak',
      });
    expect(createOrgRes.status).toBe(201);
    expect(createOrgRes.body.data.slug).toBe('vanguard-logistics');
  });

  it('strictly isolates tenant data between Acme Cloud and Northstar BioLabs', async () => {
    const acmeOwner = await signIn('owner@acme.io');
    const nsOwner = await signIn('owner@northstar.io');

    // Acme owner sees only Acme projects, never Northstar's LIMS project
    const acmeProjects = await request(app)
      .get('/api/v1/projects')
      .set('Authorization', `Bearer ${acmeOwner.accessToken}`);
    expect(acmeProjects.status).toBe(200);
    expect(
      acmeProjects.body.data.some((p: { id: string }) => p.id === 'prj-ns-001'),
    ).toBe(false);

    // Direct cross-tenant lookup is explicitly blocked with 403 TENANT_FORBIDDEN
    const crossTenantGet = await request(app)
      .get('/api/v1/projects/prj-ns-001')
      .set('Authorization', `Bearer ${acmeOwner.accessToken}`);
    expect(crossTenantGet.status).toBe(403);
    expect(crossTenantGet.body.error.code).toBe('TENANT_FORBIDDEN');

    // Northstar owner attempting to create a task inside Acme's project is blocked
    const crossTenantTask = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${nsOwner.accessToken}`)
      .send({
        projectId: 'prj-acme-001',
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
    const priya = await signIn('member@acme.io'); // usr-acme-member-001

    // tsk-acme-001 is assigned to Priya -> status update succeeds
    const validUpdate = await request(app)
      .patch('/api/v1/tasks/tsk-acme-001')
      .set('Authorization', `Bearer ${priya.accessToken}`)
      .send({ status: 'in_review' });
    expect(validUpdate.status).toBe(200);
    expect(validUpdate.body.data.status).toBe('in_review');

    // tsk-acme-001 priority edit by team_member is rejected
    const forbiddenField = await request(app)
      .patch('/api/v1/tasks/tsk-acme-001')
      .set('Authorization', `Bearer ${priya.accessToken}`)
      .send({ priority: 'low' });
    expect(forbiddenField.status).toBe(403);
    expect(forbiddenField.body.error.code).toBe('ROLE_FIELD_FORBIDDEN');

    // tsk-acme-002 is assigned to Lucas -> Priya cannot modify it
    const otherMemberTask = await request(app)
      .patch('/api/v1/tasks/tsk-acme-002')
      .set('Authorization', `Bearer ${priya.accessToken}`)
      .send({ status: 'done' });
    expect(otherMemberTask.status).toBe(403);
    expect(otherMemberTask.body.error.code).toBe('TASK_ASSIGNEE_FORBIDDEN');
  });

  it('blocks suspended organization users from signing in or mutating resources', async () => {
    const platformAdmin = await signIn('admin@worksphere.io');
    const suspendRes = await request(app)
      .patch('/api/v1/platform/organizations/org-northstar-002/status')
      .set('Authorization', `Bearer ${platformAdmin.accessToken}`)
      .send({ status: 'suspended' });
    expect(suspendRes.status).toBe(200);

    const loginSuspended = await request(app).post('/api/v1/auth/login').send({
      email: 'owner@northstar.io',
      password: 'WorkSphere!2026',
    });
    expect(loginSuspended.status).toBe(403);
    expect(loginSuspended.body.error.code).toBe('ORG_SUSPENDED');
  });
});
