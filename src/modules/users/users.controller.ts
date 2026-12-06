import type { Request, Response } from 'express';
import type { IdParam } from '../../shared/schemas.js';
import type { UsersService } from './users.service.js';
import type {
  ListUsersQuery,
  SetRolesBody,
  SetStatusBody,
  UpdateUserBody,
} from './users.schema.js';

export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  list = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.usersService.list(req.query as unknown as ListUsersQuery));
  };

  get = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params as IdParam;
    res.json(await this.usersService.get(req.user!, id));
  };

  update = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params as IdParam;
    res.json(await this.usersService.update(req.user!, id, req.body as UpdateUserBody));
  };

  setRoles = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params as IdParam;
    res.json(await this.usersService.setRoles(req.user!, id, req.body as SetRolesBody));
  };

  setStatus = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params as IdParam;
    res.json(await this.usersService.setStatus(req.user!, id, req.body as SetStatusBody));
  };
}
