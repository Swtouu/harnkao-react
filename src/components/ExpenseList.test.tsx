// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ExpenseList from './ExpenseList'
import { useTripStore } from '../store/tripStore'
import { useCurrencyStore } from '../store/currencyStore'

let t = 0
beforeEach(() => {
  localStorage.clear()
  vi.spyOn(Date, 'now').mockImplementation(() => ++t)
  useTripStore.getState().createTrip()
  useTripStore.getState().addPerson('Ann')
  useTripStore.getState().addPerson('Bob')
  useCurrencyStore.setState({ displayCurrency: 'THB', rates: {}, source: 'offline', ageMinutes: 0 })
})

afterEach(() => {
  vi.restoreAllMocks()
})

function add(fields: Parameters<ReturnType<typeof useTripStore.getState>['addExpense']>[0], category = '') {
  useTripStore.getState().addExpense(fields)
  const list = useTripStore.getState().current.expenses
  const id = list[list.length - 1].id
  if (category) useTripStore.getState().updateExpense(id, 'category', category as never)
  return id
}

function renderList(props: { selectedId?: number | null; onSelect?: (id: number) => void } = {}) {
  return render(<ExpenseList selectedId={props.selectedId ?? null} onSelect={props.onSelect ?? (() => {})} />)
}

describe('ExpenseList — rows', () => {
  it('shows an empty state with no expenses', () => {
    renderList()
    expect(screen.getByText('No expenses')).toBeInTheDocument()
  })

  it('hides the inner title when used inside the mobile list sheet', () => {
    add({ desc: 'Dinner', amount: '300' })
    render(<ExpenseList selectedId={null} onSelect={() => {}} hideTitle />)
    expect(screen.queryByText('Expenses')).not.toBeInTheDocument()
    expect(screen.getByText('1 item')).toBeInTheDocument()
  })

  it('shows description, date, payer, amount with currency symbol, and category emoji per row', () => {
    add({ desc: 'Dinner', amount: '300', date: '2026-01-02', payer: 'Bob' }, 'Food')
    renderList()
    const row = screen.getByRole('button', { name: /Dinner/ })
    expect(within(row).getByText('Dinner')).toBeInTheDocument()
    expect(within(row).getByText('Bob')).toBeInTheDocument()
    expect(within(row).getByText('฿300')).toBeInTheDocument()
    expect(within(row).getByText('🍽')).toBeInTheDocument()
  })

  it('falls back to placeholders for a blank description or amount', () => {
    add({})
    renderList()
    expect(screen.getByText('(no description)')).toBeInTheDocument()
    expect(screen.getByText('—')).toBeInTheDocument()
  })

  it('shows only a short preview for a long description, with the full text in the title', () => {
    const long = '7-11 (น้ำแข็ง ไส้กรอก ช็อคคาราเมล ซาลาเปาอู๋ ไอศกรีมอู๋/จัส)'
    add({ desc: long, amount: '120' })
    renderList()
    expect(screen.queryByText(long)).not.toBeInTheDocument()
    const row = screen.getByRole('button', { name: /7-11/ })
    expect(row).toHaveAttribute('title', long)
    const desc = row.querySelector('.expense-list-desc')
    expect(desc?.textContent).toMatch(/…$/)
    expect((desc?.textContent ?? '').length).toBeLessThan(long.length)
  })

  it('counts items, singular and plural', () => {
    add({ desc: 'A' })
    const { unmount } = renderList()
    expect(screen.getByText('1 item')).toBeInTheDocument()
    unmount()
    add({ desc: 'B' })
    renderList()
    expect(screen.getByText('2 items')).toBeInTheDocument()
  })

  it('calls onSelect with the row\'s expense id', async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    const id = add({ desc: 'Dinner' })
    renderList({ onSelect })
    await user.click(screen.getByRole('button', { name: /Dinner/ }))
    expect(onSelect).toHaveBeenCalledWith(id)
  })

  it('marks the selected row with aria-current', () => {
    const id = add({ desc: 'Dinner' })
    add({ desc: 'Taxi' })
    renderList({ selectedId: id })
    expect(screen.getByRole('button', { name: /Dinner/ })).toHaveAttribute('aria-current', 'true')
    expect(screen.getByRole('button', { name: /Taxi/ })).not.toHaveAttribute('aria-current')
  })
})

describe('ExpenseList — total', () => {
  it('shows the THB total of every listed expense', () => {
    add({ desc: 'A', amount: '100' })
    add({ desc: 'B', amount: '250' })
    renderList()
    expect(document.querySelector('.sidebar-total-value')).toHaveTextContent('฿350.00')
  })

  it('adds the display-currency equivalent when it is not THB', () => {
    useCurrencyStore.setState({ displayCurrency: 'USD', rates: { USD: 0.02 }, source: 'live', ageMinutes: 0 })
    add({ desc: 'A', amount: '500' })
    renderList()
    expect(document.querySelector('.sidebar-total-converted')).toHaveTextContent('$10.00')
  })

  it('totals only the matching expenses while filtering', async () => {
    const user = userEvent.setup()
    add({ desc: 'Dinner', amount: '300' })
    add({ desc: 'Taxi', amount: '100' })
    renderList()
    await user.type(screen.getByLabelText('Search expenses'), 'taxi')
    expect(document.querySelector('.sidebar-total-value')).toHaveTextContent('฿100.00')
  })
})

describe('ExpenseList — day groups', () => {
  it('groups by date, oldest first, with a subtotal on each heading', () => {
    add({ desc: 'Lunch', amount: '100', date: '2026-01-02' })
    add({ desc: 'Snack', amount: '200', date: '2026-01-02' })
    add({ desc: 'Taxi', amount: '50', date: '2026-01-01' })
    renderList()
    const headings = screen.getAllByRole('heading', { level: 3 })
    expect(headings.map(h => h.textContent)).toEqual(['1 Jan 2026฿50.00', '2 Jan 2026฿300.00'])
  })

  it('puts undated expenses under "No date"', () => {
    add({ desc: 'Mystery', amount: '10' })
    renderList()
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('No date')
  })
})

describe('ExpenseList — search and filters', () => {
  beforeEach(() => {
    add({ desc: 'Dinner', amount: '300', payer: 'Ann' }, 'Food')
    add({ desc: 'Taxi', amount: '100', payer: 'Bob' }, 'Transport')
    add({ desc: 'Hotel', amount: '900', payer: 'Ann' }, 'Hotel')
  })

  it('search narrows the rows and the count', async () => {
    const user = userEvent.setup()
    renderList()
    await user.type(screen.getByLabelText('Search expenses'), 'tax')
    expect(screen.queryByRole('button', { name: /Dinner/ })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Taxi/ })).toBeInTheDocument()
    expect(screen.getByText('1 of 3 items')).toBeInTheDocument()
  })

  it('shows a no-matches message when nothing fits', async () => {
    const user = userEvent.setup()
    renderList()
    await user.type(screen.getByLabelText('Search expenses'), 'zzz')
    expect(screen.getByText('No matching expenses')).toBeInTheDocument()
  })

  it('filters by payer', async () => {
    const user = userEvent.setup()
    renderList()
    await user.selectOptions(screen.getByLabelText('Filter by payer'), 'Ann')
    expect(screen.getByRole('button', { name: /Dinner/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Hotel/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Taxi/ })).not.toBeInTheDocument()
  })

  it('filters by category', async () => {
    const user = userEvent.setup()
    renderList()
    await user.selectOptions(screen.getByLabelText('Filter by category'), 'Transport')
    expect(screen.getByRole('button', { name: /Taxi/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Dinner/ })).not.toBeInTheDocument()
  })

  it('"Clear" resets every filter', async () => {
    const user = userEvent.setup()
    renderList()
    await user.type(screen.getByLabelText('Search expenses'), 'tax')
    await user.selectOptions(screen.getByLabelText('Filter by payer'), 'Bob')
    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(screen.getByLabelText('Search expenses')).toHaveValue('')
    expect(screen.getByLabelText('Filter by payer')).toHaveValue('')
    expect(screen.getByText('3 items')).toBeInTheDocument()
  })

  it('shows "Clear" only while a filter is active', async () => {
    const user = userEvent.setup()
    renderList()
    expect(screen.queryByRole('button', { name: 'Clear filters' })).not.toBeInTheDocument()
    await user.type(screen.getByLabelText('Search expenses'), 'a')
    expect(screen.getByRole('button', { name: 'Clear filters' })).toBeInTheDocument()
  })
})

describe('ExpenseList — sorting', () => {
  beforeEach(() => {
    add({ desc: 'Small', amount: '10', date: '2026-01-03' })
    add({ desc: 'Big', amount: '900', date: '2026-01-01' })
    add({ desc: 'Mid', amount: '100', date: '2026-01-02' })
  })

  function rowNames() {
    return screen.getAllByRole('button').map(b => b.textContent ?? '').filter(x => /Small|Big|Mid/.test(x))
      .map(x => /Small|Big|Mid/.exec(x)![0])
  }

  it('defaults to oldest first', () => {
    renderList()
    expect(rowNames()).toEqual(['Big', 'Mid', 'Small'])
  })

  it('newest first reverses the dates', async () => {
    const user = userEvent.setup()
    renderList()
    await user.selectOptions(screen.getByLabelText('Sort expenses'), 'date-desc')
    expect(rowNames()).toEqual(['Small', 'Mid', 'Big'])
  })

  it('highest amount first drops the day headings', async () => {
    const user = userEvent.setup()
    renderList()
    await user.selectOptions(screen.getByLabelText('Sort expenses'), 'amount-desc')
    expect(rowNames()).toEqual(['Big', 'Mid', 'Small'])
    expect(screen.queryAllByRole('heading', { level: 3 })).toHaveLength(0)
  })

  it('"entered" keeps the order the expenses were added in', async () => {
    const user = userEvent.setup()
    renderList()
    await user.selectOptions(screen.getByLabelText('Sort expenses'), 'entered')
    expect(rowNames()).toEqual(['Small', 'Big', 'Mid'])
  })
})
