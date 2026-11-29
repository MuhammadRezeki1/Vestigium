import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
  ForbiddenException,
} from '@nestjs/common';
import { RedisService } from './redis.service.js';
import { DatabaseService } from './database.service.js';
import { FleetOpsRequest } from './types.js';
import { RoleCode } from '@fleetops/contracts';

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly redisService: RedisService,
    private readonly db: DatabaseService
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<FleetOpsRequest>();

    // Support cookie or Bearer authorization header
    let sessionId = req.cookies?.['fleetops_session'];
    if (!sessionId && req.headers.authorization?.startsWith('Bearer ')) {
      sessionId = req.headers.authorization.substring(7).trim();
    }

    if (!sessionId) {
      throw new UnauthorizedException({
        code: 'UNAUTHENTICATED',
        message: 'Authentication session required',
      });
    }

    const sessionData = await this.redisService.getSession(sessionId);
    if (!sessionData) {
      throw new UnauthorizedException({
        code: 'UNAUTHENTICATED',
        message: 'Invalid or expired session',
      });
    }

    // Verify user is active
    const userRes = await this.db.query(
      'SELECT id, name, email, phone_e164, is_active FROM users WHERE id = $1',
      [sessionData.userId]
    );

    if (userRes.rowCount === 0 || !userRes.rows[0].is_active) {
      await this.redisService.deleteSession(sessionId);
      throw new UnauthorizedException({
        code: 'UNAUTHENTICATED',
        message: 'User account is inactive or disabled',
      });
    }

    const user = userRes.rows[0];

    // Load active membership with role and org
    const memberRes = await this.db.query(
      `SELECT 
         m.id, m.organization_id, m.user_id, m.role_id, m.status,
         r.code AS role_code,
         o.name AS organization_name, o.timezone
       FROM memberships m
       JOIN roles r ON m.role_id = r.id
       JOIN organizations o ON m.organization_id = o.id
       WHERE m.user_id = $1 AND m.organization_id = $2`,
      [sessionData.userId, sessionData.activeOrganizationId]
    );

    if (memberRes.rowCount === 0) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'No active membership found for current organization',
      });
    }

    const membership = memberRes.rows[0];
    if (membership.status !== 'active') {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'Membership in this organization is suspended',
      });
    }

    req.user = {
      id: user.id,
      name: user.name,
      email: user.email,
      phoneE164: user.phone_e164,
      isActive: user.is_active,
    };

    req.membership = {
      id: membership.id,
      organizationId: membership.organization_id,
      userId: membership.user_id,
      roleId: membership.role_id,
      roleCode: membership.role_code as RoleCode,
      status: membership.status,
      organizationName: membership.organization_name,
      timezone: membership.timezone,
    };

    req.organizationId = membership.organization_id;

    return true;
  }
}

