// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import RemoteChangeBanner from './RemoteChangeBanner'
import { useTripStore } from '../store/tripStore'

beforeEach(() => {
  localStorage.clear()
  useTripStore.getState().createTrip()
})

afterEach(() => {
  vi.restoreAllMocks()
  useTripStore.setState({ pendingRemoteTrip: null })
})

describe('RemoteChangeBanner', () => {
  it('renders nothing when there is no pending remote trip', () => {
    render(<RemoteChangeBanner />)
    expect(screen.queryByText(/made changes/)).not.toBeInTheDocument()
  })

  it('Apply switches current to the pending remote trip and hides the banner', async () => {
    const remote = { ...useTripStore.getState().current, tripName: 'Remote' }
    useTripStore.setState({ pendingRemoteTrip: remote })
    const user = userEvent.setup()
    render(<RemoteChangeBanner />)
    await user.click(screen.getByText('Apply'))
    expect(useTripStore.getState().current.tripName).toBe('Remote')
    expect(screen.queryByText(/made changes/)).not.toBeInTheDocument()
  })

  it('Dismiss drops the pending remote trip without applying it', async () => {
    const remote = { ...useTripStore.getState().current, tripName: 'Remote' }
    useTripStore.setState({ pendingRemoteTrip: remote })
    const user = userEvent.setup()
    render(<RemoteChangeBanner />)
    await user.click(screen.getByText('Dismiss'))
    expect(useTripStore.getState().current.tripName).not.toBe('Remote')
    expect(useTripStore.getState().pendingRemoteTrip).toBeNull()
  })
})
