import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import { Request, Response, NextFunction, raw } from 'express';
import crypto from 'crypto';
import { AppModule } from './app.module.js';
import { ApiExceptionFilter } from './common/api-exception.filter.js';
import { config, getAllowedOrigins } from '@fleetops/config';

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function isAllowedOrigin(origin: string | undefined, allowedOrigins: string[]): boolean {
  if (!origin) return false;
  return allowedOrigins.includes(origin);
}

function csrfProtection(allowedOrigins: string[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!UNSAFE_METHODS.has(req.method)) return next();

    // Webhook provider tidak memakai cookie sesi dan memverifikasi signature.
    if (req.path === '/api/v1/whatsapp/webhook' || req.path === '/api/v1/whatsapp/waha/webhook') return next();

    const usesBearer = req.headers.authorization?.startsWith('Bearer ');
    if (usesBearer) return next();

    const origin = req.headers.origin as string | undefined;
    const referer = req.headers.referer as string | undefined;
    const effectiveOrigin = origin || (referer ? safeOrigin(referer) : undefined);

    if (effectiveOrigin && !isAllowedOrigin(effectiveOrigin, allowedOrigins)) {
      return res.status(403).json({
        error: {
          code: 'FORBIDDEN',
          message: 'Origin is not allowed for state-changing request',
        },
      });
    }

    // Origin wajib untuk request cookie yang mengubah state, kecuali login
    // pertama (belum ada cookie CSRF). Server-to-server tanpa Origin ditolak.
    if (!effectiveOrigin && req.path !== '/api/v1/auth/login') {
      return res.status(403).json({
        error: {
          code: 'FORBIDDEN',
          message: 'Missing Origin/Referer for state-changing request',
        },
      });
    }

    if (req.path === '/api/v1/auth/login') return next();

    const cookieToken = req.cookies?.['fleetops_csrf'];
    const headerToken = req.headers['x-csrf-token'];

    if (
      typeof cookieToken !== 'string' ||
      typeof headerToken !== 'string' ||
      !constantTimeEqual(cookieToken, headerToken)
    ) {
      return res.status(403).json({
        error: {
          code: 'FORBIDDEN',
          message: 'Invalid or missing CSRF token',
        },
      });
    }

    return next();
  };
}

function safeOrigin(value: string): string | undefined {
  try {
    return new URL(value).origin;
  } catch {
    return undefined;
  }
}

function constantTimeEqual(a: string, b: string): boolean {
  const aBuf = Buffer.from(a);
  const bBuf = Buffer.from(b);
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

function securityHeaders(_req: Request, res: Response, next: NextFunction) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(self)');
  next();
}

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bodyParser: true, rawBody: true });

  const allowedOrigins = getAllowedOrigins(config);

  app.setGlobalPrefix('api/v1');
  app.use(securityHeaders);
  app.use(cookieParser());
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        // Kembalikan false (bukan error) agar permintaan tidak menghasilkan
        // 500; middleware CSRF yang memberi respons 403 yang jelas.
        return callback(null, isAllowedOrigin(origin, allowedOrigins));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key', 'If-Match', 'X-CSRF-Token'],
      maxAge: 600,
    })
  );
  // Tolak mutasi lintas-origin sebelum parser byte mentah menerima payload besar.
  app.use(csrfProtection(allowedOrigins));
  // Bukti stop dan media insiden diunggah sebagai byte mentah terautentikasi.
  app.use(
    '/api/v1/proof-uploads',
    raw({
      type: ['image/jpeg', 'image/png', 'image/webp'],
      limit: '10mb',
    })
  );
  app.use(
    '/api/v1/incidents/uploads',
    raw({
      type: ['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm'],
      limit: '50mb',
    })
  );
  app.useGlobalFilters(new ApiExceptionFilter());

  app.enableShutdownHooks();

  const port = config.PORT || 3001;
  await app.listen(port, '0.0.0.0');
  console.log(`[FleetOps API] Server running on http://127.0.0.1:${port}/api/v1`);
}

bootstrap();
