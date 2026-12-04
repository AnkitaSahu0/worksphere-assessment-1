import jwt from 'jsonwebtoken';
import request from 'supertest';
import type { Express } from 'express';
import { createApp } from '../app';
import { loadConfig, type AppConfig } from '../config/env';
import { createDatabase, type SqliteDb } from '../db/sqlite';

describe('Assessment 04 — Authentication, Token Lifecycle, Revocation & Record-Level Authorization', () => {
  let db: SqliteDb;
  let app: Express;
  let config: AppConfig;

  beforeEach(() => {
    config = {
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
    return {
      cookies: res.headers['set-cookie'],
      ...(res.body.data as {
        user: { id: string; email: string; role: string; organizationId: string | null };
        accessToken: string;
        refreshToken: string;
      }),
    };
  }

  it('rejects unauthenticated requests across all protected resource endpoints with 401', async () => {
    const endpoints = [
      ['get', '/api/v1/auth/me'],
      ['get', '/api/v1/auth/sessions'],
      ['get', '/api/v1/platform/organizations'],
      ['get', '/api/v1/org/members'],
      ['get', '/api/v1/teams'],
      ['get', '/api/v1/projects'],
      ['get', '/api/v1/milestones'],
      ['get', '/api/v1/tasks'],
      ['get', '/api/v1/activity'],
    ] as const;

    for (const [method, url] of endpoints) {
      const res = await request(app)[method](url);
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('AUTH_REQUIRED');
    }
  });

  it('immediately revokes both access JWT (via jti) and refresh token on logout', async () => {
    const session = await signIn('owner@bharatcloud.in');

    // Before logout, access token succeeds
    const beforeLogout = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${session.accessToken}`);
    expect(beforeLogout.status).toBe(200);

    // Logout with both Bearer access token and refreshToken
    const logoutRes = await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({ refreshToken: session.refreshToken });
    expect(logoutRes.status).toBe(200);

    // Access token is now immediately rejected (401 ACCESS_REVOKED)
    const afterLogout = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${session.accessToken}`);
    expect(afterLogout.status).toBe(401);
    expect(afterLogout.body.error.code).toBe('ACCESS_REVOKED');

    // Refresh token is also rejected
    const refreshAfterLogout = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: session.refreshToken });
    expect(refreshAfterLogout.status).toBe(401);
  });

  it('invalidates all existing device sessions on logout-all and single session revocation', async () => {
    const session1 = await signIn('pm@bharatcloud.in');
    const session2 = await signIn('pm@bharatcloud.in');

    const sessionsList = await request(app)
      .get('/api/v1/auth/sessions')
      .set('Authorization', `Bearer ${session1.accessToken}`);
    expect(sessionsList.status).toBe(200);
    expect(sessionsList.body.data.length).toBe(2);

    // BharatCloud PM cannot revoke another user's session
    const priya = await signIn('member@bharatcloud.in');
    const otherSessionId = sessionsList.body.data[0].id as string;
    const crossUserRevoke = await request(app)
      .delete(`/api/v1/auth/sessions/${otherSessionId}`)
      .set('Authorization', `Bearer ${priya.accessToken}`);
    expect(crossUserRevoke.status).toBe(403);
    expect(crossUserRevoke.body.error.code).toBe('SESSION_FORBIDDEN');

    // logout-all bumps token_version, invalidating session1 and session2 access/refresh tokens
    const logoutAllRes = await request(app)
      .post('/api/v1/auth/logout-all')
      .set('Authorization', `Bearer ${session1.accessToken}`);
    expect(logoutAllRes.status).toBe(200);

    const s2AfterAll = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${session2.accessToken}`);
    expect(s2AfterAll.status).toBe(401);
    expect(s2AfterAll.body.error.code).toBe('SESSION_REVOKED');

    const s2RefreshAfterAll = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: session2.refreshToken });
    expect(s2RefreshAfterAll.status).toBe(401);
  });

  it('rotates sessions and blocks old password after change-password (main path & invalid input)', async () => {
    const session = await signIn('member@bharatcloud.in');

    // Weak new password rejected with 400
    const weakChange = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({ currentPassword: 'WorkSphere!2026', newPassword: 'weak' });
    expect(weakChange.status).toBe(400);

    // Wrong current password rejected with 401
    const wrongCurrent = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({ currentPassword: 'WrongPassword!1', newPassword: 'NewStrongPass!9' });
    expect(wrongCurrent.status).toBe(401);

    // Valid password change issues new tokens and revokes old session
    const validChange = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({ currentPassword: 'WorkSphere!2026', newPassword: 'NewStrongPass!9' });
    expect(validChange.status).toBe(200);
    expect(validChange.body.data.changed).toBe(true);

    // Old access token is invalidated by token_version bump
    const oldAccessUse = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${session.accessToken}`);
    expect(oldAccessUse.status).toBe(401);

    // Old password no longer signs in; new password succeeds
    const oldPwLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'member@bharatcloud.in', password: 'WorkSphere!2026' });
    expect(oldPwLogin.status).toBe(401);

    const newPwLogin = await signIn('member@bharatcloud.in', 'NewStrongPass!9');
    expect(newPwLogin.user.email).toBe('member@bharatcloud.in');
  });

  it('rejects expired/tampered JWTs and ignores forged role/organizationId claims in tokens', async () => {
    // Expired token -> 401 TOKEN_EXPIRED
    const expiredToken = jwt.sign(
      {
        sub: 'usr-bharat-member-001',
        email: 'member@bharatcloud.in',
        role: 'team_member',
        organizationId: 'org-bharat-001',
        type: 'access',
      },
      config.jwtAccessSecret,
      { expiresIn: -10 },
    );
    const expiredRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${expiredToken}`);
    expect(expiredRes.status).toBe(401);
    expect(expiredRes.body.error.code).toBe('TOKEN_EXPIRED');

    // Even if a token payload claims platform_admin + different orgId, middleware enforces DB role/orgId
    const forgedClaimsToken = jwt.sign(
      {
        sub: 'usr-bharat-member-001',
        email: 'member@bharatcloud.in',
        role: 'platform_admin',
        organizationId: 'org-nakshatra-002',
        tv: 1,
        type: 'access',
      },
      config.jwtAccessSecret,
      { expiresIn: '5m' },
    );
    const platformAttempt = await request(app)
      .get('/api/v1/platform/organizations')
      .set('Authorization', `Bearer ${forgedClaimsToken}`);
    expect(platformAttempt.status).toBe(403);
    expect(platformAttempt.body.error.code).toBe('ROLE_FORBIDDEN');

    const crossOrgAttempt = await request(app)
      .get('/api/v1/projects/prj-nak-001')
      .set('Authorization', `Bearer ${forgedClaimsToken}`);
    expect(crossOrgAttempt.status).toBe(403);
    expect(crossOrgAttempt.body.error.code).toBe('TENANT_FORBIDDEN');
  });

  it('locks login temporarily after 5 consecutive failed attempts (429 failure path)', async () => {
    for (let i = 0; i < 5; i += 1) {
      const failRes = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'auditor@bharatcloud.in', password: 'WrongPassword!123' });
      expect(failRes.status).toBe(401);
    }

    // 6th attempt is rate-limited with 429 even if password is correct
    const lockedRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'auditor@bharatcloud.in', password: 'WorkSphere!2026' });
    expect(lockedRes.status).toBe(429);
    expect(lockedRes.body.error.code).toBe('LOGIN_RATE_LIMITED');
  });
});
