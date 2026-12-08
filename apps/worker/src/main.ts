import { SchedulerService } from './scheduler/scheduler.service.js';
import { Queue, Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { config } from '@fleetops/config';
import { pool } from '@fleetops/db';

async function bootstrap() {
  console.log('[FleetOps Worker] Initializing worker service...');
  const producerRedis = new Redis(config.REDIS_URL, {
    maxRetriesPerRequest: 3,
    retryStrategy: (times) => Math.min(times * 200, 2000),
  });
  const workerRedis = new Redis(config.REDIS_URL, {
    maxRetriesPerRequest: null,
    retryStrategy: (times) => Math.min(times * 500, 20000),
  });
  const queueName = 'report-generation';
  const prefix = 'fleetops:queue';
  const queue = new Queue<{ runId: string }>(queueName, {
    connection: producerRedis,
    prefix,
  });
  const scheduler = new SchedulerService(queue);
  const worker = new Worker<{ runId: string }>(
    queueName,
    async (job) => scheduler.processRun(job.data.runId),
    { connection: workerRedis, prefix, concurrency: 1 }
  );
  worker.on('failed', (job, error) => {
    console.error(`[FleetOps Worker] Job ${job?.id || 'unknown'} failed:`, error);
    if (job && job.attemptsMade >= (job.opts.attempts || 1)) {
      scheduler.markFailed(job.data.runId).catch(console.error);
    }
  });
  worker.on('stalled', (jobId) => console.error(`[FleetOps Worker] Job ${jobId} stalled`));
  worker.on('error', (error) => console.error('[FleetOps Worker] Queue error:', error));

  scheduler.start(60000); // DB is the source of truth; each tick re-enqueues orphaned runs.

  let stopping = false;
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    await scheduler.stop();
    await worker.close();
    await queue.close();
    await Promise.all([producerRedis.quit(), workerRedis.quit()]);
    await pool.end();
  };
  process.once('SIGTERM', () => shutdown().catch(console.error));
  process.once('SIGINT', () => shutdown().catch(console.error));
}

bootstrap().catch((err) => {
  console.error('[FleetOps Worker] Fatal error:', err);
  process.exit(1);
});

