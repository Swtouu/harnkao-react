import { test, expect } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.getByPlaceholder('Trip name…').fill('Beach Trip')
  await page.getByPlaceholder('Add person…').fill('Ann')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('button', { name: '+ Add expense' }).click()
  await page.getByPlaceholder('Amount').fill('300')
  await page.getByRole('button', { name: 'Summary' }).click()
})

test('PDF export opens a print tab with the trip\'s numbers', async ({ page }) => {
  const [popup] = await Promise.all([
    page.waitForEvent('popup'),
    page.getByRole('button', { name: '🖨 PDF' }).click()
  ])
  await popup.waitForLoadState()
  await expect(popup.getByRole('heading', { name: 'Beach Trip' })).toBeVisible()
  await expect(popup.getByText('฿300.00').first()).toBeVisible()
})

test('PNG export downloads an image named after the trip', async ({ page }) => {
  // stub out html2canvas's real CDN script with a fake canvas so the export needs no network
  await page.route('**/html2canvas.min.js', route => route.fulfill({
    status: 200,
    contentType: 'application/javascript',
    body: `window.html2canvas = function() {
      return Promise.resolve({ toDataURL: function() { return 'data:image/png;base64,AAAA' } })
    }`
  }))

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: '🖼 PNG' }).click()
  ])
  expect(download.suggestedFilename()).toBe('beach_trip_summary.png')
})

test('CSV export downloads a file named after the trip with the expense row', async ({ page }) => {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: '📄 CSV' }).click()
  ])
  expect(download.suggestedFilename()).toBe('beach_trip_expenses.csv')
  const path = await download.path()
  const fs = await import('fs')
  const text = fs.readFileSync(path!, 'utf-8')
  expect(text).toContain('Date,Description,Category,Amount,Currency,Amount (THB),Paid by,Split with')
  expect(text).toContain('300')
})
