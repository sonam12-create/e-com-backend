import type { Request, Response } from 'express';
import type { IdParam } from '../../shared/schemas.js';
import type { ProductsService } from './products.service.js';
import type { CreateProductBody, ListProductsQuery, UpdateProductBody } from './products.schema.js';

export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  list = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.productsService.list(req.query as unknown as ListProductsQuery));
  };

  get = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.productsService.get(req.user, (req.params as IdParam).id));
  };

  create = async (req: Request, res: Response): Promise<void> => {
    const body = req.body as CreateProductBody;
    res.status(201).json(await this.productsService.create(req.user!, body));
  };

  update = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params as IdParam;
    res.json(await this.productsService.update(req.user!, id, req.body as UpdateProductBody));
  };

  remove = async (req: Request, res: Response): Promise<void> => {
    await this.productsService.remove(req.user!, (req.params as IdParam).id);
    res.status(204).end();
  };
}
