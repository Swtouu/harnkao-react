import { test, expect } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.getByPlaceholder('Add person…').fill('Ann')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByPlaceholder('Add person…').fill('Bob')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('button', { name: '+ Add expense' }).click()
  await page.getByPlaceholder('Amount').fill('300')
  await page.getByRole('button', { name: 'Summary' }).click()
})

test('generates a scannable QR after entering a PromptPay number', async ({ page }) => {
  await page.getByRole('button', { name: /PromptPay QR for/ }).click()
  await expect(page.getByRole('dialog', { name: 'PromptPay QR' })).toBeVisible()
  await expect(page.getByText('PromptPay number for')).toBeVisible()

  await page.getByPlaceholder('08X XXX XXXX').fill('123')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText(/Enter a valid phone/)).toBeVisible()

  await page.getByPlaceholder('08X XXX XXXX').fill('0812345678')
  await page.getByRole('button', { name: 'Save' }).click()

  const img = page.locator('img[alt^="PromptPay QR"]')
  await expect(img).toBeVisible()
  // Ann paid, split with Bob — Bob owes Ann, so the settlement (and QR) pays Ann
  await expect(img).toHaveAttribute('alt', /pay Ann ฿150\.00/)
  await expect(img).toHaveAttribute('src', /^data:image/)
})

test('remembers the saved number and offers to edit it on reopen', async ({ page }) => {
  await page.getByRole('button', { name: /PromptPay QR for/ }).click()
  await page.getByPlaceholder('08X XXX XXXX').fill('0812345678')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.locator('img[alt^="PromptPay QR"]')).toBeVisible()

  await page.getByRole('button', { name: /Edit number/ }).click()
  await expect(page.getByPlaceholder('08X XXX XXXX')).toHaveValue('0812345678')
})
