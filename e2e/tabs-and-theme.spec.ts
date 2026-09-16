import { test, expect } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
})

test('switches between Expenses, Summary, and Ledger tabs', async ({ page }) => {
  await expect(page.getByRole('button', { name: 'Expenses' })).toHaveClass(/active/)

  await page.getByRole('button', { name: 'Summary' }).click()
  await expect(page.getByRole('button', { name: 'Summary' })).toHaveClass(/active/)
  await expect(page.getByText('Total spent')).toBeVisible()

  await page.getByRole('button', { name: 'Ledger' }).click()
  await expect(page.getByRole('button', { name: 'Ledger' })).toHaveClass(/active/)
  await expect(page.getByText(/Reference only/)).toBeVisible()
})

test('toggling the theme applies data-theme and persists across a reload', async ({ page }) => {
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')

  await page.getByLabel('Toggle theme').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')

  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
})
