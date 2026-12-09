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
  ParseUUIDPipe,
} from '@nestjs/common';
import argon2 from 'argon2';
import { SessionGuard } from '../../common/session.guard.js';
import { RolesGuard, Roles } from '../../common/roles.guard.js';
import { RoleCode, RegisterMemberSchema, UpdateMemberPhoneSchema } from '@fleetops/contracts';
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
    @Body() body: unknown
  ) {
    const parsed = RegisterMemberSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException({ code: 'VALIDATION_ERROR', issues: parsed.error.issues });
    const data = parsed.data;
    const passwordHash = await argon2.hash(data.password);
    try {
      return await this.db.withTransaction(async (client) => {
        const role = await client.query('SELECT id FROM roles WHERE code = $1', [data.roleCode]);
        if (!role.rows[0]) throw new BadRequestException({ code: 'BAD_REQUEST', message: 'Peran tidak dikenal' });
        const user = await client.query(
          `INSERT INTO users (name, email, password_hash, phone_e164, is_active)
           VALUES ($1, $2, $3, $4, true) RETURNING id`,
          [data.name, data.email, passwordHash, data.phone || null]
        );
        const member = await client.query(
          `INSERT INTO memberships (organization_id, user_id, role_id, status)
           VALUES ($1, $2, $3, 'active') RETURNING id`,
          [req.organizationId, user.rows[0].id, role.rows[0].id]
        );
        return { data: { id: member.rows[0].id, userId: user.rows[0].id, email: data.email, name: data.name, roleCode: data.roleCode } };
      });
    } catch (error: any) {
      if (error?.code === '23505') throw new ConflictException({ code: 'CONFLICT', message: 'Email sudah terdaftar. Gunakan akun yang berbeda.' });
      throw error;
    }
  }

  @Patch(':id/phone')
  @Roles(RoleCode.ADMIN)
  async updatePhone(@Req() req: FleetOpsRequest, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const parsed = UpdateMemberPhoneSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException({ code: 'VALIDATION_ERROR', issues: parsed.error.issues });
    try {
      return await this.db.withTransaction(async (client) => {
        const member = await client.query(
          `SELECT m.user_id, u.phone_e164
           FROM memberships m JOIN users u ON u.id = m.user_id
           WHERE m.id = $1 AND m.organization_id = $2 FOR UPDATE OF u`,
          [id, req.organizationId]
        );
        if (!member.rows[0]) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Pengguna tidak ditemukan dalam organisasi' });
        const userId = member.rows[0].user_id as string;
        const otherMemberships = await client.query('SELECT count(*)::int AS total FROM memberships WHERE user_id = $1', [userId]);
        if (otherMemberships.rows[0].total > 1) throw new ConflictException({ code: 'MULTI_ORG_USER', message: 'Nomor akun lintas organisasi tidak dapat diubah oleh Admin organisasi' });
        if (member.rows[0].phone_e164 !== parsed.data.phoneE164) {
          await client.query('UPDATE users SET phone_e164 = $1, updated_at = now() WHERE id = $2', [parsed.data.phoneE164, userId]);
          await client.query(
            `UPDATE report_recipients SET opted_out_at = now()
             WHERE organization_id = $1 AND recipient_membership_id = $2
               AND phone_e164_consented <> $3 AND opted_out_at IS NULL`,
            [req.organizationId, id, parsed.data.phoneE164]
          );
        }
        return { data: { id, phoneE164: parsed.data.phoneE164, consentRequiresRenewal: member.rows[0].phone_e164 !== parsed.data.phoneE164 } };
      });
    } catch (error: any) {
      if (error?.code === '23505') throw new ConflictException({ code: 'PHONE_ALREADY_USED', message: 'Nomor sudah digunakan akun lain' });
      throw error;
    }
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
