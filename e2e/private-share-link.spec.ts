import { test, expect } from '@playwright/test'

async function makeTripPrivate(page: import('@playwright/test').Page) {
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
  await page.getByRole('dialog', { name: 'My Trips' }).getByRole('button', { name: 'Close' }).click()
}

test('a private trip\'s Share link is a ?t= link, not a ?d= one', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await makeTripPrivate(page)

  await page.getByRole('button', { name: 'Share trip' }).click()
  await expect(page.getByRole('dialog', { name: 'Share trip' })).toBeVisible()
  await expect(page.getByText('🔒 Private link')).toBeVisible()

  await page.getByRole('button', { name: 'Copy link' }).click()
  await expect(page.locator('.quick-link-url')).toContainText('?t=')
  await expect(page.locator('.quick-link-url')).not.toContainText('?d=')

  const clipboard = await page.evaluate(() => navigator.clipboard.readText())
  expect(clipboard).toContain('?t=')
})

test('opening a private trip\'s ?t= link prompts for the password, and the correct password loads it', async ({ page }) => {
  const tripId = 'e2e-private-trip-id'
  let unlocked = false

  await page.route('**/api/trip-access', route => {
    unlocked = true
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ sessionToken: 'e2e-token' }) })
  })
  await page.route(url => url.pathname === '/api/trip', route => {
    if (!unlocked) return route.fulfill({ status: 401, body: 'Password required' })
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        data: {
          id: tripId, tripName: "Friend's Trip", tripDateStart: '', tripDateEnd: '',
          people: ['Alex'], expenses: [], settledTransfers: [], promptPay: {},
          cloudSync: true, visibility: 'private'
        }
      })
    })
  })

  await page.goto(`/?t=${tripId}`)
  await expect(page.getByRole('dialog', { name: 'Shared trip password' })).toBeVisible()

  await page.getByPlaceholder('Password').fill('hunter22')
  await page.getByRole('button', { name: 'Open' }).click()

  await expect(page.getByRole('dialog', { name: 'Shared trip password' })).not.toBeVisible()
  await expect(page.getByPlaceholder('Trip name…')).toHaveValue("Friend's Trip")
  // App.tsx strips the ?t= param from the address bar on mount, whether or not the pull succeeds
  expect(new URL(page.url()).search).toBe('')
})

test('a wrong password on a shared ?t= link shows a toast and keeps the prompt open', async ({ page }) => {
  const tripId = 'e2e-wrong-password-trip'

  await page.route('**/api/trip-access', route => route.fulfill({ status: 401, body: 'Incorrect password' }))
  await page.route(url => url.pathname === '/api/trip', route => route.fulfill({ status: 401, body: 'Password required' }))

  await page.goto(`/?t=${tripId}`)
  await expect(page.getByRole('dialog', { name: 'Shared trip password' })).toBeVisible()

  await page.getByPlaceholder('Password').fill('wrong-password')
  await page.getByRole('button', { name: 'Open' }).click()

  await expect(page.getByText('Incorrect password, or too many attempts — try again later.')).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'Shared trip password' })).toBeVisible()
})

test('a deleted/unknown ?t= link shows a not-found toast', async ({ page }) => {
  const tripId = 'e2e-deleted-trip'
  await page.route(url => url.pathname === '/api/trip', route => route.fulfill({ status: 404, body: 'Not found' }))

  await page.goto(`/?t=${tripId}`)

  await expect(page.getByText('This shared trip no longer exists.')).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'Shared trip password' })).not.toBeVisible()
})
