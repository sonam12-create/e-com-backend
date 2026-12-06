import type { HealthRepository } from './health.repository.js';

type Check = 'up' | 'down';

export interface HealthReport {
  /** "degraded" when only Redis is down: the API still works (cache and limits fail open). */
  status: 'ok' | 'degraded' | 'down';
  checks: { database: Check; redis: Check };
  uptime: number;
}

export class HealthService {
  constructor(private readonly healthRepository: HealthRepository) {}

  async check(): Promise<HealthReport> {
    const [dbUp, redisUp] = await Promise.all([
      this.healthRepository.pingDatabase(),
      this.healthRepository.pingRedis(),
    ]);
    return {
      status: !dbUp ? 'down' : redisUp ? 'ok' : 'degraded',
      checks: { database: dbUp ? 'up' : 'down', redis: redisUp ? 'up' : 'down' },
      uptime: Math.round(process.uptime()),
    };
  }
}
