## Summary
Describe the behavioral change, linked issue (`Closes #<issue>`), and affected WorkSphere modules.

## Type of Change
- [ ] Feature (`feat/...`)
- [ ] Bug fix (`fix/...`)
- [ ] Infrastructure / CI / Security (`chore/...` or `ci/...`)
- [ ] Documentation (`docs/...`)

## Security, Multi-Tenancy & Reliability Checklist
- [ ] Server-side RBAC (`requireRole` / `requirePermission`) and `organizationId` tenant boundaries enforced
- [ ] Inputs validated with Zod (Node/Next.js) or Pydantic (Python); errors never expose stack traces or credentials
- [ ] Concurrency, idempotency, or transaction boundaries handled cleanly where mutating shared state
- [ ] Database changes include numbered forward SQL migration (`db/postgres/migrations/`) and SQLite parity
- [ ] No `.env` values, tokens, signing secrets, or raw credentials committed

## Verification
- [ ] `npm run lint` passed
- [ ] `npm run typecheck` passed
- [ ] `npm test` (API + Web Jest) passed
- [ ] Python test suites (`py-processor` & `services/analytics`) passed
- [ ] Screenshots / OpenAPI / test logs attached if UI or API contract changed
