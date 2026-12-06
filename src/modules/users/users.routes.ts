import { Router, type RequestHandler } from 'express';
import { authorize } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { RoleName } from '../../shared/constants.js';
import { idParam } from '../../shared/schemas.js';
import type { UsersController } from './users.controller.js';
import { listUsersQuery, setRolesBody, setStatusBody, updateUserBody } from './users.schema.js';

export function usersRoutes(controller: UsersController, authenticate: RequestHandler): Router {
  const router = Router();
  const adminOnly = authorize(RoleName.ADMIN);

  router.use(authenticate);
  router.get('/', adminOnly, validate({ query: listUsersQuery }), controller.list);
  // Self-or-admin is checked in the service.
  router.get('/:id', validate({ params: idParam }), controller.get);
  router.patch('/:id', validate({ params: idParam, body: updateUserBody }), controller.update);
  router.put(
    '/:id/roles',
    adminOnly,
    validate({ params: idParam, body: setRolesBody }),
    controller.setRoles,
  );
  router.patch(
    '/:id/status',
    adminOnly,
    validate({ params: idParam, body: setStatusBody }),
    controller.setStatus,
  );
  return router;
}
