import { test, expect } from '@playwright/test'

test('a trip never calls /api/trip until cloud sync is explicitly enabled for it', async ({ page }) => {
  await page.route('**/api/flags', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ cloudSyncEnabled: true })
  }))
  let tripCalls = 0
  await page.route('**/api/trip', route => {
    tripCalls++
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({}) })
  })

  await page.goto('/')
  await page.getByPlaceholder('Trip name…').fill('Untouched trip')
  await page.waitForTimeout(1200) // past the push debounce
  expect(tripCalls).toBe(0)
})

test('enabling cloud sync pushes the trip', async ({ page }) => {
  await page.route('**/api/flags', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ cloudSyncEnabled: true })
  }))
  let pushed = false
  await page.route('**/api/trip', route => {
    if (route.request().method() === 'POST') pushed = true
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({}) })
  })

  await page.goto('/')
  await page.locator('.btn-trips').click()
  await page.getByRole('button', { name: /Enable cloud sync/i }).click()
  await expect(page.getByText('☁ Cloud sync is on for this trip.')).toBeVisible()
  await expect.poll(() => pushed).toBe(true)
})

test('a push that requires a password opens the prompt, and the correct password unlocks it', async ({ page }) => {
  await page.route('**/api/flags', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ cloudSyncEnabled: true })
  }))
  let firstPush = true
  await page.route('**/api/trip', route => {
    if (route.request().method() === 'POST' && firstPush) {
      firstPush = false
      return route.fulfill({ status: 401, body: 'Password required' })
    }
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({}) })
  })
  await page.route('**/api/trip-access', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ sessionToken: 'e2e-token' })
  }))

  await page.goto('/')
  await page.locator('.btn-trips').click()
  await page.getByRole('button', { name: /Enable cloud sync/i }).click()

  await expect(page.getByRole('dialog', { name: 'Trip password' })).toBeVisible()
  await page.getByPlaceholder('Password').fill('the-real-password')
  await page.getByRole('button', { name: 'Unlock' }).click()
  await expect(page.getByRole('dialog', { name: 'Trip password' })).not.toBeVisible()
})

test('a synced trip can be made private and back to public', async ({ page }) => {
  await page.route('**/api/flags', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ cloudSyncEnabled: true })
  }))
  await page.route('**/api/trip', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ sessionToken: 'e2e-token' })
  }))

  await page.goto('/')
  await page.locator('.btn-trips').click()
  await page.getByRole('button', { name: /Enable cloud sync/i }).click()
  await expect(page.getByText('☁ Cloud sync is on for this trip.')).toBeVisible()
  await expect(page.getByTitle('Cloud sync visibility for this trip')).toHaveText('🌐 Public')

  await page.getByRole('button', { name: /Public — make private/i }).click()
  await page.getByPlaceholder('Set a password').fill('hunter22')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('button', { name: /Private — make public/i })).toBeVisible()
  await expect(page.getByTitle('Cloud sync visibility for this trip')).toHaveText('🔒 Private')

  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: /Private — make public/i }).click()
  await expect(page.getByRole('button', { name: /Public — make private/i })).toBeVisible()
  await expect(page.getByTitle('Cloud sync visibility for this trip')).toHaveText('🌐 Public')
})

test('the visibility pill does not overflow the header on a narrow viewport', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 })
  await page.route('**/api/flags', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ cloudSyncEnabled: true })
  }))
  await page.route('**/api/trip', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ sessionToken: 'e2e-token' })
  }))

  await page.goto('/')
  await page.locator('.btn-trips').click()
  await page.getByRole('button', { name: /Enable cloud sync/i }).click()
  await expect(page.getByTitle('Cloud sync visibility for this trip')).toHaveText('🌐 Public')

  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth)
  const clientWidth = await page.evaluate(() => document.documentElement.clientWidth)
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth)
})

test('a remote update arrives over the realtime stream, not just the next poll', async ({ page }) => {
  await page.route('**/api/flags', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ cloudSyncEnabled: true })
  }))
  await page.route('**/api/trip', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ sessionToken: 'e2e-token' })
  }))
  let streamHit = false
  await page.route('**/api/trip-stream**', async route => {
    streamHit = true
    const url = new URL(route.request().url())
    const id = url.searchParams.get('id')
    // delay past the initial enable-sync push settling, well short of the 4s poll interval
    await new Promise(r => setTimeout(r, 1500))
    const body = `data: ${JSON.stringify({ data: { id, tripName: 'Pushed via stream', tripDateStart: '', tripDateEnd: '', people: [], expenses: [], settledTransfers: [], promptPay: {} } })}\n\n`
    await route.fulfill({ status: 200, contentType: 'text/event-stream', body })
  })

  await page.goto('/')
  await page.locator('.btn-trips').click()
  await page.getByRole('button', { name: /Enable cloud sync/i }).click()
  await expect(page.getByText('☁ Cloud sync is on for this trip.')).toBeVisible()

  // well under the 4s poll interval — only the stream delivers this in time
  await expect(page.getByPlaceholder('Trip name…')).toHaveValue('Pushed via stream', { timeout: 3000 })
  expect(streamHit).toBe(true)
})

test('declining the make-public confirmation leaves the trip private', async ({ page }) => {
  await page.route('**/api/flags', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ cloudSyncEnabled: true })
  }))
  await page.route('**/api/trip', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ sessionToken: 'e2e-token' })
  }))

  await page.goto('/')
  await page.locator('.btn-trips').click()
  await page.getByRole('button', { name: /Enable cloud sync/i }).click()
  await expect(page.getByText('☁ Cloud sync is on for this trip.')).toBeVisible()

  await page.getByRole('button', { name: /Public — make private/i }).click()
  await page.getByPlaceholder('Set a password').fill('hunter22')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('button', { name: /Private — make public/i })).toBeVisible()

  page.once('dialog', dialog => dialog.dismiss())
  await page.getByRole('button', { name: /Private — make public/i }).click()
  await expect(page.getByRole('button', { name: /Private — make public/i })).toBeVisible()
})
