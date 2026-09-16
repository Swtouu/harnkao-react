// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import TripScreen from './TripScreen'
import { useTripStore } from '../store/tripStore'
import { useToastStore } from '../store/toastStore'

vi.mock('../services/receiptService', () => ({ scanReceipt: vi.fn() }))
import { scanReceipt } from '../services/receiptService'

beforeEach(() => {
  localStorage.clear()
  useTripStore.getState().createTrip()
  useToastStore.setState({ message: '', visible: false })
  vi.mocked(scanReceipt).mockReset()
})

describe('TripScreen — expenses list', () => {
  it('shows the empty state when there are no expenses', () => {
    render(<TripScreen />)
    expect(screen.getByText('No expenses yet — add one below.')).toBeInTheDocument()
  })

  it('"+ Add expense" adds a card, numbered from 1', async () => {
    const user = userEvent.setup()
    render(<TripScreen />)
    await user.click(screen.getByText('+ Add expense'))
    expect(useTripStore.getState().current.expenses).toHaveLength(1)
    expect(screen.getByText('1')).toBeInTheDocument()
    await user.click(screen.getByText('+ Add expense'))
    expect(screen.getByText('2')).toBeInTheDocument()
  })
})

describe('TripScreen — receipt scanning', () => {
  function fileInput() {
    return document.querySelector('input[type="file"]') as HTMLInputElement
  }

  it('adds an expense pre-filled with the scanned fields and shows a summary toast', async () => {
    vi.mocked(scanReceipt).mockResolvedValue({ amount: '245.00', date: '2026-01-12', merchant: 'Starbucks', payer: null })
    const user = userEvent.setup()
    render(<TripScreen />)
    const file = new File(['x'], 'receipt.jpg', { type: 'image/jpeg' })
    await user.upload(fileInput(), file)

    await waitFor(() => expect(useTripStore.getState().current.expenses).toHaveLength(1))
    const [exp] = useTripStore.getState().current.expenses
    expect(exp.amount).toBe('245.00')
    expect(exp.date).toBe('2026-01-12')
    expect(exp.desc).toBe('Starbucks')
    expect(useToastStore.getState().message).toMatch(/^Detected Starbucks/)
  })

  it('applies a matched payer from the scan and passes the trip roster to scanReceipt', async () => {
    useTripStore.getState().addPerson('Alex')
    vi.mocked(scanReceipt).mockResolvedValue({ amount: '85.00', date: '2026-09-16', merchant: '597071', payer: 'Alex' })
    const user = userEvent.setup()
    render(<TripScreen />)
    await user.upload(fileInput(), new File(['x'], 'receipt.jpg', { type: 'image/jpeg' }))

    await waitFor(() => expect(useTripStore.getState().current.expenses).toHaveLength(1))
    expect(useTripStore.getState().current.expenses[0].payer).toBe('Alex')
    expect(scanReceipt).toHaveBeenCalledWith(expect.anything(), useTripStore.getState().current.people)
  })

  it('adds a blank expense with a fallback toast when nothing was detected', async () => {
    vi.mocked(scanReceipt).mockResolvedValue({ amount: null, date: null, merchant: null, payer: null })
    const user = userEvent.setup()
    render(<TripScreen />)
    await user.upload(fileInput(), new File(['x'], 'r.jpg', { type: 'image/jpeg' }))

    await waitFor(() => expect(useTripStore.getState().current.expenses).toHaveLength(1))
    expect(useTripStore.getState().current.expenses[0].amount).toBe('')
    expect(useToastStore.getState().message).toBe('Could not detect receipt details — expense added, fill it in')
  })

  it('adds a blank expense and shows a failure toast when scanReceipt rejects', async () => {
    vi.mocked(scanReceipt).mockRejectedValue(new Error('boom'))
    const user = userEvent.setup()
    render(<TripScreen />)
    await user.upload(fileInput(), new File(['x'], 'r.jpg', { type: 'image/jpeg' }))

    await waitFor(() => expect(useTripStore.getState().current.expenses).toHaveLength(1))
    expect(useToastStore.getState().message).toBe('Could not scan receipt — expense added, fill it in')
  })

  it('disables the scan button while scanning', async () => {
    let resolveScan!: (v: { amount: null; date: null; merchant: null; payer: null }) => void
    vi.mocked(scanReceipt).mockReturnValue(new Promise(res => { resolveScan = res }))
    const user = userEvent.setup()
    render(<TripScreen />)
    await user.upload(fileInput(), new File(['x'], 'r.jpg', { type: 'image/jpeg' }))

    expect(screen.getByText('Scanning…')).toBeDisabled()
    resolveScan({ amount: null, date: null, merchant: null, payer: null })
    await waitFor(() => expect(screen.getByText('📷 Scan receipt')).toBeInTheDocument())
  })
})
