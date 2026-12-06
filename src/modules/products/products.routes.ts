import { Router, type RequestHandler } from 'express';
import { authorize } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { RoleName } from '../../shared/constants.js';
import { idParam } from '../../shared/schemas.js';
import type { ProductsController } from './products.controller.js';
import { createProductBody, listProductsQuery, updateProductBody } from './products.schema.js';

export function productsRoutes(
  controller: ProductsController,
  authenticate: RequestHandler,
  optionalAuthenticate: RequestHandler,
): Router {
  const router = Router();
  // Ownership (owner seller or admin) is checked in the service.
  const sellerOrAdmin = [authenticate, authorize(RoleName.SELLER, RoleName.ADMIN)];

  router.get('/', validate({ query: listProductsQuery }), controller.list);
  router.get('/:id', optionalAuthenticate, validate({ params: idParam }), controller.get);
  router.post(
    '/',
    authenticate,
    authorize(RoleName.SELLER),
    validate({ body: createProductBody }),
    controller.create,
  );
  router.patch(
    '/:id',
    ...sellerOrAdmin,
    validate({ params: idParam, body: updateProductBody }),
    controller.update,
  );
  router.delete('/:id', ...sellerOrAdmin, validate({ params: idParam }), controller.remove);
  return router;
}
