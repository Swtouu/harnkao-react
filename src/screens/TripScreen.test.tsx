// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import TripScreen from './TripScreen'
import { useTripStore } from '../store/tripStore'
import { useToastStore } from '../store/toastStore'

vi.mock('../services/receiptService', () => ({ scanReceiptLines: vi.fn() }))
import { scanReceiptLines } from '../services/receiptService'
import type { ReceiptLinesScanResult } from '../services/receiptService'
vi.mock('../services/cloudSyncService', async importOriginal => ({
  ...(await importOriginal<typeof import('../services/cloudSyncService')>()),
  uploadReceipt: vi.fn()
}))
import { uploadReceipt } from '../services/cloudSyncService'

function linesScan(over: Partial<ReceiptLinesScanResult> = {}): ReceiptLinesScanResult {
  return {
    date: null,
    payer: null,
    merchant: null,
    lines: [{ key: '1', desc: 'Item', amount: '10.00', category: 'Other', include: true }],
    ...over
  }
}

beforeEach(() => {
  localStorage.clear()
  useTripStore.getState().createTrip()
  useToastStore.setState({ message: '', visible: false })
  vi.mocked(scanReceiptLines).mockReset()
  vi.mocked(uploadReceipt).mockReset()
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

describe('TripScreen — receipt gallery entry point', () => {
  it('is hidden with no receipts attached', () => {
    useTripStore.getState().addExpense()
    render(<TripScreen />)
    expect(screen.queryByText(/🖼 Receipts/)).not.toBeInTheDocument()
  })

  it('shows a count and opens the gallery', async () => {
    useTripStore.getState().addExpense({ desc: 'Taxi', receiptPath: 'trip/a.jpg' })
    const user = userEvent.setup()
    render(<TripScreen />)
    await user.click(screen.getByText('🖼 Receipts (1)'))
    const dialog = screen.getByRole('dialog', { name: 'Receipts' })
    expect(dialog).toBeInTheDocument()
    expect(within(dialog).getByText('Taxi')).toBeInTheDocument()
  })
})

describe('TripScreen — receipt scanning', () => {
  function fileInput() {
    return document.querySelector('input[type="file"]') as HTMLInputElement
  }

  async function uploadAndConfirm(user: ReturnType<typeof userEvent.setup>, label = /Add \d+ expense/) {
    await user.upload(fileInput(), new File(['x'], 'receipt.jpg', { type: 'image/jpeg' }))
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Review receipt lines' })).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: label }))
  }

  it('opens a review checklist and only adds included rows on confirm', async () => {
    vi.mocked(scanReceiptLines).mockResolvedValue(linesScan({
      date: '2026-01-12',
      merchant: 'Starbucks',
      lines: [
        { key: 'a', desc: 'Latte', amount: '245.00', category: 'Cafe', include: true },
        { key: 'b', desc: 'Tip', amount: '20.00', category: 'Other', include: true }
      ]
    }))
    const user = userEvent.setup()
    render(<TripScreen />)
    await user.upload(fileInput(), new File(['x'], 'receipt.jpg', { type: 'image/jpeg' }))

    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Review receipt lines' })).toBeInTheDocument())
    expect(useTripStore.getState().current.expenses).toHaveLength(0)
    expect(useToastStore.getState().message).toMatch(/^Found 2 lines/)

    await user.click(screen.getByLabelText('Include Tip'))
    await user.click(screen.getByRole('button', { name: 'Add 1 expense' }))

    await waitFor(() => expect(useTripStore.getState().current.expenses).toHaveLength(1))
    const [exp] = useTripStore.getState().current.expenses
    expect(exp.desc).toBe('Latte')
    expect(exp.amount).toBe('245.00')
    expect(exp.date).toBe('2026-01-12')
    expect(exp.category).toBe('Cafe')
    expect(useToastStore.getState().message).toMatch(/^Added 1 expense/)
  })

  it('applies a matched payer from the scan and passes the trip roster to scanReceiptLines', async () => {
    useTripStore.getState().addPerson('Alex')
    vi.mocked(scanReceiptLines).mockResolvedValue(linesScan({
      date: '2026-09-16',
      payer: 'Alex',
      merchant: '597071',
      lines: [{ key: '1', desc: '597071', amount: '85.00', category: 'Other', include: true }]
    }))
    const user = userEvent.setup()
    render(<TripScreen />)
    await uploadAndConfirm(user)

    await waitFor(() => expect(useTripStore.getState().current.expenses).toHaveLength(1))
    expect(useTripStore.getState().current.expenses[0].payer).toBe('Alex')
    expect(scanReceiptLines).toHaveBeenCalledWith(expect.anything(), useTripStore.getState().current.people)
  })

  it('adds a blank expense with a fallback toast when nothing was detected', async () => {
    vi.mocked(scanReceiptLines).mockResolvedValue({ date: null, payer: null, merchant: null, lines: [] })
    const user = userEvent.setup()
    render(<TripScreen />)
    await user.upload(fileInput(), new File(['x'], 'r.jpg', { type: 'image/jpeg' }))

    await waitFor(() => expect(useTripStore.getState().current.expenses).toHaveLength(1))
    expect(useTripStore.getState().current.expenses[0].amount).toBe('')
    expect(useToastStore.getState().message).toBe('Could not detect receipt details — expense added, fill it in')
    expect(screen.queryByRole('dialog', { name: 'Review receipt lines' })).not.toBeInTheDocument()
  })

  it('adds a blank expense and shows a failure toast when scanReceiptLines rejects', async () => {
    vi.mocked(scanReceiptLines).mockRejectedValue(new Error('boom'))
    const user = userEvent.setup()
    render(<TripScreen />)
    await user.upload(fileInput(), new File(['x'], 'r.jpg', { type: 'image/jpeg' }))

    await waitFor(() => expect(useTripStore.getState().current.expenses).toHaveLength(1))
    expect(useToastStore.getState().message).toBe('Could not scan receipt — expense added, fill it in')
  })

  it('does not upload a receipt when the trip is not cloud-synced', async () => {
    vi.mocked(scanReceiptLines).mockResolvedValue(linesScan())
    const user = userEvent.setup()
    render(<TripScreen />)
    await uploadAndConfirm(user)

    await waitFor(() => expect(useTripStore.getState().current.expenses).toHaveLength(1))
    expect(uploadReceipt).not.toHaveBeenCalled()
    expect(useTripStore.getState().current.expenses[0].receiptPath).toBeNull()
  })

  it('uploads the receipt and stores its path when the trip is cloud-synced', async () => {
    useTripStore.setState(s => ({ current: { ...s.current, cloudSync: true } }))
    vi.mocked(scanReceiptLines).mockResolvedValue(linesScan())
    vi.mocked(uploadReceipt).mockResolvedValue({ path: 'trip1/abc.jpg' })
    const user = userEvent.setup()
    render(<TripScreen />)
    await uploadAndConfirm(user)

    await waitFor(() => expect(useTripStore.getState().current.expenses).toHaveLength(1))
    expect(useTripStore.getState().current.expenses[0].receiptPath).toBe('trip1/abc.jpg')
  })

  it('still adds the expense with no receiptPath when the upload fails', async () => {
    useTripStore.setState(s => ({ current: { ...s.current, cloudSync: true } }))
    vi.mocked(scanReceiptLines).mockResolvedValue(linesScan({
      lines: [{ key: '1', desc: 'Item', amount: '10.00', category: 'Other', include: true }]
    }))
    vi.mocked(uploadReceipt).mockResolvedValue({ error: true })
    const user = userEvent.setup()
    render(<TripScreen />)
    await user.upload(fileInput(), new File(['x'], 'r.jpg', { type: 'image/jpeg' }))
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Review receipt lines' })).toBeInTheDocument())
    expect(useToastStore.getState().message).toContain('receipt photo could not be saved')
    await user.click(screen.getByRole('button', { name: 'Add 1 expense' }))

    await waitFor(() => expect(useTripStore.getState().current.expenses).toHaveLength(1))
    expect(useTripStore.getState().current.expenses[0].receiptPath).toBeNull()
    expect(useTripStore.getState().current.expenses[0].amount).toBe('10.00')
  })

  it('notes the failed upload alongside the OCR failure toast when both fail', async () => {
    useTripStore.setState(s => ({ current: { ...s.current, cloudSync: true } }))
    vi.mocked(scanReceiptLines).mockRejectedValue(new Error('boom'))
    vi.mocked(uploadReceipt).mockResolvedValue({ error: true })
    const user = userEvent.setup()
    render(<TripScreen />)
    await user.upload(fileInput(), new File(['x'], 'r.jpg', { type: 'image/jpeg' }))

    await waitFor(() => expect(useTripStore.getState().current.expenses).toHaveLength(1))
    expect(useToastStore.getState().message).toBe('Could not scan receipt — expense added, fill it in (receipt photo could not be saved)')
  })

  it('keeps the receipt path even when OCR itself fails', async () => {
    useTripStore.setState(s => ({ current: { ...s.current, cloudSync: true } }))
    vi.mocked(scanReceiptLines).mockRejectedValue(new Error('boom'))
    vi.mocked(uploadReceipt).mockResolvedValue({ path: 'trip1/abc.jpg' })
    const user = userEvent.setup()
    render(<TripScreen />)
    await user.upload(fileInput(), new File(['x'], 'r.jpg', { type: 'image/jpeg' }))

    await waitFor(() => expect(useTripStore.getState().current.expenses).toHaveLength(1))
    expect(useTripStore.getState().current.expenses[0].receiptPath).toBe('trip1/abc.jpg')
  })

  it('asks to extend the trip dates when the scanned date falls outside them, and does so on confirm', async () => {
    useTripStore.getState().updateTripMeta('tripDateStart', '2026-01-01')
    useTripStore.getState().updateTripMeta('tripDateEnd', '2026-01-05')
    vi.mocked(scanReceiptLines).mockResolvedValue(linesScan({
      date: '2026-01-10',
      lines: [{ key: '1', desc: 'Item', amount: '85.00', category: 'Other', include: true }]
    }))
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const user = userEvent.setup()
    render(<TripScreen />)
    await uploadAndConfirm(user)

    await waitFor(() => expect(useTripStore.getState().current.expenses).toHaveLength(1))
    expect(confirmSpy).toHaveBeenCalledWith(expect.stringContaining('2026-01-10'))
    expect(useTripStore.getState().current.tripDateEnd).toBe('2026-01-10')
    expect(useTripStore.getState().current.tripDateStart).toBe('2026-01-01')
  })

  it('leaves the trip dates untouched when the extend prompt is declined', async () => {
    useTripStore.getState().updateTripMeta('tripDateStart', '2026-01-01')
    useTripStore.getState().updateTripMeta('tripDateEnd', '2026-01-05')
    vi.mocked(scanReceiptLines).mockResolvedValue(linesScan({
      date: '2026-01-10',
      lines: [{ key: '1', desc: 'Item', amount: '85.00', category: 'Other', include: true }]
    }))
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    const user = userEvent.setup()
    render(<TripScreen />)
    await uploadAndConfirm(user)

    await waitFor(() => expect(useTripStore.getState().current.expenses).toHaveLength(1))
    expect(useTripStore.getState().current.tripDateEnd).toBe('2026-01-05')
  })

  it('never prompts when the scanned date already falls within the trip dates', async () => {
    useTripStore.getState().updateTripMeta('tripDateStart', '2026-01-01')
    useTripStore.getState().updateTripMeta('tripDateEnd', '2026-01-10')
    vi.mocked(scanReceiptLines).mockResolvedValue(linesScan({
      date: '2026-01-05',
      lines: [{ key: '1', desc: 'Item', amount: '85.00', category: 'Other', include: true }]
    }))
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const user = userEvent.setup()
    render(<TripScreen />)
    await uploadAndConfirm(user)

    await waitFor(() => expect(useTripStore.getState().current.expenses).toHaveLength(1))
    expect(confirmSpy).not.toHaveBeenCalled()
  })

  it('disables the scan button while scanning', async () => {
    let resolveScan!: (v: ReceiptLinesScanResult) => void
    vi.mocked(scanReceiptLines).mockReturnValue(new Promise(res => { resolveScan = res }))
    const user = userEvent.setup()
    render(<TripScreen />)
    await user.upload(fileInput(), new File(['x'], 'r.jpg', { type: 'image/jpeg' }))

    expect(screen.getByText('Scanning…')).toBeDisabled()
    resolveScan({ date: null, payer: null, merchant: null, lines: [] })
    await waitFor(() => expect(screen.getByText('📷 Scan receipt')).toBeInTheDocument())
  })

  it('adds nothing when the review modal is cancelled', async () => {
    vi.mocked(scanReceiptLines).mockResolvedValue(linesScan())
    const user = userEvent.setup()
    render(<TripScreen />)
    await user.upload(fileInput(), new File(['x'], 'r.jpg', { type: 'image/jpeg' }))
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Review receipt lines' })).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(useTripStore.getState().current.expenses).toHaveLength(0)
    expect(screen.queryByRole('dialog', { name: 'Review receipt lines' })).not.toBeInTheDocument()
  })
})

describe('TripScreen — collapse and list', () => {
  beforeEach(() => {
    let t = 0
    vi.spyOn(Date, 'now').mockImplementation(() => ++t)
    Element.prototype.scrollIntoView = vi.fn()
    const s = useTripStore.getState()
    s.addExpense({ desc: 'Dinner', amount: '300' })
    s.addExpense({ desc: 'Taxi', amount: '100' })
  })

  it('shows no collapse toolbar with fewer than two expenses', () => {
    useTripStore.getState().createTrip()
    useTripStore.getState().addExpense({ desc: 'Solo' })
    render(<TripScreen />)
    expect(screen.queryByRole('button', { name: 'Collapse all' })).not.toBeInTheDocument()
  })

  it('"Collapse all" folds every card, "Expand all" opens them again', async () => {
    const user = userEvent.setup()
    render(<TripScreen />)
    expect(screen.getAllByPlaceholderText('What was it?')).toHaveLength(2)
    await user.click(screen.getByRole('button', { name: 'Collapse all' }))
    expect(screen.queryAllByPlaceholderText('What was it?')).toHaveLength(0)
    await user.click(screen.getByRole('button', { name: 'Expand all' }))
    expect(screen.getAllByPlaceholderText('What was it?')).toHaveLength(2)
  })

  it('a single card can be collapsed and re-expanded on its own', async () => {
    const user = userEvent.setup()
    render(<TripScreen />)
    await user.click(screen.getAllByLabelText('Collapse expense')[0])
    expect(screen.getAllByPlaceholderText('What was it?')).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: /Expand expense 1/ }))
    expect(screen.getAllByPlaceholderText('What was it?')).toHaveLength(2)
  })

  it('clicking a list row expands that card and scrolls to it', async () => {
    const user = userEvent.setup()
    render(<TripScreen />)
    await user.click(screen.getByRole('button', { name: 'Collapse all' }))
    await user.click(within(document.querySelector('.expenses-sidebar') as HTMLElement).getByRole('button', { name: /Taxi/ }))
    expect(screen.getAllByPlaceholderText('What was it?')).toHaveLength(1)
    await waitFor(() => expect(Element.prototype.scrollIntoView).toHaveBeenCalled())
  })

  it('the "List" button opens the list as a dialog and Close dismisses it', async () => {
    const user = userEvent.setup()
    render(<TripScreen />)
    expect(screen.queryByRole('dialog', { name: 'Expense list' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /List/ }))
    const dialog = screen.getByRole('dialog', { name: 'Expense list' })
    expect(within(dialog).getByRole('button', { name: /Dinner/ })).toBeInTheDocument()
    expect(dialog.querySelector('.sidebar-title')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Close list' }))
    expect(screen.queryByRole('dialog', { name: 'Expense list' })).not.toBeInTheDocument()
  })

  it('picking a row in the dialog closes it and jumps to the card', async () => {
    const user = userEvent.setup()
    render(<TripScreen />)
    await user.click(screen.getByRole('button', { name: /List/ }))
    await user.click(within(screen.getByRole('dialog', { name: 'Expense list' })).getByRole('button', { name: /Taxi/ }))
    expect(screen.queryByRole('dialog', { name: 'Expense list' })).not.toBeInTheDocument()
    await waitFor(() => expect(Element.prototype.scrollIntoView).toHaveBeenCalled())
  })

  it('deleting a card shows an Undo toast that brings it back', async () => {
    const user = userEvent.setup()
    render(<TripScreen />)
    await user.click(screen.getAllByLabelText('Delete expense')[0])
    expect(useTripStore.getState().current.expenses).toHaveLength(1)
    useToastStore.getState().action!.onClick()
    expect(useTripStore.getState().current.expenses.map(e => e.desc)).toEqual(['Dinner', 'Taxi'])
  })
})
