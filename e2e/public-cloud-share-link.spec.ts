import { test, expect, type Page } from '@playwright/test'

const POLL_INTERVAL_MS = 4000

async function enablePublicCloudSync(page: Page) {
  await page.route('**/api/flags', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ cloudSyncEnabled: true })
  }))
  await page.route(url => url.pathname === '/api/trip', route => {
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({}) })
  })
  await page.goto('/')
  await page.locator('.btn-trips').click()
  await page.getByRole('button', { name: /Enable cloud sync/i }).click()
  await expect(page.getByText('☁ Cloud sync is on for this trip.')).toBeVisible()
  await page.getByRole('dialog', { name: 'My Trips' }).getByRole('button', { name: 'Close' }).click()
}

test("a public cloud-synced trip's Share link is a ?t= link, not a ?d= one", async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await enablePublicCloudSync(page)

  await page.getByRole('button', { name: 'Share trip' }).click()
  await expect(page.getByRole('dialog', { name: 'Share trip' })).toBeVisible()
  await expect(page.getByText('☁ Live cloud link')).toBeVisible()

  await page.getByRole('button', { name: 'Copy link' }).click()
  await expect(page.locator('.quick-link-url')).toContainText('?t=')
  await expect(page.locator('.quick-link-url')).not.toContainText('?d=')

  const clipboard = await page.evaluate(() => navigator.clipboard.readText())
  expect(clipboard).toContain('?t=')
  expect(clipboard).not.toContain('?d=')
})

test("shortening a public cloud-synced trip posts a ?t= url to /api/shorten", async ({ page }) => {
  await enablePublicCloudSync(page)

  let shortenedUrl = ''
  await page.route('**/api/shorten', route => {
    const body = route.request().postDataJSON() as { url?: string }
    shortenedUrl = body.url ?? ''
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ short: 'https://tinyurl.com/e2ecloud' })
    })
  })

  await page.getByRole('button', { name: 'Share trip' }).click()
  await page.getByRole('button', { name: '✂️ Shorten link' }).click()
  await expect(page.getByText('https://tinyurl.com/e2ecloud')).toBeVisible()
  expect(shortenedUrl).toContain('?t=')
  expect(shortenedUrl).not.toContain('?d=')
})

test('opening a public cloud ?t= link loads the trip and applies a later remote poll update', async ({ page }) => {
  const tripId = 'e2e-public-cloud-share'
  let remoteName = 'Opened From Link'

  await page.route('**/api/flags', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ cloudSyncEnabled: true })
  }))
  await page.route(url => url.pathname === '/api/trip', route => {
    if (route.request().method() === 'POST') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({}) })
    }
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        data: {
          id: tripId, tripName: remoteName, tripDateStart: '', tripDateEnd: '',
          people: ['Alex'], expenses: [], settledTransfers: [], promptPay: {},
          cloudSync: true, visibility: 'public'
        }
      })
    })
  })
  // force poll fallback so the later name change is observed without depending on SSE
  await page.route(url => url.pathname === '/api/trip-stream', route => route.abort())

  await page.goto(`/?t=${tripId}`)
  await expect(page.getByPlaceholder('Trip name…')).toHaveValue('Opened From Link')
  await expect(page.getByRole('dialog', { name: 'Shared trip password' })).toHaveCount(0)

  remoteName = "Friend's Edit"
  await expect(page.getByPlaceholder('Trip name…')).toHaveValue("Friend's Edit", {
    timeout: POLL_INTERVAL_MS + 3000
  })
})
