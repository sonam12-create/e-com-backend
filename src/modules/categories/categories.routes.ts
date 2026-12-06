import { Router, type RequestHandler } from 'express';
import { authorize } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { RoleName } from '../../shared/constants.js';
import { idParam } from '../../shared/schemas.js';
import type { CategoriesController } from './categories.controller.js';
import {
  createCategoryBody,
  listCategoriesQuery,
  updateCategoryBody,
} from './categories.schema.js';

export function categoriesRoutes(
  controller: CategoriesController,
  authenticate: RequestHandler,
): Router {
  const router = Router();
  const admin = [authenticate, authorize(RoleName.ADMIN)];

  router.get('/', validate({ query: listCategoriesQuery }), controller.list);
  router.get('/:id', validate({ params: idParam }), controller.get);
  router.post('/', ...admin, validate({ body: createCategoryBody }), controller.create);
  router.patch(
    '/:id',
    ...admin,
    validate({ params: idParam, body: updateCategoryBody }),
    controller.update,
  );
  router.delete('/:id', ...admin, validate({ params: idParam }), controller.remove);
  return router;
}
