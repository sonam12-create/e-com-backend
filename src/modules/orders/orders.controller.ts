import type { Request, Response } from 'express';
import type { IdParam } from '../../shared/schemas.js';
import type { OrdersService } from './orders.service.js';
import type { CreateOrderBody, ListOrdersQuery, UpdateOrderStatusBody } from './orders.schema.js';

export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  checkout = async (req: Request, res: Response): Promise<void> => {
    const body = req.body as CreateOrderBody;
    res.status(201).json(await this.ordersService.checkout(req.user!, body));
  };

  list = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.ordersService.list(req.user!, req.query as unknown as ListOrdersQuery));
  };

  get = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.ordersService.get(req.user!, (req.params as IdParam).id));
  };

  updateStatus = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params as IdParam;
    const body = req.body as UpdateOrderStatusBody;
    res.json(await this.ordersService.updateStatus(req.user!, id, body));
  };

  cancel = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.ordersService.cancel(req.user!, (req.params as IdParam).id));
  };
}
