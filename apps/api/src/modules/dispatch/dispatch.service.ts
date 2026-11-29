import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  ConflictException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { DatabaseService } from '../../common/database.service.js';
import {
  CreateAssignmentDto,
  CancelAssignmentDto,
  RejectAssignmentDto,
  DispatchAssignmentStatus,
  JobStatus,
  RoleCode,
} from '@fleetops/contracts';
import { AuthenticatedMembership } from '../../common/types.js';

@Injectable()
export class DispatchService {
  constructor(private readonly db: DatabaseService) {}

  private async insertAssignmentEvent(
    client: any,
    organizationId: string,
    assignmentId: string,
    actorMembershipId: string,
    eventType: string,
    fromStatus: string | null,
    toStatus: string,
    reason: string | null = null
  ) {
    await client.query(
      `INSERT INTO assignment_events (
         organization_id, assignment_id, actor_membership_id,
         event_type, from_status, to_status, reason
       ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [organizationId, assignmentId, actorMembershipId, eventType, fromStatus, toStatus, reason]
    );
  }

  async assign(
    membership: AuthenticatedMembership,
    jobId: string,
    dto: CreateAssignmentDto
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
      if (job.status === JobStatus.DRAFT) {
        await client.query(
          `UPDATE jobs SET status = 'scheduled', version = version + 1, updated_at = now()
           WHERE id = $1 AND organization_id = $2`,
          [jobId, membership.organizationId]
        );
        job.status = JobStatus.SCHEDULED;
      } else if (job.status !== JobStatus.SCHEDULED) {
        throw new UnprocessableEntityException({
          code: 'INVALID_STATE',
          message: `Cannot assign job with status ${job.status}. Job must be scheduled or draft.`,
        });
      }

      const existingActive = await client.query(
        `SELECT id, status FROM dispatch_assignments
         WHERE job_id = $1 AND organization_id = $2
           AND status IN ('assigned','accepted','in_progress')
         FOR UPDATE`,
        [jobId, membership.organizationId]
      );

      if (existingActive.rowCount && existingActive.rowCount > 0) {
        const active = existingActive.rows[0];
        throw new ConflictException({
          code: 'CONFLICT',
          message:
            active.status === 'in_progress'
              ? 'Job has an in-progress trip. End or abort the trip before reassigning.'
              : 'Job already has an active assignment. Cancel it with a reason before reassigning.',
          details: { assignmentId: active.id, status: active.status },
        });
      }

      const driverRes = await client.query(
        `SELECT m.id, r.code AS role_code, m.status
         FROM memberships m
         JOIN roles r ON m.role_id = r.id
         WHERE m.id = $1 AND m.organization_id = $2`,
        [dto.driverMembershipId, membership.organizationId]
      );

      if (driverRes.rowCount === 0) {
        throw new NotFoundException({ code: 'NOT_FOUND', message: 'Driver membership not found' });
      }

      const driver = driverRes.rows[0];
      if (driver.status !== 'active' || driver.role_code !== RoleCode.DRIVER) {
        throw new UnprocessableEntityException({
          code: 'INVALID_STATE',
          message: 'Selected member is not an active driver in this organization',
        });
      }

      const vehicleRes = await client.query(
        `SELECT id, status
         FROM vehicles
         WHERE id = $1 AND organization_id = $2
         FOR UPDATE`,
        [dto.vehicleId, membership.organizationId]
      );

      if (vehicleRes.rowCount === 0) {
        throw new NotFoundException({ code: 'NOT_FOUND', message: 'Vehicle not found' });
      }

      if (vehicleRes.rows[0].status !== 'available') {
        throw new UnprocessableEntityException({
          code: 'INVALID_STATE',
          message: 'Vehicle must be available for a new assignment',
        });
      }

      const assignRes = await client.query(
        `INSERT INTO dispatch_assignments (
           organization_id, job_id, driver_membership_id, vehicle_id,
           assigned_by_membership_id, status
         ) VALUES ($1, $2, $3, $4, $5, 'assigned')
         RETURNING id, job_id, driver_membership_id, vehicle_id, status, assigned_at`,
        [
          membership.organizationId,
          jobId,
          dto.driverMembershipId,
          dto.vehicleId,
          membership.id,
        ]
      );

      const assignment = assignRes.rows[0];

      await this.insertAssignmentEvent(
        client,
        membership.organizationId,
        assignment.id,
        membership.id,
        'assigned',
        null,
        'assigned'
      );

      return assignment;
    });
  }

  async cancel(
    membership: AuthenticatedMembership,
    assignmentId: string,
    dto: CancelAssignmentDto
  ) {
    return this.db.withTransaction(async (client) => {
      const assignRes = await client.query(
        `SELECT id, job_id, status
         FROM dispatch_assignments
         WHERE id = $1 AND organization_id = $2
         FOR UPDATE`,
        [assignmentId, membership.organizationId]
      );

      if (assignRes.rowCount === 0) {
        throw new NotFoundException({ code: 'NOT_FOUND', message: 'Assignment not found' });
      }

      const assignment = assignRes.rows[0];

      if (assignment.status === DispatchAssignmentStatus.IN_PROGRESS) {
        throw new ConflictException({
          code: 'CONFLICT',
          message: 'Cannot cancel an in-progress assignment. End or abort the active trip first.',
        });
      }

      if (
        assignment.status !== DispatchAssignmentStatus.ASSIGNED &&
        assignment.status !== DispatchAssignmentStatus.ACCEPTED
      ) {
        throw new UnprocessableEntityException({
          code: 'INVALID_STATE',
          message: `Cannot cancel assignment in status ${assignment.status}`,
        });
      }

      await client.query(
        `UPDATE dispatch_assignments
         SET status = 'canceled', cancel_reason = $1, closed_at = now(), updated_at = now()
         WHERE id = $2 AND organization_id = $3`,
        [dto.reason.trim(), assignmentId, membership.organizationId]
      );

      await this.insertAssignmentEvent(
        client,
        membership.organizationId,
        assignmentId,
        membership.id,
        'canceled',
        assignment.status,
        'canceled',
        dto.reason.trim()
      );

      return { id: assignmentId, status: DispatchAssignmentStatus.CANCELED };
    });
  }

  async accept(membership: AuthenticatedMembership, assignmentId: string) {
    return this.db.withTransaction(async (client) => {
      const assignRes = await client.query(
        `SELECT id, job_id, driver_membership_id, status
         FROM dispatch_assignments
         WHERE id = $1 AND organization_id = $2
         FOR UPDATE`,
        [assignmentId, membership.organizationId]
      );

      if (assignRes.rowCount === 0) {
        throw new NotFoundException({ code: 'NOT_FOUND', message: 'Assignment not found' });
      }

      const assignment = assignRes.rows[0];

      if (assignment.driver_membership_id !== membership.id) {
        throw new ForbiddenException({
          code: 'FORBIDDEN',
          message: 'You can only accept assignments assigned to you',
        });
      }

      if (assignment.status !== DispatchAssignmentStatus.ASSIGNED) {
        throw new UnprocessableEntityException({
          code: 'INVALID_STATE',
          message: `Cannot accept assignment in status ${assignment.status}`,
        });
      }

      await client.query(
        `UPDATE dispatch_assignments
         SET status = 'accepted', updated_at = now()
         WHERE id = $1 AND organization_id = $2`,
        [assignmentId, membership.organizationId]
      );

      await this.insertAssignmentEvent(
        client,
        membership.organizationId,
        assignmentId,
        membership.id,
        'accepted',
        'assigned',
        'accepted'
      );

      return { id: assignmentId, status: DispatchAssignmentStatus.ACCEPTED };
    });
  }

  async reject(membership: AuthenticatedMembership, assignmentId: string, dto: RejectAssignmentDto) {
    return this.db.withTransaction(async (client) => {
      const assignRes = await client.query(
        `SELECT id, job_id, driver_membership_id, status
         FROM dispatch_assignments
         WHERE id = $1 AND organization_id = $2
         FOR UPDATE`,
        [assignmentId, membership.organizationId]
      );

      if (assignRes.rowCount === 0) {
        throw new NotFoundException({ code: 'NOT_FOUND', message: 'Assignment not found' });
      }

      const assignment = assignRes.rows[0];

      if (assignment.driver_membership_id !== membership.id) {
        throw new ForbiddenException({
          code: 'FORBIDDEN',
          message: 'You can only reject assignments assigned to you',
        });
      }

      if (assignment.status !== DispatchAssignmentStatus.ASSIGNED) {
        throw new UnprocessableEntityException({
          code: 'INVALID_STATE',
          message: `Cannot reject assignment in status ${assignment.status}`,
        });
      }

      await client.query(
        `UPDATE dispatch_assignments
         SET status = 'rejected', closed_at = now(), updated_at = now()
         WHERE id = $1 AND organization_id = $2`,
        [assignmentId, membership.organizationId]
      );

      await this.insertAssignmentEvent(
        client,
        membership.organizationId,
        assignmentId,
        membership.id,
        'rejected',
        'assigned',
        'rejected',
        dto.reason.trim()
      );

      return { id: assignmentId, status: DispatchAssignmentStatus.REJECTED };
    });
  }

  async startTrip(membership: AuthenticatedMembership, assignmentId: string) {
    return this.db.withTransaction(async (client) => {
      const assignRes = await client.query(
        `SELECT id, job_id, vehicle_id, driver_membership_id, status
         FROM dispatch_assignments
         WHERE id = $1 AND organization_id = $2
         FOR UPDATE`,
        [assignmentId, membership.organizationId]
      );

      if (assignRes.rowCount === 0) {
        throw new NotFoundException({ code: 'NOT_FOUND', message: 'Assignment not found' });
      }

      const assignment = assignRes.rows[0];

      if (assignment.driver_membership_id !== membership.id) {
        throw new ForbiddenException({
          code: 'FORBIDDEN',
          message: 'You can only start trips for assignments assigned to you',
        });
      }

      if (assignment.status !== DispatchAssignmentStatus.ACCEPTED) {
        throw new UnprocessableEntityException({
          code: 'INVALID_STATE',
          message: `Assignment must be accepted before starting trip. Current status: ${assignment.status}`,
        });
      }

      const openDriverTrip = await client.query(
        'SELECT id FROM trips WHERE driver_membership_id = $1 AND organization_id = $2 AND ended_at IS NULL',
        [membership.id, membership.organizationId]
      );

      if (openDriverTrip.rowCount && openDriverTrip.rowCount > 0) {
        throw new ConflictException({
          code: 'CONFLICT',
          message: 'Driver already has an active open trip',
          details: { tripId: openDriverTrip.rows[0].id },
        });
      }

      const openVehicleTrip = await client.query(
        'SELECT id FROM trips WHERE vehicle_id = $1 AND organization_id = $2 AND ended_at IS NULL',
        [assignment.vehicle_id, membership.organizationId]
      );

      if (openVehicleTrip.rowCount && openVehicleTrip.rowCount > 0) {
        throw new ConflictException({
          code: 'CONFLICT',
          message: 'Vehicle is currently in use in another active trip',
          details: { tripId: openVehicleTrip.rows[0].id },
        });
      }

      const tripRes = await client.query(
        `INSERT INTO trips (
           organization_id, assignment_id, vehicle_id, driver_membership_id, started_at
         ) VALUES ($1, $2, $3, $4, now())
         RETURNING id, started_at`,
        [
          membership.organizationId,
          assignment.id,
          assignment.vehicle_id,
          assignment.driver_membership_id,
        ]
      );

      const trip = tripRes.rows[0];

      await client.query(
        `UPDATE dispatch_assignments
         SET status = 'in_progress', updated_at = now()
         WHERE id = $1 AND organization_id = $2`,
        [assignment.id, membership.organizationId]
      );

      await client.query(
        `UPDATE jobs
         SET status = 'in_progress', version = version + 1, updated_at = now()
         WHERE id = $1 AND organization_id = $2`,
        [assignment.job_id, membership.organizationId]
      );

      await client.query(
        `UPDATE vehicles
         SET status = 'in_service', updated_at = now()
         WHERE id = $1 AND organization_id = $2`,
        [assignment.vehicle_id, membership.organizationId]
      );

      await this.insertAssignmentEvent(
        client,
        membership.organizationId,
        assignment.id,
        membership.id,
        'started',
        'accepted',
        'in_progress'
      );

      return {
        tripId: trip.id,
        startedAt: trip.started_at,
        assignmentId: assignment.id,
        jobId: assignment.job_id,
      };
    });
  }
}
