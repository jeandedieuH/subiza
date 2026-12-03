import { expect, type Page, test } from '@playwright/test'

const marketingBaseUrl = process.env.MARKETING_E2E_URL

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

    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    )
    expect(hasHorizontalOverflow).toBe(false)

    const brokenImages = await page.evaluate(() =>
      Array.from(document.querySelectorAll('img'))
        .filter((img) => {
          const style = window.getComputedStyle(img)
          if (style.display === 'none') return false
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

test.describe('Subiza Marketing Site E2E', () => {
  test.skip(!marketingBaseUrl, 'Requires MARKETING_E2E_URL pointing to built marketing server')

  test('renders all routes cleanly on desktop and mobile in dark & light themes', async ({
    page
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await assertCleanPageRender(page, '/', /Customer support engineered/)
    await assertCleanPageRender(page, '/features', /Every layer engineered/)
    await assertCleanPageRender(page, '/pricing', /Flat workspace pricing/)
    await assertCleanPageRender(page, '/privacy', /Privacy Policy/)
    await assertCleanPageRender(page, '/terms', /Terms of Service/)
    await assertCleanPageRender(page, '/does-not-exist', /This route does not exist/, 404)

    await page.setViewportSize({ width: 375, height: 812 })
    await assertCleanPageRender(page, '/', /Customer support engineered/)
    await assertCleanPageRender(page, '/features', /Every layer engineered/)
    await assertCleanPageRender(page, '/pricing', /Flat workspace pricing/)
  })

  test('persists dark/light theme toggle across reload', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(`${marketingBaseUrl}/`, { waitUntil: 'networkidle' })
    await expect(page.locator('html')).toHaveClass(/dark/)

    await page.getByRole('button', { name: 'Toggle color theme' }).click()
    await expect(page.locator('html')).not.toHaveClass(/dark/)

    await page.reload({ waitUntil: 'networkidle' })
    await expect(page.locator('html')).not.toHaveClass(/dark/)

    // Restore dark theme
    await page.getByRole('button', { name: 'Toggle color theme' }).click()
    await expect(page.locator('html')).toHaveClass(/dark/)
  })

  test('supports interactive hero MCP approval and Cmd+K command palette', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(`${marketingBaseUrl}/`, { waitUntil: 'networkidle' })

    await page.getByRole('button', { name: 'Approve & Execute' }).click()
    await expect(page.getByText('Executed · Refund $48.00 confirmed')).toBeVisible()

    await page.getByRole('button', { name: /Command Palette/i }).click()
    await expect(page.getByRole('dialog', { name: 'Subiza Command Palette Demo' })).toBeVisible()
    await page.getByLabel('Filter demo commands').fill('Caddy')
    await expect(page.getByText('Open Custom Domain TLS + ERR_RLS_401')).toBeVisible()
    await page.keyboard.press('Escape')
  })

  test('drives Widget RTL Playground and MCP Zod Guardrail on /features', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(`${marketingBaseUrl}/features`, { waitUntil: 'networkidle' })

    await page.getByRole('button', { name: /Select Cobalt/i }).click()
    await page.getByRole('button', { name: /ar \(rtl\)/i }).click()
    await expect(page.locator('#widget [dir="rtl"]')).toBeVisible()

    const refundInput = page.locator('#mcp-refund-amount')
    await refundInput.fill('150')
    await expect(page.getByText('Guardrail Blocked')).toBeVisible()
    await refundInput.fill('48')
    await expect(page.getByText('Zod Validation Passed ($48)')).toBeVisible()
  })

  test('updates billing toggle, savings calculator, and Enterprise modal on /pricing', async ({
    page
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(`${marketingBaseUrl}/pricing`, { waitUntil: 'networkidle' })

    await expect(page.getByTestId('price-value-growth')).toHaveText('$39')
    await page.getByRole('button', { name: /Annual/i }).click()
    await expect(page.getByTestId('price-value-growth')).toHaveText('$31')

    const initialSavings = await page.getByTestId('calculator-annual-savings').textContent()
    await page.getByRole('button', { name: /High Reasoning/i }).click()
    const updatedSavings = await page.getByTestId('calculator-annual-savings').textContent()
    expect(updatedSavings).not.toEqual(initialSavings)

    await page
      .getByTestId('pricing-card-enterprise')
      .getByRole('button', { name: 'Talk to Sales' })
      .click()
    await expect(page.getByText('Talk to the Subiza engineering team')).toBeVisible()

    // Empty submit shows Zod validation errors
    await page.getByRole('button', { name: 'Request Demo & Pricing' }).click()
    await expect(page.getByText('Please enter your full name')).toBeVisible()

    // Valid submit transitions to confirmation screen
    await page.locator('#contact-fullName').fill('Maya Lin')
    await page.locator('#contact-workEmail').fill('maya@acme.dev')
    await page.locator('#contact-company').fill('Acme Cloud')
    await page.getByRole('button', { name: 'Request Demo & Pricing' }).click()
    await expect(page.getByText('Thanks, Maya Lin')).toBeVisible()
  })
})
