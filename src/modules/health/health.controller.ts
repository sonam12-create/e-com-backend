import type { Request, Response } from 'express';
import type { HealthService } from './health.service.js';

export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  check = async (_req: Request, res: Response): Promise<void> => {
    const report = await this.healthService.check();
    res.status(report.status === 'down' ? 503 : 200).json(report);
  };
}
