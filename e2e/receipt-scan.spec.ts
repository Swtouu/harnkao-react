import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test, expect } from '@playwright/test'

const FIXTURES = join(process.cwd(), 'e2e/fixtures')
const THAI_TAX_INVOICE_OCR = readFileSync(join(FIXTURES, 'thai-tax-invoice.ocr.txt'), 'utf8')
const THAI_TAX_INVOICE_PNG = join(FIXTURES, 'thai-tax-invoice.png')

const SLIP_TEXT = `Bangkok Bank
Transaction successful
16 Sep 26, 22:16
Amount 85.00 THB
From นาย ศิวัจน์ 909-0-xxx732 Bangkok Bank
To P NATJONGKOLRAK 1-1037-0xxxx-91-6 PromptPay
Fee 0.00 THB
Bank reference no. 597071
Transaction reference 2026091622165323009048908`

const MERCH_TEXT = `Cafe Central
12 Jan 2026
Latte Grande 120.00
Croissant 45.00
Total 165.00`

test.beforeEach(async ({ page }) => {
  await page.goto('/')
})

test('scanning a bank-transfer slip opens review, then fills amount, date, description, and matched payer', async ({ page }) => {
  await page.getByPlaceholder('Add person…').fill('ศิวัจน์')
  await page.getByRole('button', { name: 'Add', exact: true }).click()

  await page.route('**/api/ocr', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ text: SLIP_TEXT })
  }))

  await page.setInputFiles('input[type="file"]', {
    name: 'receipt.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.from('fake-image-bytes')
  })

  const dialog = page.getByRole('dialog', { name: 'Review receipt lines' })
  await expect(dialog).toBeVisible()
  await expect(page.getByText(/^Found 1 line/)).toBeVisible()
  await dialog.getByRole('button', { name: 'Add 1 expense' }).click()

  await expect(page.getByText(/^Added 1 expense/)).toBeVisible()
  const card = page.locator('.expense-card')
  await expect(card.getByPlaceholder('What was it?')).toHaveValue('597071')
  await expect(card.getByPlaceholder('Amount')).toHaveValue('85.00')
  await expect(card.locator('.field-payer')).toHaveValue('ศิวัจน์')
})

test('merchandise receipt lines can be excluded before confirming', async ({ page }) => {
  await page.route('**/api/ocr', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ text: MERCH_TEXT })
  }))

  await page.setInputFiles('input[type="file"]', {
    name: 'receipt.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.from('fake-image-bytes')
  })

  const dialog = page.getByRole('dialog', { name: 'Review receipt lines' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByLabel('Description').nth(0)).toHaveValue('Latte Grande')
  await expect(dialog.getByLabel('Description').nth(1)).toHaveValue('Croissant')

  await dialog.getByLabel('Include Croissant').uncheck()
  await dialog.getByRole('button', { name: 'Add 1 expense' }).click()

  await expect(page.locator('.expense-card')).toHaveCount(1)
  await expect(page.locator('.expense-card').getByPlaceholder('What was it?')).toHaveValue('Latte Grande')
  await expect(page.locator('.expense-card').getByPlaceholder('Amount')).toHaveValue('120.00')
})

test('uploads a real Thai tax-invoice image and confirms only included merchandise lines', async ({ page }) => {
  // Image + OCR dump are paired fixtures shaped like a ใบกำกับภาษีอย่างย่อ
  // (issuer/tax id/header from iApp's public sample; multi-item POS body for the review flow).
  // /api/ocr is still mocked so CI does not call a paid OCR vendor.
  await page.route('**/api/ocr', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ text: THAI_TAX_INVOICE_OCR })
  }))

  await page.setInputFiles('input[type="file"]', THAI_TAX_INVOICE_PNG)

  const dialog = page.getByRole('dialog', { name: 'Review receipt lines' })
  await expect(dialog).toBeVisible()
  await expect(page.getByText(/^Found 3 lines/)).toBeVisible()
  await expect(dialog.getByLabel('Description').nth(0)).toHaveValue('ชาเขียวนม ร้อน ขนาดใหญ่')
  await expect(dialog.getByLabel('Amount').nth(0)).toHaveValue('60.00')
  await expect(dialog.getByLabel('Description').nth(1)).toHaveValue('ครัวซองต์เนย')
  await expect(dialog.getByLabel('Description').nth(2)).toHaveValue('น้ำเปล่า')

  await dialog.getByLabel('Include น้ำเปล่า').uncheck()
  await dialog.getByRole('button', { name: 'Add 2 expenses' }).click()

  await expect(page.getByText(/^Added 2 expenses/)).toBeVisible()
  await expect(page.locator('.expense-card')).toHaveCount(2)
  await expect(page.locator('.expense-card').nth(0).getByPlaceholder('What was it?')).toHaveValue('ชาเขียวนม ร้อน ขนาดใหญ่')
  await expect(page.locator('.expense-card').nth(0).getByPlaceholder('Amount')).toHaveValue('60.00')
  await expect(page.locator('.expense-card').nth(0).getByRole('button').filter({ hasText: '27 Nov 2023' })).toBeVisible()
  await expect(page.locator('.expense-card').nth(1).getByPlaceholder('What was it?')).toHaveValue('ครัวซองต์เนย')
  await expect(page.locator('.expense-card').nth(1).getByPlaceholder('Amount')).toHaveValue('45.00')

  const sidebar = page.locator('.expenses-sidebar')
  await expect(sidebar.getByRole('button', { name: /ชาเขียวนม/ })).toBeVisible()
  await expect(sidebar.getByRole('button', { name: /ครัวซองต์เนย/ })).toBeVisible()
  await expect(sidebar.getByRole('button', { name: /น้ำเปล่า/ })).toHaveCount(0)
})

test('on a phone-sized screen, receipt review and the List sheet both work', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.route('**/api/ocr', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ text: THAI_TAX_INVOICE_OCR })
  }))

  await page.setInputFiles('input[type="file"]', THAI_TAX_INVOICE_PNG)

  const review = page.getByRole('dialog', { name: 'Review receipt lines' })
  await expect(review).toBeVisible()
  await review.getByLabel('Include น้ำเปล่า').uncheck()
  await review.getByRole('button', { name: 'Add 2 expenses' }).click()

  await expect(page.locator('.expense-card')).toHaveCount(2)
  await expect(page.locator('.expenses-sidebar')).not.toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)

  await page.getByRole('button', { name: /List/ }).click()
  const list = page.getByRole('dialog', { name: 'Expense list' })
  await expect(list).toBeVisible()
  await expect(list.getByRole('button', { name: /ชาเขียวนม/ })).toBeVisible()
  await expect(list.getByRole('button', { name: /ครัวซองต์เนย/ })).toBeVisible()
  await expect(list.getByRole('button', { name: /น้ำเปล่า/ })).toHaveCount(0)
  await list.getByRole('button', { name: /ครัวซองต์เนย/ }).click()
  await expect(list).not.toBeVisible()
  await expect(page.locator('.expense-card-highlighted').getByPlaceholder('What was it?')).toHaveValue('ครัวซองต์เนย')
})

test('a receipt dated outside the trip dates offers to extend them, and does so on confirm', async ({ page }) => {
  // narrow the trip to day 1–5 of the current month, so the slip's day-16 date falls outside it
  await page.locator('.trip-date-input').first().click()
  await page.getByRole('button', { name: '1', exact: true }).click()
  await page.locator('.trip-date-input').nth(1).click()
  await page.getByRole('button', { name: '5', exact: true }).click()

  await page.route('**/api/ocr', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ text: SLIP_TEXT })
  }))

  page.once('dialog', dialog => {
    expect(dialog.message()).toContain('outside the trip\'s dates')
    dialog.accept()
  })
  await page.setInputFiles('input[type="file"]', {
    name: 'receipt.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.from('fake-image-bytes')
  })

  await page.getByRole('dialog', { name: 'Review receipt lines' }).getByRole('button', { name: 'Add 1 expense' }).click()

  await expect(page.getByText(/^Added 1 expense/)).toBeVisible()
  await expect(page.locator('.trip-date-input').nth(1)).not.toContainText('End date')
  await expect(page.locator('.date-range-warn')).toHaveCount(0)
})

test('adds a blank expense with a failure toast when both cloud OCR and the Tesseract fallback fail', async ({ page }) => {
  await page.route('**/api/ocr', route => route.fulfill({ status: 502, body: 'OCR upstream failed' }))
  // Tesseract's CDN script itself failing to load is what makes scanReceiptLines() reject end-to-end
  await page.route('**/tesseract.min.js', route => route.abort())

  await page.setInputFiles('input[type="file"]', {
    name: 'receipt.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.from('fake-image-bytes')
  })

  await expect(page.getByText('Could not scan receipt — expense added, fill it in')).toBeVisible()
  await expect(page.locator('.expense-card')).toHaveCount(1)
})
