// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import TripScreen from './TripScreen'
import { useTripStore } from '../store/tripStore'
import { useToastStore } from '../store/toastStore'

vi.mock('../services/receiptService', () => ({ scanReceipt: vi.fn() }))
import { scanReceipt } from '../services/receiptService'
vi.mock('../services/cloudSyncService', async importOriginal => ({
  ...(await importOriginal<typeof import('../services/cloudSyncService')>()),
  uploadReceipt: vi.fn()
}))
import { uploadReceipt } from '../services/cloudSyncService'

beforeEach(() => {
  localStorage.clear()
  useTripStore.getState().createTrip()
  useToastStore.setState({ message: '', visible: false })
  vi.mocked(scanReceipt).mockReset()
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

  it('does not upload a receipt when the trip is not cloud-synced', async () => {
    vi.mocked(scanReceipt).mockResolvedValue({ amount: '10', date: null, merchant: null, payer: null })
    const user = userEvent.setup()
    render(<TripScreen />)
    await user.upload(fileInput(), new File(['x'], 'r.jpg', { type: 'image/jpeg' }))

    await waitFor(() => expect(useTripStore.getState().current.expenses).toHaveLength(1))
    expect(uploadReceipt).not.toHaveBeenCalled()
    expect(useTripStore.getState().current.expenses[0].receiptPath).toBeNull()
  })

  it('uploads the receipt and stores its path when the trip is cloud-synced', async () => {
    useTripStore.setState(s => ({ current: { ...s.current, cloudSync: true } }))
    vi.mocked(scanReceipt).mockResolvedValue({ amount: '10', date: null, merchant: null, payer: null })
    vi.mocked(uploadReceipt).mockResolvedValue({ path: 'trip1/abc.jpg' })
    const user = userEvent.setup()
    render(<TripScreen />)
    await user.upload(fileInput(), new File(['x'], 'r.jpg', { type: 'image/jpeg' }))

    await waitFor(() => expect(useTripStore.getState().current.expenses).toHaveLength(1))
    expect(useTripStore.getState().current.expenses[0].receiptPath).toBe('trip1/abc.jpg')
  })

  it('still adds the expense with no receiptPath when the upload fails', async () => {
    useTripStore.setState(s => ({ current: { ...s.current, cloudSync: true } }))
    vi.mocked(scanReceipt).mockResolvedValue({ amount: '10', date: null, merchant: null, payer: null })
    vi.mocked(uploadReceipt).mockResolvedValue({ error: true })
    const user = userEvent.setup()
    render(<TripScreen />)
    await user.upload(fileInput(), new File(['x'], 'r.jpg', { type: 'image/jpeg' }))

    await waitFor(() => expect(useTripStore.getState().current.expenses).toHaveLength(1))
    expect(useTripStore.getState().current.expenses[0].receiptPath).toBeNull()
    expect(useTripStore.getState().current.expenses[0].amount).toBe('10')
    expect(useToastStore.getState().message).toContain('receipt photo could not be saved')
  })

  it('notes the failed upload alongside the OCR failure toast when both fail', async () => {
    useTripStore.setState(s => ({ current: { ...s.current, cloudSync: true } }))
    vi.mocked(scanReceipt).mockRejectedValue(new Error('boom'))
    vi.mocked(uploadReceipt).mockResolvedValue({ error: true })
    const user = userEvent.setup()
    render(<TripScreen />)
    await user.upload(fileInput(), new File(['x'], 'r.jpg', { type: 'image/jpeg' }))

    await waitFor(() => expect(useTripStore.getState().current.expenses).toHaveLength(1))
    expect(useToastStore.getState().message).toBe('Could not scan receipt — expense added, fill it in (receipt photo could not be saved)')
  })

  it('keeps the receipt path even when OCR itself fails', async () => {
    useTripStore.setState(s => ({ current: { ...s.current, cloudSync: true } }))
    vi.mocked(scanReceipt).mockRejectedValue(new Error('boom'))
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
    vi.mocked(scanReceipt).mockResolvedValue({ amount: '85.00', date: '2026-01-10', merchant: null, payer: null })
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const user = userEvent.setup()
    render(<TripScreen />)
    await user.upload(fileInput(), new File(['x'], 'receipt.jpg', { type: 'image/jpeg' }))

    await waitFor(() => expect(useTripStore.getState().current.expenses).toHaveLength(1))
    expect(confirmSpy).toHaveBeenCalledWith(expect.stringContaining('2026-01-10'))
    expect(useTripStore.getState().current.tripDateEnd).toBe('2026-01-10')
    expect(useTripStore.getState().current.tripDateStart).toBe('2026-01-01')
  })

  it('leaves the trip dates untouched when the extend prompt is declined', async () => {
    useTripStore.getState().updateTripMeta('tripDateStart', '2026-01-01')
    useTripStore.getState().updateTripMeta('tripDateEnd', '2026-01-05')
    vi.mocked(scanReceipt).mockResolvedValue({ amount: '85.00', date: '2026-01-10', merchant: null, payer: null })
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    const user = userEvent.setup()
    render(<TripScreen />)
    await user.upload(fileInput(), new File(['x'], 'receipt.jpg', { type: 'image/jpeg' }))

    await waitFor(() => expect(useTripStore.getState().current.expenses).toHaveLength(1))
    expect(useTripStore.getState().current.tripDateEnd).toBe('2026-01-05')
  })

  it('never prompts when the scanned date already falls within the trip dates', async () => {
    useTripStore.getState().updateTripMeta('tripDateStart', '2026-01-01')
    useTripStore.getState().updateTripMeta('tripDateEnd', '2026-01-10')
    vi.mocked(scanReceipt).mockResolvedValue({ amount: '85.00', date: '2026-01-05', merchant: null, payer: null })
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const user = userEvent.setup()
    render(<TripScreen />)
    await user.upload(fileInput(), new File(['x'], 'receipt.jpg', { type: 'image/jpeg' }))

    await waitFor(() => expect(useTripStore.getState().current.expenses).toHaveLength(1))
    expect(confirmSpy).not.toHaveBeenCalled()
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
