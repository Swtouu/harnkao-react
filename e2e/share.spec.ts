import { test, expect } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
})

test('copying the share link encodes the trip into a ?d= url', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])

  await page.getByRole('button', { name: 'Share trip' }).click()
  await expect(page.getByRole('dialog', { name: 'Share trip' })).toBeVisible()

  await page.getByRole('button', { name: 'Copy link' }).click()
  await expect(page.locator('.quick-link-url')).toContainText('?d=')

  const clipboard = await page.evaluate(() => navigator.clipboard.readText())
  expect(clipboard).toContain('?d=')
})

test('shortening the link calls /api/shorten and shows the returned url', async ({ page }) => {
  await page.route('**/api/shorten', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ short: 'https://tinyurl.com/e2efake' })
  }))

  await page.getByRole('button', { name: 'Share trip' }).click()
  await page.getByRole('button', { name: '✂️ Shorten link' }).click()

  await expect(page.getByText('https://tinyurl.com/e2efake')).toBeVisible()
})

test('shows a failure toast when the shorten request fails', async ({ page }) => {
  await page.route('**/api/shorten', route => route.fulfill({ status: 502, body: 'Shortener failed' }))

  await page.getByRole('button', { name: 'Share trip' }).click()
  await page.getByRole('button', { name: '✂️ Shorten link' }).click()

  await expect(page.getByText('Could not shorten link.')).toBeVisible()
})
