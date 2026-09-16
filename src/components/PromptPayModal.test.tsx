// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import PromptPayModal from './PromptPayModal'
import { useTripStore } from '../store/tripStore'
import { useToastStore } from '../store/toastStore'

const toDataURL = vi.fn(async (..._args: unknown[]) => 'data:image/png;base64,x')
vi.mock('qrcode', () => ({ default: { toDataURL: (...args: unknown[]) => toDataURL(...args) } }))

beforeEach(() => {
  localStorage.clear()
  useTripStore.getState().createTrip()
  useToastStore.setState({ message: '', visible: false })
  toDataURL.mockClear()
})

const settlement = { from: 'Bob', to: 'Ann', amount: 150 }

describe('PromptPayModal — no saved number yet', () => {
  it('opens straight into edit mode asking for a PromptPay number', () => {
    render(<PromptPayModal settlement={settlement} onClose={() => {}} />)
    expect(screen.getByPlaceholderText('08X XXX XXXX')).toBeInTheDocument()
  })

  it('rejects an invalid number and shows a toast instead of saving', async () => {
    const user = userEvent.setup()
    render(<PromptPayModal settlement={settlement} onClose={() => {}} />)
    await user.type(screen.getByPlaceholderText('08X XXX XXXX'), '123')
    await user.click(screen.getByText('Save'))
    expect(useToastStore.getState().message).toMatch(/valid phone/)
    expect(useTripStore.getState().current.promptPay.Ann).toBeUndefined()
  })

  it('saves a valid number and renders the QR', async () => {
    const user = userEvent.setup()
    render(<PromptPayModal settlement={settlement} onClose={() => {}} />)
    await user.type(screen.getByPlaceholderText('08X XXX XXXX'), '0812345678')
    await user.click(screen.getByText('Save'))
    expect(useTripStore.getState().current.promptPay.Ann).toBe('0812345678')
    expect(await screen.findByAltText(/PromptPay QR: pay Ann/)).toBeInTheDocument()
  })
})

describe('PromptPayModal — number already saved', () => {
  beforeEach(() => {
    useTripStore.getState().setPromptPay('Ann', '0812345678')
  })

  it('shows the QR directly, with the amount rounded to 2 decimals', async () => {
    render(<PromptPayModal settlement={{ ...settlement, amount: 99.999 }} onClose={() => {}} />)
    expect(screen.getByText('฿100.00')).toBeInTheDocument()
    expect(await screen.findByAltText(/PromptPay QR/)).toBeInTheDocument()
  })

  it('"Edit number" returns to the input pre-filled with the saved id', async () => {
    const user = userEvent.setup()
    render(<PromptPayModal settlement={settlement} onClose={() => {}} />)
    await screen.findByAltText(/PromptPay QR/)
    await user.click(screen.getByText('Edit number (0812345678)'))
    expect(screen.getByPlaceholderText('08X XXX XXXX')).toHaveValue('0812345678')
  })
})

describe('PromptPayModal — closing', () => {
  it('calls onClose when the backdrop is clicked', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(<PromptPayModal settlement={settlement} onClose={onClose} />)
    await user.click(screen.getByRole('dialog').parentElement!)
    expect(onClose).toHaveBeenCalled()
  })
})
