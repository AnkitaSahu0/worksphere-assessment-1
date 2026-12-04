import { expect, test } from '@playwright/test';

test.describe('Assessment 12 — WorkSphere End-to-End Verification', () => {
  test('validates invalid login input and rejects wrong credentials safely (failure path)', async ({
    page,
  }) => {
    await page.goto('/login');

    await page.getByLabel(/work email/i).fill('invalid-email');
    await page.getByLabel(/password/i).fill('short');
    await page.getByRole('button', { name: /sign in to workspace/i }).click();

    await expect(page.getByText(/enter a valid work email address/i)).toBeVisible();

    await page.getByLabel(/work email/i).fill('owner@bharatcloud.in');
    await page.getByLabel(/password/i).fill('WrongPassword!999');
    await page.getByRole('button', { name: /sign in to workspace/i }).click();

    const alert = page.getByRole('alert').filter({ hasText: /sign-in failed/i });
    await expect(alert).toBeVisible();
    await expect(alert).toContainText(/invalid email or password/i);
  });

  test('enforces tenant isolation, concurrent OCC edit protection (409), and job DLQ retries', async ({
    page,
  }) => {
    await page.goto('/login');
    await page.getByRole('button', { name: /ananya iyer/i }).click();
    await page.getByRole('button', { name: /sign in to workspace/i }).click();

    await expect(page).toHaveURL(/\/owner$/);
    await expect(page.getByText(/bharatcloud tech — workspace overview/i)).toBeVisible();
    await expect(page.getByText('WEB')).toBeVisible();
    await expect(page.getByText('CLINIC')).not.toBeVisible();

    // Cross-tenant API access attempt strictly blocked with 403
    const crossTenantStatus = await page.evaluate(async () => {
      const res = await fetch('/api/v1/projects/prj-nak-001', { credentials: 'include' });
      return res.status;
    });
    expect([403, 404]).toContain(crossTenantStatus);

    // Optimistic Concurrency Control: stale expectedVersion triggers 409 CONCURRENCY_CONFLICT
    const occStatuses = await page.evaluate(async () => {
      const listRes = await fetch('/api/v1/tasks', { credentials: 'include' });
      const listJson = await listRes.json();
      const target = listJson.data[0];

      const patch1 = await fetch(`/api/v1/tasks/${target.id}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          description: `${target.description}`,
          expectedVersion: target.version,
        }),
      });
      const patch2 = await fetch(`/api/v1/tasks/${target.id}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          description: 'Stale concurrent overwrite attempt',
          expectedVersion: target.version,
        }),
      });
      const patch2Body = await patch2.json();
      return {
        first: patch1.status,
        second: patch2.status,
        secondCode: patch2Body?.error?.code,
      };
    });
    expect(occStatuses.first).toBe(200);
    expect(occStatuses.second).toBe(409);
    expect(occStatuses.secondCode).toBe('CONCURRENCY_CONFLICT');

    // Operations Console: trigger failed background job -> DLQ -> retry back to pending
    await page.goto('/operations');
    await expect(page.getByText(/analytics, queues & integrations/i)).toBeVisible();
    await page.getByRole('tab', { name: /background jobs & notifications/i }).click();

    await page.getByRole('button', { name: /test dlq failure/i }).click();
    await expect(page.getByText(/dead_letter/i).first()).toBeVisible();

    await page.getByRole('button', { name: /retry dlq/i }).first().click();
    await expect(page.getByText(/re-queued dead-letter job/i)).toBeVisible();

    // Sign out cleanly
    await page.goto('/owner');
    await page.getByRole('button', { name: /sign out/i }).click();
    await expect(page).toHaveURL(/\/login$/);
  });

  test('enforces role boundaries by blocking team_member from /owner and admin APIs', async ({
    page,
  }) => {
    await page.goto('/login');
    await page.getByRole('button', { name: /priya nair/i }).click();
    await page.getByRole('button', { name: /sign in to workspace/i }).click();

    await expect(page).toHaveURL(/\/member$/);

    // Direct navigation to Owner route redirects to /unauthorized
    await page.goto('/owner');
    await expect(page).toHaveURL(/\/unauthorized$/);

    // Backend rejects member mutation on project creation
    const createProjStatus = await page.evaluate(async () => {
      const res = await fetch('/api/v1/projects', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectKey: 'HACK',
          name: 'Unauthorized Project',
          targetDate: '2026-12-30',
        }),
      });
      return res.status;
    });
    expect(createProjStatus).toBe(403);
  });

  test('renders responsive layouts without horizontal overflow on mobile (375px) and tablet (768px)', async ({
    page,
  }) => {
    for (const vp of [
      { width: 375, height: 812 },
      { width: 768, height: 1024 },
    ]) {
      await page.setViewportSize(vp);
      await page.goto('/login');
      const loginOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(loginOverflow).toBe(false);
    }

    await page.setViewportSize({ width: 375, height: 812 });
    await page.getByRole('button', { name: /ananya iyer/i }).click();
    await page.getByRole('button', { name: /sign in to workspace/i }).click();
    await expect(page).toHaveURL(/\/owner$/);

    for (const route of ['/owner', '/owner/teams', '/owner/projects', '/operations', '/security']) {
      await page.goto(route);
      const hasOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(hasOverflow).toBe(false);
    }
  });
});
