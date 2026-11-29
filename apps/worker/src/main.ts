import { SchedulerService } from './scheduler/scheduler.service.js';

async function bootstrap() {
  console.log('[FleetOps Worker] Initializing worker service...');
  const scheduler = new SchedulerService();
  scheduler.start(60000); // Check every minute
}

bootstrap().catch((err) => {
  console.error('[FleetOps Worker] Fatal error:', err);
  process.exit(1);
});

