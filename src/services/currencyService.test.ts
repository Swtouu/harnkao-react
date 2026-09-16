// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { fetchRates, formatTHB } from './currencyService'

describe('formatTHB', () => {
  it('shows only the THB amount when the display currency is THB', () => {
    expect(formatTHB(100, 'THB', {})).toEqual({ primary: '฿100.00', secondary: null })
  })

  it('converts to the display currency using the given rate', () => {
    const result = formatTHB(100, 'USD', { USD: 0.0278 })
    expect(result.primary).toBe('฿100.00')
    expect(result.secondary).toBe('$2.78')
  })

  it('omits the secondary amount when no rate exists for the display currency', () => {
    const result = formatTHB(100, 'USD', {})
    expect(result.secondary).toBeNull()
  })

  it('formats a zero-decimal currency (JPY) with no decimal places', () => {
    const result = formatTHB(100, 'JPY', { JPY: 4.19 })
    expect(result.secondary).toBe('¥419')
  })

  it('falls back to the currency code as its own symbol when unmapped', () => {
    const result = formatTHB(100, 'XYZ', { XYZ: 2 })
    expect(result.secondary).toBe('XYZ200.00')
  })
})

describe('fetchRates', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    localStorage.clear()
  })

  it('returns a fresh cache entry without hitting the network', async () => {
    localStorage.setItem('hk_rates', JSON.stringify({ ts: Date.now(), rates: { USD: 0.05 } }))
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const result = await fetchRates()
    expect(result.source).toBe('cache')
    expect(result.rates).toEqual({ USD: 0.05 })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('fetches live rates when the cache is stale', async () => {
    localStorage.setItem('hk_rates', JSON.stringify({ ts: Date.now() - 7_200_000, rates: { USD: 0.01 } }))
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ rates: { USD: 0.03 } }) })))
    const result = await fetchRates()
    expect(result.source).toBe('live')
    expect(result.rates).toEqual({ USD: 0.03 })
  })

  it('falls back to offline rates when there is no cache and the network fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
    const result = await fetchRates()
    expect(result.source).toBe('offline')
    expect(result.rates.THB).toBe(1)
  })
})
