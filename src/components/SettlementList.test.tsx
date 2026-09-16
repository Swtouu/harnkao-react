// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import SettlementList from './SettlementList'
import { useTripStore } from '../store/tripStore'
import { useCurrencyStore } from '../store/currencyStore'

vi.mock('qrcode', () => ({ default: { toDataURL: vi.fn(async () => 'data:image/png;base64,x') } }))

beforeEach(() => {
  localStorage.clear()
  useTripStore.getState().createTrip()
  useTripStore.getState().addPerson('Ann')
  useTripStore.getState().addPerson('Bob')
  useCurrencyStore.setState({ displayCurrency: 'THB', rates: {}, source: 'offline', ageMinutes: 0 })
})

describe('SettlementList', () => {
  it('shows the all-settled empty state when there are no settlements', () => {
    render(<SettlementList settlements={[]} />)
    expect(screen.getByText('All settled up! 🎉')).toBeInTheDocument()
  })

  it('renders each settlement with the converted amount', () => {
    render(<SettlementList settlements={[{ from: 'Bob', to: 'Ann', amount: 150 }]} />)
    expect(screen.getByText('Bob')).toBeInTheDocument()
    expect(screen.getByText('Ann')).toBeInTheDocument()
    expect(screen.getByText('฿150.00')).toBeInTheDocument()
  })

  it('marks a settlement paid, which hides its QR button and flips the mark-paid label', async () => {
    const user = userEvent.setup()
    render(<SettlementList settlements={[{ from: 'Bob', to: 'Ann', amount: 150 }]} />)
    await user.click(screen.getByText('Mark paid'))
    expect(useTripStore.getState().current.settledTransfers).toEqual(['Bob→Ann'])
    expect(screen.getByText('✓ Paid')).toBeInTheDocument()
    expect(screen.queryByLabelText('PromptPay QR for Ann')).not.toBeInTheDocument()
  })

  it('opens the PromptPay modal from the QR button', async () => {
    const user = userEvent.setup()
    render(<SettlementList settlements={[{ from: 'Bob', to: 'Ann', amount: 150 }]} />)
    await user.click(screen.getByLabelText('PromptPay QR for Ann'))
    expect(screen.getByRole('dialog', { name: 'PromptPay QR' })).toBeInTheDocument()
  })
})
