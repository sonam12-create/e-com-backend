import type { Request, Response } from 'express';
import type { IdParam } from '../../shared/schemas.js';
import type { AddressesService } from './addresses.service.js';
import type { CreateAddressBody, UpdateAddressBody } from './addresses.schema.js';

export class AddressesController {
  constructor(private readonly addressesService: AddressesService) {}

  list = async (req: Request, res: Response): Promise<void> => {
    res.json({ data: await this.addressesService.list(req.user!.id) });
  };

  create = async (req: Request, res: Response): Promise<void> => {
    const body = req.body as CreateAddressBody;
    res.status(201).json(await this.addressesService.create(req.user!.id, body));
  };

  update = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params as IdParam;
    const body = req.body as UpdateAddressBody;
    res.json(await this.addressesService.update(req.user!.id, id, body));
  };

  setDefault = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params as IdParam;
    res.json(await this.addressesService.setDefault(req.user!.id, id));
  };

  remove = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params as IdParam;
    await this.addressesService.remove(req.user!.id, id);
    res.status(204).end();
  };
}
