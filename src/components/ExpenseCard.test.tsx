// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ExpenseCard from './ExpenseCard'
import { useTripStore } from '../store/tripStore'
import { useCurrencyStore } from '../store/currencyStore'
import { useToastStore } from '../store/toastStore'
import type { Expense } from '../models'
vi.mock('../services/cloudSyncService', () => ({ getReceiptUrl: vi.fn() }))
import { getReceiptUrl } from '../services/cloudSyncService'

function currentExpense(): Expense {
  return useTripStore.getState().current.expenses[0]
}

beforeEach(() => {
  localStorage.clear()
  useTripStore.getState().createTrip()
  useTripStore.getState().addPerson('Ann')
  useTripStore.getState().addPerson('Bob')
  useTripStore.getState().addExpense()
  useCurrencyStore.setState({ displayCurrency: 'THB', rates: {}, source: 'offline', ageMinutes: 0 })
  vi.mocked(getReceiptUrl).mockReset()
})

// ExpenseCard receives its expense as a prop rather than reading the store itself
// (TripScreen re-renders it on every store change) — subscribe here so edits round-trip.
function ReactiveCard() {
  const expense = useTripStore(s => s.current.expenses[0])
  // TripScreen only ever renders a card for an expense still in the list
  return expense ? <ExpenseCard expense={expense} index={1} /> : null
}

function renderCard() {
  return render(<ReactiveCard />)
}

describe('ExpenseCard — field edits', () => {
  it('updates the description on typing', async () => {
    const user = userEvent.setup()
    renderCard()
    await user.type(screen.getByPlaceholderText('What was it?'), 'Dinner')
    expect(currentExpense().desc).toBe('Dinner')
  })

  it('updates the amount field', async () => {
    const user = userEvent.setup()
    renderCard()
    await user.type(screen.getByPlaceholderText('Amount'), '250')
    expect(currentExpense().amount).toBe('250')
  })

  it('pins the currency rate at selection time when switching to a foreign currency', async () => {
    useCurrencyStore.setState({ rates: { USD: 0.03 } })
    const user = userEvent.setup()
    renderCard()
    const [, currencySelect] = screen.getAllByRole('combobox')
    await user.selectOptions(currencySelect, 'USD')
    expect(currentExpense().currency).toBe('USD')
    expect(currentExpense().currencyRate).toBe(0.03)
  })

  it('pins currencyRate back to 1 when switching back to THB', async () => {
    useCurrencyStore.setState({ rates: { USD: 0.03 } })
    const user = userEvent.setup()
    renderCard()
    const [, currencySelect] = screen.getAllByRole('combobox')
    await user.selectOptions(currencySelect, 'USD')
    await user.selectOptions(currencySelect, 'THB')
    expect(currentExpense().currencyRate).toBe(1)
  })
})

describe('ExpenseCard — split controls', () => {
  it('defaults to equal split with everyone included', () => {
    const { container } = renderCard()
    expect(currentExpense().splitWith).toEqual(['Ann', 'Bob'])
    const toggles = container.querySelectorAll('.split-toggle')
    expect(toggles).toHaveLength(2)
    toggles.forEach(btn => expect(btn).toHaveClass('active'))
  })

  it('toggling a person off removes them from splitWith', async () => {
    const user = userEvent.setup()
    const { container } = renderCard()
    const [, bobToggle] = container.querySelectorAll('.split-toggle')
    await user.click(bobToggle)
    expect(currentExpense().splitWith).toEqual(['Ann'])
  })

  it('switching to custom mode clears customAmounts and shows per-person inputs', async () => {
    const user = userEvent.setup()
    renderCard()
    await user.click(screen.getByText('$ Custom'))
    expect(currentExpense().splitMode).toBe('custom')
    expect(currentExpense().customAmounts).toEqual({})
    expect(screen.getAllByPlaceholderText('0')).toHaveLength(2)
  })

  it('entering a custom amount updates that person\'s share', async () => {
    const user = userEvent.setup()
    renderCard()
    await user.click(screen.getByText('$ Custom'))
    const [annInput] = screen.getAllByPlaceholderText('0')
    await user.type(annInput, '100')
    expect(currentExpense().customAmounts.Ann).toBe('100')
  })
})

describe('ExpenseCard — header actions', () => {
  it('duplicate adds a second expense', async () => {
    const user = userEvent.setup()
    renderCard()
    await user.click(screen.getByLabelText('Duplicate expense'))
    expect(useTripStore.getState().current.expenses).toHaveLength(2)
  })

  it('delete removes the expense', async () => {
    const user = userEvent.setup()
    renderCard()
    await user.click(screen.getByLabelText('Delete expense'))
    expect(useTripStore.getState().current.expenses).toHaveLength(0)
  })
})

describe('ExpenseCard — repeat', () => {
  it('disables the repeat button when the expense has no date', () => {
    renderCard()
    expect(screen.getByLabelText('Repeat expense')).toBeDisabled()
  })

  it('clones the expense onto each day up to the chosen end date', async () => {
    const user = userEvent.setup()
    useTripStore.getState().updateExpense(currentExpense().id, 'date', '2026-01-10')
    renderCard()
    await user.click(screen.getByLabelText('Repeat expense'))
    await user.click(screen.getByText('11 Jan 2026')) // pre-filled to the day after the expense's own date
    await user.click(screen.getByRole('button', { name: '12' }))
    await user.click(screen.getByRole('button', { name: 'Repeat' }))
    const { expenses } = useTripStore.getState().current
    expect(expenses).toHaveLength(3)
    expect(expenses.map(e => e.date)).toEqual(['2026-01-10', '2026-01-11', '2026-01-12'])
  })

  it('cancel closes the picker without adding any expense', async () => {
    const user = userEvent.setup()
    useTripStore.getState().updateExpense(currentExpense().id, 'date', '2026-01-10')
    renderCard()
    await user.click(screen.getByLabelText('Repeat expense'))
    await user.click(screen.getByText('Cancel'))
    expect(screen.queryByText('End date')).not.toBeInTheDocument()
    expect(useTripStore.getState().current.expenses).toHaveLength(1)
  })
})

describe('ExpenseCard — receipt attachment', () => {
  it('shows no receipt link when the expense has no receiptPath', () => {
    renderCard()
    expect(screen.queryByText('📎 Receipt')).not.toBeInTheDocument()
  })

  it('opens a freshly fetched signed url in a new tab when clicked', async () => {
    useTripStore.getState().updateExpense(currentExpense().id, 'receiptPath', 'trip1/x.jpg')
    vi.mocked(getReceiptUrl).mockResolvedValue('https://signed.example/x')
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    const user = userEvent.setup()
    renderCard()
    await user.click(screen.getByText('📎 Receipt'))
    expect(getReceiptUrl).toHaveBeenCalledWith(useTripStore.getState().current.id, 'trip1/x.jpg')
    expect(openSpy).toHaveBeenCalledWith('https://signed.example/x', '_blank')
  })

  it('shows a toast instead of opening a tab when the signed url can\'t be fetched', async () => {
    useTripStore.getState().updateExpense(currentExpense().id, 'receiptPath', 'trip1/x.jpg')
    vi.mocked(getReceiptUrl).mockResolvedValue(null)
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    const user = userEvent.setup()
    renderCard()
    await user.click(screen.getByText('📎 Receipt'))
    expect(openSpy).not.toHaveBeenCalled()
    expect(useToastStore.getState().message).toBe('Could not load the receipt photo')
  })
})

describe('ExpenseCard — date range warning', () => {
  it('shows a warning when the expense date falls outside the trip dates', () => {
    useTripStore.getState().updateTripMeta('tripDateStart', '2026-01-01')
    useTripStore.getState().updateTripMeta('tripDateEnd', '2026-01-10')
    useTripStore.getState().updateExpense(currentExpense().id, 'date', '2026-02-01')
    renderCard()
    expect(screen.getByText('Outside trip dates')).toBeInTheDocument()
  })

  it('shows no warning when the date is within range', () => {
    useTripStore.getState().updateTripMeta('tripDateStart', '2026-01-01')
    useTripStore.getState().updateTripMeta('tripDateEnd', '2026-01-10')
    useTripStore.getState().updateExpense(currentExpense().id, 'date', '2026-01-05')
    renderCard()
    expect(screen.queryByText('Outside trip dates')).not.toBeInTheDocument()
  })
})

describe('ExpenseCard — footer amount summary', () => {
  it('shows the per-person split amount for an equal split', () => {
    useTripStore.getState().updateExpense(currentExpense().id, 'amount', '300')
    renderCard()
    expect(screen.getByText('฿150.00 / person')).toBeInTheDocument()
  })

  it('shows "Balanced" when custom amounts sum to the total', () => {
    const id = currentExpense().id
    useTripStore.getState().updateExpense(id, 'amount', '100')
    useTripStore.getState().setSplitMode(id, 'custom')
    useTripStore.getState().updateCustomAmount(id, 'Ann', '60')
    useTripStore.getState().updateCustomAmount(id, 'Bob', '40')
    renderCard()
    expect(screen.getByText('✓ Balanced')).toBeInTheDocument()
  })

  it('shows the over/under amount when custom amounts do not match the total', () => {
    const id = currentExpense().id
    useTripStore.getState().updateExpense(id, 'amount', '100')
    useTripStore.getState().setSplitMode(id, 'custom')
    useTripStore.getState().updateCustomAmount(id, 'Ann', '60')
    renderCard()
    expect(screen.getByText(/under/)).toBeInTheDocument()
  })
})
