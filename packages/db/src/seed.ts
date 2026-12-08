import argon2 from 'argon2';
import { config } from '@fleetops/config';
import { fileURLToPath } from 'url';
import { pool, withTransaction } from './index.js';
import {
  VehicleStatus,
  JobStatus,
  StopType,
  StopStatus,
  DispatchAssignmentStatus,
  TripEndReason,
  IncidentType,
  IncidentSeverity,
  IncidentStatus,
  ReportRunStatus,
  ReportDeliveryStatus,
} from '@fleetops/contracts';

export async function seedDemoData() {
  console.log('--- Starting Demo Seed ---');

  if (config.APP_ENV === 'production') {
    throw new Error('Demo seed is forbidden in production');
  }
  const defaultPassword = process.env.DEMO_SEED_PASSWORD || '';
  if (defaultPassword.length < 12) {
    throw new Error('DEMO_SEED_PASSWORD must be at least 12 characters');
  }
  const passwordHash = await argon2.hash(defaultPassword, {
    type: argon2.argon2id,
  });

  await withTransaction(async (client) => {
    // 1. Roles query
    const roleRows = (await client.query('SELECT id, code FROM roles')).rows;
    const roleMap: Record<string, string> = {};
    for (const r of roleRows) {
      roleMap[r.code] = r.id;
    }

    // 2. Organizations (reuse by name agar seed berulang tidak menggandakan tenant)
    const ensureOrganization = async (name: string, timezone: string): Promise<string> => {
      const existing = await client.query(
        'SELECT id FROM organizations WHERE name = $1 ORDER BY created_at ASC LIMIT 1',
        [name]
      );
      if (existing.rowCount && existing.rowCount > 0) {
        return existing.rows[0].id;
      }
      const inserted = await client.query(
        `INSERT INTO organizations (name, timezone) VALUES ($1, $2) RETURNING id`,
        [name, timezone]
      );
      return inserted.rows[0].id;
    };

    // Org A: Nusantara Demo (Asia/Jakarta)
    const orgAId = await ensureOrganization('Nusantara Demo', 'Asia/Jakarta');

    // Org B: Tenant Isolasi (Asia/Makassar)
    const orgBId = await ensureOrganization('Tenant Isolasi', 'Asia/Makassar');

    // 3. Users
    const usersData = [
      { name: 'Budi Santoso (Admin)', email: 'admin@nusantara.demo', phone: '+628111111111', role: 'admin', org: orgAId },
      { name: 'Siti Rahma (Operator)', email: 'operator@nusantara.demo', phone: '+628111111112', role: 'operator', org: orgAId },
      { name: 'Driver Utama (Driver)', email: 'driver@nusantara.demo', phone: '+6281234567899', role: 'driver', org: orgAId },
      { name: 'Agus Driver (Driver 1)', email: 'driver1@nusantara.demo', phone: '+6281234567890', role: 'driver', org: orgAId },
      { name: 'Doni Supir (Driver 2)', email: 'driver2@nusantara.demo', phone: '+6281234567891', role: 'driver', org: orgAId },
      { name: 'Maya Manajer (Viewer)', email: 'viewer@nusantara.demo', phone: '+6281234567892', role: 'viewer', org: orgAId },
      { name: 'Andi Makassar (Admin Org B)', email: 'admin@isolasi.demo', phone: '+628199999999', role: 'admin', org: orgBId },
    ];

    const membershipMap: Record<string, string> = {};

    for (const u of usersData) {
      let userRes = (
        await client.query(
          `INSERT INTO users (name, email, phone_e164, password_hash, is_active)
           VALUES ($1, $2, $3, $4, true)
           ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name, password_hash = EXCLUDED.password_hash, is_active = true
           RETURNING id`,
          [u.name, u.email, u.phone, passwordHash]
        )
      ).rows[0];

      const userId = userRes.id;
      const roleId = roleMap[u.role];

      let memRes = (
        await client.query(
          `INSERT INTO memberships (organization_id, user_id, role_id, status)
           VALUES ($1, $2, $3, 'active')
           ON CONFLICT (organization_id, user_id) DO UPDATE SET role_id = EXCLUDED.role_id
           RETURNING id`,
          [u.org, userId, roleId]
        )
      ).rows[0];

      membershipMap[u.email] = memRes.id;
    }

    // Also give Budi Santoso a viewer membership in Org B for testing switch org
    const budiUserId = (await client.query("SELECT id FROM users WHERE email = 'admin@nusantara.demo'")).rows[0].id;
    await client.query(
      `INSERT INTO memberships (organization_id, user_id, role_id, status)
       VALUES ($1, $2, $3, 'active')
       ON CONFLICT (organization_id, user_id) DO NOTHING`,
      [orgBId, budiUserId, roleMap['viewer']]
    );

    // 4. Vehicles
    const vehiclesData = [
      { code: 'VAN-01', plate: 'B 1234 NUA', status: VehicleStatus.IN_SERVICE, org: orgAId },
      { code: 'VAN-02', plate: 'B 1235 NUA', status: VehicleStatus.AVAILABLE, org: orgAId },
      { code: 'BIKE-01', plate: 'B 9876 NUA', status: VehicleStatus.AVAILABLE, org: orgAId },
      { code: 'VAN-B1', plate: 'DD 1234 TIB', status: VehicleStatus.AVAILABLE, org: orgBId },
    ];

    const vehicleMap: Record<string, string> = {};
    for (const v of vehiclesData) {
      let vRes = (
        await client.query(
          `INSERT INTO vehicles (organization_id, code, plate_number, status)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (organization_id, code) DO UPDATE SET status = EXCLUDED.status
           RETURNING id`,
          [v.org, v.code, v.plate, v.status]
        )
      ).rows[0];
      vehicleMap[v.code] = vRes.id;
    }

    // 5. Customers
    const customersData = [
      { name: 'PT Sumber Berkah', contact: 'Ibu Linda', phone: '+6281300000001', org: orgAId, address: 'Gudang Klien DEMO Cikarang', lat: -6.3155, lng: 107.1472 },
      { name: 'Toko Maju Jaya', contact: 'Pak Hendra', phone: '+6281300000002', org: orgAId, address: 'Toko DEMO Jakarta Pusat', lat: -6.18, lng: 106.85 },
      { name: 'CV Makassar Logistik', contact: 'Pak Daeng', phone: '+6281300000003', org: orgBId, address: 'Gudang DEMO Makassar', lat: -5.1477, lng: 119.4327 },
    ];

    const customerMap: Record<string, string> = {};
    for (const c of customersData) {
      const existing = await client.query(
        `SELECT id FROM customers
         WHERE organization_id = $1 AND name = $2
         ORDER BY created_at ASC LIMIT 1`,
        [c.org, c.name]
      );

      if (existing.rowCount && existing.rowCount > 0) {
        customerMap[c.name] = existing.rows[0].id;
        await client.query(
          `UPDATE customers SET address = $1,
             location = ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography,
             updated_at = now()
           WHERE id = $4 AND organization_id = $5 AND location IS NULL`,
          [c.address, c.lng, c.lat, existing.rows[0].id, c.org]
        );
        continue;
      }

      const cRes = (
        await client.query(
          `INSERT INTO customers (organization_id, name, contact_name, contact_phone, address, location)
           VALUES ($1, $2, $3, $4, $5, ST_SetSRID(ST_MakePoint($6, $7), 4326)::geography)
           RETURNING id`,
          [c.org, c.name, c.contact, c.phone, c.address, c.lng, c.lat]
        )
      ).rows[0];
      customerMap[c.name] = cRes.id;
    }

    // 6. Jobs, Stops, Assignments, Trips, and GPS
    const operatorMemberId = membershipMap['operator@nusantara.demo'];
    const driver1MemberId = membershipMap['driver1@nusantara.demo'];
    const driver2MemberId = membershipMap['driver2@nusantara.demo'];

    // Job 1: DEM-2026-001 (Completed job)
    const job1Res = (
      await client.query(
        `INSERT INTO jobs (organization_id, customer_id, reference_no, title, planned_date, status, version, completed_at, created_by_membership_id)
         VALUES ($1, $2, 'DEM-2026-001', 'Pengiriman Paket Logistik', CURRENT_DATE, 'completed', 1, now() - interval '2 hours', $3)
         ON CONFLICT (organization_id, reference_no) DO UPDATE SET status = EXCLUDED.status
         RETURNING id`,
        [orgAId, customerMap['PT Sumber Berkah'], operatorMemberId]
      )
    ).rows[0];

    // Stops for Job 1
    const stop1A = (
      await client.query(
        `INSERT INTO job_stops (organization_id, job_id, sequence_no, stop_type, address_snapshot, location, status, items_description)
         VALUES ($1, $2, 1, 'pickup', 'Gudang Pusat Nusantara, Jakarta', ST_SetSRID(ST_MakePoint(106.8227, -6.1754), 4326)::geography, 'completed', '50 Karton Makanan Kaleng & Minuman')
         ON CONFLICT (job_id, sequence_no) DO UPDATE SET status = EXCLUDED.status, items_description = EXCLUDED.items_description
         RETURNING id`,
        [orgAId, job1Res.id]
      )
    ).rows[0];

    const stop1B = (
      await client.query(
        `INSERT INTO job_stops (organization_id, job_id, sequence_no, stop_type, address_snapshot, location, status, items_description)
         VALUES ($1, $2, 2, 'dropoff', 'Toko Maju Jaya, Jakarta Barat', ST_SetSRID(ST_MakePoint(106.7820, -6.1680), 4326)::geography, 'completed', '50 Karton Makanan Kaleng & Minuman (Dropoff Toko)')
         ON CONFLICT (job_id, sequence_no) DO UPDATE SET status = EXCLUDED.status, items_description = EXCLUDED.items_description
         RETURNING id`,
        [orgAId, job1Res.id]
      )
    ).rows[0];

    // Stop events for Job 1
    await client.query(
      `INSERT INTO stop_events (organization_id, stop_id, actor_membership_id, event_type, occurred_at, note, recipient_name, client_event_id)
       VALUES ($1, $2, $3, 'completed', now() - interval '3 hours', 'Barang diambil tepat waktu', 'Staff Gudang', gen_random_uuid())
       ON CONFLICT DO NOTHING`,
      [orgAId, stop1A.id, driver1MemberId]
    );

    const stop1BEvent = (
      await client.query(
        `INSERT INTO stop_events (organization_id, stop_id, actor_membership_id, event_type, occurred_at, note, recipient_name, client_event_id)
         VALUES ($1, $2, $3, 'completed', now() - interval '2 hours', 'Diterima dalam kondisi baik', 'Pak Hendra', gen_random_uuid())
         ON CONFLICT DO NOTHING
         RETURNING id`,
        [orgAId, stop1B.id, driver1MemberId]
      )
    ).rows[0];

    if (stop1BEvent) {
      await client.query(
        `INSERT INTO proof_files (organization_id, stop_event_id, storage_key, mime_type, size_bytes, checksum_sha256)
         VALUES ($1, $2, 'proofs/demo_proof_001.jpg', 'image/jpeg', 245000, 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
         ON CONFLICT DO NOTHING`,
        [orgAId, stop1BEvent.id]
      );
    }

    const ensureAssignment = async (
      jobId: string,
      driverMembershipId: string,
      vehicleId: string,
      status: string,
      assignedAtSql: string,
      closedAtSql: string | null
    ): Promise<string> => {
      const existing = await client.query(
        `SELECT id FROM dispatch_assignments
         WHERE organization_id = $1 AND job_id = $2
         ORDER BY assigned_at ASC LIMIT 1`,
        [orgAId, jobId]
      );
      if (existing.rowCount && existing.rowCount > 0) {
        return existing.rows[0].id;
      }

      const inserted = await client.query(
        `INSERT INTO dispatch_assignments (
           organization_id, job_id, driver_membership_id, vehicle_id,
           assigned_by_membership_id, status, assigned_at, closed_at
         ) VALUES (
           $1, $2, $3, $4, $5, $6,
           ${assignedAtSql},
           ${closedAtSql || 'NULL'}
         )
         RETURNING id`,
        [orgAId, jobId, driverMembershipId, vehicleId, operatorMemberId, status]
      );
      return inserted.rows[0].id;
    };

    // Assignment for Job 1
    const assign1Id = await ensureAssignment(
      job1Res.id,
      driver1MemberId,
      vehicleMap['VAN-01'],
      'completed',
      "now() - interval '4 hours'",
      "now() - interval '2 hours'"
    );

    // Trip for Job 1 (ended)
    await client.query(
      `INSERT INTO trips (organization_id, assignment_id, vehicle_id, driver_membership_id, started_at, ended_at, end_reason)
       VALUES ($1, $2, $3, $4, now() - interval '3 hours 30 minutes', now() - interval '2 hours', 'completed')
       ON CONFLICT (assignment_id) DO NOTHING`,
      [orgAId, assign1Id, vehicleMap['VAN-01'], driver1MemberId]
    );

    // Job 2: DEM-2026-002 (In progress, active trip with live GPS)
    const job2Res = (
      await client.query(
        `INSERT INTO jobs (organization_id, customer_id, reference_no, title, planned_date, status, version, created_by_membership_id)
         VALUES ($1, $2, 'DEM-2026-002', 'Distribusi Sembako Jakarta Pusat', CURRENT_DATE, 'in_progress', 1, $3)
         ON CONFLICT (organization_id, reference_no) DO UPDATE SET status = EXCLUDED.status
         RETURNING id`,
        [orgAId, customerMap['Toko Maju Jaya'], operatorMemberId]
      )
    ).rows[0];

    const stop2A = (
      await client.query(
        `INSERT INTO job_stops (organization_id, job_id, sequence_no, stop_type, address_snapshot, location, status, items_description)
         VALUES ($1, $2, 1, 'pickup', 'Depo Pusat Harmoni, Jakarta', ST_SetSRID(ST_MakePoint(106.8200, -6.1650), 4326)::geography, 'completed', '80 Karung Beras & 40 Dus Minyak Goreng')
         ON CONFLICT (job_id, sequence_no) DO UPDATE SET status = EXCLUDED.status, items_description = EXCLUDED.items_description
         RETURNING id`,
        [orgAId, job2Res.id]
      )
    ).rows[0];

    const stop2B = (
      await client.query(
        `INSERT INTO job_stops (organization_id, job_id, sequence_no, stop_type, address_snapshot, location, window_start_at, window_end_at, status, items_description)
         VALUES ($1, $2, 2, 'dropoff', 'Outlet Cikini, Jakarta Pusat', ST_SetSRID(ST_MakePoint(106.8390, -6.1920), 4326)::geography, now() - interval '1 hour', now() + interval '2 hours', 'arrived', '80 Karung Beras & 40 Dus Minyak Goreng (Dropoff Outlet)')
         ON CONFLICT (job_id, sequence_no) DO UPDATE SET status = EXCLUDED.status, items_description = EXCLUDED.items_description
         RETURNING id`,
        [orgAId, job2Res.id]
      )
    ).rows[0];

    // Assignment for Job 2
    const assign2Id = await ensureAssignment(
      job2Res.id,
      driver1MemberId,
      vehicleMap['VAN-01'],
      'in_progress',
      "now() - interval '1 hour'",
      null
    );

    // Trip for Job 2 (Active!)
    const trip2 = (
      await client.query(
        `INSERT INTO trips (organization_id, assignment_id, vehicle_id, driver_membership_id, started_at)
         VALUES ($1, $2, $3, $4, now() - interval '50 minutes')
         ON CONFLICT (assignment_id) DO NOTHING
         RETURNING id`,
        [orgAId, assign2Id, vehicleMap['VAN-01'], driver1MemberId]
      )
    ).rows[0];

    if (trip2) {
      // Ingest live GPS points for Trip 2: from 45 mins ago up to 30 seconds ago (fresh GPS)
      const points = [
        { lat: -6.1650, lng: 106.8200, timeAgo: '45 minutes', speed: 8.5 },
        { lat: -6.1700, lng: 106.8230, timeAgo: '35 minutes', speed: 12.0 },
        { lat: -6.1780, lng: 106.8280, timeAgo: '25 minutes', speed: 10.2 },
        { lat: -6.1850, lng: 106.8330, timeAgo: '15 minutes', speed: 6.8 },
        { lat: -6.1915, lng: 106.8385, timeAgo: '30 seconds', speed: 0.0 }, // Fresh point!
      ];

      for (const p of points) {
        await client.query(
          `INSERT INTO gps_points (organization_id, trip_id, sample_id, position, accuracy_m, captured_at, received_at, speed_mps)
           VALUES ($1, $2, gen_random_uuid(), ST_SetSRID(ST_MakePoint($3, $4), 4326)::geography, 12.5, now() - interval '${p.timeAgo}', now() - interval '${p.timeAgo}', $5)
           ON CONFLICT DO NOTHING`,
          [orgAId, trip2.id, p.lng, p.lat, p.speed]
        );
      }
    }

    // Job 3: DEM-2026-003 (Scheduled job assigned to Driver 2)
    const job3Res = (
      await client.query(
        `INSERT INTO jobs (organization_id, customer_id, reference_no, title, planned_date, status, version, created_by_membership_id)
         VALUES ($1, $2, 'DEM-2026-003', 'Pengiriman Alat Kesehatan', CURRENT_DATE, 'scheduled', 1, $3)
         ON CONFLICT (organization_id, reference_no) DO UPDATE SET status = EXCLUDED.status
         RETURNING id`,
        [orgAId, customerMap['PT Sumber Berkah'], operatorMemberId]
      )
    ).rows[0];

    await client.query(
      `INSERT INTO job_stops (organization_id, job_id, sequence_no, stop_type, address_snapshot, location, status, items_description)
       VALUES 
         ($1, $2, 1, 'pickup', 'Farmasi Salemba, Jakarta Pusat', ST_SetSRID(ST_MakePoint(106.8520, -6.1950), 4326)::geography, 'pending', '30 Dus Alat Suntik Steril & Cairan Infus'),
         ($1, $2, 2, 'dropoff', 'Klinik Matraman, Jakarta Timur', ST_SetSRID(ST_MakePoint(106.8610, -6.2080), 4326)::geography, 'pending', '30 Dus Alat Suntik Steril & Cairan Infus (Dropoff Farmasi)')
       ON CONFLICT (job_id, sequence_no) DO UPDATE SET items_description = EXCLUDED.items_description`,
      [orgAId, job3Res.id]
    );

    await ensureAssignment(
      job3Res.id,
      driver2MemberId,
      vehicleMap['VAN-02'],
      'assigned',
      "now() - interval '30 minutes'",
      null
    );

    // Job 4: DEM-2026-004 (Draft job)
    const job4Res = (
      await client.query(
        `INSERT INTO jobs (organization_id, customer_id, reference_no, title, planned_date, status, version, created_by_membership_id)
         VALUES ($1, $2, 'DEM-2026-004', 'Draft Pengiriman Ekspedisi Besok', CURRENT_DATE + interval '1 day', 'draft', 1, $3)
         ON CONFLICT (organization_id, reference_no) DO UPDATE SET status = EXCLUDED.status
         RETURNING id`,
        [orgAId, customerMap['Toko Maju Jaya'], operatorMemberId]
      )
    ).rows[0];

    await client.query(
      `INSERT INTO job_stops (organization_id, job_id, sequence_no, stop_type, address_snapshot, location, status, items_description)
       VALUES 
         ($1, $2, 1, 'pickup', 'Pelabuhan Tanjung Priok', ST_SetSRID(ST_MakePoint(106.8830, -6.1080), 4326)::geography, 'pending', '150 Sak Semen Portland & Pasir Silika'),
         ($1, $2, 2, 'dropoff', 'Pusat Distribusi Sunter', ST_SetSRID(ST_MakePoint(106.8720, -6.1420), 4326)::geography, 'pending', '150 Sak Semen Portland & Pasir Silika (Bongkar Gudang)')
       ON CONFLICT (job_id, sequence_no) DO UPDATE SET items_description = EXCLUDED.items_description`,
      [orgAId, job4Res.id]
    );

    // Tenant Isolasi (Org B) Job
    const isolasiAdminMemberId = membershipMap['admin@isolasi.demo'];
    const jobIso = (
      await client.query(
        `INSERT INTO jobs (organization_id, customer_id, reference_no, title, planned_date, status, version, created_by_membership_id)
         VALUES ($1, $2, 'ISO-2026-001', 'Pengiriman Semen Makassar', CURRENT_DATE, 'scheduled', 1, $3)
         ON CONFLICT (organization_id, reference_no) DO UPDATE SET status = EXCLUDED.status
         RETURNING id`,
        [orgBId, customerMap['CV Makassar Logistik'], isolasiAdminMemberId]
      )
    ).rows[0];

    await client.query(
      `INSERT INTO job_stops (organization_id, job_id, sequence_no, stop_type, address_snapshot, location, status)
       VALUES 
         ($1, $2, 1, 'pickup', 'Pelabuhan Soekarno Hatta Makassar', ST_SetSRID(ST_MakePoint(119.4080, -5.1210), 4326)::geography, 'pending'),
         ($1, $2, 2, 'dropoff', 'Gudang Panakkukang Makassar', ST_SetSRID(ST_MakePoint(119.4520, -5.1580), 4326)::geography, 'pending')
       ON CONFLICT (job_id, sequence_no) DO NOTHING`,
      [orgBId, jobIso.id]
    );

    // 7. Incidents
    await client.query(
      `INSERT INTO incidents (organization_id, vehicle_id, type, severity, status, description, reported_by_membership_id)
       SELECT $1, $2, 'vehicle_issue', 'medium', 'open', 'Indikator tekanan ban menyala pada VAN-01', $3
       WHERE NOT EXISTS (
         SELECT 1 FROM incidents
         WHERE organization_id = $1
           AND description = 'Indikator tekanan ban menyala pada VAN-01'
       )`,
      [orgAId, vehicleMap['VAN-01'], driver1MemberId]
    );

    // 8. Report Schedule and Recipients
    const existingSchedule = await client.query(
      `SELECT id FROM report_schedules
       WHERE organization_id = $1 AND name = 'Laporan Harian Pagi'
       ORDER BY created_at ASC LIMIT 1`,
      [orgAId]
    );

    const scheduleId =
      existingSchedule.rowCount && existingSchedule.rowCount > 0
        ? existingSchedule.rows[0].id
        : (
            await client.query(
              `INSERT INTO report_schedules (organization_id, name, local_time, timezone, period_policy, is_active, created_by_membership_id)
               VALUES ($1, 'Laporan Harian Pagi', '09:00', 'Asia/Jakarta', 'previous_calendar_day', true, $2)
               RETURNING id`,
              [orgAId, operatorMemberId]
            )
          ).rows[0].id;

    // Weekdays 1-5 (Mon-Fri)
    for (let day = 1; day <= 5; day++) {
      await client.query(
        `INSERT INTO report_schedule_days (schedule_id, iso_weekday)
         VALUES ($1, $2)
         ON CONFLICT DO NOTHING`,
        [scheduleId, day]
      );
    }

    // Recipients: Siti (Operator) and Maya (Viewer)
    const viewerMemberId = membershipMap['viewer@nusantara.demo'];
    await client.query(
      `INSERT INTO report_recipients (organization_id, schedule_id, recipient_membership_id, opted_in_at, phone_e164_consented, consent_source)
       VALUES 
         ($1, $2, $3, now(), '+628111111112', 'admin_recorded'),
         ($1, $2, $4, now(), '+6281234567892', 'admin_recorded')
       ON CONFLICT DO NOTHING`,
      [orgAId, scheduleId, operatorMemberId, viewerMemberId]
    );

    // Seed one completed historical report run for yesterday (idempotent)
    const existingRun = await client.query(
      `SELECT id FROM report_runs
       WHERE organization_id = $1 AND schedule_id = $2
       ORDER BY created_at ASC LIMIT 1`,
      [orgAId, scheduleId]
    );

    const historicalRunId =
      existingRun.rowCount && existingRun.rowCount > 0
        ? existingRun.rows[0].id
        : (
            await client.query(
              `INSERT INTO report_runs (organization_id, schedule_id, scheduled_for, period_start_at, period_end_at, status, pdf_storage_key, summary_snapshot, generated_at)
               VALUES (
                 $1, $2, now() - interval '1 day',
                 (now() - interval '2 days')::date::timestamptz,
                 (now() - interval '1 day')::date::timestamptz,
                 'completed',
                 'reports/Report_2026_11_15.pdf',
                 $3::jsonb,
                 now() - interval '23 hours'
               )
               RETURNING id`,
              [
                orgAId,
                scheduleId,
                JSON.stringify({
            schemaVersion: 1,
            organizationId: orgAId,
            organizationName: 'Nusantara Demo',
            timezone: 'Asia/Jakarta',
            periodStartAt: new Date(Date.now() - 2 * 86400000).toISOString(),
            periodEndAt: new Date(Date.now() - 86400000).toISOString(),
            generatedAt: new Date().toISOString(),
            metrics: {
              registeredVehicles: 3,
              activeVehicles: 1,
              jobsCreated: 2,
              jobsCompleted: 1,
              jobsOverdue: 0,
              recordedDistanceKm: 18.5,
              openIncidents: 1,
              staleVehicles: 0,
            },
            dataQuality: {
              gpsFreshnessRatio: 1.0,
              coverageNotes: 'Data berasal dari PWA foreground aktif selama trip',
            },
          }),
              ]
            )
          ).rows[0].id;

    // Seed mock deliveries for the report run
    await client.query(
      `INSERT INTO report_deliveries (organization_id, run_id, recipient_membership_id, phone_e164_snapshot, status, attempt_count, wa_message_id, sent_at, delivered_at)
       VALUES 
         ($1, $2, $3, '+628111111112', 'delivered', 1, 'wamid.HBgLMjYwMDIxNDU1...', now() - interval '23 hours', now() - interval '22 hours 59 minutes'),
         ($1, $2, $4, '+6281234567892', 'delivered', 1, 'wamid.HBgLMjYwMDIxNDU2...', now() - interval '23 hours', now() - interval '22 hours 58 minutes')
       ON CONFLICT DO NOTHING`,
      [orgAId, historicalRunId, operatorMemberId, viewerMemberId]
    );

    console.log('--- Demo Seed Finished Successfully! ---');
  });
}

// Auto-run if executed directly
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  seedDemoData()
    .then(() => pool.end())
    .catch((err) => {
      console.error('Demo seed failed:', err);
      process.exit(1);
    });
}

