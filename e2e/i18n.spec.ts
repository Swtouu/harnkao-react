import { test, expect } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
})

test('switching language to Thai relabels the main buttons and tabs', async ({ page }) => {
  await page.getByLabel('Language').selectOption('th')
  await expect(page.locator('html')).toHaveAttribute('lang', 'th')
  await expect(page.getByRole('button', { name: 'ค่าใช้จ่าย', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'สรุป' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'สมุดบัญชี' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'แชร์ทริป' })).toBeVisible()
  await expect(page.getByText('+ เพิ่มรายการ')).toBeVisible()
  await expect(page.getByRole('button', { name: /สแกนใบเสร็จ/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'ทริปของฉัน' })).toBeVisible()
  await page.getByRole('button', { name: 'สรุป' }).click()
  await expect(page.getByText('ยอดใช้จ่ายรวม')).toBeVisible()
})

test('Thai choice survives a reload', async ({ page }) => {
  await page.getByLabel('Language').selectOption('th')
  await page.reload()
  await expect(page.getByRole('button', { name: 'ค่าใช้จ่าย', exact: true })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'th')
})
