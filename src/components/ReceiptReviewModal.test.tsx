// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ReceiptReviewModal from './ReceiptReviewModal'
import type { ReceiptLineDraft } from '../services/receiptService'

const LINES: ReceiptLineDraft[] = [
  { key: 'a', desc: 'Latte', amount: '120.00', category: 'Cafe', include: true },
  { key: 'b', desc: 'Croissant', amount: '45.00', category: 'Food', include: true }
]

describe('ReceiptReviewModal', () => {
  it('renders each line with include checked by default', () => {
    render(
      <ReceiptReviewModal lines={LINES} date="2026-01-12" payer="Alex" onConfirm={() => {}} onCancel={() => {}} />
    )
    expect(screen.getByRole('dialog', { name: 'Review receipt lines' })).toBeInTheDocument()
    expect(screen.getByDisplayValue('Latte')).toBeInTheDocument()
    expect(screen.getByDisplayValue('120.00')).toBeInTheDocument()
    expect(screen.getByLabelText('Include Latte')).toBeChecked()
    expect(screen.getByLabelText('Include Croissant')).toBeChecked()
    expect(screen.getByText(/date 2026-01-12/)).toBeInTheDocument()
    expect(screen.getByText(/payer Alex/)).toBeInTheDocument()
  })

  it('excludes unchecked rows from confirm and allows editing included ones', async () => {
    const onConfirm = vi.fn()
    const user = userEvent.setup()
    render(
      <ReceiptReviewModal lines={LINES} date={null} payer={null} onConfirm={onConfirm} onCancel={() => {}} />
    )

    await user.click(screen.getByLabelText('Include Croissant'))
    const descInputs = screen.getAllByLabelText('Description')
    await user.clear(descInputs[0])
    await user.type(descInputs[0], 'Iced latte')
    const amountInputs = screen.getAllByLabelText('Amount')
    await user.clear(amountInputs[0])
    await user.type(amountInputs[0], '135.00')

    await user.click(screen.getByRole('button', { name: 'Add 1 expense' }))
    expect(onConfirm).toHaveBeenCalledOnce()
    expect(onConfirm).toHaveBeenCalledWith([
      expect.objectContaining({ key: 'a', desc: 'Iced latte', amount: '135.00', include: true })
    ])
  })

  it('disables confirm when nothing is included', async () => {
    const onConfirm = vi.fn()
    const user = userEvent.setup()
    render(
      <ReceiptReviewModal lines={LINES} date={null} payer={null} onConfirm={onConfirm} onCancel={() => {}} />
    )
    await user.click(screen.getByLabelText('Include Latte'))
    await user.click(screen.getByLabelText('Include Croissant'))
    expect(screen.getByRole('button', { name: 'Add expenses' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Add expenses' }))
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('calls onCancel from Cancel', async () => {
    const onCancel = vi.fn()
    const user = userEvent.setup()
    render(
      <ReceiptReviewModal lines={LINES} date={null} payer={null} onConfirm={() => {}} onCancel={onCancel} />
    )
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalledOnce()
  })
})
