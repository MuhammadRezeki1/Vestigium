import { z } from 'zod';
import dotenv from 'dotenv';
import path from 'path';

// Load .env from workspace root if present
dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const ConfigSchema = z.object({
  APP_ENV: z.enum(['local', 'demo', 'staging', 'production']).default('local'),
  APP_BASE_URL: z.string().url().default('http://localhost:3030'),
  API_PUBLIC_BASE_URL: z.string().url().default('http://localhost:3001'),
  PORT: z.coerce.number().default(3001),
  DATABASE_URL: z.string().min(1).default('postgresql://fleetops:fleetops_password@127.0.0.1:5435/fleetops_db'),
  REDIS_URL: z.string().min(1).default('redis://127.0.0.1:6385'),
  SESSION_SECRET: z.string().min(16).default('dev_session_secret_change_in_production_min_32_chars_long'),
  GPS_STALE_SECONDS: z.coerce.number().default(120),
  // `local` menyimpan objek privat di disk (default demo/CI tanpa MinIO).
  // `s3` memakai MinIO/S3 compatible endpoint untuk deployment.
  OBJECT_STORAGE_PROVIDER: z.enum(['local', 's3']).default('local'),
  OBJECT_STORAGE_LOCAL_DIR: z.string().optional().default(''),
  OBJECT_STORAGE_ENDPOINT: z.string().default('http://localhost:9005'),
  OBJECT_STORAGE_BUCKET: z.string().default('fleetops-proofs'),
  OBJECT_STORAGE_REGION: z.string().default('us-east-1'),
  OBJECT_STORAGE_FORCE_PATH_STYLE: z.enum(['true', 'false']).default('true').transform((value) => value === 'true'),
  OBJECT_STORAGE_ACCESS_KEY: z.string().default('minioadmin'),
  OBJECT_STORAGE_SECRET_KEY: z.string().default('minioadmin'),
  WA_PROVIDER: z.enum(['mock', 'meta', 'waha']).default('mock'),
  WAHA_BASE_URL: z.string().default(''),
  WAHA_API_KEY: z.string().default(''),
  WAHA_SESSION: z.string().default('default'),
  WAHA_MANAGER_ORG_ID: z.string().default(''),
  WAHA_WEBHOOK_HMAC_KEY: z.string().default(''),
  AI_ENCRYPTION_KEY: z.string().default(''),
  NINE_ROUTER_BASE_URL: z.string().url().default('https://9router.com'),
  WHATSAPP_PHONE_NUMBER_ID: z.string().default('mock_phone_number_id'),
  WHATSAPP_ACCESS_TOKEN: z.string().default('mock_access_token'),
  WHATSAPP_WEBHOOK_VERIFY_TOKEN: z.string().default('fleetops_webhook_secret_token'),
  WHATSAPP_APP_SECRET: z.string().default('fleetops_app_secret'),
  WHATSAPP_TEMPLATE_NAME: z.string().default('fleetops_daily_report_v1'),
  MAP_TILE_STYLE_URL: z.string().default('https://demotiles.maplibre.org/style.json'),
  GEOCODING_BASE_URL: z.string().url().optional(),
  // Daftar origin tambahan yang diizinkan (dipisah koma). Origin utama selalu
  // diambil dari APP_BASE_URL. Pada production jangan mengandalkan localhost.
  CORS_ALLOWED_ORIGINS: z.string().optional().default(''),
  // Batas rate limit. Format angka per menit untuk endpoint sensitif.
  LOGIN_RATE_LIMIT_PER_15_MIN: z.coerce.number().int().positive().default(10),
  GPS_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(120),
});

export type Config = z.infer<typeof ConfigSchema>;

/**
 * Origin yang boleh melakukan request browser. Nilai selalu dinormalisasi ke
 * origin (tanpa path) dan hanya berisi skema+host+port yang eksplisit.
 */
export function getAllowedOrigins(cfg: Config = config): string[] {
  const origins = new Set<string>();

  const addOrigin = (value: string | undefined | null) => {
    if (!value) return;
    try {
      const url = new URL(value);
      origins.add(url.origin);
    } catch {
      // Abaikan nilai yang bukan URL absolut; konfigurasi divalidasi di schema.
    }
  };

  addOrigin(cfg.APP_BASE_URL);
  addOrigin(cfg.API_PUBLIC_BASE_URL);

  for (const raw of cfg.CORS_ALLOWED_ORIGINS.split(',')) {
    addOrigin(raw.trim());
  }

  // Hanya lingkungan non-production yang boleh memakai origin loopback.
  // Ini menjaga demo lokal tetap berjalan tanpa membuka production.
  if (cfg.APP_ENV !== 'production') {
    origins.add('http://localhost:3000');
    origins.add('http://localhost:3030');
    origins.add('http://localhost:3001');
    origins.add('http://127.0.0.1:3000');
    origins.add('http://127.0.0.1:3030');
    origins.add('http://127.0.0.1:3001');
  }

  return Array.from(origins);
}

export function loadConfig(overrides?: Partial<Config>): Config {
  const parsed = ConfigSchema.safeParse({ ...process.env, ...overrides });
  if (!parsed.success) {
    console.error('Invalid configuration:', parsed.error.format());
    throw new Error('Invalid environment configuration');
  }
  return parsed.data;
}

export const config = loadConfig();
