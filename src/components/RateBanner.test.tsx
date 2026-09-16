// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import RateBanner from './RateBanner'
import { useCurrencyStore } from '../store/currencyStore'

describe('RateBanner', () => {
  it('shows the live rate and status', () => {
    useCurrencyStore.setState({ displayCurrency: 'USD', rates: { USD: 0.0278 }, source: 'live', ageMinutes: 0 })
    render(<RateBanner />)
    expect(screen.getByText('฿1 = $0.0278')).toBeInTheDocument()
    expect(screen.getByText('Live')).toBeInTheDocument()
  })

  it('shows the cache age when serving a cached rate', () => {
    useCurrencyStore.setState({ displayCurrency: 'USD', rates: { USD: 0.0278 }, source: 'cache', ageMinutes: 12 })
    render(<RateBanner />)
    expect(screen.getByText('Cached · 12m ago')).toBeInTheDocument()
  })

  it('shows an offline-estimate status when using fallback rates', () => {
    useCurrencyStore.setState({ displayCurrency: 'USD', rates: { USD: 0.0278 }, source: 'offline', ageMinutes: 0 })
    render(<RateBanner />)
    expect(screen.getByText('Offline estimate')).toBeInTheDocument()
  })

  it('formats a zero-decimal currency (JPY) without decimal places', () => {
    useCurrencyStore.setState({ displayCurrency: 'JPY', rates: { JPY: 4.19 }, source: 'live', ageMinutes: 0 })
    render(<RateBanner />)
    expect(screen.getByText('฿1 = ¥4')).toBeInTheDocument()
  })

  it('shows "Rate unavailable" when there is no rate for the display currency', () => {
    useCurrencyStore.setState({ displayCurrency: 'USD', rates: {}, source: 'offline', ageMinutes: 0 })
    render(<RateBanner />)
    expect(screen.getByText('Rate unavailable')).toBeInTheDocument()
  })
})
