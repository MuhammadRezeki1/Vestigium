import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { Redis } from 'ioredis';
import { config } from '@fleetops/config';

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  public client!: Redis;

  onModuleInit() {
    this.client = new Redis(config.REDIS_URL, {
      maxRetriesPerRequest: 3,
      retryStrategy(times) {
        return Math.min(times * 100, 2000);
      },
    });
  }

  onModuleDestroy() {
    this.client?.disconnect();
  }

  async getSession(sessionId: string): Promise<{ userId: string; activeOrganizationId: string } | null> {
    const raw = await this.client.get(`session:${sessionId}`);
    if (!raw) return null;
    return JSON.parse(raw);
  }

  async setSession(
    sessionId: string,
    data: { userId: string; activeOrganizationId: string },
    ttlSeconds = 86400 * 7 // 7 days
  ): Promise<void> {
    await this.client.set(`session:${sessionId}`, JSON.stringify(data), 'EX', ttlSeconds);
  }

  async deleteSession(sessionId: string): Promise<void> {
    await this.client.del(`session:${sessionId}`);
  }

  /**
   * Fixed-window rate limiter berbasis Redis. Aman untuk multi-instance API.
   * Mengembalikan sisa kuota dan waktu tunggu (detik) saat limit terlampaui.
   */
  async consumeRateLimit(
    key: string,
    limit: number,
    windowSeconds: number
  ): Promise<{ allowed: boolean; remaining: number; retryAfterSeconds: number }> {
    const redisKey = `ratelimit:${key}`;
    const results = await this.client
      .multi()
      .incr(redisKey)
      .ttl(redisKey)
      .exec();

    const count = Number(results?.[0]?.[1] ?? 0);
    let ttl = Number(results?.[1]?.[1] ?? -1);

    if (count === 1 || ttl < 0) {
      await this.client.expire(redisKey, windowSeconds);
      ttl = windowSeconds;
    }

    return {
      allowed: count <= limit,
      remaining: Math.max(0, limit - count),
      retryAfterSeconds: ttl > 0 ? ttl : windowSeconds,
    };
  }
}

