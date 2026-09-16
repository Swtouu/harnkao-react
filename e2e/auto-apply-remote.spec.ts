import { test, expect, type Page } from '@playwright/test'

// tripStore.ts polls every 4s once cloud sync is on — real time, not mocked, since this is a real browser
const POLL_INTERVAL_MS = 4000

async function mockCloudSync(page: Page, remoteTripName: string) {
  await page.route('**/api/flags', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ cloudSyncEnabled: true })
  }))
  await page.route(url => url.pathname === '/api/trip', route => {
    if (route.request().method() === 'POST') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({}) })
    }
    const id = new URL(route.request().url()).searchParams.get('id')
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        data: {
          id, tripName: remoteTripName, tripDateStart: '', tripDateEnd: '',
          people: [], expenses: [], settledTransfers: [], promptPay: {},
          cloudSync: true, visibility: 'public'
        }
      })
    })
  })
}

async function enableCloudSync(page: Page) {
  await page.locator('.btn-trips').click()
  await page.getByRole('button', { name: /Enable cloud sync/i }).click()
  await expect(page.getByText('☁ Cloud sync is on for this trip.')).toBeVisible()
}

test('auto-apply on (default): a friend\'s poll update applies immediately, no banner', async ({ page }) => {
  await mockCloudSync(page, "Friend's Edit")
  await page.goto('/')
  await page.getByPlaceholder('Trip name…').fill('My Trip')
  await enableCloudSync(page)
  await page.getByRole('dialog', { name: 'My Trips' }).getByRole('button', { name: 'Close' }).click()

  await expect(page.getByPlaceholder('Trip name…')).toHaveValue("Friend's Edit", { timeout: POLL_INTERVAL_MS + 3000 })
  await expect(page.locator('.remote-change-banner')).toHaveCount(0)
})

test('auto-apply off: a friend\'s poll update is held behind a banner until Apply/Dismiss', async ({ page }) => {
  await mockCloudSync(page, "Friend's Edit")
  await page.goto('/')
  await page.getByPlaceholder('Trip name…').fill('My Trip')
  await enableCloudSync(page)
  await page.getByRole('checkbox', { name: "Auto-apply a friend's changes when they sync" }).uncheck()
  await page.getByRole('dialog', { name: 'My Trips' }).getByRole('button', { name: 'Close' }).click()

  await expect(page.locator('.remote-change-banner')).toBeVisible({ timeout: POLL_INTERVAL_MS + 3000 })
  await expect(page.getByPlaceholder('Trip name…')).toHaveValue('My Trip')

  await page.getByRole('button', { name: 'Dismiss' }).click()
  await expect(page.locator('.remote-change-banner')).toHaveCount(0)
  await expect(page.getByPlaceholder('Trip name…')).toHaveValue('My Trip')

  // dismissing doesn't mark it seen — the next tick re-surfaces the same still-different remote data
  await expect(page.locator('.remote-change-banner')).toBeVisible({ timeout: POLL_INTERVAL_MS + 3000 })
  await page.getByRole('button', { name: 'Apply' }).click()
  await expect(page.locator('.remote-change-banner')).toHaveCount(0)
  await expect(page.getByPlaceholder('Trip name…')).toHaveValue("Friend's Edit")
})
