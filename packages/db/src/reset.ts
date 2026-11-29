import { pool } from './index.js';
import { seedDemoData } from './seed.js';
import { config } from '@fleetops/config';
import { fileURLToPath } from 'url';

export async function resetDemoDatabase() {
  if (config.APP_ENV !== 'demo' && config.APP_ENV !== 'local') {
    throw new Error('Database reset is only permitted in "demo" or "local" environment!');
  }

  console.log('--- Resetting Demo Database ---');
  
  await pool.query(`
    TRUNCATE TABLE 
      report_delivery_attempts,
      report_deliveries,
      report_runs,
      report_recipients,
      report_schedule_days,
      report_schedules,
      maintenance_work_orders,
      maintenance_plans,
      inspection_items,
      inspections,
      incident_events,
      incidents,
      geofence_events,
      geofences,
      proof_files,
      proof_uploads,
      stop_events,
      gps_points,
      trips,
      assignment_events,
      dispatch_assignments,
      job_stops,
      jobs,
      customers,
      vehicles,
      idempotency_records,
      memberships,
      users,
      organizations
    CASCADE;
  `);

  console.log('Tables truncated. Re-seeding demo data...');
  await seedDemoData();
  console.log('--- Demo Reset & Seed Complete! ---');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  resetDemoDatabase()
    .then(() => pool.end())
    .catch((err) => {
      console.error('Reset failed:', err);
      process.exit(1);
    });
}

