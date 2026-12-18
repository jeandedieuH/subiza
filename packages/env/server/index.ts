import { createEnv } from '@t3-oss/env-core'
import { z } from 'zod'

// Accepts strict boolean-ish strings ('true'/'1'/'false'/'0') so typos fail fast.
const booleanFlagSchema = z.union([
  z.boolean(),
  z
    .string()
    .transform((value) => value.trim().toLowerCase())
    .refine((value) => ['true', '1', 'false', '0'].includes(value), {
      message: 'Boolean environment flags must be true, false, 1, or 0'
    })
    .transform((value) => value === 'true' || value === '1')
])

const previousKeysSchema = z
  .string()
  .optional()
  .default('')
  .refine(
    (raw) => {
      const trimmed = raw.trim()
      if (!trimmed) return true
      return trimmed
        .split(',')
        .map((entry) => entry.trim())
        .filter(Boolean)
        .every((entry) => /^[a-zA-Z0-9_-]+:[0-9a-fA-F]{64}$/.test(entry))
    },
    { message: 'SUBIZA_ENCRYPTION_KEYS_PREVIOUS entries must use "<version>:<64-hex>" format' }
  )

const httpEndpointSchema = z.url().refine((raw) => {
  try {
    const u = new URL(raw)
    return u.protocol === 'http:' || u.protocol === 'https:'
  } catch {
    return false
  }
}, 'URL must use http:// or https://')

/**
 * Server environment schema for @subiza/server (Elysia/Bun).
 * Secrets must stay server-only — never expose these to client bundles.
 */
const serverSchema = {
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  HOST: z.string().min(1).default('0.0.0.0'),
  APP_URL: httpEndpointSchema.default('http://localhost:3001'),
  PLATFORM_URL: httpEndpointSchema.default('http://localhost:3000'),
  ADMIN_URL: httpEndpointSchema.default('http://localhost:3004'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  DATABASE_ADMIN_URL: z.string().min(1).optional(),
  AUTO_MIGRATE: booleanFlagSchema.default(true),
  SUBIZA_ENCRYPTION_KEY: z
    .string()
    .regex(
      /^(?:[a-zA-Z0-9_-]+:)?[0-9a-fA-F]{64}$/,
      'SUBIZA_ENCRYPTION_KEY must be a 64-character hex string (optionally prefixed with "<version>:")'
    ),
  SUBIZA_ENCRYPTION_KEY_VERSION: z
    .string()
    .regex(/^[a-zA-Z0-9_-]+$/)
    .optional(),
  SUBIZA_ENCRYPTION_KEYS_PREVIOUS: previousKeysSchema,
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
  SLACK_CLIENT_ID: z.string().min(1).optional(),
  SLACK_CLIENT_SECRET: z.string().min(1).optional(),
  SLACK_SIGNING_SECRET: z.string().min(1).optional(),
  LINEAR_CLIENT_ID: z.string().min(1).optional(),
  LINEAR_CLIENT_SECRET: z.string().min(1).optional(),
  GMAIL_CLIENT_ID: z.string().min(1).optional(),
  GMAIL_CLIENT_SECRET: z.string().min(1).optional(),
  MICROSOFT_CLIENT_ID: z.string().min(1).optional(),
  MICROSOFT_CLIENT_SECRET: z.string().min(1).optional(),
  MICROSOFT_TENANT_ID: z.string().min(1).optional(),
  SUBIZA_ROLE: z.string().default('all'),
  PUBSUB_DRIVER: z.enum(['postgres', 'valkey']).default('postgres'),
  VALKEY_URL: z.string().min(1).default('redis://localhost:6379'),
  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  STORAGE_LOCAL_DIR: z.string().min(1).default('./data/uploads'),
  S3_ENDPOINT: httpEndpointSchema.optional(),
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
  SUBIZA_MIGRATIONS_DIR: z.string().min(1).optional(),
  SUBIZA_EXPOSE_DOCS: booleanFlagSchema.default(false),
  METRICS_BEARER_TOKEN: z.string().min(16).optional(),
  TRUST_PROXY_HEADERS: booleanFlagSchema.default(false),
  OTEL_EXPORTER_OTLP_ENDPOINT: httpEndpointSchema.optional(),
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
  MAIL_FROM: z.email().optional(),
  // Optional Web Push VAPID keys for desktop push notifications
  VAPID_PUBLIC_KEY: z.string().min(1).optional(),
  VAPID_PRIVATE_KEY: z.string().min(1).optional(),
  VAPID_SUBJECT: z.string().min(1).optional(),
  // Optional billing configuration for /ee cloud billing.
  // Polar card/global payments. Product IDs are environment-specific and intentionally not hard-coded.
  POLAR_ACCESS_TOKEN: z.string().min(1).optional(),
  POLAR_WEBHOOK_SECRET: z.string().min(1).optional(),
  POLAR_API_BASE_URL: httpEndpointSchema.default('https://api.polar.sh'),
  POLAR_PRODUCT_STARTER_MONTHLY: z.string().min(1).optional(),
  POLAR_PRODUCT_STARTER_ANNUAL: z.string().min(1).optional(),
  POLAR_PRODUCT_GROWTH_MONTHLY: z.string().min(1).optional(),
  POLAR_PRODUCT_GROWTH_ANNUAL: z.string().min(1).optional(),
  POLAR_PRODUCT_SCALE_MONTHLY: z.string().min(1).optional(),
  POLAR_PRODUCT_SCALE_ANNUAL: z.string().min(1).optional(),
  POLAR_PRODUCT_CREDITS_500: z.string().min(1).optional(),
  POLAR_PRODUCT_CREDITS_1000: z.string().min(1).optional(),
  POLAR_PRODUCT_CREDITS_2500: z.string().min(1).optional(),
  // Flutterwave direct mobile-money charges. There is intentionally no webhook secret:
  // payment state is hardened through server-side transaction verification and reconciliation.
  FLUTTERWAVE_SECRET_KEY: z.string().min(1).optional(),
  FLUTTERWAVE_API_BASE_URL: httpEndpointSchema.default('https://api.flutterwave.com')
} as const

/**
 * Validate the server environment. Defaults to process.env but accepts an
 * override so tests can validate isolated configurations.
 */
export function parseEnv(raw: Record<string, string | undefined> = process.env) {
  const parsed = createEnv({
    server: serverSchema,
    runtimeEnv: raw,
    emptyStringAsUndefined: true
  })

  if (
    parsed.STORAGE_DRIVER === 's3' &&
    (!parsed.S3_ENDPOINT || !parsed.S3_BUCKET || !parsed.S3_ACCESS_KEY || !parsed.S3_SECRET_KEY)
  ) {
    throw new Error(
      'STORAGE_DRIVER=s3 requires S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY, and S3_SECRET_KEY'
    )
  }

  if (Boolean(parsed.GOOGLE_CLIENT_ID) !== Boolean(parsed.GOOGLE_CLIENT_SECRET)) {
    throw new Error(
      'GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must both be set when using Google OAuth'
    )
  }

  if (Boolean(parsed.GITHUB_CLIENT_ID) !== Boolean(parsed.GITHUB_CLIENT_SECRET)) {
    throw new Error(
      'GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET must both be set when using GitHub OAuth'
    )
  }

  for (const [id, secret, label] of [
    ['SLACK_CLIENT_ID', 'SLACK_CLIENT_SECRET', 'Slack'],
    ['LINEAR_CLIENT_ID', 'LINEAR_CLIENT_SECRET', 'Linear'],
    ['GMAIL_CLIENT_ID', 'GMAIL_CLIENT_SECRET', 'Gmail'],
    ['MICROSOFT_CLIENT_ID', 'MICROSOFT_CLIENT_SECRET', 'Microsoft']
  ] as const) {
    if (Boolean(parsed[id]) !== Boolean(parsed[secret])) {
      throw new Error(`${id} and ${secret} must both be set when using ${label} OAuth`)
    }
  }

  return parsed
}

export type AppEnv = ReturnType<typeof parseEnv>
