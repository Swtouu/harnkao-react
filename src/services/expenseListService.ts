import type { Expense } from '../models'

export type SortMode = 'date-asc' | 'date-desc' | 'amount-desc' | 'entered'

export interface ListFilters {
  search: string
  payer: string
  category: string
}

export interface DayGroup {
  date: string
  expenses: Expense[]
  totalTHB: number
}

export const NO_FILTERS: ListFilters = { search: '', payer: '', category: '' }

/** Max characters shown in a list-row description preview (full text stays on the card). */
export const LIST_DESC_PREVIEW_MAX = 32

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** Short one-line label for ExpenseList rows — does not mutate the stored expense.desc. */
export function previewDesc(desc: string, maxLen = LIST_DESC_PREVIEW_MAX): string {
  const t = (desc ?? '').trim()
  if (!t) return '(no description)'
  if (t.length <= maxLen) return t
  return `${t.slice(0, maxLen - 1).trimEnd()}…`
}

export function expenseTHB(e: Expense): number | null {
  const rate = e.currency === 'THB' ? 1 : e.currencyRate
  const amt = parseFloat(e.amount)
  if (!rate || rate <= 0 || !(amt > 0)) return null
  return amt / rate
}

export function filterExpenses(expenses: Expense[], f: ListFilters): Expense[] {
  const q = f.search.trim().toLowerCase()
  return expenses.filter(e =>
    (!q || e.desc.toLowerCase().includes(q) || (e.notes ?? '').toLowerCase().includes(q)) &&
    (!f.payer || e.payer === f.payer) &&
    (!f.category || e.category === f.category)
  )
}

export function sortExpenses(expenses: Expense[], mode: SortMode): Expense[] {
  const list = [...expenses]
  if (mode === 'entered') return list
  if (mode === 'amount-desc') {
    return list.sort((a, b) => (expenseTHB(b) ?? -1) - (expenseTHB(a) ?? -1))
  }
  const dir = mode === 'date-asc' ? 1 : -1
  return list.sort((a, b) => {
    if (!a.date || !b.date) return a.date ? -1 : b.date ? 1 : 0
    return a.date === b.date ? 0 : (a.date < b.date ? -dir : dir)
  })
}

export function sumTHB(expenses: Expense[]): number {
  return expenses.reduce((sum, e) => sum + (expenseTHB(e) ?? 0), 0)
}

export function groupByDate(expenses: Expense[]): DayGroup[] {
  const groups = new Map<string, Expense[]>()
  for (const e of expenses) groups.set(e.date, [...(groups.get(e.date) ?? []), e])
  return [...groups].map(([date, list]) => ({ date, expenses: list, totalTHB: sumTHB(list) }))
}

export function formatDayLabel(date: string): string {
  if (!date) return 'No date'
  const [y, m, d] = date.split('-')
  return `${Number(d)} ${MONTHS[Number(m) - 1]} ${y}`
}
