import { test, expect } from '@playwright/test'

test('deleting a cloud-synced trip whose row can\'t be removed still deletes it locally, with a toast, and retries', async ({ page }) => {
  await page.route('**/api/flags', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ cloudSyncEnabled: true })
  }))
  let deleteFails = true
  await page.route(url => url.pathname === '/api/trip', route => {
    if (route.request().method() === 'DELETE') {
      return deleteFails
        ? route.fulfill({ status: 502, body: 'Server error' })
        : route.fulfill({ status: 204 })
    }
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({}) })
  })

  await page.goto('/')
  await page.getByPlaceholder('Trip name…').fill('Doomed Trip')
  await page.locator('.btn-trips').click()
  await page.getByRole('button', { name: /Enable cloud sync/i }).click()
  await expect(page.getByText('☁ Cloud sync is on for this trip.')).toBeVisible()

  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'Delete trip' }).click()

  await expect(page.getByText('Trip removed here, but its cloud copy could not be deleted.')).toBeVisible()
  // deleting the only trip switches to a fresh one, immediately re-indexed — not an empty list
  await expect(page.getByText('Untitled trip')).toBeVisible()
  await expect(page.locator('.trip-list-item')).toHaveCount(1)

  await expect(page.getByText("1 deleted trip's cloud copy could not be removed.")).toBeVisible()
  deleteFails = false
  await page.getByText('Retry now').click()
  await expect(page.getByText("1 deleted trip's cloud copy could not be removed.")).not.toBeVisible()
})

test('"Reset all data" reports how many cloud-synced trips could not be deleted', async ({ page }) => {
  await page.route('**/api/flags', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ cloudSyncEnabled: true })
  }))
  await page.route(url => url.pathname === '/api/trip', route => {
    if (route.request().method() === 'DELETE') return route.fulfill({ status: 502, body: 'Server error' })
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({}) })
  })

  await page.goto('/')
  await page.getByPlaceholder('Trip name…').fill('Cleared Trip')
  await page.locator('.btn-trips').click()
  await page.getByRole('button', { name: /Enable cloud sync/i }).click()
  await expect(page.getByText('☁ Cloud sync is on for this trip.')).toBeVisible()

  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'Reset all data' }).click()

  await expect(page.getByText('All trips cleared, but 1 cloud copy could not be deleted.')).toBeVisible()
  await expect(page.getByPlaceholder('Trip name…')).toHaveValue('')
})
