// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { exportCSV, exportPDF } from './exportService'
import { googleFontsHref, printFontStack } from '../fonts'
import type { Expense, Trip } from '../models'

function expense(overrides: Partial<Expense>): Expense {
  return {
    id: Math.random(),
    desc: '', notes: '', date: '', amount: '0',
    currency: 'THB', currencyRate: 1,
    payer: '', splitMode: 'equal', splitWith: [], customAmounts: {}, category: '',
    ...overrides
  }
}

function trip(overrides: Partial<Trip>): Trip {
  return {
    id: 't1', tripName: 'Beach Trip', tripDateStart: '', tripDateEnd: '',
    people: [], expenses: [], settledTransfers: [], promptPay: {},
    ...overrides
  }
}

function captureDownload(): { blobs: Blob[]; filenames: string[] } {
  const blobs: Blob[] = []
  const filenames: string[] = []
  vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => { blobs.push(b as Blob); return 'blob:mock' })
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    filenames.push(this.download)
  })
  return { blobs, filenames }
}

afterEach(() => vi.restoreAllMocks())

describe('exportCSV', () => {
  it('names the file after the trip and downloads a CSV blob', () => {
    const { blobs, filenames } = captureDownload()
    exportCSV(trip({ tripName: 'Beach Trip!' }))
    expect(filenames).toEqual(['beach_trip__expenses.csv'])
    expect(blobs[0].type).toBe('text/csv;charset=utf-8')
  })

  it('writes header + one row per expense, converting to THB', async () => {
    const { blobs } = captureDownload()
    exportCSV(trip({
      people: ['A', 'B'],
      expenses: [expense({ date: '2026-01-01', desc: 'Lunch', amount: '10', currency: 'USD', currencyRate: 0.02, payer: 'A', splitWith: ['A', 'B'] })]
    }))
    const text = await blobs[0].text()
    const lines = text.replace(/^\uFEFF/, '').split('\r\n')
    expect(lines[0]).toBe('Date,Description,Category,Amount,Currency,Amount (THB),Paid by,Split with')
    expect(lines[1]).toBe('2026-01-01,Lunch,,10,USD,500,A,A; B')
  })

  it('quotes cells containing a comma', async () => {
    const { blobs } = captureDownload()
    exportCSV(trip({
      people: ['A'],
      expenses: [expense({ desc: 'Coffee, tea', amount: '50', payer: 'A', splitWith: ['A'] })]
    }))
    const text = await blobs[0].text()
    expect(text).toContain('"Coffee, tea"')
  })

  it('leaves Amount (THB) blank when the exchange rate is unavailable', async () => {
    const { blobs } = captureDownload()
    exportCSV(trip({
      people: ['A'],
      expenses: [expense({ amount: '10', currency: 'USD', currencyRate: null, payer: 'A', splitWith: ['A'] })]
    }))
    const text = await blobs[0].text()
    const lines = text.replace(/^\uFEFF/, '').split('\r\n')
    expect(lines[1]).toBe(',,,10,USD,,A,A')
  })
})

describe('exportPDF — Sarabun', () => {
  it('embeds the Sarabun stylesheet and stack so Thai trip text prints correctly', async () => {
    const { blobs } = captureDownload()
    vi.spyOn(window, 'open').mockReturnValue({} as Window)
    exportPDF(trip({
      tripName: 'ทริปเชียงใหม่',
      people: ['ฟ้า'],
      expenses: [expense({ desc: 'ข้าวซอย', amount: '80', payer: 'ฟ้า', splitWith: ['ฟ้า'] })]
    }))
    const html = await blobs[0].text()
    expect(html).toContain(googleFontsHref())
    expect(html).toContain(`font-family:${printFontStack()}`)
    expect(html).toContain('ทริปเชียงใหม่')
    expect(html).toContain('ข้าวซอย')
    expect(html).not.toContain('DM Sans')
  })
})
