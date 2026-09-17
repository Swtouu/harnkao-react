// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import TripsModal from './TripsModal'
import { useTripStore } from '../store/tripStore'
import { useToastStore } from '../store/toastStore'

beforeEach(() => {
  localStorage.clear()
  useTripStore.getState().createTrip()
  // createTrip() re-indexes the new current trip via the store's subscribe() side
  // effect — force back to an empty index so each test starts from a known baseline.
  useTripStore.setState({ trips: [] })
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('TripsModal — empty state', () => {
  it('shows "No saved trips yet" when the index is empty', () => {
    render(<TripsModal onClose={() => {}} />)
    expect(screen.getByText('No saved trips yet.')).toBeInTheDocument()
  })
})

describe('TripsModal — creating and switching', () => {
  it('"+ New Trip" creates a trip and closes the modal', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(<TripsModal onClose={onClose} />)
    const beforeId = useTripStore.getState().current.id
    await user.click(screen.getByText('+ New Trip'))
    expect(useTripStore.getState().current.id).not.toBe(beforeId)
    expect(onClose).toHaveBeenCalled()
  })

  it('lists saved trips and marks the active one', () => {
    useTripStore.setState({
      trips: [
        { id: useTripStore.getState().current.id, name: 'Current Trip', updatedAt: Date.now() },
        { id: 'trip_other', name: 'Old Trip', updatedAt: Date.now() - 1000 }
      ]
    })
    render(<TripsModal onClose={() => {}} />)
    expect(screen.getByText('Current Trip')).toBeInTheDocument()
    expect(screen.getByText('Old Trip')).toBeInTheDocument()
    expect(screen.getByText('Active')).toBeInTheDocument()
  })

  it('clicking a non-active trip switches to it and closes the modal', async () => {
    localStorage.setItem('hk_trip_trip_other', JSON.stringify({
      id: 'trip_other', tripName: 'Old Trip', tripDateStart: '', tripDateEnd: '',
      people: [], expenses: [], settledTransfers: [], promptPay: {}
    }))
    useTripStore.setState({
      trips: [{ id: 'trip_other', name: 'Old Trip', updatedAt: Date.now() }]
    })
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(<TripsModal onClose={onClose} />)
    await user.click(screen.getByText('Old Trip'))
    expect(useTripStore.getState().current.id).toBe('trip_other')
    expect(onClose).toHaveBeenCalled()
  })
})

describe('TripsModal — deleting', () => {
  it('does nothing when the delete confirmation is cancelled', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    useTripStore.setState({
      trips: [{ id: 'trip_other', name: 'Old Trip', updatedAt: Date.now() }]
    })
    const user = userEvent.setup()
    render(<TripsModal onClose={() => {}} />)
    await user.click(screen.getByLabelText('Delete trip'))
    expect(useTripStore.getState().trips.some(t => t.id === 'trip_other')).toBe(true)
  })

  it('deletes the trip when the confirmation is accepted, without switching to it first', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    useTripStore.setState({
      trips: [{ id: 'trip_other', name: 'Old Trip', updatedAt: Date.now() }]
    })
    const user = userEvent.setup()
    render(<TripsModal onClose={() => {}} />)
    await user.click(screen.getByLabelText('Delete trip'))
    expect(useTripStore.getState().trips.some(t => t.id === 'trip_other')).toBe(false)
  })

  it('shows a toast when the trip is gone locally but its cloud copy could not be deleted', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    vi.spyOn(useTripStore.getState(), 'deleteTrip').mockResolvedValue(false)
    useTripStore.setState({
      trips: [{ id: 'trip_other', name: 'Old Trip', updatedAt: Date.now() }]
    })
    const user = userEvent.setup()
    render(<TripsModal onClose={() => {}} />)
    await user.click(screen.getByLabelText('Delete trip'))
    expect(useToastStore.getState().message).toBe('Trip removed here, but its cloud copy could not be deleted.')
    expect(useToastStore.getState().visible).toBe(true)
  })
})

describe('TripsModal — making a trip public', () => {
  afterEach(() => {
    useTripStore.setState({ cloudEnabled: false, syncStatus: 'idle' })
  })

  it('does not call setVisibility when the confirmation is cancelled', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    const setVisibility = vi.spyOn(useTripStore.getState(), 'setVisibility')
    useTripStore.setState(s => ({
      cloudEnabled: true,
      current: { ...s.current, cloudSync: true, visibility: 'private' }
    }))
    const user = userEvent.setup()
    render(<TripsModal onClose={() => {}} />)
    await user.click(screen.getByText(/Private — make public/i))
    expect(window.confirm).toHaveBeenCalledWith(expect.stringMatching(/anyone with the link/i))
    expect(setVisibility).not.toHaveBeenCalled()
  })

  it('calls setVisibility when the confirmation is accepted', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const setVisibility = vi.spyOn(useTripStore.getState(), 'setVisibility').mockResolvedValue(true)
    useTripStore.setState(s => ({
      cloudEnabled: true,
      current: { ...s.current, cloudSync: true, visibility: 'private' }
    }))
    const user = userEvent.setup()
    render(<TripsModal onClose={() => {}} />)
    await user.click(screen.getByText(/Private — make public/i))
    expect(setVisibility).toHaveBeenCalledWith('public')
  })
})

describe('TripsModal — visibility request in flight', () => {
  afterEach(() => {
    useTripStore.setState({ cloudEnabled: false, syncStatus: 'idle' })
  })

  it('shows the visibility controls as busy on a fresh mount if a request is already in flight', () => {
    // e.g. the modal closed mid-request and reopened — a local flag would forget this.
    // Two calls: touching `current` first trips the dirty-tracking subscriber.
    useTripStore.setState(s => ({ cloudEnabled: true, current: { ...s.current, cloudSync: true } }))
    useTripStore.setState({ syncStatus: 'syncing' })
    render(<TripsModal onClose={() => {}} />)
    const button = screen.getByText('Saving…').closest('button')
    expect(button).toBeDisabled()
  })
})

describe('TripsModal — auto-apply toggle', () => {
  afterEach(() => {
    useTripStore.setState({ cloudEnabled: false, autoApplyRemote: true })
    localStorage.removeItem('hk_autoapply')
  })

  it('reflects the store value and toggling it persists to localStorage', async () => {
    useTripStore.setState({ cloudEnabled: true, autoApplyRemote: true })
    const user = userEvent.setup()
    render(<TripsModal onClose={() => {}} />)
    const checkbox = screen.getByLabelText("Auto-apply a friend's changes when they sync")
    expect(checkbox).toBeChecked()
    await user.click(checkbox)
    expect(useTripStore.getState().autoApplyRemote).toBe(false)
    expect(localStorage.getItem('hk_autoapply')).toBe('0')
  })

  it('is not shown when cloud sync is disabled', () => {
    useTripStore.setState({ cloudEnabled: false })
    render(<TripsModal onClose={() => {}} />)
    expect(screen.queryByLabelText("Auto-apply a friend's changes when they sync")).not.toBeInTheDocument()
  })
})

describe('TripsModal — pending cloud deletes', () => {
  afterEach(() => {
    useTripStore.setState({ cloudEnabled: false, pendingCloudDeletes: [], retryingCloudDeletes: false })
  })

  it('is not shown when nothing is queued', () => {
    useTripStore.setState({ cloudEnabled: true, pendingCloudDeletes: [] })
    render(<TripsModal onClose={() => {}} />)
    expect(screen.queryByText('Retry now')).not.toBeInTheDocument()
  })

  it('shows a count and retries on click', async () => {
    useTripStore.setState({
      cloudEnabled: true,
      pendingCloudDeletes: ['trip_a', 'trip_b'],
      retryPendingCloudDeletes: vi.fn(async () => { useTripStore.setState({ pendingCloudDeletes: [] }) })
    })
    const user = userEvent.setup()
    render(<TripsModal onClose={() => {}} />)
    expect(screen.getByText(/2 deleted trips' cloud copies could not be removed/)).toBeInTheDocument()
    await user.click(screen.getByText('Retry now'))
    expect(useTripStore.getState().retryPendingCloudDeletes).toHaveBeenCalled()
    expect(screen.queryByText('Retry now')).not.toBeInTheDocument()
  })

  it('reads the busy state from the store, not local state — it survives a remount', () => {
    useTripStore.setState({ cloudEnabled: true, pendingCloudDeletes: ['trip_a'], retryingCloudDeletes: true })
    const { unmount } = render(<TripsModal onClose={() => {}} />)
    expect(screen.getByText('Retrying…')).toBeDisabled()
    unmount()
    // a fresh instance (e.g. reopening the modal) must still show the in-flight request
    render(<TripsModal onClose={() => {}} />)
    expect(screen.getByText('Retrying…')).toBeDisabled()
  })
})

describe('TripsModal — reset all data', () => {
  it('does nothing when cancelled', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    useTripStore.getState().addPerson('Ann')
    const user = userEvent.setup()
    render(<TripsModal onClose={() => {}} />)
    await user.click(screen.getByText('Reset all data'))
    expect(useTripStore.getState().current.people).toEqual(['Ann'])
  })

  it('clears everything and closes the modal when confirmed', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    useTripStore.getState().addPerson('Ann')
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(<TripsModal onClose={onClose} />)
    await user.click(screen.getByText('Reset all data'))
    expect(useTripStore.getState().current.people).toEqual([])
    expect(onClose).toHaveBeenCalled()
  })

  it('shows a toast when some cloud-synced trips could not be deleted from the cloud', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    vi.spyOn(useTripStore.getState(), 'clearAllData').mockResolvedValue(2)
    const user = userEvent.setup()
    render(<TripsModal onClose={() => {}} />)
    await user.click(screen.getByText('Reset all data'))
    await vi.waitFor(() => {
      expect(useToastStore.getState().message).toBe('All trips cleared, but 2 cloud copies could not be deleted.')
    })
  })
})
