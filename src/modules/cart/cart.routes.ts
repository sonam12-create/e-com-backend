import { Router, type RequestHandler } from 'express';
import { authorize } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { RoleName } from '../../shared/constants.js';
import { idParam } from '../../shared/schemas.js';
import type { CartController } from './cart.controller.js';
import { addCartItemBody, updateCartItemBody } from './cart.schema.js';

export function cartRoutes(controller: CartController, authenticate: RequestHandler): Router {
  const router = Router();
  router.use(authenticate, authorize(RoleName.CUSTOMER));
  router.get('/', controller.get);
  router.delete('/', controller.clear);
  router.post('/items', validate({ body: addCartItemBody }), controller.addItem);
  router.patch(
    '/items/:id',
    validate({ params: idParam, body: updateCartItemBody }),
    controller.updateItem,
  );
  router.delete('/items/:id', validate({ params: idParam }), controller.removeItem);
  return router;
}
