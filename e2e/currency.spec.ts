import { test, expect } from '@playwright/test'

test('switching display currency shows a live rate banner and converts the per-person amount', async ({ page }) => {
  await page.route('**/api.exchangerate-api.com/**', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ rates: { USD: 0.03 } })
  }))

  await page.goto('/')
  await page.getByPlaceholder('Add person…').fill('Ann')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('button', { name: '+ Add expense' }).click()
  await page.getByPlaceholder('Amount').fill('300')

  await page.locator('select[title="Display currency"]').selectOption('USD')
  await expect(page.locator('.rate-banner')).toContainText('Live')
  await expect(page.locator('.rate-banner')).toContainText('฿1 = $0.0300')
  await expect(page.locator('.per-person-converted')).toHaveText('$9.00')
})

test('falls back to the offline estimate when the live rate fetch fails', async ({ page }) => {
  await page.route('**/api.exchangerate-api.com/**', route => route.abort())

  await page.goto('/')
  await page.locator('select[title="Display currency"]').selectOption('USD')

  await expect(page.locator('.rate-banner')).toContainText('Offline estimate')
  await expect(page.locator('.rate-banner')).toContainText('฿1 = $0.0278')
})
