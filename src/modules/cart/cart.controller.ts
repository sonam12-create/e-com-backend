import type { Request, Response } from 'express';
import type { IdParam } from '../../shared/schemas.js';
import type { CartService } from './cart.service.js';
import type { AddCartItemBody, UpdateCartItemBody } from './cart.schema.js';

export class CartController {
  constructor(private readonly cartService: CartService) {}

  get = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.cartService.get(req.user!.id));
  };

  addItem = async (req: Request, res: Response): Promise<void> => {
    res.status(201).json(await this.cartService.addItem(req.user!.id, req.body as AddCartItemBody));
  };

  updateItem = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params as IdParam;
    const body = req.body as UpdateCartItemBody;
    res.json(await this.cartService.updateItem(req.user!.id, id, body));
  };

  removeItem = async (req: Request, res: Response): Promise<void> => {
    await this.cartService.removeItem(req.user!.id, (req.params as IdParam).id);
    res.status(204).end();
  };

  clear = async (req: Request, res: Response): Promise<void> => {
    await this.cartService.clear(req.user!.id);
    res.status(204).end();
  };
}
