import { Pool } from 'pg'
import { runMigrations } from './migrate'

const connectionString = process.env.DATABASE_ADMIN_URL ?? process.env.DATABASE_URL
if (!connectionString) {
  console.error('DATABASE_ADMIN_URL or DATABASE_URL must be set to run migrations')
  process.exit(1)
}

const pool = new Pool({ connectionString, max: 2 })

try {
  await runMigrations({ adminPool: pool })
  console.log('Subiza database migrations applied successfully')
} finally {
  await pool.end()
}
