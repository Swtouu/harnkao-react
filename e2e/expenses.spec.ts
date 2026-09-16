import { test, expect } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
})

test('adding people and an expense updates the split summary', async ({ page }) => {
  await page.getByPlaceholder('Add person…').fill('Ann')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByPlaceholder('Add person…').fill('Bob')
  await page.getByRole('button', { name: 'Add', exact: true }).click()

  await expect(page.getByText('Ann', { exact: true })).toBeVisible()
  await expect(page.getByText('Bob', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: '+ Add expense' }).click()
  await page.getByPlaceholder('What was it?').fill('Dinner')
  await page.getByPlaceholder('Amount').fill('300')
  await expect(page.getByText('฿150.00 / person')).toBeVisible()

  await page.getByRole('button', { name: 'Summary' }).click()
  await expect(page.locator('.stat-card.accent-stat .stat-value')).toHaveText('฿300.00')
  await expect(page.locator('.stat-card', { hasText: 'Expenses' }).locator('.stat-value')).toHaveText('1')
  const settlement = page.locator('.settlement-row')
  await expect(settlement.locator('.from')).toHaveText('Bob')
  await expect(settlement.locator('.to')).toHaveText('Ann')
  await expect(settlement.locator('.amount')).toHaveText('฿150.00')
})

test('toggling a person out of the split narrows the per-person amount', async ({ page }) => {
  await page.getByPlaceholder('Add person…').fill('Ann')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByPlaceholder('Add person…').fill('Bob')
  await page.getByRole('button', { name: 'Add', exact: true }).click()

  await page.getByRole('button', { name: '+ Add expense' }).click()
  await page.getByPlaceholder('Amount').fill('100')
  await expect(page.getByText('฿50.00 / person')).toBeVisible()

  await page.locator('.split-toggle', { hasText: 'Bob' }).click()
  await expect(page.getByText('฿100.00 / person')).toBeVisible()
})

test('deleting the only expense restores the empty state', async ({ page }) => {
  await page.getByRole('button', { name: '+ Add expense' }).click()
  await expect(page.getByText('No expenses yet — add one below.')).toHaveCount(0)

  await page.getByRole('button', { name: 'Delete expense' }).click()
  await expect(page.getByText('No expenses yet — add one below.')).toBeVisible()
})
