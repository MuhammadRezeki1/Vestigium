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
    // Increment and expiry must be atomic: a crash between INCR and EXPIRE
    // must not leave a permanent rate-limit key behind.
    const [rawCount, rawTtl] = (await this.client.eval(
      `local count = redis.call('INCR', KEYS[1])
       local ttl = redis.call('TTL', KEYS[1])
       if ttl < 0 then
         redis.call('EXPIRE', KEYS[1], ARGV[1])
         ttl = tonumber(ARGV[1])
       end
       return {count, ttl}`,
      1,
      redisKey,
      windowSeconds
    )) as [number, number];
    const count = Number(rawCount);
    const ttl = Number(rawTtl);

    return {
      allowed: count <= limit,
      remaining: Math.max(0, limit - count),
      retryAfterSeconds: ttl > 0 ? ttl : windowSeconds,
    };
  }
}

