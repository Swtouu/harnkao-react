import { describe, it, expect } from 'vitest'
import {
  NO_FILTERS, LIST_DESC_PREVIEW_MAX, expenseTHB, filterExpenses, sortExpenses, groupByDate, sumTHB, formatDayLabel, previewDesc
} from './expenseListService'
import type { Expense } from '../models'

let nextId = 1
function exp(over: Partial<Expense> = {}): Expense {
  return {
    id: nextId++, desc: '', notes: '', date: '', amount: '100', currency: 'THB', currencyRate: 1,
    payer: 'Ann', splitMode: 'equal', splitWith: ['Ann'], customAmounts: {}, category: '', receiptPath: null,
    ...over
  }
}

describe('previewDesc', () => {
  it('returns the placeholder for a blank description', () => {
    expect(previewDesc('')).toBe('(no description)')
    expect(previewDesc('   ')).toBe('(no description)')
  })

  it('returns short descriptions unchanged', () => {
    expect(previewDesc('Dinner')).toBe('Dinner')
  })

  it('trims long descriptions to a short preview with an ellipsis', () => {
    const long = '7-11 (น้ำแข็ง ไส้กรอก ช็อคคาราเมล ซาลาเปาอู๋ ไอศกรีมอู๋/จัส)'
    const preview = previewDesc(long)
    expect(preview.length).toBeLessThanOrEqual(LIST_DESC_PREVIEW_MAX)
    expect(preview.endsWith('…')).toBe(true)
    expect(preview).not.toBe(long)
    expect(long.startsWith(preview.slice(0, -1))).toBe(true)
  })
})

describe('expenseTHB', () => {
  it('returns the amount as-is for THB', () => {
    expect(expenseTHB(exp({ amount: '250.5' }))).toBe(250.5)
  })

  it('converts a foreign amount using its pinned rate (foreign units per 1 THB)', () => {
    expect(expenseTHB(exp({ amount: '10', currency: 'USD', currencyRate: 0.025 }))).toBeCloseTo(400)
  })

  it('is null when a foreign expense has no rate', () => {
    expect(expenseTHB(exp({ currency: 'USD', currencyRate: null }))).toBeNull()
  })

  it('is null for a blank, zero, negative, or non-numeric amount', () => {
    expect(expenseTHB(exp({ amount: '' }))).toBeNull()
    expect(expenseTHB(exp({ amount: '0' }))).toBeNull()
    expect(expenseTHB(exp({ amount: '-5' }))).toBeNull()
    expect(expenseTHB(exp({ amount: 'abc' }))).toBeNull()
  })
})

describe('filterExpenses', () => {
  const dinner = exp({ desc: 'Dinner at Nobu', notes: 'birthday', payer: 'Ann', category: 'Food' })
  const taxi   = exp({ desc: 'Taxi', payer: 'Bob', category: 'Transport' })
  const hotel  = exp({ desc: 'Hotel', payer: 'Ann', category: 'Hotel' })
  const all = [dinner, taxi, hotel]

  it('returns everything with no filters', () => {
    expect(filterExpenses(all, NO_FILTERS)).toEqual(all)
  })

  it('searches the description case-insensitively', () => {
    expect(filterExpenses(all, { ...NO_FILTERS, search: 'NOBU' })).toEqual([dinner])
  })

  it('searches the notes too', () => {
    expect(filterExpenses(all, { ...NO_FILTERS, search: 'birth' })).toEqual([dinner])
  })

  it('ignores surrounding whitespace in the search', () => {
    expect(filterExpenses(all, { ...NO_FILTERS, search: '  taxi ' })).toEqual([taxi])
  })

  it('filters by payer', () => {
    expect(filterExpenses(all, { ...NO_FILTERS, payer: 'Ann' })).toEqual([dinner, hotel])
  })

  it('filters by category', () => {
    expect(filterExpenses(all, { ...NO_FILTERS, category: 'Transport' })).toEqual([taxi])
  })

  it('combines filters with AND', () => {
    expect(filterExpenses(all, { search: 'h', payer: 'Ann', category: 'Hotel' })).toEqual([hotel])
    expect(filterExpenses(all, { search: 'taxi', payer: 'Ann', category: '' })).toEqual([])
  })
})

describe('sortExpenses', () => {
  const late    = exp({ date: '2026-01-03', amount: '50' })
  const early   = exp({ date: '2026-01-01', amount: '300' })
  const undated = exp({ date: '', amount: '200' })
  const noRate  = exp({ date: '2026-01-02', amount: '9999', currency: 'USD', currencyRate: null })
  const all = [late, undated, early, noRate]

  it('"entered" keeps the given order', () => {
    expect(sortExpenses(all, 'entered')).toEqual(all)
  })

  it('"date-asc" is oldest first with undated last', () => {
    expect(sortExpenses(all, 'date-asc')).toEqual([early, noRate, late, undated])
  })

  it('"date-desc" is newest first with undated still last', () => {
    expect(sortExpenses(all, 'date-desc')).toEqual([late, noRate, early, undated])
  })

  it('"amount-desc" sorts by THB value with unconvertible amounts last', () => {
    expect(sortExpenses(all, 'amount-desc')).toEqual([early, undated, late, noRate])
  })

  it('does not mutate its input', () => {
    const copy = [...all]
    sortExpenses(all, 'date-asc')
    expect(all).toEqual(copy)
  })

  it('keeps entry order between equal dates', () => {
    const a = exp({ date: '2026-02-01', desc: 'a' })
    const b = exp({ date: '2026-02-01', desc: 'b' })
    expect(sortExpenses([a, b], 'date-asc')).toEqual([a, b])
    expect(sortExpenses([a, b], 'date-desc')).toEqual([a, b])
  })
})

describe('groupByDate', () => {
  it('groups expenses that share a date, in order of first appearance', () => {
    const a = exp({ date: '2026-01-01', amount: '100' })
    const b = exp({ date: '2026-01-01', amount: '50' })
    const c = exp({ date: '2026-01-02', amount: '10' })
    const groups = groupByDate([a, b, c])
    expect(groups.map(g => g.date)).toEqual(['2026-01-01', '2026-01-02'])
    expect(groups[0].expenses).toEqual([a, b])
    expect(groups[0].totalTHB).toBe(150)
    expect(groups[1].totalTHB).toBe(10)
  })

  it('puts undated expenses in a group with an empty date', () => {
    const groups = groupByDate([exp({ date: '' })])
    expect(groups).toHaveLength(1)
    expect(groups[0].date).toBe('')
  })

  it('leaves unconvertible amounts out of a day subtotal', () => {
    const groups = groupByDate([
      exp({ date: '2026-01-01', amount: '100' }),
      exp({ date: '2026-01-01', currency: 'USD', currencyRate: null })
    ])
    expect(groups[0].totalTHB).toBe(100)
  })

  it('returns no groups for no expenses', () => {
    expect(groupByDate([])).toEqual([])
  })
})

describe('sumTHB', () => {
  it('adds up converted amounts, skipping unconvertible ones', () => {
    expect(sumTHB([
      exp({ amount: '100' }),
      exp({ amount: '10', currency: 'USD', currencyRate: 0.025 }),
      exp({ amount: '', currency: 'THB' }),
      exp({ currency: 'EUR', currencyRate: null })
    ])).toBeCloseTo(500)
  })

  it('is 0 for an empty list', () => {
    expect(sumTHB([])).toBe(0)
  })
})

describe('formatDayLabel', () => {
  it('formats an ISO date as "D Mon YYYY"', () => {
    expect(formatDayLabel('2026-01-02')).toBe('2 Jan 2026')
    expect(formatDayLabel('2026-12-31')).toBe('31 Dec 2026')
  })

  it('labels an empty date "No date"', () => {
    expect(formatDayLabel('')).toBe('No date')
  })
})
