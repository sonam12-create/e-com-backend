import type { Request, Response } from 'express';
import { AppError } from '../../shared/app-error.js';
import type { IdParam } from '../../shared/schemas.js';
import type { OrdersService } from './orders.service.js';
import {
  IDEMPOTENCY_HEADER,
  idempotencyKey,
  type CreateOrderBody,
  type ListOrdersQuery,
  type UpdateOrderStatusBody,
} from './orders.schema.js';

export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  checkout = async (req: Request, res: Response): Promise<void> => {
    const body = req.body as CreateOrderBody;
    const { order, replayed } = await this.ordersService.checkout(
      req.user!,
      body,
      this.parseIdempotencyKey(req),
    );
    if (replayed) res.set('Idempotent-Replayed', 'true');
    res.status(201).json(order);
  };

  list = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.ordersService.list(req.user!, req.query as unknown as ListOrdersQuery));
  };

  listSelling = async (req: Request, res: Response): Promise<void> => {
    res.json(
      await this.ordersService.listSelling(req.user!, req.query as unknown as ListOrdersQuery),
    );
  };

  get = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.ordersService.get(req.user!, (req.params as IdParam).id));
  };

  updateStatus = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params as IdParam;
    const body = req.body as UpdateOrderStatusBody;
    res.json(await this.ordersService.updateStatus(req.user!, id, body));
  };

  private parseIdempotencyKey(req: Request): string | undefined {
    const raw = req.get(IDEMPOTENCY_HEADER);
    if (raw === undefined) return undefined;
    const parsed = idempotencyKey.safeParse(raw);
    if (!parsed.success) {
      throw AppError.badRequest('Invalid Idempotency-Key header', [
        { path: 'headers.idempotency-key', message: parsed.error.issues[0]!.message },
      ]);
    }
    return parsed.data;
  }

  cancel = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.ordersService.cancel(req.user!, (req.params as IdParam).id));
  };
}
