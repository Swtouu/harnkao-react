import { test, expect } from '@playwright/test'

// api/receipt.ts's real multipart upload can't be driven through local `vercel dev` (see
// CLAUDE.md's Receipt scanning notes on api/ocr.ts) — mocked here the same way api/ocr is.
async function enableCloudSyncedTrip(page: import('@playwright/test').Page) {
  // record window.open calls instead of letting a real popup navigate — Chromium blocks
  // a script-opened data: url outright, and a fake https url just errors out
  await page.addInitScript(() => {
    (window as unknown as { __opened: unknown[] }).__opened = []
    window.open = (url?: string | URL, target?: string) => {
      (window as unknown as { __opened: unknown[] }).__opened.push({ url, target })
      return null
    }
  })
  await page.route('**/api/flags', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ cloudSyncEnabled: true })
  }))
  await page.route('**/api/trip', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({})
  }))
  await page.goto('/')
  await page.locator('.btn-trips').click()
  await page.getByRole('button', { name: /Enable cloud sync/i }).click()
  await expect(page.getByText('☁ Cloud sync is on for this trip.')).toBeVisible()
  await page.getByRole('button', { name: 'Close' }).click()
}

test('scanning a receipt on a cloud-synced trip uploads it, and "📎 Receipt" opens the signed url', async ({ page }) => {
  await enableCloudSyncedTrip(page)

  await page.route('**/api/ocr', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ text: 'Total 100.00' })
  }))
  // a glob string doesn't match a GET's ?tripId=&path= query string — same caveat as api/trip's ?id=
  await page.route(url => url.pathname === '/api/receipt', route => {
    if (route.request().method() === 'POST') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ path: 'trip1/abc.jpg' }) })
    }
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ url: 'data:image/png;base64,AAAA' }) })
  })

  await page.setInputFiles('input[type="file"]', {
    name: 'receipt.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('fake-image-bytes')
  })

  await page.getByRole('dialog', { name: 'Review receipt lines' }).getByRole('button', { name: /Add \d+ expense/ }).click()

  const receiptButton = page.locator('.expense-card').getByText('📎 Receipt')
  await expect(receiptButton).toBeVisible()

  await receiptButton.click()
  await expect.poll(() => page.evaluate(() => (window as unknown as { __opened: unknown[] }).__opened.length)).toBe(1)
  const opened = await page.evaluate(() => (window as unknown as { __opened: unknown[] }).__opened)
  expect(opened).toEqual([{ url: 'data:image/png;base64,AAAA', target: '_blank' }])

  // the same receipt is also reachable from the gallery, not just the expense card
  await page.getByText('🖼 Receipts (1)').click()
  await expect(page.getByRole('dialog', { name: 'Receipts' })).toBeVisible()
  await page.getByText('📎 View').click()
  await expect.poll(() => page.evaluate(() => (window as unknown as { __opened: unknown[] }).__opened.length)).toBe(2)
})

test('a trip with no receipts shows no gallery button', async ({ page }) => {
  await enableCloudSyncedTrip(page)
  await expect(page.getByText(/🖼 Receipts/)).not.toBeVisible()
})

test('a failed upload still adds the expense, with no "📎 Receipt" button', async ({ page }) => {
  await enableCloudSyncedTrip(page)

  await page.route('**/api/ocr', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ text: 'Total 100.00' })
  }))
  await page.route('**/api/receipt', route => route.fulfill({ status: 502, body: 'Could not store receipt' }))

  await page.setInputFiles('input[type="file"]', {
    name: 'receipt.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('fake-image-bytes')
  })

  await page.getByRole('dialog', { name: 'Review receipt lines' }).getByRole('button', { name: /Add \d+ expense/ }).click()

  await expect(page.locator('.expense-card')).toHaveCount(1)
  await expect(page.locator('.expense-card').getByText('📎 Receipt')).not.toBeVisible()
})
