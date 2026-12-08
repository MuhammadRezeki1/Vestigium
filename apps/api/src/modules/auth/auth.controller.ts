import {
  Controller,
  Post,
  Get,
  Body,
  Req,
  Res,
  UseGuards,
  HttpCode,
  HttpException,
  HttpStatus,
  Header,
} from '@nestjs/common';
import { Response } from 'express';
import { AuthService } from './auth.service.js';
import { SessionGuard } from '../../common/session.guard.js';
import { RedisService } from '../../common/redis.service.js';
import { FleetOpsRequest } from '../../common/types.js';
import { LoginSchema, SwitchOrganizationSchema } from '@fleetops/contracts';
import { config } from '@fleetops/config';
import crypto from 'crypto';

const SESSION_MAX_AGE_MS = 7 * 24 * 3600 * 1000;

function sessionCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    maxAge: SESSION_MAX_AGE_MS,
    path: '/',
  };
}

function csrfCookieOptions() {
  return {
    httpOnly: false,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    maxAge: SESSION_MAX_AGE_MS,
    path: '/',
  };
}

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly redis: RedisService
  ) {}

  @Get('ws-ticket')
  @Header('Cache-Control', 'no-store')
  @UseGuards(SessionGuard)
  async createWebSocketTicket(@Req() req: FleetOpsRequest) {
    const sessionId = req.cookies?.['fleetops_session'];
    if (!sessionId) {
      throw new HttpException('Session cookie required', HttpStatus.UNAUTHORIZED);
    }

    const ticket = crypto.randomBytes(32).toString('base64url');
    await this.redis.client.set(`ws-ticket:${ticket}`, sessionId, 'EX', 60);
    return { data: { ticket } };
  }

  @Post('login')
  @HttpCode(200)
  async login(
    @Req() req: FleetOpsRequest,
    @Body() body: any,
    @Res({ passthrough: true }) res: Response
  ) {
    const email = typeof body?.email === 'string' ? body.email.toLowerCase().trim() : '';
    const clientKey = `${req.ip || 'unknown'}:${email || 'unknown'}`;
    const limit = await this.redis.consumeRateLimit(
      `login:${clientKey}`,
      config.LOGIN_RATE_LIMIT_PER_15_MIN,
      15 * 60
    );

    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      throw new HttpException(
        {
          code: 'RATE_LIMITED',
          message: 'Too many login attempts. Please try again later.',
          details: { retryAfterSeconds: limit.retryAfterSeconds },
        },
        HttpStatus.TOO_MANY_REQUESTS
      );
    }

    const validated = LoginSchema.parse(body);
    const result = await this.authService.login(validated);

    const csrfToken = this.authService.generateCsrfToken();

    // Session cookie tetap HttpOnly; CSRF token memakai cookie non-HttpOnly
    // agar dapat dikirim sebagai header oleh klien (double-submit cookie).
    res.cookie('fleetops_session', result.sessionId, sessionCookieOptions());
    res.cookie('fleetops_csrf', csrfToken, csrfCookieOptions());

    return {
      data: {
        user: result.user,
        activeMembership: result.activeMembership,
        memberships: result.memberships,
        csrfToken,
      },
    };
  }

  @Post('logout')
  @UseGuards(SessionGuard)
  @HttpCode(200)
  async logout(@Req() req: FleetOpsRequest, @Res({ passthrough: true }) res: Response) {
    const sessionId = req.cookies?.['fleetops_session'] || req.headers.authorization?.substring(7);
    if (sessionId) {
      await this.authService.logout(sessionId);
    }
    res.clearCookie('fleetops_session', { path: '/' });
    res.clearCookie('fleetops_csrf', { path: '/' });
    return { data: { success: true } };
  }

  @Post('switch-organization')
  @UseGuards(SessionGuard)
  @HttpCode(200)
  async switchOrganization(
    @Req() req: FleetOpsRequest,
    @Body() body: any,
    @Res({ passthrough: true }) res: Response
  ) {
    const validated = SwitchOrganizationSchema.parse(body);
    const sessionId = req.cookies?.['fleetops_session'] || req.headers.authorization?.substring(7);
    const result = await this.authService.switchOrganization(
      req.user!.id,
      sessionId!,
      validated
    );

    const csrfToken = this.authService.generateCsrfToken();
    res.cookie('fleetops_session', result.sessionId, sessionCookieOptions());
    res.cookie('fleetops_csrf', csrfToken, csrfCookieOptions());

    return { data: { activeMembership: result.activeMembership, csrfToken } };
  }
}

@Controller('me')
export class MeController {
  constructor(private readonly authService: AuthService) {}

  @Get()
  @UseGuards(SessionGuard)
  async getMe(@Req() req: FleetOpsRequest) {
    const result = await this.authService.getMe(req.user!.id, req.organizationId!);
    return { data: result };
  }
}
