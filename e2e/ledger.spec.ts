import { test, expect } from '@playwright/test'

test('the Ledger tab shows the pairwise debt behind the Summary tab\'s settlement plan', async ({ page }) => {
  await page.goto('/')
  await page.getByPlaceholder('Add person…').fill('Ann')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByPlaceholder('Add person…').fill('Bob')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByPlaceholder('Add person…').fill('Cid')
  await page.getByRole('button', { name: 'Add', exact: true }).click()

  // Ann pays 300, split equally three ways: Bob and Cid each owe Ann ฿100
  await page.getByRole('button', { name: '+ Add expense' }).click()
  await page.getByPlaceholder('Amount').fill('300')

  await page.getByRole('button', { name: 'Ledger' }).click()
  const raw = page.locator('.ledger-list').first().locator('.ledger-row')
  await expect(raw).toHaveCount(2)
  await expect(raw.filter({ hasText: 'Bob' })).toContainText('฿100.00')
  await expect(raw.filter({ hasText: 'Cid' })).toContainText('฿100.00')
})

test('the Ledger tab shows "Nobody owes anybody" once a two-way debt nets to zero', async ({ page }) => {
  await page.goto('/')
  await page.getByPlaceholder('Add person…').fill('Ann')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByPlaceholder('Add person…').fill('Bob')
  await page.getByRole('button', { name: 'Add', exact: true }).click()

  await page.getByRole('button', { name: '+ Add expense' }).click()
  await page.getByPlaceholder('Amount').fill('100')
  await page.locator('.field-payer').first().selectOption('Ann')

  await page.getByRole('button', { name: '+ Add expense' }).click()
  await page.locator('.expense-card').nth(1).getByPlaceholder('Amount').fill('100')
  await page.locator('.expense-card').nth(1).locator('.field-payer').selectOption('Bob')

  await page.getByRole('button', { name: 'Ledger' }).click()
  await expect(page.getByText('Nobody owes anybody.')).toBeVisible()
})
