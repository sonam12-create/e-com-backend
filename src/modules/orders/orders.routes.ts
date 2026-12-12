import { Router, type RequestHandler } from 'express';
import { authorize } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { RoleName } from '../../shared/constants.js';
import { idParam } from '../../shared/schemas.js';
import type { OrdersController } from './orders.controller.js';
import { createOrderBody, listOrdersQuery, updateOrderStatusBody } from './orders.schema.js';

export function ordersRoutes(
  controller: OrdersController,
  authenticate: RequestHandler,
  checkoutLimit: RequestHandler,
): Router {
  const router = Router();
  router.use(authenticate);
  // Visibility and ownership (own orders / seller's products / admin) live in the service.
  router.post(
    '/',
    authorize(RoleName.CUSTOMER),
    checkoutLimit,
    validate({ body: createOrderBody }),
    controller.checkout,
  );
  router.get('/', validate({ query: listOrdersQuery }), controller.list);
  // Before '/:id'. Orders containing the caller's products (seller fulfilment queue).
  router.get(
    '/selling',
    authorize(RoleName.SELLER),
    validate({ query: listOrdersQuery }),
    controller.listSelling,
  );
  router.get('/:id', validate({ params: idParam }), controller.get);
  router.patch(
    '/:id/status',
    authorize(RoleName.SELLER, RoleName.ADMIN),
    validate({ params: idParam, body: updateOrderStatusBody }),
    controller.updateStatus,
  );
  router.post('/:id/cancel', validate({ params: idParam }), controller.cancel);
  return router;
}
