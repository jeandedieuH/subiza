import { createEnv } from '@t3-oss/env-core'
import { z } from 'zod'

// Accepts boolean-ish strings ('true'/'1') so flags can be toggled from plain .env files.
const booleanFlagSchema = z.union([z.boolean(), z.string()]).transform((value) => {
  if (typeof value === 'boolean') return value
  return value.trim().toLowerCase() === 'true' || value.trim() === '1'
})

/**
 * Server environment schema for @subiza/server (Elysia/Bun).
 * Secrets must stay server-only — never expose these to client bundles.
 */
const serverSchema = {
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  HOST: z.string().min(1).default('0.0.0.0'),
  APP_URL: z.url().default('http://localhost:3001'),
  PLATFORM_URL: z.url().default('http://localhost:3000'),
  ADMIN_URL: z.url().default('http://localhost:3004'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  DATABASE_ADMIN_URL: z.string().min(1).optional(),
  AUTO_MIGRATE: booleanFlagSchema.default(true),
  SUBIZA_ENCRYPTION_KEY: z
    .string()
    .regex(
      /^[0-9a-fA-F]{64}$/,
      'SUBIZA_ENCRYPTION_KEY must be a 64-character hex string (32 bytes)'
    ),
  SUBIZA_ENCRYPTION_KEYS_PREVIOUS: z.string().optional().default(''),
  BETTER_AUTH_SECRET: z.string().min(32, 'BETTER_AUTH_SECRET must be at least 32 characters'),
  // `self-hosted`: single-owner first-run wizard, public sign-up closed (invite-only).
  // `cloud`: open self-serve sign-up with mandatory email verification.
  SUBIZA_DEPLOYMENT_MODE: z.enum(['self-hosted', 'cloud']).default('self-hosted'),
  // Cloud only: how many workspaces a single user may own. Billing tiers can override later.
  MAX_OWNED_WORKSPACES: z.coerce.number().int().min(1).max(100).default(3),
  // Social sign-in providers are enabled only when both id and secret are present.
  GOOGLE_CLIENT_ID: z.string().min(1).optional(),
  GOOGLE_CLIENT_SECRET: z.string().min(1).optional(),
  GITHUB_CLIENT_ID: z.string().min(1).optional(),
  GITHUB_CLIENT_SECRET: z.string().min(1).optional(),
  SUBIZA_ROLE: z.string().default('all'),
  PUBSUB_DRIVER: z.enum(['postgres', 'valkey']).default('postgres'),
  VALKEY_URL: z.string().min(1).default('redis://localhost:6379'),
  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  STORAGE_LOCAL_DIR: z.string().min(1).default('./data/uploads'),
  S3_ENDPOINT: z.url().optional(),
  S3_BUCKET: z.string().min(1).optional(),
  S3_REGION: z.string().min(1).default('auto'),
  S3_ACCESS_KEY: z.string().min(1).optional(),
  S3_SECRET_KEY: z.string().min(1).optional(),
  UPLOAD_MAX_BYTES: z.coerce
    .number()
    .int()
    .min(1024)
    .default(10 * 1024 * 1024),
  SUBIZA_SSRF_ALLOWLIST: z.string().optional().default(''),
  SUBIZA_LICENSE_KEY: z.string().optional(),
  // Cloud-managed Vercel AI Gateway key fallback (DB-encrypted key takes precedence)
  AI_GATEWAY_API_KEY: z.string().min(1).optional(),
  // Comma-separated email allowlist for bootstrapping platform super-admins
  ADMIN_ALLOWLIST_EMAILS: z.string().optional().default(''),
  ADMIN_REQUIRE_2FA: booleanFlagSchema.default(false),
  // Transactional email delivery:
  // - `cloud` always uses Emailit (`EMAILIT_API_KEY`)
  // - `self-hosted` chooses between `smtp` (default) and `resend` (`RESEND_API_KEY`) via `MAIL_DRIVER`
  MAIL_DRIVER: z.enum(['smtp', 'resend']).default('smtp'),
  EMAILIT_API_KEY: z.string().min(1).optional(),
  RESEND_API_KEY: z.string().min(1).optional(),
  SMTP_HOST: z.string().min(1).optional(),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  SMTP_SECURE: booleanFlagSchema.default(false),
  SMTP_USER: z.string().min(1).optional(),
  SMTP_PASSWORD: z.string().min(1).optional(),
  MAIL_FROM: z.email().optional()
} as const

/**
 * Validate the server environment. Defaults to process.env but accepts an
 * override so tests can validate isolated configurations.
 */
export function parseEnv(raw: Record<string, string | undefined> = process.env) {
  return createEnv({
    server: serverSchema,
    runtimeEnv: raw,
    emptyStringAsUndefined: true
  })
}

export type AppEnv = ReturnType<typeof parseEnv>
