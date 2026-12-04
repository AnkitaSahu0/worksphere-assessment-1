import { Router } from 'express';
import {
  acceptInvitationSchema,
  changePasswordSchema,
  loginSchema,
  registerOrganizationSchema,
} from '@worksphere/shared';
import type { AppConfig } from '../../config/env';
import { createAuthController } from '../../controllers/authController';
import type { SqliteDb } from '../../db/sqlite';
import { createAuthMiddleware } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';

export function createAuthRouter(config: AppConfig, db: SqliteDb): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(config, db);
  const controller = createAuthController(config, db);

  router.post('/login', validateBody(loginSchema), controller.login);
  router.post(
    '/register-organization',
    validateBody(registerOrganizationSchema),
    controller.registerOrganization,
  );
  router.post(
    '/accept-invite',
    validateBody(acceptInvitationSchema),
    controller.acceptInvite,
  );
  router.post('/refresh', controller.refresh);
  router.post('/logout', controller.logout);

  router.post('/logout-all', requireAuth, controller.logoutAll);
  router.get('/me', requireAuth, controller.me);
  router.get('/sessions', requireAuth, controller.listSessions);
  router.delete('/sessions/:sessionId', requireAuth, controller.revokeSession);
  router.post(
    '/change-password',
    requireAuth,
    validateBody(changePasswordSchema),
    controller.changePassword,
  );

  return router;
}
