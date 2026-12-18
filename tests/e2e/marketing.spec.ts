import { expect, type Page, test } from '@playwright/test'

const marketingBaseUrl = process.env.MARKETING_E2E_URL

async function loadLazyImages(page: Page) {
  await page.evaluate(async () => {
    const images = Array.from(document.querySelectorAll('img'))
    for (const image of images) image.loading = 'eager'
    const height = document.documentElement.scrollHeight
    for (let y = 0; y <= height; y += 500) {
      window.scrollTo(0, y)
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    window.scrollTo(0, 0)
    await Promise.allSettled(images.map((image) => image.decode()))
  })
}

async function assertCleanPageRender(
  page: Page,
  path: string,
  expectedHeading: RegExp | string,
  expectedStatus = 200
) {
  const consoleErrors: string[] = []
  const pageErrors: string[] = []

  const onConsole = (msg: { type: () => string; text: () => string }) => {
    if (msg.type() !== 'error') return
    const text = msg.text()
    if (expectedStatus === 404 && text.includes('status of 404')) return
    consoleErrors.push(text)
  }
  const onPageError = (err: Error) => {
    pageErrors.push(err.message)
  }

  page.on('console', onConsole)
  page.on('pageerror', onPageError)

  try {
    const response = await page.goto(`${marketingBaseUrl}${path}`, { waitUntil: 'networkidle' })
    expect(response?.status()).toBe(expectedStatus)
    await expect(page.locator('h1').first()).toContainText(expectedHeading)
    await loadLazyImages(page)

    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    )
    expect(hasHorizontalOverflow).toBe(false)

    const brokenImages = await page.evaluate(() =>
      Array.from(document.querySelectorAll('img'))
        .filter((img) => {
          const style = window.getComputedStyle(img)
          if (style.display === 'none' || style.visibility === 'hidden') return false
          return !img.complete || img.naturalWidth === 0
        })
        .map((img) => img.getAttribute('src'))
    )
    expect(brokenImages).toEqual([])
    expect(consoleErrors).toEqual([])
    expect(pageErrors).toEqual([])
  } finally {
    page.off('console', onConsole)
    page.off('pageerror', onPageError)
  }
}

test.describe('Subiza marketing site', () => {
  test.skip(!marketingBaseUrl, 'Requires MARKETING_E2E_URL pointing to built marketing server')

  test.beforeEach(async ({ page }) => {
    await page.route('**/*', async (route) => {
      if (route.request().method() === 'POST') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' })
        return
      }
      await route.continue()
    })
  })

  test('renders every route cleanly on desktop and 375px mobile', async ({ page }) => {
    const routes: Array<[string, RegExp | string, number?]> = [
      ['/', /Customer support/i],
      ['/features', /From the first question/i],
      ['/pricing', /Plans that fit/i],
      ['/self-hosted', /Your support inbox/i],
      ['/enterprise', /Give every team/i],
      ['/privacy', /Privacy Policy/],
      ['/terms', /Terms of Service/],
      ['/does-not-exist', /We couldn’t find that page/, 404]
    ]

    for (const viewport of [
      { width: 1440, height: 900 },
      { width: 375, height: 812 }
    ]) {
      await page.setViewportSize(viewport)
      for (const [path, heading, status] of routes) {
        await assertCleanPageRender(page, path, heading, status ?? 200)
      }
    }
  })

  test('shows deployment code initially and switches backup instructions at 320px', async ({
    page
  }) => {
    await page.setViewportSize({ width: 320, height: 812 })
    await page.goto(`${marketingBaseUrl}/self-hosted`, { waitUntil: 'networkidle' })

    await expect(page.getByRole('tabpanel')).toContainText('docker compose up -d')
    await page.getByRole('tab', { name: 'backups' }).click()
    await expect(page.getByRole('tabpanel')).toContainText('--profile backup')
    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    )
    expect(hasHorizontalOverflow).toBe(false)
  })

  test('uses light by default and persists an explicit dark choice', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(`${marketingBaseUrl}/`, { waitUntil: 'networkidle' })
    await expect(page.locator('html')).not.toHaveClass(/dark/)

    await page.getByRole('button', { name: 'Switch to dark theme' }).click()
    await expect(page.locator('html')).toHaveClass(/dark/)
    await page.reload({ waitUntil: 'networkidle' })
    await expect(page.locator('html')).toHaveClass(/dark/)

    await page.getByRole('button', { name: 'Switch to light theme' }).click()
    await expect(page.locator('html')).not.toHaveClass(/dark/)
    await page.reload({ waitUntil: 'networkidle' })
    await expect(page.locator('html')).not.toHaveClass(/dark/)
  })

  test('hero CTA, mobile navigation, and inbox thread interactions work', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(`${marketingBaseUrl}/`, { waitUntil: 'networkidle' })

    const cloudCta = page.locator('header').getByRole('link', { name: 'Try Cloud free' })
    await expect(cloudCta).toBeVisible()
    await expect(cloudCta).toHaveAttribute('href', /\/signup$/)

    await page.getByRole('link', { name: 'See it in action' }).click()
    await expect(page.locator('#inbox-demo')).toBeInViewport()

    const davidThread = page
      .locator('#inbox-demo button:visible')
      .filter({ hasText: 'David Park' })
      .first()
    await davidThread.click()
    await expect(page.locator('#inbox-demo h3')).toContainText('delivery address')

    await page.getByLabel('Reply to customer').fill('Yes — please send us the office address.')
    await page.getByRole('button', { name: 'Reply', exact: true }).click()
    await expect(page.getByText('Yes — please send us the office address.')).toBeVisible()

    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto(`${marketingBaseUrl}/`, { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: 'Open navigation menu' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.getByRole('link', { name: 'Self-hosting' }).click()
    await expect(page).toHaveURL(/\/self-hosted$/)
    await expect(page.locator('h1')).toContainText('Your support inbox')
  })

  test('edits, approves, and resets the sample refund', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(`${marketingBaseUrl}/#inbox-demo`, { waitUntil: 'networkidle' })

    await page.getByRole('button', { name: 'Change amount' }).click()
    await page.getByLabel('Refund amount in USD').fill('72')
    await page.getByRole('button', { name: 'Approve refund' }).click()
    await expect(page.getByText('Refund approved: $72.00', { exact: true })).toBeVisible()
    await expect(page.getByText(/refunded \$72\.00 for invoice #INV-4092/)).toBeVisible()

    await page.getByRole('button', { name: 'Reset' }).click()
    await expect(page.getByRole('button', { name: 'Approve refund' })).toBeVisible()
    await expect(page.getByText('Refund approved: $72.00')).toBeHidden()
  })

  test('opens command palette with Ctrl+K, searches delivery, and closes with Escape', async ({
    page
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(`${marketingBaseUrl}/#inbox-demo`, { waitUntil: 'networkidle' })

    await page.locator('body').click()
    await page.keyboard.press('Control+k')
    await expect(page.getByRole('dialog', { name: 'Command palette' })).toBeVisible()
    await page.getByLabel('Filter demo commands').fill('delivery')
    await expect(
      page.getByRole('button', { name: /Open Can I change my delivery address/ })
    ).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog', { name: 'Command palette' })).toBeHidden()
  })

  test('drives widget and AI playgrounds on the features page', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(`${marketingBaseUrl}/features`, { waitUntil: 'networkidle' })

    await page.getByRole('button', { name: /Select Cobalt/i }).click()
    await page.getByRole('button', { name: /ar \(rtl\)/i }).click()
    await expect(page.locator('#widget [dir="rtl"]')).toBeVisible()

    const refundInput = page.locator('#mcp-refund-amount')
    await refundInput.fill('150')
    await expect(page.getByText('Outside the refund policy')).toBeVisible()
    await refundInput.fill('48')
    await expect(page.getByText('Ready for review ($48)')).toBeVisible()
  })

  test('shows exact annual pricing and the illustrative calculator', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(`${marketingBaseUrl}/pricing`, { waitUntil: 'networkidle' })

    await expect(page.getByTestId('price-value-starter')).toHaveText('$20')
    await expect(page.getByTestId('price-value-growth')).toHaveText('$40')
    await expect(page.getByTestId('price-value-scale')).toHaveText('$125')
    await page.getByRole('button', { name: 'Annual', exact: true }).click()
    await expect(page.getByTestId('price-value-starter')).toHaveText('$16.00')
    await expect(page.getByTestId('price-value-growth')).toHaveText('$32.00')
    await expect(page.getByTestId('price-value-scale')).toHaveText('$100.00')
    await expect(page.getByText('Billed $192.00 once per year')).toBeVisible()
    await expect(page.getByText('Billed $384.00 once per year')).toBeVisible()
    await expect(page.getByText('Billed $1,200.00 once per year')).toBeVisible()

    const initialSavings = await page.getByTestId('calculator-annual-savings').textContent()
    await page.getByRole('button', { name: /Higher-reasoning models/i }).click()
    const updatedSavings = await page.getByTestId('calculator-annual-savings').textContent()
    expect(updatedSavings).not.toEqual(initialSavings)
    await expect(page.getByText(/not a savings promise/i)).toBeVisible()
  })

  test('validates sales inquiry, uses email fallback, and restores focus on Escape', async ({
    page
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(`${marketingBaseUrl}/enterprise`, { waitUntil: 'networkidle' })

    const trigger = page.getByRole('button', { name: 'Talk to our team' })
    await trigger.click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Talk to our team' })).toBeVisible()

    await page.getByRole('button', { name: 'Prepare email' }).click()
    await expect(page.getByText('Please enter your full name')).toBeVisible()
    await expect(page.locator('#contact-fullName')).toHaveAttribute('aria-invalid', 'true')

    await page.locator('#contact-fullName').fill('Maya Lin')
    await page.locator('#contact-workEmail').fill('maya@example.com')
    await page.locator('#contact-company').fill('Northwind Shop')
    await page.getByRole('button', { name: 'Prepare email' }).click()

    await expect(page.getByText('Thanks, Maya Lin')).toBeVisible()
    await expect(page.getByText(/Nothing has been sent yet/)).toBeVisible()
    await expect(page.getByRole('link', { name: 'Send via Email Client' })).toHaveAttribute(
      'href',
      /^mailto:sales@subiza\.xyz/
    )

    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toBeHidden()
    await expect(trigger).toBeFocused()
  })

  test('preselects Enterprise interests for Cloud and self-hosted inquiries', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.goto(`${marketingBaseUrl}/enterprise`, { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: 'Cloud Enterprise' }).click()
    await expect(page.locator('select[name="interest"]')).toHaveValue('Subiza Cloud Enterprise')
    await page.keyboard.press('Escape')

    await page.goto(`${marketingBaseUrl}/self-hosted`, { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: 'Discuss self-hosted Enterprise' }).click()
    await expect(page.locator('select[name="interest"]')).toHaveValue('Self-Hosted /ee License')
    await expect(page.locator('select[name="interest"]')).toContainText('Self-hosted Enterprise')
  })
})
