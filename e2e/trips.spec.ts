import { test, expect } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
})

test('creating a new trip starts fresh, and switching back restores the original', async ({ page }) => {
  await page.getByPlaceholder('Trip name…').fill('Osaka Trip')
  await page.getByPlaceholder('Add person…').fill('Ann')
  await page.getByRole('button', { name: 'Add', exact: true }).click()

  await page.getByRole('button', { name: 'My Trips' }).click()
  await page.getByRole('button', { name: '+ New Trip' }).click()

  await expect(page.getByPlaceholder('Trip name…')).toHaveValue('')
  await expect(page.getByText('Ann', { exact: true })).toHaveCount(0)

  await page.getByRole('button', { name: 'My Trips' }).click()
  await expect(page.getByText('Osaka Trip')).toBeVisible()
  await page.getByText('Osaka Trip').click()

  await expect(page.getByPlaceholder('Trip name…')).toHaveValue('Osaka Trip')
  await expect(page.getByText('Ann', { exact: true })).toBeVisible()
})

test('"Reset all data" clears every trip and starts a fresh empty one', async ({ page }) => {
  await page.getByPlaceholder('Trip name…').fill('To Be Deleted')
  await page.getByRole('button', { name: 'My Trips' }).click()

  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'Reset all data' }).click()

  await expect(page.getByPlaceholder('Trip name…')).toHaveValue('')
  await page.getByRole('button', { name: 'My Trips' }).click()
  // clearAllData() re-indexes the fresh empty trip it creates (tripStore.ts's subscribe())
  await expect(page.getByText('Untitled trip')).toBeVisible()
  await expect(page.getByText('To Be Deleted')).toHaveCount(0)
})
