import { test, expect } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
})

test('duplicating an expense inserts a copy right after the original', async ({ page }) => {
  await page.getByRole('button', { name: '+ Add expense' }).click()
  await page.getByPlaceholder('What was it?').fill('Dinner')
  await page.getByPlaceholder('Amount').fill('300')

  await page.getByRole('button', { name: 'Duplicate expense' }).click()
  const cards = page.locator('.expense-card')
  await expect(cards).toHaveCount(2)
  await expect(cards.nth(1).getByPlaceholder('What was it?')).toHaveValue('Dinner')
  await expect(cards.nth(1).getByPlaceholder('Amount')).toHaveValue('300')
})

test('notes and category persist on the expense', async ({ page }) => {
  await page.getByRole('button', { name: '+ Add expense' }).click()
  await page.getByPlaceholder('Notes (optional)').fill('Split the bill later')
  await page.locator('.field-category').selectOption('Food')

  await expect(page.getByPlaceholder('Notes (optional)')).toHaveValue('Split the bill later')
  await expect(page.locator('.field-category')).toHaveValue('Food')
})

test('picking a trip start date via the DatePicker updates the header', async ({ page }) => {
  await page.locator('.trip-date-input').first().click()
  await page.getByRole('button', { name: '15' }).first().click()
  await expect(page.locator('.trip-date-input').first()).not.toContainText('Start date')
})
