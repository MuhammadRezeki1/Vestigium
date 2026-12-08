import {
  Injectable,
  UnauthorizedException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import argon2 from 'argon2';
import crypto from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import { DatabaseService } from '../../common/database.service.js';
import { RedisService } from '../../common/redis.service.js';
import { LoginDto, SwitchOrganizationDto } from '@fleetops/contracts';

@Injectable()
export class AuthService {
  constructor(
    private readonly db: DatabaseService,
    private readonly redis: RedisService
  ) {}

  async login(dto: LoginDto) {
    const userRes = await this.db.query(
      `SELECT id, name, email, phone_e164, password_hash, is_active
       FROM users WHERE email = $1`,
      [dto.email.toLowerCase().trim()]
    );

    if (userRes.rowCount === 0) {
      throw new UnauthorizedException({
        code: 'UNAUTHENTICATED',
        message: 'Invalid email or password',
      });
    }

    const user = userRes.rows[0];
    if (!user.is_active) {
      throw new UnauthorizedException({
        code: 'UNAUTHENTICATED',
        message: 'User account is deactivated',
      });
    }

    const passwordMatches = await argon2.verify(user.password_hash, dto.password).catch(() => false);
    if (!passwordMatches) {
      throw new UnauthorizedException({
        code: 'UNAUTHENTICATED',
        message: 'Invalid email or password',
      });
    }

    // Load user's memberships
    const memberRes = await this.db.query(
      `SELECT 
         m.id, m.organization_id, m.user_id, m.role_id, m.status,
         r.code AS role_code, r.name AS role_name,
         o.name AS organization_name, o.timezone
       FROM memberships m
       JOIN roles r ON m.role_id = r.id
       JOIN organizations o ON m.organization_id = o.id
       WHERE m.user_id = $1 AND m.status = 'active'
       ORDER BY CASE r.code
         WHEN 'admin' THEN 0
         WHEN 'operator' THEN 1
         WHEN 'driver' THEN 2
         ELSE 3
       END, m.created_at ASC, m.id ASC`,
      [user.id]
    );

    if (memberRes.rowCount === 0) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'No active organization memberships assigned to this user',
      });
    }

    const memberships = memberRes.rows.map((row: any) => ({
      id: row.id,
      organizationId: row.organization_id,
      organizationName: row.organization_name,
      timezone: row.timezone,
      roleCode: row.role_code,
      roleName: row.role_name,
      status: row.status,
    }));

    // Prefer the user's most capable active membership when no organization is selected yet.
    const activeMembership = memberships[0];
    const sessionId = uuidv4();

    await this.redis.setSession(sessionId, {
      userId: user.id,
      activeOrganizationId: activeMembership.organizationId,
    });

    return {
      sessionId,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        phoneE164: user.phone_e164,
      },
      activeMembership,
      memberships,
    };
  }

  generateCsrfToken(): string {
    return crypto.randomBytes(32).toString('base64url');
  }

  async logout(sessionId: string) {
    if (sessionId) {
      await this.redis.deleteSession(sessionId);
    }
  }

  async switchOrganization(userId: string, sessionId: string, dto: SwitchOrganizationDto) {
    const memberRes = await this.db.query(
      `SELECT 
         m.id, m.organization_id, m.user_id, m.role_id, m.status,
         r.code AS role_code, r.name AS role_name,
         o.name AS organization_name, o.timezone
       FROM memberships m
       JOIN roles r ON m.role_id = r.id
       JOIN organizations o ON m.organization_id = o.id
       WHERE m.user_id = $1 AND m.organization_id = $2`,
      [userId, dto.organizationId]
    );

    if (memberRes.rowCount === 0) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'Organization membership not found',
      });
    }

    const membership = memberRes.rows[0];
    if (membership.status !== 'active') {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'Membership in target organization is suspended',
      });
    }

    // Rotasi session ID saat konteks organisasi berubah. Session lama dihapus
    // agar token yang mungkin bocor dari konteks sebelumnya tidak dapat dipakai.
    const rotatedSessionId = uuidv4();
    await this.redis.setSession(rotatedSessionId, {
      userId,
      activeOrganizationId: dto.organizationId,
    });
    if (sessionId) {
      await this.redis.deleteSession(sessionId);
    }

    return {
      sessionId: rotatedSessionId,
      activeMembership: {
        id: membership.id,
        organizationId: membership.organization_id,
        organizationName: membership.organization_name,
        timezone: membership.timezone,
        roleCode: membership.role_code,
        roleName: membership.role_name,
        status: membership.status,
      },
    };
  }

  async getMe(userId: string, activeOrgId: string) {
    const userRes = await this.db.query(
      'SELECT id, name, email, phone_e164, is_active FROM users WHERE id = $1',
      [userId]
    );
    const user = userRes.rows[0];

    const memberRes = await this.db.query(
      `SELECT 
         m.id, m.organization_id, m.user_id, m.role_id, m.status,
         r.code AS role_code, r.name AS role_name,
         o.name AS organization_name, o.timezone
       FROM memberships m
       JOIN roles r ON m.role_id = r.id
       JOIN organizations o ON m.organization_id = o.id
       WHERE m.user_id = $1
       ORDER BY m.created_at ASC, m.id ASC`,
      [userId]
    );

    const memberships = memberRes.rows.map((row: any) => ({
      id: row.id,
      organizationId: row.organization_id,
      organizationName: row.organization_name,
      timezone: row.timezone,
      roleCode: row.role_code,
      roleName: row.role_name,
      status: row.status,
    }));

    const activeMembership =
      memberships.find((m: any) => m.organizationId === activeOrgId) || memberships[0];

    return {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        phoneE164: user.phone_e164,
      },
      activeMembership,
      memberships,
    };
  }
}
