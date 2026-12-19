// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { scanReceipt, scanReceiptLines, parseLineItems, guessCategory } from './receiptService'

const THAI_TAX_INVOICE_OCR = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../../e2e/fixtures/thai-tax-invoice.ocr.txt'),
  'utf8'
)

function mockCloudOcr(text: string) {
  vi.stubGlobal('fetch', vi.fn(async () => ({
    ok: true,
    json: async () => ({ text })
  })))
}

function mockCloudOcrFailure() {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false })))
}

const file = new File(['x'], 'receipt.jpg', { type: 'image/jpeg' })

afterEach(() => {
  vi.unstubAllGlobals()
  delete (window as unknown as { Tesseract?: unknown }).Tesseract
})

describe('scanReceipt — cloud OCR path', () => {
  it('extracts amount, date, and merchant from an English receipt total line', async () => {
    mockCloudOcr('Starbucks\n123 Main St\nTotal: 245.00\n12 Jan 2026')
    const result = await scanReceipt(file)
    expect(result).toEqual({ amount: '245.00', date: '2026-01-12', merchant: 'Starbucks', payer: null })
  })

  it('reads a Thai bank-transfer slip with the amount stacked on the next line', async () => {
    mockCloudOcr('ธนาคารกสิกรไทย\nโอนเงินสำเร็จ\nจำนวน\n1,250.50\n17 ก.ค. 2569')
    const result = await scanReceipt(file)
    expect(result.amount).toBe('1250.50')
    expect(result.date).toBe('2026-07-17') // Buddhist Era 2569 -> CE 2026
  })

  it('does not misread a bank account/reference number as the total', async () => {
    mockCloudOcr('Some Shop\nRef: 123456789012\nTotal 99.50')
    const result = await scanReceipt(file)
    expect(result.amount).toBe('99.50')
  })

  it('falls back to the largest decimal figure when no total-like line is present', async () => {
    mockCloudOcr('Random Store\n10.00\n25.50\n5.00')
    const result = await scanReceipt(file)
    expect(result.amount).toBe('25.50')
  })

  it('treats whitespace-only cloud text as no result and falls back to Tesseract', async () => {
    mockCloudOcr('   ')
    const recognize = vi.fn(async () => ({ data: { text: '----' } }))
    ;(window as unknown as { Tesseract: unknown }).Tesseract = { recognize }
    const result = await scanReceipt(file)
    expect(recognize).toHaveBeenCalledOnce()
    expect(result).toEqual({ amount: null, date: null, merchant: null, payer: null })
  })

  it('does not reject a Thai-only merchant name for lacking Latin letters', async () => {
    mockCloudOcr('ร้านอาหารทะเล\nรวม 500')
    const result = await scanReceipt(file)
    expect(result.merchant).toBe('ร้านอาหารทะเล')
  })

  it('extracts a bank-transfer slip: 2-digit-year date, reference-no fallback, and matched payer', async () => {
    mockCloudOcr(
      'Bangkok Bank\nTransaction successful\n16 Sep 26, 22:16\nAmount 85.00 THB\n' +
      'From นาย ศิวัจน์ 909-0-xxx732 Bangkok Bank\nTo P NATJONGKOLRAK 1-1037-0xxxx-91-6 PromptPay\n' +
      'Fee 0.00 THB\nBank reference no. 597071\nTransaction reference 2026091622165323009048908'
    )
    const result = await scanReceipt(file, ['ศิวัจน์', 'Alex'])
    expect(result.amount).toBe('85.00')
    expect(result.date).toBe('2026-09-16')
    expect(result.merchant).toBe('597071')
    expect(result.payer).toBe('ศิวัจน์')
  })

  it('prefers the Note/บันทึกช่วยจำ field over a reference number when present', async () => {
    mockCloudOcr('Bangkok Bank\nAmount 85.00 THB\nNote: dinner\nBank reference no. 597071')
    const result = await scanReceipt(file)
    expect(result.merchant).toBe('dinner')
  })

  it('leaves payer null when the From line matches no known person', async () => {
    mockCloudOcr('From Someone Else 909-0-xxx732 Bangkok Bank')
    const result = await scanReceipt(file, ['Alex', 'Sam'])
    expect(result.payer).toBeNull()
  })

  it('finds the reference number when the OCR splits its label and value onto separate lines', async () => {
    // real cloud OCR output stacks label/value pairs across lines, unlike the same-line shape above
    mockCloudOcr('Bangkok Bank\nAmount\n85.00 THB\nBank reference no.\n597071\nTransaction reference\n20260916')
    const result = await scanReceipt(file)
    expect(result.merchant).toBe('597071')
  })
})

describe('scanReceipt — falls back to Tesseract on any cloud failure', () => {
  beforeEach(() => {
    mockCloudOcrFailure()
  })

  it('uses the in-browser OCR result when the cloud call is not ok', async () => {
    const recognize = vi.fn(async () => ({ data: { text: 'Local Cafe\nTotal 42.00' } }))
    ;(window as unknown as { Tesseract: unknown }).Tesseract = { recognize }
    const result = await scanReceipt(file)
    expect(recognize).toHaveBeenCalledWith(file, 'eng+tha')
    expect(result.amount).toBe('42.00')
    expect(result.merchant).toBe('Local Cafe')
  })

  it('falls back when the cloud fetch throws (network error)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('network down') }))
    const recognize = vi.fn(async () => ({ data: { text: 'Fallback Shop\nTotal 10.00' } }))
    ;(window as unknown as { Tesseract: unknown }).Tesseract = { recognize }
    const result = await scanReceipt(file)
    expect(result.merchant).toBe('Fallback Shop')
  })
})

describe('parseLineItems', () => {
  it('extracts description + amount pairs and skips totals/tax/change', () => {
    const text = [
      'Cafe Central',
      'Latte Grande 120.00',
      'Croissant 45.00',
      'Subtotal 165.00',
      'VAT 11.55',
      'Total 176.55',
      'Change 23.45'
    ].join('\n')
    expect(parseLineItems(text)).toEqual([
      { desc: 'Latte Grande', amount: '120.00' },
      { desc: 'Croissant', amount: '45.00' }
    ])
  })

  it('accepts amount-first lines and Thai totals as skip labels', () => {
    const text = '120.00 กาแฟลาเต้\n45.50 ขนมปัง\nยอดรวม 165.50'
    expect(parseLineItems(text)).toEqual([
      { desc: 'กาแฟลาเต้', amount: '120.00' },
      { desc: 'ขนมปัง', amount: '45.50' }
    ])
  })

  it('dedupes identical desc+amount rows', () => {
    expect(parseLineItems('Water 20.00\nWater 20.00')).toEqual([{ desc: 'Water', amount: '20.00' }])
  })

  it('pairs a stacked item name with the amount on the next line', () => {
    const text = 'ชาเขียวนม ร้อน ขนาดใหญ่\n60.00\nครัวซองต์เนย\n45.00\nรวม\n105.00'
    expect(parseLineItems(text)).toEqual([
      { desc: 'ชาเขียวนม ร้อน ขนาดใหญ่', amount: '60.00' },
      { desc: 'ครัวซองต์เนย', amount: '45.00' }
    ])
  })

  it('parses a real Thai tax-invoice OCR dump (ใบกำกับภาษีอย่างย่อ) into merchandise lines only', () => {
    // Fixture mirrors iApp's documented หจก.บุญรอดคอฟฟี sample layout (issuer, tax id,
    // short-form tax invoice header, BE date) plus typical POS merchandise/totals/cash rows.
    expect(parseLineItems(THAI_TAX_INVOICE_OCR)).toEqual([
      { desc: 'ชาเขียวนม ร้อน ขนาดใหญ่', amount: '60.00' },
      { desc: 'ครัวซองต์เนย', amount: '45.00' },
      { desc: 'น้ำเปล่า', amount: '20.00' }
    ])
  })
})

describe('guessCategory', () => {
  it('maps obvious keywords and defaults to Other', () => {
    expect(guessCategory('Iced latte')).toBe('Cafe')
    expect(guessCategory('Grab taxi')).toBe('Transport')
    expect(guessCategory('Mystery SKU')).toBe('Other')
  })
})

describe('scanReceiptLines', () => {
  it('returns editable drafts for each merchandise line with guessed categories', async () => {
    mockCloudOcr('Starbucks\nLatte 120.00\nMuffin 55.00\nTotal 175.00\n12 Jan 2026')
    const result = await scanReceiptLines(file)
    expect(result.date).toBe('2026-01-12')
    expect(result.merchant).toBe('Starbucks')
    expect(result.lines).toEqual([
      expect.objectContaining({ desc: 'Latte', amount: '120.00', category: 'Cafe', include: true }),
      expect.objectContaining({ desc: 'Muffin', amount: '55.00', category: 'Other', include: true })
    ])
  })

  it('falls back to a single merchant+total candidate when no line items parse', async () => {
    mockCloudOcr(
      'Bangkok Bank\nAmount 85.00 THB\nBank reference no. 597071\n16 Sep 26'
    )
    const result = await scanReceiptLines(file, ['Alex'])
    expect(result.lines).toHaveLength(1)
    expect(result.lines[0]).toMatchObject({ desc: '597071', amount: '85.00', include: true })
    expect(result.date).toBe('2026-09-16')
  })

  it('reviews a real Thai tax-invoice OCR dump into dated drafts with Cafe/Food guesses', async () => {
    mockCloudOcr(THAI_TAX_INVOICE_OCR)
    const result = await scanReceiptLines(file)
    expect(result.date).toBe('2023-11-27') // 27/11/2566 BE → 2023-11-27 CE
    expect(result.merchant).toBe('หจก.บุญรอดคอฟฟี (ตลาดรัตนบุรี)')
    expect(result.lines).toEqual([
      expect.objectContaining({ desc: 'ชาเขียวนม ร้อน ขนาดใหญ่', amount: '60.00', category: 'Cafe', include: true }),
      expect.objectContaining({ desc: 'ครัวซองต์เนย', amount: '45.00', category: 'Other', include: true }),
      expect.objectContaining({ desc: 'น้ำเปล่า', amount: '20.00', category: 'Other', include: true })
    ])
  })
})
