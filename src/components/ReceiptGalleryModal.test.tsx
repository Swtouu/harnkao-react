// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ReceiptGalleryModal from './ReceiptGalleryModal'
import { useTripStore } from '../store/tripStore'
import { useToastStore } from '../store/toastStore'
vi.mock('../services/cloudSyncService', () => ({ getReceiptUrl: vi.fn() }))
import { getReceiptUrl } from '../services/cloudSyncService'

beforeEach(() => {
  localStorage.clear()
  useTripStore.getState().createTrip()
  vi.mocked(getReceiptUrl).mockReset()
})

describe('ReceiptGalleryModal', () => {
  it('shows an empty state when no expense has a receipt', () => {
    useTripStore.getState().addExpense()
    render(<ReceiptGalleryModal onClose={() => {}} />)
    expect(screen.getByText('No receipts attached yet.')).toBeInTheDocument()
  })

  it('lists only expenses with a receipt, showing desc/date/amount', () => {
    useTripStore.getState().addExpense({ desc: 'Taxi', date: '2026-09-17', amount: '250', receiptPath: 'trip/a.jpg' })
    useTripStore.getState().addExpense({ desc: 'No receipt here' })
    render(<ReceiptGalleryModal onClose={() => {}} />)
    expect(screen.getByText('Taxi')).toBeInTheDocument()
    expect(screen.getByText('2026-09-17 · 250 THB')).toBeInTheDocument()
    expect(screen.queryByText('No receipt here')).not.toBeInTheDocument()
  })

  it('falls back to "Untitled expense" for a blank description', () => {
    useTripStore.getState().addExpense({ receiptPath: 'trip/a.jpg' })
    render(<ReceiptGalleryModal onClose={() => {}} />)
    expect(screen.getByText('Untitled expense')).toBeInTheDocument()
  })

  it('fetches a fresh signed url and opens it on click', async () => {
    useTripStore.getState().addExpense({ desc: 'Taxi', receiptPath: 'trip/a.jpg' })
    vi.mocked(getReceiptUrl).mockResolvedValue('https://signed.example/a')
    vi.spyOn(window, 'open').mockImplementation(() => null)
    const user = userEvent.setup()
    render(<ReceiptGalleryModal onClose={() => {}} />)

    await user.click(screen.getByText('📎 View'))
    expect(getReceiptUrl).toHaveBeenCalledWith(useTripStore.getState().current.id, 'trip/a.jpg')
    expect(window.open).toHaveBeenCalledWith('https://signed.example/a', '_blank')
  })

  it('toasts instead of opening when the signed url fetch fails', async () => {
    useTripStore.getState().addExpense({ desc: 'Taxi', receiptPath: 'trip/a.jpg' })
    vi.mocked(getReceiptUrl).mockResolvedValue(null)
    const user = userEvent.setup()
    render(<ReceiptGalleryModal onClose={() => {}} />)

    await user.click(screen.getByText('📎 View'))
    await vi.waitFor(() => expect(useToastStore.getState().message).toBe('Could not load the receipt photo'))
  })

  it('calls onClose when the backdrop is clicked', async () => {
    useTripStore.getState().addExpense()
    const onClose = vi.fn()
    const user = userEvent.setup()
    render(<ReceiptGalleryModal onClose={onClose} />)
    await user.click(screen.getByRole('dialog').parentElement!)
    expect(onClose).toHaveBeenCalled()
  })
})
