import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  ConflictException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { DatabaseService } from '../../common/database.service.js';
import {
  CreateJobDto,
  UpdateJobDto,
  JobStopInputDto,
  UpdateJobStopDto,
  JobStatus,
  RoleCode,
} from '@fleetops/contracts';
import { AuthenticatedMembership } from '../../common/types.js';
import {
  ACTIVE_ASSIGNMENT_STATUSES,
  buildJobListConditions,
  encodeJobCursor,
  jobListOrderBy,
  JobListQueryInput,
  JobListScope,
  normalizeJobListFilters,
} from './jobs.query.js';

@Injectable()
export class JobsService {
  constructor(private readonly db: DatabaseService) {}

  async list(membership: AuthenticatedMembership, query: JobListQueryInput = {}) {
    const filters = normalizeJobListFilters(query);
    const scope: JobListScope = {
      organizationId: membership.organizationId,
      driverMembershipId: membership.roleCode === RoleCode.DRIVER ? membership.id : null,
    };

    const countWhere = buildJobListConditions(scope, filters, { includeCursor: false });
    const countRes = await this.db.query(
      `SELECT count(*)::int AS total
         FROM jobs j
         LEFT JOIN customers c
           ON j.customer_id = c.id AND c.organization_id = j.organization_id
        WHERE ${countWhere.conditions.join(' AND ')}`,
      countWhere.params
    );
    const total = Number(countRes.rows[0]?.total || 0);

    const dataWhere = buildJobListConditions(scope, filters);

    const params = [...dataWhere.params];
    params.push(filters.limit + 1);
    const limitParam = `$${params.length}`;
    const activeList = ACTIVE_ASSIGNMENT_STATUSES.map((status) => `'${status}'`).join(',');

    // Driver hanya boleh melihat penugasan miliknya. Bila tidak ada penugasan
    // aktif, tampilkan penugasan terakhir miliknya sebagai riwayat (mis. ditolak)
    // agar status penolakan tidak hilang dari daftar pengemudi.
    const assignmentJoin = scope.driverMembershipId
      ? `LEFT JOIN LATERAL (
           SELECT da.*
             FROM dispatch_assignments da
            WHERE da.job_id = j.id
              AND da.organization_id = j.organization_id
              AND da.driver_membership_id = $2
            ORDER BY (da.status IN (${activeList})) DESC, da.assigned_at DESC
            LIMIT 1
         ) da ON TRUE`
      : `LEFT JOIN dispatch_assignments da
           ON da.job_id = j.id
          AND da.organization_id = j.organization_id
          AND da.status IN (${activeList})`;

    const sql = `
      SELECT
        j.id, j.organization_id, j.reference_no, j.title, j.planned_date,
        j.status, j.version, j.completed_at, j.created_at, j.updated_at,
        j.planned_date::text AS planned_date_key,
        date_trunc('milliseconds', j.created_at)::text AS created_at_key,
        c.name AS customer_name,
        (SELECT count(*) FROM job_stops js
          WHERE js.job_id = j.id AND js.organization_id = j.organization_id) AS total_stops,
        (SELECT count(*) FROM job_stops js
          WHERE js.job_id = j.id AND js.organization_id = j.organization_id
            AND js.status = 'completed') AS completed_stops,
        da.id AS active_assignment_id,
        da.status AS assignment_status,
        da.vehicle_id AS assignment_vehicle_id,
        da.assigned_at AS assignment_assigned_at,
        u.name AS driver_name,
        v.code AS vehicle_code,
        v.plate_number AS vehicle_plate,
        v.pool_location AS vehicle_pool_location,
        ST_Y(v.pool_position::geometry) AS vehicle_pool_latitude,
        ST_X(v.pool_position::geometry) AS vehicle_pool_longitude,
        t.id AS trip_id,
        t.started_at AS trip_started_at,
        t.ended_at AS trip_ended_at
      FROM jobs j
      LEFT JOIN customers c
        ON j.customer_id = c.id AND c.organization_id = j.organization_id
      ${assignmentJoin}
      LEFT JOIN memberships dm ON da.driver_membership_id = dm.id
      LEFT JOIN users u ON dm.user_id = u.id
      LEFT JOIN vehicles v ON da.vehicle_id = v.id AND v.organization_id = da.organization_id
      LEFT JOIN trips t
        ON t.assignment_id = da.id AND t.organization_id = da.organization_id
      WHERE ${dataWhere.conditions.join(' AND ')}
      ORDER BY ${jobListOrderBy(filters.sort)}
      LIMIT ${limitParam}
    `;

    const res = await this.db.query(sql, params);
    const hasMore = res.rows.length > filters.limit;
    const rows = hasMore ? res.rows.slice(0, filters.limit) : res.rows;
    const lastRow = rows[rows.length - 1];

    return {
      data: rows.map((r: any) => this.mapJobListRow(r)),
      meta: {
        limit: filters.limit,
        total,
        returned: rows.length,
        hasMore,
        nextCursor:
          hasMore && lastRow
            ? encodeJobCursor({
                sort: filters.sort,
                plannedDate: lastRow.planned_date_key,
                createdAt: lastRow.created_at_key,
                id: lastRow.id,
              })
            : null,
        sort: filters.sort,
        filters: {
          search: filters.search,
          plannedDate: filters.plannedDate,
          dateFrom: filters.dateFrom,
          dateTo: filters.dateTo,
          status: filters.status,
          assignmentStatus: filters.assignmentStatus,
          vehicleId: filters.vehicleId,
          progress: filters.progress,
        },
      },
    };
  }

  private mapJobListRow(r: any) {
    return {
      id: r.id,
      referenceNo: r.reference_no,
      title: r.title,
      plannedDate: r.planned_date,
      status: r.status,
      version: r.version,
      completedAt: r.completed_at,
      customerName: r.customer_name,
      totalStops: Number(r.total_stops),
      completedStops: Number(r.completed_stops),
      assignment: r.active_assignment_id
        ? {
            id: r.active_assignment_id,
            status: r.assignment_status,
            driverName: r.driver_name,
            vehicleId: r.assignment_vehicle_id,
            vehicleCode: r.vehicle_code,
            vehiclePlate: r.vehicle_plate,
            vehiclePoolLocation: r.vehicle_pool_location,
            vehiclePoolLatitude: r.vehicle_pool_latitude === null ? null : Number(r.vehicle_pool_latitude),
            vehiclePoolLongitude: r.vehicle_pool_longitude === null ? null : Number(r.vehicle_pool_longitude),
            assignedAt: r.assignment_assigned_at,
            tripId: r.trip_id,
            tripStartedAt: r.trip_started_at,
            tripEndedAt: r.trip_ended_at,
          }
        : null,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  }

  async getById(membership: AuthenticatedMembership, jobId: string) {
    const jobRes = await this.db.query(
      `SELECT 
         j.id, j.organization_id, j.reference_no, j.title, j.planned_date,
         j.status, j.version, j.completed_at, j.created_at, j.updated_at,
         c.id AS customer_id, c.name AS customer_name, c.contact_name, c.contact_phone
       FROM jobs j
       LEFT JOIN customers c ON j.customer_id = c.id
       WHERE j.id = $1 AND j.organization_id = $2`,
      [jobId, membership.organizationId]
    );

    if (jobRes.rowCount === 0) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'Job not found',
      });
    }

    const job = jobRes.rows[0];

    // Check driver authorization
    if (membership.roleCode === RoleCode.DRIVER) {
      const authCheck = await this.db.query(
        `SELECT 1 FROM dispatch_assignments 
         WHERE job_id = $1 AND organization_id = $2 AND driver_membership_id = $3`,
        [jobId, membership.organizationId, membership.id]
      );
      if (authCheck.rowCount === 0) {
        throw new NotFoundException({
          code: 'NOT_FOUND',
          message: 'Job not found',
        });
      }
    }

    // Load stops
    const stopsRes = await this.db.query(
      `SELECT 
         js.id, js.sequence_no, js.stop_type, js.address_snapshot,
         js.items_description,
         ST_Y(js.location::geometry) AS latitude,
         ST_X(js.location::geometry) AS longitude,
         js.window_start_at, js.window_end_at, js.status, js.created_at,
         (SELECT se.id FROM stop_events se
           WHERE se.stop_id = js.id AND se.organization_id = js.organization_id
             AND se.event_type = 'arrived'
           ORDER BY se.occurred_at DESC LIMIT 1) AS latest_arrived_event_id,
         (SELECT pf.id FROM proof_files pf
           JOIN stop_events se2 ON pf.stop_event_id = se2.id
           WHERE se2.stop_id = js.id AND pf.organization_id = js.organization_id
           ORDER BY pf.created_at DESC LIMIT 1) AS proof_file_id
       FROM job_stops js
       WHERE js.job_id = $1 AND js.organization_id = $2
       ORDER BY js.sequence_no ASC`,
      [jobId, membership.organizationId]
    );

    // Load assignment (dan trip) yang relevan. Untuk driver, hanya penugasan
    // miliknya sendiri yang boleh tampil agar vehicleId yang dipakai untuk
    // laporan insiden tidak menunjuk armada pengemudi lain.
    const assignParams: any[] = [jobId, membership.organizationId];
    let driverAssignmentScope = '';
    if (membership.roleCode === RoleCode.DRIVER) {
      assignParams.push(membership.id);
      driverAssignmentScope = `AND da.driver_membership_id = $3`;
    }

    const assignRes = await this.db.query(
      `SELECT 
         da.id, da.status, da.driver_membership_id, da.vehicle_id, da.assigned_at,
         u.name AS driver_name, u.phone_e164 AS driver_phone,
         v.code AS vehicle_code, v.plate_number AS vehicle_plate,
         v.pool_location AS vehicle_pool_location,
         ST_Y(v.pool_position::geometry) AS vehicle_pool_latitude,
         ST_X(v.pool_position::geometry) AS vehicle_pool_longitude,
         t.id AS trip_id, t.started_at AS trip_started_at, t.ended_at AS trip_ended_at
       FROM dispatch_assignments da
       JOIN memberships dm ON da.driver_membership_id = dm.id
       JOIN users u ON dm.user_id = u.id
       JOIN vehicles v ON da.vehicle_id = v.id AND v.organization_id = da.organization_id
       LEFT JOIN trips t
         ON t.assignment_id = da.id AND t.organization_id = da.organization_id
       WHERE da.job_id = $1 AND da.organization_id = $2
         ${driverAssignmentScope}
       ORDER BY (da.status IN ('assigned','accepted','in_progress')) DESC, da.assigned_at DESC
       LIMIT 1`,
      assignParams
    );

    const assignment = assignRes.rowCount ? assignRes.rows[0] : null;

    return {
      id: job.id,
      referenceNo: job.reference_no,
      title: job.title,
      plannedDate: job.planned_date,
      status: job.status,
      version: job.version,
      completedAt: job.completed_at,
      customer: job.customer_id
        ? {
            id: job.customer_id,
            name: job.customer_name,
            contactName: job.contact_name,
            contactPhone: job.contact_phone,
          }
        : null,
      stops: stopsRes.rows.map((s: any) => ({
        id: s.id,
        sequenceNo: s.sequence_no,
        stopType: s.stop_type,
        address: s.address_snapshot,
        itemsDescription: s.items_description || null,
        latitude: Number(s.latitude),
        longitude: Number(s.longitude),
        windowStartAt: s.window_start_at,
        windowEndAt: s.window_end_at,
        status: s.status,
        latestArrivedEventId: s.latest_arrived_event_id || null,
        proofFileId: s.proof_file_id || null,
      })),
      assignment: assignment
        ? {
            id: assignment.id,
            status: assignment.status,
            driverMembershipId: assignment.driver_membership_id,
            driverName: assignment.driver_name,
            driverPhone: assignment.driver_phone,
            vehicleId: assignment.vehicle_id,
            vehicleCode: assignment.vehicle_code,
            vehiclePlate: assignment.vehicle_plate,
            vehiclePoolLocation: assignment.vehicle_pool_location,
            vehiclePoolLatitude: assignment.vehicle_pool_latitude === null ? null : Number(assignment.vehicle_pool_latitude),
            vehiclePoolLongitude: assignment.vehicle_pool_longitude === null ? null : Number(assignment.vehicle_pool_longitude),
            assignedAt: assignment.assigned_at,
            tripId: assignment.trip_id,
            tripStartedAt: assignment.trip_started_at,
            tripEndedAt: assignment.trip_ended_at,
          }
        : null,
      createdAt: job.created_at,
      updatedAt: job.updated_at,
    };
  }

  async create(membership: AuthenticatedMembership, dto: CreateJobDto) {
    return this.db.withTransaction(async (client) => {
      // Insert job with draft status
      const jobRes = await client.query(
        `INSERT INTO jobs (
           organization_id, customer_id, reference_no, title,
           planned_date, status, version, created_by_membership_id
         ) VALUES ($1, $2, $3, $4, $5, 'draft', 1, $6)
         RETURNING id, reference_no, status, version, created_at`,
        [
          membership.organizationId,
          dto.customerId || null,
          dto.referenceNo.trim(),
          dto.title.trim(),
          dto.plannedDate,
          membership.id,
        ]
      );

      const job = jobRes.rows[0];

      // Insert stops sequentially
      for (const stop of dto.stops) {
        await client.query(
          `INSERT INTO job_stops (
             organization_id, job_id, sequence_no, stop_type,
             address_snapshot, location, window_start_at, window_end_at, status, items_description
           ) VALUES (
             $1, $2, $3, $4, $5,
             ST_SetSRID(ST_MakePoint($6, $7), 4326)::geography,
             $8, $9, 'pending', $10
           )`,
          [
            membership.organizationId,
            job.id,
            stop.sequenceNo,
            stop.stopType,
            stop.address.trim(),
            stop.longitude, // PostGIS Point(lng, lat)
            stop.latitude,
            stop.windowStartAt || null,
            stop.windowEndAt || null,
            stop.itemsDescription?.trim() || null,
          ]
        );
      }

      await this.syncDropoffCargo(client, membership.organizationId, job.id);

      return job;
    });
  }

  async update(
    membership: AuthenticatedMembership,
    jobId: string,
    dto: UpdateJobDto,
    ifMatchVersion?: number
  ) {
    return this.db.withTransaction(async (client) => {
      const jobRes = await client.query(
        `SELECT id, status, version 
         FROM jobs 
         WHERE id = $1 AND organization_id = $2 
         FOR UPDATE`,
        [jobId, membership.organizationId]
      );

      if (jobRes.rowCount === 0) {
        throw new NotFoundException({ code: 'NOT_FOUND', message: 'Job not found' });
      }

      const job = jobRes.rows[0];

      if (job.status !== JobStatus.DRAFT && job.status !== JobStatus.SCHEDULED) {
        throw new UnprocessableEntityException({
          code: 'INVALID_STATE',
          message: 'Only draft or scheduled jobs can be updated',
        });
      }

      if (ifMatchVersion !== undefined && job.version !== ifMatchVersion) {
        throw new ConflictException({
          code: 'CONFLICT',
          message: `Version conflict: current version is ${job.version}`,
          details: { currentVersion: job.version },
        });
      }

      const nextVersion = job.version + 1;

      await client.query(
        `UPDATE jobs
         SET title = COALESCE($1, title),
             customer_id = COALESCE($2, customer_id),
             planned_date = COALESCE($3, planned_date),
             version = $4,
             updated_at = now()
         WHERE id = $5 AND organization_id = $6`,
        [
          dto.title || null,
          dto.customerId || null,
          dto.plannedDate || null,
          nextVersion,
          jobId,
          membership.organizationId,
        ]
      );

      if (dto.stops && dto.stops.length > 0) {
        await this.assertStopEditable(client, membership.organizationId, jobId);
        const linked = await client.query(
          `SELECT 1 FROM job_stops js WHERE js.job_id = $1 AND js.organization_id = $2
           AND (js.status <> 'pending' OR EXISTS (SELECT 1 FROM stop_events se WHERE se.stop_id = js.id AND se.organization_id = js.organization_id)
             OR EXISTS (SELECT 1 FROM proof_uploads pu WHERE pu.stop_id = js.id AND pu.organization_id = js.organization_id)) LIMIT 1`,
          [jobId, membership.organizationId]);
        if (linked.rowCount) throw new UnprocessableEntityException({
          code: 'STOP_HAS_EVENTS', message: 'Route with events or uploads cannot be replaced',
        });
        await client.query(
          'DELETE FROM job_stops WHERE job_id = $1 AND organization_id = $2',
          [jobId, membership.organizationId]
        );

        for (const stop of dto.stops) {
          await client.query(
            `INSERT INTO job_stops (
               organization_id, job_id, sequence_no, stop_type,
               address_snapshot, location, window_start_at, window_end_at, status, items_description
             ) VALUES (
               $1, $2, $3, $4, $5,
               ST_SetSRID(ST_MakePoint($6, $7), 4326)::geography,
               $8, $9, 'pending', $10
             )`,
            [
              membership.organizationId,
              jobId,
              stop.sequenceNo,
              stop.stopType,
              stop.address.trim(),
              stop.longitude,
              stop.latitude,
              stop.windowStartAt || null,
              stop.windowEndAt || null,
              stop.itemsDescription?.trim() || null,
            ]
          );
        }
        await this.syncDropoffCargo(client, membership.organizationId, jobId);
      }

      return { id: jobId, version: nextVersion };
    });
  }

  async addStop(
    membership: AuthenticatedMembership,
    jobId: string,
    dto: JobStopInputDto
  ) {
    return this.db.withTransaction(async (client) => {
      const jobRes = await client.query(
        `SELECT id, status, version 
         FROM jobs 
         WHERE id = $1 AND organization_id = $2 
         FOR UPDATE`,
        [jobId, membership.organizationId]
      );

      if (jobRes.rowCount === 0) {
        throw new NotFoundException({ code: 'NOT_FOUND', message: 'Job not found' });
      }

      const job = jobRes.rows[0];

      if (job.status !== JobStatus.DRAFT && job.status !== JobStatus.SCHEDULED) {
        throw new UnprocessableEntityException({
          code: 'INVALID_STATE',
          message: 'Stops can only be changed before the trip starts',
        });
      }

      await this.assertStopEditable(client, membership.organizationId, jobId);

      // Determine next sequenceNo
      const maxSeqRes = await client.query(
        `SELECT COALESCE(MAX(sequence_no), 0) as max_seq 
         FROM job_stops 
         WHERE job_id = $1 AND organization_id = $2`,
        [jobId, membership.organizationId]
      );
      const nextSeq = Number(maxSeqRes.rows[0]?.max_seq || 0) + 1;
      if (dto.sequenceNo !== nextSeq || (nextSeq === 1 && dto.stopType !== 'pickup')) {
        throw new UnprocessableEntityException({
          code: 'INVALID_ROUTE', message: 'Stops must be consecutive and the first stop must be pickup',
        });
      }
      const finalSeq = nextSeq;

      const stopRes = await client.query(
        `INSERT INTO job_stops (
           organization_id, job_id, sequence_no, stop_type,
           address_snapshot, location, window_start_at, window_end_at, status, items_description
         ) VALUES (
           $1, $2, $3, $4, $5,
           ST_SetSRID(ST_MakePoint($6, $7), 4326)::geography,
           $8, $9, 'pending', $10
         ) RETURNING 
           id, sequence_no as "sequenceNo", stop_type as "stopType",
           address_snapshot as address,
           items_description as "itemsDescription",
           ST_Y(location::geometry) as latitude,
           ST_X(location::geometry) as longitude,
           status`,
        [
          membership.organizationId,
          jobId,
          finalSeq,
          dto.stopType,
          dto.address.trim(),
          dto.longitude,
          dto.latitude,
          dto.windowStartAt || null,
          dto.windowEndAt || null,
          dto.itemsDescription?.trim() || null,
        ]
      );

      await this.syncDropoffCargo(client, membership.organizationId, jobId);

      // Increment job version
      await client.query(
        `UPDATE jobs SET version = version + 1, updated_at = now() WHERE id = $1 AND organization_id = $2`,
        [jobId, membership.organizationId]
      );

      const syncedStop = await client.query(
        'SELECT items_description AS "itemsDescription" FROM job_stops WHERE id = $1 AND organization_id = $2',
        [stopRes.rows[0].id, membership.organizationId]);
      return { ...stopRes.rows[0], itemsDescription: syncedStop.rows[0]?.itemsDescription ?? null };
    });
  }

  async updateStop(membership: AuthenticatedMembership, jobId: string, stopId: string, dto: UpdateJobStopDto) {
    return this.db.withTransaction(async client => {
      await this.assertStopEditable(client, membership.organizationId, jobId);
      const rows = await client.query(
        `SELECT id, sequence_no, stop_type, status FROM job_stops
         WHERE job_id = $1 AND organization_id = $2 ORDER BY sequence_no FOR UPDATE`,
        [jobId, membership.organizationId]);
      const stop = rows.rows.find((row: any) => row.id === stopId);
      if (!stop) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Stop not found' });
      if (stop.status !== 'pending') throw new UnprocessableEntityException({ code: 'INVALID_STATE', message: 'Only pending stops can be edited' });
      if (stop.sequence_no === 1 && dto.stopType && dto.stopType !== 'pickup') {
        throw new UnprocessableEntityException({ code: 'INVALID_ROUTE', message: 'First stop must be pickup' });
      }
      const dropoffs = rows.rows.filter((row: any) => (row.id === stopId ? dto.stopType || row.stop_type : row.stop_type) === 'dropoff');
      if (dropoffs.length === 0) throw new UnprocessableEntityException({ code: 'INVALID_ROUTE', message: 'At least one dropoff is required' });
      const event = await client.query(
        `SELECT 1 FROM stop_events WHERE stop_id = $1 AND organization_id = $2 LIMIT 1`, [stopId, membership.organizationId]);
      if (event.rowCount) throw new UnprocessableEntityException({ code: 'STOP_HAS_EVENTS', message: 'Stop with events cannot be edited' });
      const upload = await client.query('SELECT 1 FROM proof_uploads WHERE stop_id = $1 AND organization_id = $2 LIMIT 1', [stopId, membership.organizationId]);
      if (upload.rowCount) throw new UnprocessableEntityException({ code: 'STOP_HAS_UPLOADS', message: 'Stop with proof uploads cannot be edited' });
      const result = await client.query(
        `UPDATE job_stops SET
           stop_type = COALESCE($4, stop_type), address_snapshot = COALESCE($5, address_snapshot),
           location = CASE WHEN $6::double precision IS NULL THEN location
             ELSE ST_SetSRID(ST_MakePoint($7::double precision, $6::double precision), 4326)::geography END,
           items_description = CASE WHEN $8::boolean THEN $9 ELSE items_description END,
           updated_at = now()
         WHERE id = $1 AND job_id = $2 AND organization_id = $3
         RETURNING id, sequence_no AS "sequenceNo", stop_type AS "stopType", address_snapshot AS address,
                   ST_Y(location::geometry) AS latitude, ST_X(location::geometry) AS longitude,
                   items_description AS "itemsDescription", status`,
        [stopId, jobId, membership.organizationId, dto.stopType ?? null, dto.address ?? null,
          dto.latitude ?? null, dto.longitude ?? null, dto.itemsDescription !== undefined, dto.itemsDescription ?? null]);
      await this.syncDropoffCargo(client, membership.organizationId, jobId);
      await client.query('UPDATE jobs SET version = version + 1, updated_at = now() WHERE id = $1 AND organization_id = $2', [jobId, membership.organizationId]);
      const syncedStop = await client.query(
        'SELECT items_description AS "itemsDescription" FROM job_stops WHERE id = $1 AND organization_id = $2',
        [stopId, membership.organizationId]);
      return { ...result.rows[0], itemsDescription: syncedStop.rows[0]?.itemsDescription ?? null };
    });
  }

  async deleteStop(membership: AuthenticatedMembership, jobId: string, stopId: string) {
    return this.db.withTransaction(async client => {
      await this.assertStopEditable(client, membership.organizationId, jobId);
      const stops = await client.query(
        `SELECT id, sequence_no, stop_type, status FROM job_stops
         WHERE job_id = $1 AND organization_id = $2 ORDER BY sequence_no FOR UPDATE`,
        [jobId, membership.organizationId]);
      const removed = stops.rows.find((row: any) => row.id === stopId);
      if (!removed) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Stop not found' });
      const remaining = stops.rows.filter((row: any) => row.id !== stopId);
      if (remaining.length < 2 || remaining[0].stop_type !== 'pickup' ||
          !remaining.some((row: any) => row.stop_type === 'dropoff')) {
        throw new UnprocessableEntityException({ code: 'INVALID_ROUTE', message: 'Route must retain pickup #1 and a dropoff' });
      }
      const events = await client.query(
        `SELECT 1 FROM stop_events se JOIN job_stops js ON js.id = se.stop_id AND js.organization_id = se.organization_id
         WHERE js.job_id = $1 AND js.organization_id = $2 LIMIT 1`, [jobId, membership.organizationId]);
      const uploads = await client.query(
        `SELECT 1 FROM proof_uploads pu JOIN job_stops js ON js.id = pu.stop_id AND js.organization_id = pu.organization_id
         WHERE js.job_id = $1 AND js.organization_id = $2 LIMIT 1`, [jobId, membership.organizationId]);
      if (events.rowCount || uploads.rowCount || stops.rows.some((row: any) => row.status !== 'pending')) {
        throw new UnprocessableEntityException({ code: 'STOP_HAS_EVENTS', message: 'Route with stop events cannot be renumbered' });
      }
      await client.query('DELETE FROM job_stops WHERE id = $1 AND job_id = $2 AND organization_id = $3', [stopId, jobId, membership.organizationId]);
      for (const [index, stop] of remaining.entries()) {
        if (stop.sequence_no !== index + 1) await client.query(
          'UPDATE job_stops SET sequence_no = $1, updated_at = now() WHERE id = $2 AND organization_id = $3',
          [index + 1, stop.id, membership.organizationId]);
      }
      await this.syncDropoffCargo(client, membership.organizationId, jobId);
      await client.query('UPDATE jobs SET version = version + 1, updated_at = now() WHERE id = $1 AND organization_id = $2', [jobId, membership.organizationId]);
      return { id: stopId };
    });
  }

  private async syncDropoffCargo(client: { query: (sql: string, params: unknown[]) => Promise<any> }, orgId: string, jobId: string) {
    await client.query(
      `WITH cargo AS (
         SELECT dropoff.id,
                (SELECT pickup.items_description FROM job_stops pickup
                  WHERE pickup.organization_id = dropoff.organization_id
                    AND pickup.job_id = dropoff.job_id
                    AND pickup.stop_type = 'pickup'
                    AND pickup.sequence_no < dropoff.sequence_no
                  ORDER BY pickup.sequence_no DESC LIMIT 1) AS description
         FROM job_stops dropoff
         WHERE dropoff.organization_id = $1 AND dropoff.job_id = $2 AND dropoff.stop_type = 'dropoff'
       )
       UPDATE job_stops target SET items_description = cargo.description, updated_at = now()
       FROM cargo WHERE target.id = cargo.id AND target.organization_id = $1
         AND target.items_description IS DISTINCT FROM cargo.description`,
      [orgId, jobId]);
  }

  private async assertStopEditable(client: { query: (sql: string, params: unknown[]) => Promise<any> }, orgId: string, jobId: string) {
    const job = await client.query('SELECT status FROM jobs WHERE id = $1 AND organization_id = $2 FOR UPDATE', [jobId, orgId]);
    if (!job.rows[0]) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Job not found' });
    if (job.rows[0].status !== JobStatus.DRAFT && job.rows[0].status !== JobStatus.SCHEDULED) {
      throw new UnprocessableEntityException({ code: 'INVALID_STATE', message: 'Stops can only be changed before the trip starts' });
    }
    const trip = await client.query(
      `SELECT 1 FROM trips t JOIN dispatch_assignments da ON da.id = t.assignment_id AND da.organization_id = t.organization_id
       WHERE da.job_id = $1 AND t.organization_id = $2 LIMIT 1`, [jobId, orgId]);
    if (trip.rowCount) throw new UnprocessableEntityException({ code: 'TRIP_EXISTS', message: 'Route cannot change after a trip has started' });
    const linked = await client.query(
      `SELECT 1 FROM job_stops js WHERE js.job_id = $1 AND js.organization_id = $2
       AND (js.status <> 'pending'
         OR EXISTS (SELECT 1 FROM stop_events se WHERE se.stop_id = js.id AND se.organization_id = js.organization_id)
         OR EXISTS (SELECT 1 FROM proof_uploads pu WHERE pu.stop_id = js.id AND pu.organization_id = js.organization_id)) LIMIT 1`,
      [jobId, orgId]);
    if (linked.rowCount) throw new UnprocessableEntityException({ code: 'STOP_HAS_EVENTS', message: 'Route with events or uploads cannot be changed' });
  }

  async schedule(membership: AuthenticatedMembership, jobId: string) {
    return this.db.withTransaction(async (client) => {
      const jobRes = await client.query(
        `SELECT id, status, version 
         FROM jobs 
         WHERE id = $1 AND organization_id = $2 
         FOR UPDATE`,
        [jobId, membership.organizationId]
      );

      if (jobRes.rowCount === 0) {
        throw new NotFoundException({ code: 'NOT_FOUND', message: 'Job not found' });
      }

      const job = jobRes.rows[0];

      if (job.status !== JobStatus.DRAFT) {
        throw new UnprocessableEntityException({
          code: 'INVALID_STATE',
          message: 'Job can only be scheduled from draft state',
        });
      }

      // Check minimum stops requirement (JOB-01)
      const stopCountRes = await client.query(
        `SELECT COUNT(*) AS count,
                (ARRAY_AGG(stop_type ORDER BY sequence_no))[1] AS first_type,
                BOOL_OR(stop_type = 'dropoff') AS has_dropoff
         FROM job_stops WHERE job_id = $1 AND organization_id = $2`,
        [jobId, membership.organizationId]
      );

      const stopCount = Number(stopCountRes.rows[0].count);
      if (stopCount < 2 || stopCountRes.rows[0].first_type !== 'pickup' || !stopCountRes.rows[0].has_dropoff) {
        throw new UnprocessableEntityException({
          code: 'INVALID_STATE',
          message: 'A job must start with pickup and include a dropoff before scheduling',
        });
      }

      await client.query(
        `UPDATE jobs
         SET status = 'scheduled', version = version + 1, updated_at = now()
         WHERE id = $1 AND organization_id = $2`,
        [jobId, membership.organizationId]
      );

      return { id: jobId, status: JobStatus.SCHEDULED };
    });
  }
}
