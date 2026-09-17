import { test, expect } from '@playwright/test'

const SLIP_TEXT = `Bangkok Bank
Transaction successful
16 Sep 26, 22:16
Amount 85.00 THB
From นาย ศิวัจน์ 909-0-xxx732 Bangkok Bank
To P NATJONGKOLRAK 1-1037-0xxxx-91-6 PromptPay
Fee 0.00 THB
Bank reference no. 597071
Transaction reference 2026091622165323009048908`

test.beforeEach(async ({ page }) => {
  await page.goto('/')
})

test('scanning a bank-transfer slip fills amount, date, description, and matched payer', async ({ page }) => {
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

  await expect(page.getByText(/^Detected/)).toBeVisible()
  const card = page.locator('.expense-card')
  await expect(card.getByPlaceholder('What was it?')).toHaveValue('597071')
  await expect(card.getByPlaceholder('Amount')).toHaveValue('85.00')
  await expect(card.locator('.field-payer')).toHaveValue('ศิวัจน์')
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

  await expect(page.getByText(/^Detected/)).toBeVisible()
  await expect(page.locator('.trip-date-input').nth(1)).not.toContainText('End date')
  await expect(page.locator('.date-range-warn')).toHaveCount(0)
})

test('adds a blank expense with a failure toast when both cloud OCR and the Tesseract fallback fail', async ({ page }) => {
  await page.route('**/api/ocr', route => route.fulfill({ status: 502, body: 'OCR upstream failed' }))
  // Tesseract's CDN script itself failing to load is what makes scanReceipt() reject end-to-end
  await page.route('**/tesseract.min.js', route => route.abort())

  await page.setInputFiles('input[type="file"]', {
    name: 'receipt.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.from('fake-image-bytes')
  })

  await expect(page.getByText('Could not scan receipt — expense added, fill it in')).toBeVisible()
  await expect(page.locator('.expense-card')).toHaveCount(1)
})
