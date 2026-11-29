import {
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Body,
  Req,
  UseGuards,
  NotFoundException,
  UnprocessableEntityException,
  BadRequestException,
} from '@nestjs/common';
import { SessionGuard } from '../../common/session.guard.js';
import { RolesGuard, Roles } from '../../common/roles.guard.js';
import {
  RoleCode,
  CreateInspectionSchema,
  CreateMaintenancePlanSchema,
  CreateMaintenanceWorkOrderSchema,
} from '@fleetops/contracts';
import { FleetOpsRequest } from '../../common/types.js';
import { DatabaseService } from '../../common/database.service.js';

@Controller()
@UseGuards(SessionGuard, RolesGuard)
export class MaintenanceController {
  constructor(private readonly db: DatabaseService) {}

  @Post('inspections')
  @Roles(RoleCode.DRIVER, RoleCode.OPERATOR)
  async createInspection(@Req() req: FleetOpsRequest, @Body() body: any) {
    const validated = CreateInspectionSchema.parse(body);

    return this.db.withTransaction(async (client) => {
      const inspRes = await client.query(
        `INSERT INTO inspections (
           organization_id, vehicle_id, driver_membership_id, overall_status
         ) VALUES ($1, $2, $3, $4)
         RETURNING id, inspected_at, overall_status`,
        [req.organizationId, validated.vehicleId, req.membership!.id, validated.overallStatus]
      );

      const inspectionId = inspRes.rows[0].id;

      for (const item of validated.items) {
        await client.query(
          `INSERT INTO inspection_items (inspection_id, item_code, result, note)
           VALUES ($1, $2, $3, $4)`,
          [inspectionId, item.itemCode, item.result, item.note || null]
        );
      }

      return { data: { id: inspectionId, overallStatus: validated.overallStatus } };
    });
  }

  @Get('inspections')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR, RoleCode.VIEWER, RoleCode.DRIVER)
  async listInspections(@Req() req: FleetOpsRequest) {
    const params: any[] = [req.organizationId];
    let driverScope = '';
    if (req.membership!.roleCode === RoleCode.DRIVER) {
      params.push(req.membership!.id);
      driverScope = 'AND i.driver_membership_id = $2';
    }

    const res = await this.db.query(
      `SELECT i.id, i.vehicle_id, v.code AS vehicle_code,
              i.driver_membership_id, i.inspected_at, i.overall_status,
              (SELECT json_agg(json_build_object(
                 'itemCode', ii.item_code,
                 'result', ii.result,
                 'note', ii.note
               )) FROM inspection_items ii WHERE ii.inspection_id = i.id) AS items
       FROM inspections i
       JOIN vehicles v ON i.vehicle_id = v.id AND v.organization_id = i.organization_id
       WHERE i.organization_id = $1 ${driverScope}
       ORDER BY i.inspected_at DESC
       LIMIT 100`,
      params
    );

    return { data: res.rows };
  }

  @Get('maintenance-plans')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR, RoleCode.VIEWER)
  async listPlans(@Req() req: FleetOpsRequest) {
    const res = await this.db.query(
      `SELECT mp.id, mp.vehicle_id, v.code AS vehicle_code, mp.service_type,
              mp.due_date, mp.due_odometer_km, mp.is_active, mp.created_at
       FROM maintenance_plans mp
       JOIN vehicles v ON mp.vehicle_id = v.id
       WHERE mp.organization_id = $1
       ORDER BY mp.created_at DESC`,
      [req.organizationId]
    );
    return { data: res.rows };
  }

  @Post('maintenance-plans')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR)
  async createPlan(@Req() req: FleetOpsRequest, @Body() body: any) {
    const validated = CreateMaintenancePlanSchema.parse(body);

    const res = await this.db.query(
      `INSERT INTO maintenance_plans (
         organization_id, vehicle_id, service_type, due_date, due_odometer_km, is_active
       ) VALUES ($1, $2, $3, $4, $5, true)
       RETURNING id, vehicle_id, service_type, due_date, due_odometer_km, is_active`,
      [
        req.organizationId,
        validated.vehicleId,
        validated.serviceType.trim(),
        validated.dueDate || null,
        validated.dueOdometerKm !== undefined && validated.dueOdometerKm !== null ? validated.dueOdometerKm : null,
      ]
    );

    return { data: res.rows[0] };
  }

  @Get('maintenance-work-orders')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR, RoleCode.VIEWER)
  async listWorkOrders(@Req() req: FleetOpsRequest) {
    const res = await this.db.query(
      `SELECT mwo.id, mwo.vehicle_id, v.code AS vehicle_code, mwo.plan_id,
              mwo.status, mwo.opened_at, mwo.completed_at, mwo.odometer_km,
              mwo.cost, mwo.notes
       FROM maintenance_work_orders mwo
       JOIN vehicles v ON mwo.vehicle_id = v.id
       WHERE mwo.organization_id = $1
       ORDER BY mwo.opened_at DESC`,
      [req.organizationId]
    );
    return { data: res.rows };
  }

  @Patch('maintenance-work-orders/:id')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR)
  async updateWorkOrder(
    @Req() req: FleetOpsRequest,
    @Param('id') id: string,
    @Body() body: { status?: string; notes?: string; odometerKm?: number; cost?: number }
  ) {
    const allowedTransitions: Record<string, string[]> = {
      open: ['in_progress', 'canceled'],
      in_progress: ['done', 'canceled'],
      done: [],
      canceled: [],
    };
    const allowedStatuses = ['open', 'in_progress', 'done', 'canceled'];

    return this.db.withTransaction(async (client) => {
      const current = await client.query(
        `SELECT id, status FROM maintenance_work_orders
         WHERE id = $1 AND organization_id = $2
         FOR UPDATE`,
        [id, req.organizationId]
      );

      if (current.rowCount === 0) {
        throw new NotFoundException({ code: 'NOT_FOUND', message: 'Work order not found' });
      }

      const currentStatus = current.rows[0].status;

      if (body.status) {
        if (!allowedStatuses.includes(body.status)) {
          throw new BadRequestException({
            code: 'BAD_REQUEST',
            message: `Invalid status ${body.status}`,
          });
        }
        if (!allowedTransitions[currentStatus].includes(body.status)) {
          throw new UnprocessableEntityException({
            code: 'INVALID_STATE',
            message: `Cannot transition work order from ${currentStatus} to ${body.status}`,
          });
        }
      }

      const res = await client.query(
        `UPDATE maintenance_work_orders
         SET status = COALESCE($1, status),
             notes = COALESCE($2, notes),
             odometer_km = COALESCE($3, odometer_km),
             cost = COALESCE($4, cost),
             completed_at = CASE WHEN $1 = 'done' THEN now() ELSE completed_at END,
             updated_at = now()
         WHERE id = $5 AND organization_id = $6
         RETURNING id, vehicle_id, plan_id, status, opened_at, completed_at, odometer_km, cost, notes`,
        [
          body.status || null,
          body.notes ?? null,
          body.odometerKm ?? null,
          body.cost ?? null,
          id,
          req.organizationId,
        ]
      );

      return { data: res.rows[0] };
    });
  }

  @Post('maintenance-work-orders')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR)
  async createWorkOrder(@Req() req: FleetOpsRequest, @Body() body: any) {
    const validated = CreateMaintenanceWorkOrderSchema.parse(body);

    const res = await this.db.query(
      `INSERT INTO maintenance_work_orders (
         organization_id, vehicle_id, plan_id, notes, odometer_km, cost, status
       ) VALUES ($1, $2, $3, $4, $5, $6, 'open')
       RETURNING id, vehicle_id, plan_id, status, opened_at`,
      [
        req.organizationId,
        validated.vehicleId,
        validated.planId || null,
        validated.notes || null,
        validated.odometerKm || null,
        validated.cost || null,
      ]
    );

    return { data: res.rows[0] };
  }
}

