# WorkSphere Engineering Collaboration Guide (Assessment 10)

## 1. Branching & Naming Convention
Never commit directly to `main`. Create short-lived branches from `main`:
- `feat/<scope>-<short-description>` — new features or assessments
- `fix/<scope>-<issue-id>` — bug fixes and security patches
- `chore/<scope>-<topic>` — dependencies, CI/CD, tooling
- `docs/<topic>` — architecture, runbooks, OpenAPI/Postman docs

## 2. Meaningful Commit Convention
All commits follow **Conventional Commits**:
```text
<type>(<optional-scope>): <imperative summary>
```
Allowed `<type>` values: `feat`, `fix`, `chore`, `docs`, `test`, `refactor`, `ci`, `build`, `perf`.

## 3. Pull Request & Review Standards
1. Open a PR filling out [PULL_REQUEST_TEMPLATE.md](.github/PULL_REQUEST_TEMPLATE.md) and link an issue.
2. `.github/CODEOWNERS` automatically assigns domain reviewers.
3. Branch protection (`.github/branch-protection.json`) requires:
   - Passing CI status checks (`lint-and-typecheck`, `node-api-and-web-tests`, `python-tests`, `security-and-hygiene-scan`, `docker-compose-validate`)
   - Up-to-date branch against `main` (`strict: true`)
   - Resolved review threads and `>= 1` CODEOWNER approval (stale approvals dismissed on new pushes).

## 4. Safe Conflict Resolution Workflow
When `main` advances ahead of your feature branch:
```bash
git fetch origin
git checkout feat/your-branch
git merge origin/main   # or: git rebase origin/main
# Inspect conflicted markers carefully; never blindly take ours/theirs on migrations or RBAC files
npm run build --workspace=@worksphere/shared
npm run typecheck && npm run lint && npm test
git add <resolved-files>
git commit -m "chore: resolve merge conflicts with main"
```
