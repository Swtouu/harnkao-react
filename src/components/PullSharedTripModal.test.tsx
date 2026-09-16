// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import PullSharedTripModal from './PullSharedTripModal'
import { useTripStore } from '../store/tripStore'
import { useToastStore } from '../store/toastStore'
import { pullTrip, unlockTrip } from '../services/cloudSyncService'

vi.mock('../services/cloudSyncService', () => ({
  pullTrip: vi.fn(),
  unlockTrip: vi.fn()
}))

beforeEach(() => {
  localStorage.clear()
  useTripStore.getState().createTrip()
  useToastStore.setState({ message: '', visible: false })
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('PullSharedTripModal', () => {
  it('loads a public-result trip straight away, without prompting for a password', async () => {
    const trip = { ...useTripStore.getState().current, id: 'trip_shared', tripName: 'Shared Trip' }
    vi.mocked(pullTrip).mockResolvedValue({ trip })
    const onClose = vi.fn()
    render(<PullSharedTripModal tripId="trip_shared" onClose={onClose} />)
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(useTripStore.getState().current.tripName).toBe('Shared Trip')
  })

  it('prompts for a password on requiresPassword, then loads the trip on a correct one', async () => {
    vi.mocked(pullTrip)
      .mockResolvedValueOnce({ requiresPassword: true })
      .mockResolvedValueOnce({ trip: { ...useTripStore.getState().current, id: 'trip_shared', tripName: 'Unlocked' } })
    vi.mocked(unlockTrip).mockResolvedValue(true)
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(<PullSharedTripModal tripId="trip_shared" onClose={onClose} />)

    await screen.findByText('🔒 Password required')
    await user.type(screen.getByPlaceholderText('Password'), 'hunter2')
    await user.click(screen.getByText('Open'))

    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(unlockTrip).toHaveBeenCalledWith('trip_shared', 'hunter2')
    expect(useTripStore.getState().current.tripName).toBe('Unlocked')
  })

  it('shows an incorrect-password toast and stays open on a wrong password', async () => {
    vi.mocked(pullTrip).mockResolvedValue({ requiresPassword: true })
    vi.mocked(unlockTrip).mockResolvedValue(false)
    const user = userEvent.setup()
    render(<PullSharedTripModal tripId="trip_shared" onClose={() => {}} />)

    await screen.findByText('🔒 Password required')
    await user.type(screen.getByPlaceholderText('Password'), 'wrong')
    await user.click(screen.getByText('Open'))

    await waitFor(() => expect(useToastStore.getState().message).toMatch(/Incorrect password/))
    expect(screen.getByText('🔒 Password required')).toBeInTheDocument()
  })

  it('toasts and closes when the trip no longer exists', async () => {
    vi.mocked(pullTrip).mockResolvedValue({ notFound: true })
    const onClose = vi.fn()
    render(<PullSharedTripModal tripId="trip_gone" onClose={onClose} />)
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(useToastStore.getState().message).toBe('This shared trip no longer exists.')
  })
})
