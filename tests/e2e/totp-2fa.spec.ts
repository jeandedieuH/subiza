import { createHmac } from 'node:crypto'
import { expect, test } from '@playwright/test'

const hasServer = Boolean(process.env.E2E_BASE_URL || process.env.DATABASE_URL)

function generateTotp(base32Secret: string): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let bits = ''
  for (const ch of base32Secret.replace(/=+$/g, '').toUpperCase()) {
    const idx = alphabet.indexOf(ch)
    if (idx !== -1) bits += idx.toString(2).padStart(5, '0')
  }
  const bytes: number[] = []
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(Number.parseInt(bits.slice(i, i + 8), 2))
  }
  const counter = Math.floor(Date.now() / 1000 / 30)
  const msg = Buffer.alloc(8)
  msg.writeBigUInt64BE(BigInt(counter))
  const hmac = createHmac('sha1', Buffer.from(bytes)).update(msg).digest()
  const offset = (hmac[hmac.length - 1] ?? 0) & 0x0f
  const code =
    (((hmac[offset] ?? 0) & 0x7f) << 24) |
    (((hmac[offset + 1] ?? 0) & 0xff) << 16) |
    (((hmac[offset + 2] ?? 0) & 0xff) << 8) |
    ((hmac[offset + 3] ?? 0) & 0xff)
  return String(code % 1_000_000).padStart(6, '0')
}

test.describe('TOTP 2FA Enrollment & Login Gate E2E', () => {
  test.skip(!hasServer, 'Requires running Subiza server + Postgres (E2E_BASE_URL)')

  test('user enables TOTP 2FA on /settings/security and completes 2FA login challenge', async ({
    page
  }) => {
    const email = process.env.E2E_ADMIN_EMAIL ?? 'e2e@subiza.dev'
    const password = process.env.E2E_ADMIN_PASSWORD ?? 'SuperSecurePassword123!'

    await page.goto('/')
    await page.getByLabel('Email').fill(email)
    await page.getByLabel('Password').fill(password)
    await page.getByRole('button', { name: 'Continue' }).click()

    await page.goto('/settings/security')
    await expect(page.getByText('Account Security')).toBeVisible()

    await page.getByLabel('Confirm your current password').fill(password)
    await page.getByRole('button', { name: /Enable Two-Factor Authentication/i }).click()

    const secretEl = page.locator('code').first()
    await expect(secretEl).toBeVisible()
    const secret = (await secretEl.textContent())?.trim() ?? ''
    expect(secret.length).toBeGreaterThan(8)

    await page.getByLabel(/Enter the 6-digit code/i).fill(generateTotp(secret))
    await page.getByRole('button', { name: /Verify & Activate/i }).click()
    await expect(page.getByText('2FA Enabled')).toBeVisible()

    // Sign out and verify TOTP login challenge
    await page.getByLabel('Account menu').click()
    await page.getByRole('menuitem', { name: /Sign out/i }).click()

    await page.getByLabel('Email').fill(email)
    await page.getByLabel('Password').fill(password)
    await page.getByRole('button', { name: 'Continue' }).click()

    await expect(page.getByText('Two-factor authentication')).toBeVisible()
    await page.getByLabel('Authenticator Code').fill(generateTotp(secret))
    await page.getByRole('button', { name: /Verify & Sign in/i }).click()
    await expect(page.getByLabel('Primary navigation')).toBeVisible()
  })
})
