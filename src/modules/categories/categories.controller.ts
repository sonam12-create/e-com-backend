import type { Request, Response } from 'express';
import type { IdParam } from '../../shared/schemas.js';
import type { CategoriesService } from './categories.service.js';
import type {
  CreateCategoryBody,
  ListCategoriesQuery,
  UpdateCategoryBody,
} from './categories.schema.js';

export class CategoriesController {
  constructor(private readonly categoriesService: CategoriesService) {}

  list = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.categoriesService.list(req.query as unknown as ListCategoriesQuery));
  };

  get = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.categoriesService.get((req.params as IdParam).id));
  };

  create = async (req: Request, res: Response): Promise<void> => {
    res.status(201).json(await this.categoriesService.create(req.body as CreateCategoryBody));
  };

  update = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params as IdParam;
    res.json(await this.categoriesService.update(id, req.body as UpdateCategoryBody));
  };

  remove = async (req: Request, res: Response): Promise<void> => {
    await this.categoriesService.remove((req.params as IdParam).id);
    res.status(204).end();
  };
}
