// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { scanReceipt } from './receiptService'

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
    expect(result).toEqual({ amount: '245.00', date: '2026-01-12', merchant: 'Starbucks' })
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
    expect(result).toEqual({ amount: null, date: null, merchant: null })
  })

  it('does not reject a Thai-only merchant name for lacking Latin letters', async () => {
    mockCloudOcr('ร้านอาหารทะเล\nรวม 500')
    const result = await scanReceipt(file)
    expect(result.merchant).toBe('ร้านอาหารทะเล')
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
