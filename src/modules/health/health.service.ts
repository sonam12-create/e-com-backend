import type { HealthRepository } from './health.repository.js';

export interface HealthReport {
  status: 'ok' | 'degraded';
  checks: { database: 'up' | 'down' };
  uptime: number;
}

export class HealthService {
  constructor(private readonly healthRepository: HealthRepository) {}

  async check(): Promise<HealthReport> {
    const dbUp = await this.healthRepository.pingDatabase();
    return {
      status: dbUp ? 'ok' : 'degraded',
      checks: { database: dbUp ? 'up' : 'down' },
      uptime: Math.round(process.uptime()),
    };
  }
}
