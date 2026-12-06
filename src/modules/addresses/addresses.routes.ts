import { Router, type RequestHandler } from 'express';
import { validate } from '../../middleware/validate.js';
import { idParam } from '../../shared/schemas.js';
import type { AddressesController } from './addresses.controller.js';
import { createAddressBody, updateAddressBody } from './addresses.schema.js';

/** Mounted at /users/me/addresses: always the caller's own addresses. */
export function addressesRoutes(
  controller: AddressesController,
  authenticate: RequestHandler,
): Router {
  const router = Router();
  router.use(authenticate);
  router.get('/', controller.list);
  router.post('/', validate({ body: createAddressBody }), controller.create);
  router.patch('/:id', validate({ params: idParam, body: updateAddressBody }), controller.update);
  router.post('/:id/default', validate({ params: idParam }), controller.setDefault);
  router.delete('/:id', validate({ params: idParam }), controller.remove);
  return router;
}
