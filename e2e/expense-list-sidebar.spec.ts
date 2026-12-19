import { test, expect } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.getByPlaceholder('Add person…').fill('Ann')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByPlaceholder('Add person…').fill('Bob')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
})

async function addExpense(page: import('@playwright/test').Page, desc: string, amount: string) {
  await page.getByRole('button', { name: '+ Add expense' }).click()
  const cards = page.locator('.expense-card')
  const card = cards.last()
  await card.getByPlaceholder('What was it?').fill(desc)
  await card.getByPlaceholder('Amount').fill(amount)
}

test('the List button stays hidden on a desktop-width layout that already shows the sidebar', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await addExpense(page, 'Dinner', '300')
  await expect(page.locator('.expenses-sidebar')).toBeVisible()
  await expect(page.getByRole('button', { name: /List/ })).toHaveCount(0)
})

test('the sidebar lists every expense with its total, and clicking one scrolls to and highlights its card', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await addExpense(page, 'Dinner', '300')
  await addExpense(page, 'Taxi', '100')

  const sidebar = page.locator('.expenses-sidebar')
  await expect(sidebar.getByRole('button', { name: /Dinner/ })).toBeVisible()
  await expect(sidebar.getByRole('button', { name: /Taxi/ })).toBeVisible()
  await expect(sidebar.locator('.sidebar-total-value')).toHaveText('฿400.00')

  await sidebar.getByRole('button', { name: /Taxi/ }).click()
  const taxiCard = page.locator('.expense-card-highlighted')
  await expect(taxiCard).toBeVisible()
  await expect(taxiCard.getByPlaceholder('What was it?')).toHaveValue('Taxi')
})

test('searching the sidebar narrows both the rows and the total', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await addExpense(page, 'Dinner', '300')
  await addExpense(page, 'Taxi', '100')

  const sidebar = page.locator('.expenses-sidebar')
  await sidebar.getByLabel('Search expenses').fill('taxi')
  await expect(sidebar.getByRole('button', { name: /Dinner/ })).toHaveCount(0)
  await expect(sidebar.getByRole('button', { name: /Taxi/ })).toBeVisible()
  await expect(sidebar.locator('.sidebar-total-value')).toHaveText('฿100.00')
})

test('"Collapse all" folds every card to a one-line summary', async ({ page }) => {
  await addExpense(page, 'Dinner', '300')
  await addExpense(page, 'Taxi', '100')

  await page.getByRole('button', { name: 'Collapse all' }).click()
  await expect(page.locator('.expense-card-collapsed')).toHaveCount(2)
  await expect(page.getByPlaceholder('What was it?')).toHaveCount(0)

  await page.getByRole('button', { name: 'Expand all' }).click()
  await expect(page.getByPlaceholder('What was it?')).toHaveCount(2)
})

test('deleting an expense offers Undo, which brings it back', async ({ page }) => {
  await addExpense(page, 'Dinner', '300')

  await page.getByRole('button', { name: 'Delete expense' }).click()
  await expect(page.getByText('No expenses yet — add one below.')).toBeVisible()

  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByPlaceholder('What was it?')).toHaveValue('Dinner')
})

test('on a narrow screen the sidebar is hidden and the "List" button opens it as a dialog', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await addExpense(page, 'Dinner', '300')
  await expect(page.locator('.expenses-sidebar')).not.toBeVisible()

  await page.getByRole('button', { name: /List/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Expense list' })
  await expect(dialog.getByRole('button', { name: /Dinner/ })).toBeVisible()

  await dialog.getByRole('button', { name: /Dinner/ }).click()
  await expect(dialog).not.toBeVisible()
})
