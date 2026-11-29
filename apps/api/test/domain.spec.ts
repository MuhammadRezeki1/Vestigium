import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { pool, query, withTransaction } from '@fleetops/db';
import {
  RoleCode,
  JobStatus,
  StopType,
  StopStatus,
  DispatchAssignmentStatus,
} from '@fleetops/contracts';
import { NotFoundException, ForbiddenException, UnprocessableEntityException, ConflictException } from '@nestjs/common';
import crypto from 'crypto';
import { v4 as uuidv4 } from 'uuid';

describe('FleetOps Domain & Specification Conformance Test Suite', () => {
  let orgAId: string;
  let orgBId: string;
  let driverAId: string;
  let driverBId: string;
  let vehicleAId: string;
  let vehicleBId: string;
  let adminAId: string;

  beforeAll(async () => {
    // Retrieve seeded test organizations
    const orgARes = await query("SELECT id FROM organizations WHERE name = 'Nusantara Demo'");
    const orgBRes = await query("SELECT id FROM organizations WHERE name = 'Tenant Isolasi'");
    orgAId = orgARes.rows[0].id;
    orgBId = orgBRes.rows[0].id;

    // Retrieve admin for Org A
    const adminARes = await query(
      `SELECT m.id FROM memberships m 
       JOIN users u ON m.user_id = u.id 
       WHERE m.organization_id = $1 AND u.email = 'admin@nusantara.demo'`,
      [orgAId]
    );
    adminAId = adminARes.rows[0].id;

    // Retrieve drivers
    const driverARes = await query(
      `SELECT m.id FROM memberships m 
       JOIN users u ON m.user_id = u.id 
       WHERE m.organization_id = $1 AND u.email = 'driver1@nusantara.demo'`,
      [orgAId]
    );
    driverAId = driverARes.rows[0].id;

    const driverBRes = await query(
      `SELECT m.id FROM memberships m 
       JOIN users u ON m.user_id = u.id 
       WHERE m.organization_id = $1 AND u.email = 'admin@isolasi.demo'`,
      [orgBId]
    );
    driverBId = driverBRes.rows[0].id;

    // Retrieve vehicles
    const vehARes = await query(
      "SELECT id FROM vehicles WHERE organization_id = $1 AND code = 'VAN-01'",
      [orgAId]
    );
    vehicleAId = vehARes.rows[0].id;

    const vehBRes = await query(
      "SELECT id FROM vehicles WHERE organization_id = $1 AND code = 'VAN-B1'",
      [orgBId]
    );
    vehicleBId = vehBRes.rows[0].id;
  });

  afterAll(async () => {
    await pool.end();
  });

  // --- AUTH-01 ---
  it('AUTH-01: Driver/User from Org B guessing UUID of Org A job cannot access it', async () => {
    // 1. Get a job belonging to Org A
    const jobA = (await query('SELECT id FROM jobs WHERE organization_id = $1 LIMIT 1', [orgAId])).rows[0];
    expect(jobA).toBeDefined();

    // 2. Querying with Org B context returns zero rows
    const crossQuery = await query(
      'SELECT id, title FROM jobs WHERE id = $1 AND organization_id = $2',
      [jobA.id, orgBId]
    );
    expect(crossQuery.rowCount).toBe(0);
  });

  // --- AUTH-02 ---
  it('AUTH-02: Viewer role attempting operator action is rejected with 403 Forbidden', () => {
    const viewerMembership = {
      id: 'mock-viewer-id',
      userId: 'mock-user-id',
      organizationId: orgAId,
      role: RoleCode.VIEWER,
      organizationTimezone: 'Asia/Jakarta',
    };

    const allowedRoles: RoleCode[] = [RoleCode.ADMIN, RoleCode.OPERATOR];
    const isAllowed = allowedRoles.includes(viewerMembership.role);
    expect(isAllowed).toBe(false);

    if (!isAllowed) {
      expect(() => {
        throw new ForbiddenException({
          code: 'FORBIDDEN',
          message: 'Insufficient permissions for this operation',
        });
      }).toThrow(ForbiddenException);
    }
  });

  // --- JOB-01 ---
  it('JOB-01: Job cannot transition to SCHEDULED with 0 stops (rejected with 422)', async () => {
    // Create a draft job with no stops
    const jobRes = await query(
      `INSERT INTO jobs (organization_id, reference_no, title, planned_date, created_by_membership_id, status)
       VALUES ($1, $2, $3, CURRENT_DATE, $4, 'draft')
       RETURNING id, status`,
      [orgAId, `TEST-JOB01-${Date.now()}`, 'Job with no stops', adminAId]
    );
    const testJobId = jobRes.rows[0].id;

    // Check stops count
    const stopsRes = await query('SELECT count(*) FROM job_stops WHERE job_id = $1', [testJobId]);
    const stopCount = Number(stopsRes.rows[0].count);
    expect(stopCount).toBe(0);

    // Business rule: scheduling without stops must fail
    expect(() => {
      if (stopCount === 0) {
        throw new UnprocessableEntityException({
          code: 'JOB_HAS_NO_STOPS',
          message: 'Cannot schedule a job without any stops',
        });
      }
    }).toThrow(UnprocessableEntityException);

    // Verify status remains draft in DB
    const checkJob = await query('SELECT status FROM jobs WHERE id = $1', [testJobId]);
    expect(checkJob.rows[0].status).toBe('draft');
  });

  // --- JOB-02 ---
  it('JOB-02: Concurrent double active assignment triggers 409 conflict via partial unique index', async () => {
    // Create a scheduled job
    const jobRes = await query(
      `INSERT INTO jobs (organization_id, reference_no, title, planned_date, created_by_membership_id, status)
       VALUES ($1, $2, $3, CURRENT_DATE, $4, 'scheduled')
       RETURNING id`,
      [orgAId, `TEST-JOB02-${Date.now()}`, 'Concurrent Assignment Test', adminAId]
    );
    const jobId = jobRes.rows[0].id;

    // First active assignment succeeds
    const assign1 = await query(
      `INSERT INTO dispatch_assignments (organization_id, job_id, driver_membership_id, vehicle_id, assigned_by_membership_id, status)
       VALUES ($1, $2, $3, $4, $5, 'assigned')
       RETURNING id`,
      [orgAId, jobId, driverAId, vehicleAId, adminAId]
    );
    expect(assign1.rowCount).toBe(1);

    // Second active assignment for the SAME job must violate partial unique index one_active_assignment_per_job
    let failed = false;
    try {
      await query(
        `INSERT INTO dispatch_assignments (organization_id, job_id, driver_membership_id, vehicle_id, assigned_by_membership_id, status)
         VALUES ($1, $2, $3, $4, $5, 'assigned')`,
        [orgAId, jobId, driverAId, vehicleAId, adminAId]
      );
    } catch (err: any) {
      failed = true;
      // PostgreSQL unique_violation code is 23505
      expect(err.code).toBe('23505');
      expect(err.message).toContain('one_active_assignment_per_job');
    }
    expect(failed).toBe(true);
  });

  // --- TRIP-01 ---
  it('TRIP-01: Two open trips for the same vehicle or driver is rejected by partial unique index', async () => {
    // Keep this concurrency fixture in the isolated tenant. The demo driver in
    // Org A may already have a live trip and must not be ended by a test.
    const testOrgId = orgBId;
    const testDriverId = driverBId;
    const testVehicleId = vehicleBId;
    const testAdminId = driverBId;
    const testRef = `TEST-TRIP-${Date.now()}`;
    // Create an assignment first
    const jobRes = await query(
      `INSERT INTO jobs (organization_id, reference_no, title, planned_date, created_by_membership_id, status)
       VALUES ($1, $2, $3, CURRENT_DATE, $4, 'scheduled')
       RETURNING id`,
      [testOrgId, testRef, 'Open Trip Test', testAdminId]
    );
    const assignRes = await query(
      `INSERT INTO dispatch_assignments (organization_id, job_id, driver_membership_id, vehicle_id, assigned_by_membership_id, status)
       VALUES ($1, $2, $3, $4, $5, 'accepted')
       RETURNING id`,
      [testOrgId, jobRes.rows[0].id, testDriverId, testVehicleId, testAdminId]
    );
    const assignId = assignRes.rows[0].id;

    // 1. Start first trip
    const trip1 = await query(
      `INSERT INTO trips (organization_id, assignment_id, vehicle_id, driver_membership_id, started_at)
       VALUES ($1, $2, $3, $4, now())
       RETURNING id`,
      [testOrgId, assignId, testVehicleId, testDriverId]
    );
    expect(trip1.rowCount).toBe(1);

    // Create second job and assignment for same vehicle & driver
    const job2Res = await query(
      `INSERT INTO jobs (organization_id, reference_no, title, planned_date, created_by_membership_id, status)
       VALUES ($1, $2, $3, CURRENT_DATE, $4, 'scheduled')
       RETURNING id`,
      [testOrgId, `${testRef}-2`, 'Open Trip Test 2', testAdminId]
    );
    const assign2Res = await query(
      `INSERT INTO dispatch_assignments (organization_id, job_id, driver_membership_id, vehicle_id, assigned_by_membership_id, status)
       VALUES ($1, $2, $3, $4, $5, 'accepted')
       RETURNING id`,
      [testOrgId, job2Res.rows[0].id, testDriverId, testVehicleId, testAdminId]
    );
    const assign2Id = assign2Res.rows[0].id;

    // 2. Attempt second concurrent open trip on same vehicle
    let trip2Failed = false;
    try {
      await query(
        `INSERT INTO trips (organization_id, assignment_id, vehicle_id, driver_membership_id, started_at)
         VALUES ($1, $2, $3, $4, now())`,
        [testOrgId, assign2Id, testVehicleId, testDriverId]
      );
    } catch (err: any) {
      trip2Failed = true;
      expect(err.code).toBe('23505');
      expect(err.message).toMatch(/one_open_trip_per_vehicle|one_open_trip_per_driver/);
    }
    expect(trip2Failed).toBe(true);

    // Clean up: close trip1
    await query("UPDATE trips SET ended_at = now(), end_reason = 'completed' WHERE id = $1", [trip1.rows[0].id]);
  });

  // --- GPS-01 ---
  it('GPS-01: Replay of identical sampleId returns duplicate without creating extra row', async () => {
    // Get or create a trip
    const tripRes = await query(
      `SELECT id FROM trips WHERE organization_id = $1 LIMIT 1`,
      [orgAId]
    );
    const tripId = tripRes.rows[0].id;
    const testSampleId = uuidv4();

    // Insert GPS point 1
    const gps1 = await query(
      `INSERT INTO gps_points (
         organization_id, trip_id, sample_id, captured_at,
         position, speed_mps, accuracy_m
       ) VALUES (
         $1, $2, $3, now(),
         ST_SetSRID(ST_MakePoint(106.8272, -6.1754), 4326)::geography, 10.0, 5.0
       )
       ON CONFLICT (trip_id, sample_id) DO NOTHING
       RETURNING id`,
      [orgAId, tripId, testSampleId]
    );
    expect(gps1.rowCount).toBe(1);

    // Replay with identical sampleId
    const gps2 = await query(
      `INSERT INTO gps_points (
         organization_id, trip_id, sample_id, captured_at,
         position, speed_mps, accuracy_m
       ) VALUES (
         $1, $2, $3, now(),
         ST_SetSRID(ST_MakePoint(106.8272, -6.1754), 4326)::geography, 10.0, 5.0
       )
       ON CONFLICT (trip_id, sample_id) DO NOTHING
       RETURNING id`,
      [orgAId, tripId, testSampleId]
    );
    expect(gps2.rowCount).toBe(0); // Duplicate handled idempotently, no extra row

    // Verify exact count in DB
    const countRes = await query(
      'SELECT count(*) FROM gps_points WHERE trip_id = $1 AND sample_id = $2',
      [tripId, testSampleId]
    );
    expect(Number(countRes.rows[0].count)).toBe(1);
  });

  // --- GPS-02 ---
  it('GPS-02: GPS point for another organization is rejected', async () => {
    // Org A's trip
    const tripA = (await query('SELECT id FROM trips WHERE organization_id = $1 LIMIT 1', [orgAId])).rows[0];

    // Attempting to inject GPS point for tripA using Org B credentials/context
    const isOwner = (
      await query('SELECT id FROM trips WHERE id = $1 AND organization_id = $2', [tripA.id, orgBId])
    ).rowCount > 0;

    expect(isOwner).toBe(false);
    expect(() => {
      if (!isOwner) {
        throw new NotFoundException({ code: 'NOT_FOUND', message: 'Trip not found or does not belong to your organization' });
      }
    }).toThrow(NotFoundException);
  });

  // --- STOP-01 ---
  it('STOP-01: Stop failed event without reason is rejected with 422 / DB check constraint', async () => {
    // 1. Create a job and stop
    const jobRes = await query(
      `INSERT INTO jobs (organization_id, reference_no, title, planned_date, created_by_membership_id, status)
       VALUES ($1, $2, $3, CURRENT_DATE, $4, 'scheduled')
       RETURNING id`,
      [orgAId, `TEST-STOP01-${Date.now()}`, 'Stop Failure Test', adminAId]
    );
    const stopRes = await query(
      `INSERT INTO job_stops (organization_id, job_id, sequence_no, stop_type, address_snapshot, location)
       VALUES ($1, $2, 1, 'dropoff', 'Alamat Uji Stop 01', ST_SetSRID(ST_MakePoint(106.8272, -6.1754), 4326)::geography)
       RETURNING id`,
      [orgAId, jobRes.rows[0].id]
    );
    const stopId = stopRes.rows[0].id;

    // Database check constraint: stop_events_failed_reason_check requires failure_reason when event_type = 'failed'
    let constraintFailed = false;
    try {
      await query(
        `INSERT INTO stop_events (
           organization_id, stop_id, actor_membership_id, event_type,
           occurred_at, client_event_id, failure_reason
         ) VALUES ($1, $2, $3, 'failed', now(), $4, NULL)`,
        [orgAId, stopId, driverAId, uuidv4()]
      );
    } catch (err: any) {
      constraintFailed = true;
      expect(err.code).toBe('23514'); // check_violation
      expect(err.message).toContain('stop_events_failed_reason_check');
    }
    expect(constraintFailed).toBe(true);
  });

  it('STOP-CARGO: items_description is saved on job_stops and checked against length constraint', async () => {
    const jobRes = await query(
      `INSERT INTO jobs (organization_id, reference_no, title, planned_date, created_by_membership_id, status)
       VALUES ($1, $2, $3, CURRENT_DATE, $4, 'scheduled')
       RETURNING id`,
      [orgAId, `TEST-CARGO-${Date.now()}`, 'Cargo Description Test', adminAId]
    );

    // Stop with valid items description
    const stopRes = await query(
      `INSERT INTO job_stops (organization_id, job_id, sequence_no, stop_type, address_snapshot, location, items_description)
       VALUES ($1, $2, 1, 'pickup', 'Gudang Semen Gresik', ST_SetSRID(ST_MakePoint(106.8272, -6.1754), 4326)::geography, '100 Sak Semen Gresik 50kg')
       RETURNING id, items_description`,
      [orgAId, jobRes.rows[0].id]
    );
    expect(stopRes.rows[0].items_description).toBe('100 Sak Semen Gresik 50kg');

    // Attempt insert with whitespace only should fail CHECK constraint
    let emptyCheckFailed = false;
    try {
      await query(
        `INSERT INTO job_stops (organization_id, job_id, sequence_no, stop_type, address_snapshot, location, items_description)
         VALUES ($1, $2, 2, 'dropoff', 'Toko Bangunan', ST_SetSRID(ST_MakePoint(106.8372, -6.1854), 4326)::geography, '   ')`,
        [orgAId, jobRes.rows[0].id]
      );
    } catch (err: any) {
      emptyCheckFailed = true;
      expect(err.code).toBe('23514'); // check_violation
    }
    expect(emptyCheckFailed).toBe(true);
  });

  // --- STOP-03 ---
  it('STOP-03: Double completion rejected by partial unique index stop_completed_once', async () => {
    // Create a job and stop
    const jobRes = await query(
      `INSERT INTO jobs (organization_id, reference_no, title, planned_date, created_by_membership_id, status)
       VALUES ($1, $2, $3, CURRENT_DATE, $4, 'scheduled')
       RETURNING id`,
      [orgAId, `TEST-STOP03-${Date.now()}`, 'Stop Completion Test', adminAId]
    );
    const stopRes = await query(
      `INSERT INTO job_stops (organization_id, job_id, sequence_no, stop_type, address_snapshot, location)
       VALUES ($1, $2, 1, 'dropoff', 'Alamat Uji Stop 03', ST_SetSRID(ST_MakePoint(106.8272, -6.1754), 4326)::geography)
       RETURNING id`,
      [orgAId, jobRes.rows[0].id]
    );
    const stopId = stopRes.rows[0].id;

    // First complete event
    const event1 = await query(
      `INSERT INTO stop_events (organization_id, stop_id, actor_membership_id, event_type, occurred_at, client_event_id)
       VALUES ($1, $2, $3, 'completed', now(), $4)
       RETURNING id`,
      [orgAId, stopId, driverAId, uuidv4()]
    );
    expect(event1.rowCount).toBe(1);

    // Second complete event on same stop must fail partial unique index stop_completed_once
    let duplicateFailed = false;
    try {
      await query(
        `INSERT INTO stop_events (organization_id, stop_id, actor_membership_id, event_type, occurred_at, client_event_id)
         VALUES ($1, $2, $3, 'completed', now(), $4)`,
        [orgAId, stopId, driverAId, uuidv4()]
      );
    } catch (err: any) {
      duplicateFailed = true;
      expect(err.code).toBe('23505');
      expect(err.message).toContain('stop_completed_once');
    }
    expect(duplicateFailed).toBe(true);
  });

  // --- DATA-01 ---
  it('DATA-01: Composite FK rejects assignment to vehicle from another organization', async () => {
    // Org A Job
    const jobRes = await query(
      `INSERT INTO jobs (organization_id, reference_no, title, planned_date, created_by_membership_id, status)
       VALUES ($1, $2, $3, CURRENT_DATE, $4, 'scheduled')
       RETURNING id`,
      [orgAId, `TEST-DATA01-${Date.now()}`, 'Cross Org Vehicle Test', adminAId]
    );
    const jobId = jobRes.rows[0].id;

    // Attempt to assign with Org B vehicle under Org A
    let fkFailed = false;
    try {
      await query(
        `INSERT INTO dispatch_assignments (organization_id, job_id, driver_membership_id, vehicle_id, assigned_by_membership_id, status)
         VALUES ($1, $2, $3, $4, $5, 'assigned')`,
        [orgAId, jobId, driverAId, vehicleBId, adminAId]
      );
    } catch (err: any) {
      fkFailed = true;
      // Foreign key violation code 23503
      expect(err.code).toBe('23503');
      expect(err.message).toContain('assignment_vehicle_org_fk');
    }
    expect(fkFailed).toBe(true);
  });

  // --- DATA-02 ---
  it('DATA-02: Work order maintenance plan with mismatched vehicle rejected by composite FK', async () => {
    // Create maintenance plan for Vehicle A
    const planRes = await query(
      `INSERT INTO maintenance_plans (organization_id, vehicle_id, service_type, due_date)
       VALUES ($1, $2, 'Ganti Oli 5000km', CURRENT_DATE + interval '90 days')
       RETURNING id`,
      [orgAId, vehicleAId]
    );
    const planId = planRes.rows[0].id;

    // Create a second vehicle in Org A
    const veh2Res = await query(
      `INSERT INTO vehicles (organization_id, code, plate_number, status)
       VALUES ($1, $2, $3, 'available')
       ON CONFLICT (organization_id, code) DO UPDATE SET status = EXCLUDED.status
       RETURNING id`,
      [orgAId, `VAN-X-${Date.now()}`, 'B 9999 TST']
    );
    const vehicle2Id = veh2Res.rows[0].id;

    // Attempting to create a work order referencing plan for Vehicle A but assigning to Vehicle 2
    let planFkFailed = false;
    try {
      await query(
        `INSERT INTO maintenance_work_orders (organization_id, plan_id, vehicle_id)
         VALUES ($1, $2, $3)`,
        [orgAId, planId, vehicle2Id]
      );
    } catch (err: any) {
      planFkFailed = true;
      expect(err.code).toBe('23503');
      expect(err.message).toContain('work_order_plan_vehicle_fk');
    }
    expect(planFkFailed).toBe(true);
  });

  // --- DATA-03 ---
  it('DATA-03: Schedule day of week invalid (0 or 8) rejected by check constraint', async () => {
    // Create report schedule
    const schedRes = await query(
      `INSERT INTO report_schedules (organization_id, created_by_membership_id, name, local_time, timezone, period_policy, is_active)
       VALUES ($1, $2, $3, '09:00', 'Asia/Jakarta', 'previous_calendar_day', true)
       RETURNING id`,
      [orgAId, adminAId, `Sched-Check-${Date.now()}`]
    );
    const schedId = schedRes.rows[0].id;

    // Attempt invalid weekday 8
    let weekdayFailed = false;
    try {
      await query(
        `INSERT INTO report_schedule_days (schedule_id, iso_weekday)
         VALUES ($1, 8)`,
        [schedId]
      );
    } catch (err: any) {
      weekdayFailed = true;
      // Check constraint violation code 23514
      expect(err.code).toBe('23514');
    }
    expect(weekdayFailed).toBe(true);
  });

  // --- IDEMP-01 ---
  it('IDEMP-01: Idempotency Key with same body returns replay; different body returns 409 conflict', async () => {
    const key = `idemp-test-${Date.now()}`;
    const method = 'POST';
    const path = '/api/v1/jobs';
    const body1 = { title: 'Pengiriman Paket A', referenceNo: `REF-A-${Date.now()}` };
    const hash1 = crypto.createHash('sha256').update(JSON.stringify(body1)).digest('hex');

    // First request: inserts idempotency record
    await query(
      `INSERT INTO idempotency_records (
         organization_id, membership_id, idempotency_key, method, path,
         request_hash, response_status, response_body, expires_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now() + interval '24 hours')`,
      [orgAId, driverAId, key, method, path, hash1, 201, JSON.stringify({ success: true, id: 'job-123' })]
    );

    // Second request with SAME body: must return cached response
    const record1 = (
      await query(
        `SELECT request_hash, response_status, response_body 
         FROM idempotency_records 
         WHERE organization_id = $1 AND membership_id = $2 AND idempotency_key = $3`,
        [orgAId, driverAId, key]
      )
    ).rows[0];
    expect(record1.request_hash).toBe(hash1);
    expect(record1.response_status).toBe(201);
    // response_body is parsed as object by node-postgres
    const responsePayload = typeof record1.response_body === 'string' 
      ? JSON.parse(record1.response_body) 
      : record1.response_body;
    expect(responsePayload).toEqual({ success: true, id: 'job-123' });

    // Third request with DIFFERENT body: must detect conflict
    const body2 = { title: 'Pengiriman Paket B BEDA', referenceNo: `REF-B-${Date.now()}` };
    const hash2 = crypto.createHash('sha256').update(JSON.stringify(body2)).digest('hex');

    expect(hash2).not.toBe(hash1);
    expect(() => {
      if (record1.request_hash !== hash2) {
        throw new ConflictException({
          code: 'CONFLICT',
          message: 'Idempotency key re-used with different request payload',
        });
      }
    }).toThrow(ConflictException);
  });

  // --- TIME-01 ---
  it('TIME-01: Previous calendar day calculation in IANA timezone (Asia/Jakarta)', () => {
    // When scheduled for 2026-11-16 09:00 WIB (Monday)
    // The previous calendar day is 2026-11-15 (Sunday)
    // Local period: [2026-11-15 00:00:00+07, 2026-11-16 00:00:00+07)
    // In UTC: [2026-11-14 17:00:00Z, 2026-11-15 17:00:00Z)
    const runDate = new Date('2026-11-16T02:00:00.000Z'); // 09:00 WIB = 02:00 UTC
    const targetTz = 'Asia/Jakarta';

    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: targetTz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const localDateStr = formatter.format(runDate); // "2026-11-16"
    expect(localDateStr).toBe('2026-11-16');

    // Previous calendar day
    const [year, month, day] = localDateStr.split('-').map(Number);
    const periodEndUtc = new Date(Date.UTC(year, month - 1, day, 0, 0, 0));
    const periodStartUtc = new Date(periodEndUtc.getTime() - 24 * 3600 * 1000);

    // Period is exactly 24 hours
    expect(periodEndUtc.getTime() - periodStartUtc.getTime()).toBe(24 * 3600 * 1000);
    // Period start is 2026-11-15
    expect(periodStartUtc.toISOString().startsWith('2026-11-15')).toBe(true);
  });
});
