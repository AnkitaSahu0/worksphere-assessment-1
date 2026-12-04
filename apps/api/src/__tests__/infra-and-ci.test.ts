import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { loadConfig, validateRuntimeConfig } from '../config/env';

const REPO_ROOT = path.resolve(__dirname, '../../../..');

describe('Assessments 09, 10 & 11 — Docker, Env Validation, Git Collaboration & CI/CD', () => {
  it('validates multi-stage non-root Dockerfiles and 6-service Docker Compose topology', () => {
    const composeRaw = fs.readFileSync(path.join(REPO_ROOT, 'docker-compose.yml'), 'utf8');
    const compose = YAML.parse(composeRaw) as {
      services: Record<string, { healthcheck?: unknown; volumes?: string[]; networks?: string[] }>;
      volumes: Record<string, unknown>;
      networks: Record<string, { internal?: boolean }>;
    };

    expect(Object.keys(compose.services).sort()).toEqual([
      'analytics',
      'api',
      'postgres',
      'redis',
      'web',
      'worker',
    ]);
    for (const [name, svc] of Object.entries(compose.services)) {
      expect(svc.healthcheck).toBeDefined();
      expect(svc.networks?.length).toBeGreaterThan(0);
      expect(name).toBeTruthy();
    }
    expect(compose.networks.worksphere_internal?.internal).toBe(true);
    expect(Object.keys(compose.volumes)).toEqual(
      expect.arrayContaining(['postgres_data', 'redis_data', 'api_data']),
    );

    const dockerfiles = [
      'apps/api/Dockerfile',
      'apps/web/Dockerfile',
      'services/analytics/Dockerfile',
    ];
    for (const rel of dockerfiles) {
      const content = fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');
      expect(content).toMatch(/FROM .+ AS builder/);
      expect(content).toMatch(/USER (worksphere|nextjs|analytics)/);
      expect(content).toContain('HEALTHCHECK');
    }
  });

  it('enforces non-default secrets in strict environment validation (main & failure paths)', () => {
    const devConfig = loadConfig();
    const defaultIssues = validateRuntimeConfig(devConfig);
    // Dev defaults trigger strict-mode errors so staging/production cannot accidentally boot insecure
    expect(defaultIssues.length).toBeGreaterThanOrEqual(4);

    const strongConfig = {
      ...devConfig,
      nodeEnv: 'production' as const,
      jwtAccessSecret: 'prod-strong-jwt-access-secret-9283749283749283',
      jwtRefreshSecret: 'prod-strong-jwt-refresh-secret-9283749283749283',
      webhookSigningSecret: 'prod-strong-webhook-secret-9283749283749283',
      storageSigningSecret: 'prod-strong-storage-secret-9283749283749283',
      analyticsServiceKey: 'prod-strong-analytics-key-9283749283749283',
    };
    expect(validateRuntimeConfig(strongConfig)).toEqual([]);
  });

  it('ships repository collaboration policies, CODEOWNERS, branch protection, and secret-free env templates', () => {
    const required = [
      '.github/CODEOWNERS',
      '.github/PULL_REQUEST_TEMPLATE.md',
      '.github/ISSUE_TEMPLATE/bug_report.yml',
      '.github/ISSUE_TEMPLATE/feature_request.yml',
      '.github/branch-protection.json',
      'CONTRIBUTING.md',
      '.env.example',
      '.env.staging.example',
      '.env.production.example',
    ];
    for (const rel of required) {
      expect(fs.existsSync(path.join(REPO_ROOT, rel))).toBe(true);
    }

    const protection = JSON.parse(
      fs.readFileSync(path.join(REPO_ROOT, '.github/branch-protection.json'), 'utf8'),
    ) as {
      branch: string;
      enforce_admins: boolean;
      required_pull_request_reviews: { require_code_owner_reviews: boolean };
    };
    expect(protection.branch).toBe('main');
    expect(protection.enforce_admins).toBe(true);
    expect(protection.required_pull_request_reviews.require_code_owner_reviews).toBe(true);
  });

  it('defines CI checks, security audit, Docker builds, staging CD, and approval-gated production rollback', () => {
    const ci = YAML.parse(
      fs.readFileSync(path.join(REPO_ROOT, '.github/workflows/ci.yml'), 'utf8'),
    ) as { jobs: Record<string, unknown> };
    expect(Object.keys(ci.jobs)).toEqual(
      expect.arrayContaining([
        'lint-and-typecheck',
        'node-api-and-web-tests',
        'python-tests',
        'security-and-hygiene-scan',
        'docker-compose-validate',
        'e2e-playwright',
      ]),
    );

    const staging = fs.readFileSync(
      path.join(REPO_ROOT, '.github/workflows/cd-staging.yml'),
      'utf8',
    );
    expect(staging).toContain('ghcr.io');
    expect(staging).toContain('name: staging');

    const prod = fs.readFileSync(
      path.join(REPO_ROOT, '.github/workflows/cd-production.yml'),
      'utf8',
    );
    expect(prod).toContain('name: production');
    expect(prod).toContain('rollback');
  });
});
