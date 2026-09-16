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

  await page.getByRole('button', { name: /Public — make private/i }).click()
  await page.getByPlaceholder('Set a password').fill('hunter2')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('button', { name: /Private — make public/i })).toBeVisible()

  await page.getByRole('button', { name: /Private — make public/i }).click()
  await expect(page.getByRole('button', { name: /Public — make private/i })).toBeVisible()
})
