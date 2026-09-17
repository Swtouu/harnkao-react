// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import AppHeader from './AppHeader'
import { useTripStore } from '../store/tripStore'
import { useCurrencyStore } from '../store/currencyStore'

beforeEach(() => {
  localStorage.clear()
  useTripStore.getState().createTrip()
  useCurrencyStore.setState({ displayCurrency: 'THB', rates: {}, source: 'offline', ageMinutes: 0 })
})

describe('AppHeader', () => {
  it('updates the trip name as the user types', async () => {
    const user = userEvent.setup()
    render(<AppHeader theme="light" onToggleTheme={() => {}} />)
    await user.type(screen.getByPlaceholderText('Trip name…'), 'Chiang Mai')
    expect(useTripStore.getState().current.tripName).toBe('Chiang Mai')
  })

  it('calls onToggleTheme and shows the opposite icon per theme', () => {
    const onToggleTheme = vi.fn()
    const { rerender } = render(<AppHeader theme="light" onToggleTheme={onToggleTheme} />)
    expect(screen.getByLabelText('Toggle theme')).toHaveTextContent('🌙')
    rerender(<AppHeader theme="dark" onToggleTheme={onToggleTheme} />)
    expect(screen.getByLabelText('Toggle theme')).toHaveTextContent('☀️')
  })

  it('clicking the theme toggle fires the callback', async () => {
    const user = userEvent.setup()
    const onToggleTheme = vi.fn()
    render(<AppHeader theme="light" onToggleTheme={onToggleTheme} />)
    await user.click(screen.getByLabelText('Toggle theme'))
    expect(onToggleTheme).toHaveBeenCalledOnce()
  })

  it('opens the My Trips modal and closes it', async () => {
    const user = userEvent.setup()
    render(<AppHeader theme="light" onToggleTheme={() => {}} />)
    await user.click(screen.getByText('My Trips'))
    expect(screen.getByRole('dialog', { name: 'My Trips' })).toBeInTheDocument()
    await user.click(screen.getByLabelText('Close'))
    expect(screen.queryByRole('dialog', { name: 'My Trips' })).not.toBeInTheDocument()
  })

  it('changing the currency select updates the currency store', async () => {
    const user = userEvent.setup()
    render(<AppHeader theme="light" onToggleTheme={() => {}} />)
    await user.selectOptions(screen.getByTitle('Display currency'), 'USD')
    expect(useCurrencyStore.getState().displayCurrency).toBe('USD')
  })
})

describe('AppHeader — visibility badge', () => {
  afterEach(() => {
    useTripStore.setState({ cloudEnabled: false })
  })

  it('is not shown when the trip is not cloud-synced', () => {
    render(<AppHeader theme="light" onToggleTheme={() => {}} />)
    expect(screen.queryByText(/Public|Private/)).not.toBeInTheDocument()
  })

  it('shows Public for a cloud-synced trip with no visibility set (default)', () => {
    useTripStore.setState(s => ({ cloudEnabled: true, current: { ...s.current, cloudSync: true } }))
    render(<AppHeader theme="light" onToggleTheme={() => {}} />)
    expect(screen.getByText(/🌐 Public/)).toBeInTheDocument()
  })

  it('shows Private for a cloud-synced private trip', () => {
    useTripStore.setState(s => ({
      cloudEnabled: true,
      current: { ...s.current, cloudSync: true, visibility: 'private' }
    }))
    render(<AppHeader theme="light" onToggleTheme={() => {}} />)
    expect(screen.getByText(/🔒 Private/)).toBeInTheDocument()
  })
})
