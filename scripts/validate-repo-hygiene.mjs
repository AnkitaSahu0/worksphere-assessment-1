#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const CONVENTIONAL_RE = /^(feat|fix|chore|docs|test|refactor|ci|build|perf)(\([a-z0-9._,-]+\))?: .{5,120}$/;
const BRANCH_RE = /^(main|develop|(feat|fix|chore|docs|ci|test|refactor)\/[a-z0-9._-]+)$/;

export function validateCommitMessage(message) {
  const firstLine = String(message ?? '').trim().split(/\r?\n/)[0] ?? '';
  if (firstLine.startsWith('Merge branch ')) return { ok: true };
  if (!CONVENTIONAL_RE.test(firstLine)) {
    return {
      ok: false,
      error: `Invalid commit message "${firstLine}". Expected Conventional Commit format: <type>(<scope>): <summary>`,
    };
  }
  return { ok: true };
}

export function validateBranchName(branch) {
  const name = String(branch ?? '').trim();
  if (!BRANCH_RE.test(name)) {
    return {
      ok: false,
      error: `Invalid branch name "${name}". Use feat/*, fix/*, chore/*, docs/*, ci/*, or test/*.`,
    };
  }
  return { ok: true };
}

export function scanForAccidentalSecrets(rootDir) {
  const secretPatterns = [
    /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
    /\bsk_live_[0-9a-zA-Z]{16,}/,
    /\bghp_[0-9a-zA-Z]{24,}/,
  ];
  const ignoreDirs = new Set(['node_modules', '.venv', '.git', '.next', 'dist', 'coverage']);
  const hits = [];

  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (ignoreDirs.has(entry.name)) continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile() && /\.(ts|tsx|js|mjs|py|yml|yaml|json|md|env\.example)$/i.test(entry.name)) {
        const content = fs.readFileSync(fullPath, 'utf8');
        for (const pat of secretPatterns) {
          if (pat.test(content)) {
            hits.push({ file: path.relative(rootDir, fullPath), pattern: pat.source });
          }
        }
      }
    }
  }

  walk(rootDir);
  return hits;
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` || process.argv[1]?.endsWith('validate-repo-hygiene.mjs')) {
  const rootDir = path.resolve(import.meta.dirname ?? path.dirname(new URL(import.meta.url).pathname), '..');
  const requiredFiles = [
    '.github/CODEOWNERS',
    '.github/PULL_REQUEST_TEMPLATE.md',
    '.github/branch-protection.json',
    'CONTRIBUTING.md',
    'docker-compose.yml',
    '.env.example',
    '.env.staging.example',
    '.env.production.example',
  ];
  const missing = requiredFiles.filter((rel) => !fs.existsSync(path.join(rootDir, rel)));
  const secretHits = scanForAccidentalSecrets(rootDir);

  if (missing.length > 0 || secretHits.length > 0) {
    console.error(JSON.stringify({ ok: false, missing, secretHits }, null, 2));
    process.exit(1);
  }
  console.log(JSON.stringify({ ok: true, checkedFiles: requiredFiles.length, secretHits: 0 }));
}
