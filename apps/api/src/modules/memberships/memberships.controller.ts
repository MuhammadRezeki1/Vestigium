import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Param,
  Req,
  UseGuards,
  ConflictException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import argon2 from 'argon2';
import { SessionGuard } from '../../common/session.guard.js';
import { RolesGuard, Roles } from '../../common/roles.guard.js';
import { RoleCode } from '@fleetops/contracts';
import { FleetOpsRequest } from '../../common/types.js';
import { DatabaseService } from '../../common/database.service.js';

@Controller('memberships')
@UseGuards(SessionGuard, RolesGuard)
export class MembershipsController {
  constructor(private readonly db: DatabaseService) {}

  @Get()
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR, RoleCode.VIEWER)
  async list(@Req() req: FleetOpsRequest) {
    const res = await this.db.query(
      `SELECT 
         m.id, m.organization_id, m.user_id, m.role_id, m.status, m.created_at,
         u.name AS user_name, u.email AS user_email, u.phone_e164 AS user_phone,
         r.code AS role_code, r.name AS role_name
       FROM memberships m
       JOIN users u ON m.user_id = u.id
       JOIN roles r ON m.role_id = r.id
       WHERE m.organization_id = $1
       ORDER BY m.created_at ASC`,
      [req.organizationId]
    );

    return {
      data: res.rows.map((r: any) => ({
        id: r.id,
        organizationId: r.organization_id,
        userId: r.user_id,
        userName: r.user_name,
        userEmail: r.user_email,
        userPhone: r.user_phone,
        roleId: r.role_id,
        roleCode: r.role_code,
        roleName: r.role_name,
        status: r.status,
        createdAt: r.created_at,
      })),
    };
  }

  @Post()
  @Roles(RoleCode.ADMIN)
  async create(
    @Req() req: FleetOpsRequest,
    @Body() body: {
      email: string;
      roleCode: RoleCode;
      name?: string;
      password?: string;
      phone?: string;
    }
  ) {
    const email = body.email?.toLowerCase().trim();
    if (!email) {
      throw new BadRequestException({ code: 'BAD_REQUEST', message: 'email is required' });
    }
    const rawPassword = body.password?.trim();
    if (!rawPassword || rawPassword.length < 8) {
      throw new BadRequestException({
        code: 'BAD_REQUEST',
        message: 'password min 8 characters is required for new/existing member credentials',
      });
    }
    const passwordHash = await argon2.hash(rawPassword);
    const phone = body.phone?.trim() || null;

    // Find or create user
    let userRes = await this.db.query('SELECT id FROM users WHERE email = $1', [email]);
    let userId: string;

    if (userRes.rowCount === 0) {
      const newUser = await this.db.query(
        `INSERT INTO users (name, email, password_hash, phone_e164, is_active)
         VALUES ($1, $2, $3, $4, true)
         RETURNING id`,
        [body.name?.trim() || email.split('@')[0], email, passwordHash, phone]
      );
      userId = newUser.rows[0].id;
    } else {
      userId = userRes.rows[0].id;
      // Update password and phone if provided
      if (body.password) {
        await this.db.query(
          `UPDATE users SET password_hash = $1, phone_e164 = COALESCE($2, phone_e164), name = COALESCE($3, name), updated_at = now() WHERE id = $4`,
          [passwordHash, phone, body.name?.trim() || null, userId]
        );
      }
    }

    const roleRes = await this.db.query('SELECT id FROM roles WHERE code = $1', [body.roleCode]);
    if (roleRes.rowCount === 0) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Role not found' });
    }
    const roleId = roleRes.rows[0].id;

    const memberRes = await this.db.query(
      `INSERT INTO memberships (organization_id, user_id, role_id, status)
       VALUES ($1, $2, $3, 'active')
       ON CONFLICT (organization_id, user_id) DO UPDATE SET role_id = EXCLUDED.role_id, status = 'active', updated_at = now()
       RETURNING id`,
      [req.organizationId, userId, roleId]
    );

    return {
      data: {
        id: memberRes.rows[0].id,
        userId,
        email,
        name: body.name || email.split('@')[0],
        roleCode: body.roleCode,
      },
    };
  }

  @Patch(':id')
  @Roles(RoleCode.ADMIN)
  async update(
    @Req() req: FleetOpsRequest,
    @Param('id') id: string,
    @Body() body: { roleCode?: RoleCode; status?: 'active' | 'suspended' }
  ) {
    if (body.roleCode) {
      const roleRes = await this.db.query('SELECT id FROM roles WHERE code = $1', [body.roleCode]);
      if (roleRes.rowCount === 0) {
        throw new NotFoundException({ code: 'NOT_FOUND', message: 'Role not found' });
      }
      await this.db.query(
        `UPDATE memberships 
         SET role_id = $1, updated_at = now() 
         WHERE id = $2 AND organization_id = $3`,
        [roleRes.rows[0].id, id, req.organizationId]
      );
    }

    if (body.status) {
      await this.db.query(
        `UPDATE memberships 
         SET status = $1, updated_at = now() 
         WHERE id = $2 AND organization_id = $3`,
        [body.status, id, req.organizationId]
      );
    }

    return { data: { success: true } };
  }
}
