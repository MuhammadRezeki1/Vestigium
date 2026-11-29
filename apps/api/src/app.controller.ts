import { Controller, Get } from '@nestjs/common';
import { DatabaseService } from './common/database.service.js';
import { RedisService } from './common/redis.service.js';

@Controller()
export class AppController {
  constructor(
    private readonly db: DatabaseService,
    private readonly redis: RedisService
  ) {}

  @Get()
  getRoot() {
    return {
      status: 'ok',
      service: 'FleetOps API v1.0',
      timestamp: new Date().toISOString(),
      endpoints: {
        auth: '/api/v1/auth/login',
        jobs: '/api/v1/jobs',
        vehicles: '/api/v1/vehicles',
        map: '/api/v1/map/live',
        health: '/api/v1/health',
      },
    };
  }

  @Get('health')
  async getHealth() {
    let dbStatus = 'healthy';
    let redisStatus = 'healthy';

    try {
      await this.db.query('SELECT 1');
    } catch {
      dbStatus = 'unhealthy';
    }

    try {
      await this.redis.client.ping();
    } catch {
      redisStatus = 'unhealthy';
    }

    return {
      status: dbStatus === 'healthy' && redisStatus === 'healthy' ? 'healthy' : 'degraded',
      database: dbStatus,
      redis: redisStatus,
      timestamp: new Date().toISOString(),
    };
  }
}
