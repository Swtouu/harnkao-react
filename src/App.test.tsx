// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from './App'
import { useTripStore } from './store/tripStore'
import { useCurrencyStore } from './store/currencyStore'

vi.mock('./services/shareService', () => ({
  decodeTrip: vi.fn(async () => ({ id: 'trip_shared', tripName: 'Shared Trip', people: ['Ann'] })),
  encodeTrip: vi.fn(async () => 'ENCODED')
}))
import { decodeTrip } from './services/shareService'

vi.mock('./services/cloudSyncService', () => ({
  pullTrip: vi.fn(async () => ({ notFound: true })),
  unlockTrip: vi.fn(async () => false)
}))
import { pullTrip } from './services/cloudSyncService'

function setUrl(search: string) {
  window.history.pushState({}, '', search)
}

beforeEach(() => {
  localStorage.clear()
  useTripStore.getState().createTrip()
  useCurrencyStore.setState({ displayCurrency: 'THB', rates: {}, source: 'offline', ageMinutes: 0 })
  vi.mocked(decodeTrip).mockClear()
  vi.mocked(pullTrip).mockClear()
  setUrl('/')
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('App — tabs', () => {
  it('starts on the Expenses tab', () => {
    render(<App />)
    expect(screen.getByRole('button', { name: 'Expenses' })).toHaveClass('active')
    expect(screen.getByText('No expenses yet — add one below.')).toBeInTheDocument()
  })

  it('switches to Summary and Ledger', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Summary' }))
    expect(screen.getByRole('button', { name: 'Summary' })).toHaveClass('active')
    expect(screen.getByText('Total spent')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Ledger' }))
    expect(screen.getByRole('button', { name: 'Ledger' })).toHaveClass('active')
    expect(screen.getByText('No expenses yet.')).toBeInTheDocument()
  })
})

describe('App — theme', () => {
  it('toggles the theme and persists it, applying data-theme to <html>', async () => {
    const user = userEvent.setup()
    render(<App />)
    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
    await user.click(screen.getByLabelText('Toggle theme'))
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    expect(localStorage.getItem('hk_theme')).toBe('dark')
  })

  it('restores the theme saved from a previous session', () => {
    localStorage.setItem('hk_theme', 'dark')
    render(<App />)
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
  })
})

describe('App — share fab', () => {
  it('opens and closes the share modal', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByText('Share trip'))
    expect(screen.getByRole('dialog', { name: 'Share trip' })).toBeInTheDocument()
    await user.click(screen.getByLabelText('Close'))
    expect(screen.queryByRole('dialog', { name: 'Share trip' })).not.toBeInTheDocument()
  })
})

describe('App — rate banner', () => {
  it('is hidden when displaying THB', () => {
    render(<App />)
    expect(screen.queryByText('Rate unavailable')).not.toBeInTheDocument()
  })

  it('shows once a non-THB display currency is selected', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.selectOptions(screen.getByTitle('Display currency'), 'USD')
    // useExchangeRates() fires a real refresh() in the background — assert on the banner
    // being present, not on a specific rate, since that refresh may or may not have settled yet
    expect(screen.getByText(/Rate unavailable|^฿1 =/)).toBeInTheDocument()
  })
})

describe('App — opening a share link', () => {
  it('decodes the ?d= param, loads the shared trip, and strips it from the url', async () => {
    setUrl('/?d=SOMEPAYLOAD')
    render(<App />)
    await waitFor(() => expect(useTripStore.getState().current.id).toBe('trip_shared'))
    expect(decodeTrip).toHaveBeenCalledWith('SOMEPAYLOAD')
    expect(window.location.search).toBe('')
  })

  it('does nothing when there is no ?d= param', () => {
    render(<App />)
    expect(decodeTrip).not.toHaveBeenCalled()
  })

  it('silently ignores a share link that fails to decode', async () => {
    vi.mocked(decodeTrip).mockRejectedValueOnce(new Error('bad payload'))
    const beforeId = useTripStore.getState().current.id
    setUrl('/?d=GARBAGE')
    render(<App />)
    await waitFor(() => expect(decodeTrip).toHaveBeenCalled())
    expect(useTripStore.getState().current.id).toBe(beforeId)
  })
})

describe('App — language', () => {
  it('switches the tabs, share button, and document lang to Thai', async () => {
    const user = userEvent.setup()
    render(<App />)
    expect(screen.getByRole('button', { name: 'Expenses' })).toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Language'), 'th')
    expect(document.documentElement.lang).toBe('th')
    expect(localStorage.getItem('hk_lang')).toBe('th')
    expect(screen.getByRole('button', { name: 'ค่าใช้จ่าย' })).toHaveClass('active')
    expect(screen.getByRole('button', { name: 'สรุป' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'สมุดบัญชี' })).toBeInTheDocument()
    expect(screen.getByText('แชร์ทริป')).toBeInTheDocument()
    expect(screen.getByText('ยังไม่มีรายการ — เพิ่มด้านล่างได้เลย')).toBeInTheDocument()
    expect(screen.getByText('+ เพิ่มรายการ')).toBeInTheDocument()
    expect(screen.getByText(/สแกนใบเสร็จ/)).toBeInTheDocument()
    expect(screen.getByText('ทริปของฉัน')).toBeInTheDocument()
  })

  it('keeps English after switching back from Thai', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.selectOptions(screen.getByLabelText('Language'), 'th')
    await user.selectOptions(screen.getByLabelText('ภาษา'), 'en')
    expect(screen.getByRole('button', { name: 'Expenses' })).toBeInTheDocument()
    expect(screen.getByText('Share trip')).toBeInTheDocument()
  })
})

describe('App — opening a private share link', () => {
  it('strips ?t= from the url and pulls the trip live from the cloud instead of decodeTrip', async () => {
    setUrl('/?t=trip_shared')
    render(<App />)
    expect(window.location.search).toBe('')
    expect(decodeTrip).not.toHaveBeenCalled()
    await waitFor(() => expect(pullTrip).toHaveBeenCalledWith('trip_shared'))
  })
})
