// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { useTripStore } from './tripStore'
import { pushTrip, pullTrip, subscribeTrip, unlockTrip, deleteCloudTrip } from '../services/cloudSyncService'

vi.mock('../services/cloudSyncService', () => ({
  pushTrip: vi.fn(async () => ({})),
  pullTrip: vi.fn(async () => ({ notFound: true })),
  subscribeTrip: vi.fn(() => vi.fn()),
  unlockTrip: vi.fn(async () => true),
  deleteCloudTrip: vi.fn(async () => ({}))
}))

afterEach(() => {
  vi.restoreAllMocks()
})

beforeEach(() => {
  localStorage.clear()
  // addExpense/duplicateExpense id new items off Date.now() — force distinct ms per call
  // so tests never hit the same-millisecond id collision the real app can only hit rarely.
  let t = 0
  vi.spyOn(Date, 'now').mockImplementation(() => ++t)
  useTripStore.getState().createTrip()
  useTripStore.getState().addPerson('A')
  useTripStore.getState().addPerson('B')
})

describe('addExpense', () => {
  it('adds an expense pre-filled with the given fields, defaulting payer/splitWith to the whole trip', () => {
    useTripStore.getState().addExpense({ amount: '100', date: '2026-01-01', desc: 'Lunch' })
    const [exp] = useTripStore.getState().current.expenses
    expect(exp.amount).toBe('100')
    expect(exp.desc).toBe('Lunch')
    expect(exp.payer).toBe('A')
    expect(exp.splitWith).toEqual(['A', 'B'])
  })

  it('resets settledTransfers when a nonzero amount is passed (balance-affecting)', () => {
    useTripStore.getState().toggleSettled('A', 'B')
    expect(useTripStore.getState().current.settledTransfers).toEqual(['A→B'])
    useTripStore.getState().addExpense({ amount: '50' })
    expect(useTripStore.getState().current.settledTransfers).toEqual([])
  })

  it('does not reset settledTransfers when no amount is passed', () => {
    useTripStore.getState().toggleSettled('A', 'B')
    useTripStore.getState().addExpense()
    expect(useTripStore.getState().current.settledTransfers).toEqual(['A→B'])
  })

  it('stores a given receiptPath, and defaults to null when none is given', () => {
    useTripStore.getState().addExpense({ receiptPath: 'trip1/x.jpg' })
    expect(useTripStore.getState().current.expenses[0].receiptPath).toBe('trip1/x.jpg')
    useTripStore.getState().addExpense()
    expect(useTripStore.getState().current.expenses[1].receiptPath).toBeNull()
  })
})

describe('updateExpense', () => {
  it('resets settledTransfers when a balance-affecting field changes', () => {
    useTripStore.getState().addExpense()
    const id = useTripStore.getState().current.expenses[0].id
    useTripStore.getState().toggleSettled('A', 'B')
    useTripStore.getState().updateExpense(id, 'amount', '200')
    expect(useTripStore.getState().current.settledTransfers).toEqual([])
  })

  it('leaves settledTransfers untouched when a non-balance field changes', () => {
    useTripStore.getState().addExpense()
    const id = useTripStore.getState().current.expenses[0].id
    useTripStore.getState().toggleSettled('A', 'B')
    useTripStore.getState().updateExpense(id, 'desc', 'Renamed')
    expect(useTripStore.getState().current.settledTransfers).toEqual(['A→B'])
    expect(useTripStore.getState().current.expenses[0].desc).toBe('Renamed')
  })
})

describe('duplicateExpense', () => {
  it('inserts a clone directly after the original with a new id', () => {
    useTripStore.getState().addExpense({ desc: 'Original' })
    useTripStore.getState().addExpense({ desc: 'Second' })
    const originalId = useTripStore.getState().current.expenses[0].id
    useTripStore.getState().duplicateExpense(originalId)
    const { expenses } = useTripStore.getState().current
    expect(expenses.map(e => e.desc)).toEqual(['Original', 'Original', 'Second'])
    expect(expenses[1].id).not.toBe(originalId)
  })
})

describe('repeatExpense', () => {
  it('clones the expense onto every day after it, up to and including the end date, inserted right after the original', () => {
    useTripStore.getState().addExpense({ desc: 'Breakfast', amount: '100', date: '2026-01-01' })
    useTripStore.getState().addExpense({ desc: 'Second' })
    const originalId = useTripStore.getState().current.expenses[0].id
    useTripStore.getState().repeatExpense(originalId, '2026-01-03')
    const { expenses } = useTripStore.getState().current
    expect(expenses.map(e => e.desc)).toEqual(['Breakfast', 'Breakfast', 'Breakfast', 'Second'])
    expect(expenses.map(e => e.date)).toEqual(['2026-01-01', '2026-01-02', '2026-01-03', ''])
  })

  it('carries over every other field unchanged, only varying the date', () => {
    useTripStore.getState().addExpense({ amount: '100', date: '2026-01-01', payer: 'A' })
    const originalId = useTripStore.getState().current.expenses[0].id
    useTripStore.getState().repeatExpense(originalId, '2026-01-02')
    const [orig, clone] = useTripStore.getState().current.expenses
    expect(clone.amount).toBe(orig.amount)
    expect(clone.payer).toBe(orig.payer)
    expect(clone.splitWith).toEqual(orig.splitWith)
    expect(clone.id).not.toBe(orig.id)
  })

  it('assigns each clone a distinct id', () => {
    useTripStore.getState().addExpense({ date: '2026-01-01' })
    const originalId = useTripStore.getState().current.expenses[0].id
    useTripStore.getState().repeatExpense(originalId, '2026-01-04')
    const ids = useTripStore.getState().current.expenses.map(e => e.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('is a no-op when the end date is on or before the expense date', () => {
    useTripStore.getState().addExpense({ date: '2026-01-05' })
    const originalId = useTripStore.getState().current.expenses[0].id
    useTripStore.getState().repeatExpense(originalId, '2026-01-05')
    expect(useTripStore.getState().current.expenses).toHaveLength(1)
    useTripStore.getState().repeatExpense(originalId, '2026-01-01')
    expect(useTripStore.getState().current.expenses).toHaveLength(1)
  })

  it('is a no-op when the expense has no date', () => {
    useTripStore.getState().addExpense({ desc: 'No date' })
    const originalId = useTripStore.getState().current.expenses[0].id
    useTripStore.getState().repeatExpense(originalId, '2026-01-10')
    expect(useTripStore.getState().current.expenses).toHaveLength(1)
  })

  it('is a no-op for an unknown id', () => {
    useTripStore.getState().addExpense({ date: '2026-01-01' })
    useTripStore.getState().repeatExpense(999999, '2026-01-05')
    expect(useTripStore.getState().current.expenses).toHaveLength(1)
  })

  it('resets settledTransfers (balance-affecting)', () => {
    useTripStore.getState().addExpense({ amount: '100', date: '2026-01-01' })
    useTripStore.getState().toggleSettled('A', 'B')
    const originalId = useTripStore.getState().current.expenses[0].id
    useTripStore.getState().repeatExpense(originalId, '2026-01-02')
    expect(useTripStore.getState().current.settledTransfers).toEqual([])
  })

  it('never lets a later add collide with a clone id, even one claimed the same millisecond', () => {
    // worst case: the original add and the repeat call land on the exact same ms,
    // then a real add just 5ms later — under the old ascending-block bug this collided
    const dateNow = vi.spyOn(Date, 'now')
    dateNow.mockReturnValueOnce(1_700_000_000_000)
    useTripStore.getState().addExpense({ date: '2026-01-01' })
    const originalId = useTripStore.getState().current.expenses[0].id

    dateNow.mockReturnValueOnce(1_700_000_000_000)
    useTripStore.getState().repeatExpense(originalId, '2026-01-10') // 9 clones

    dateNow.mockReturnValueOnce(1_700_000_000_005)
    useTripStore.getState().addExpense({ desc: 'Right after' })

    const ids = useTripStore.getState().current.expenses.map(e => e.id)
    expect(new Set(ids).size).toBe(ids.length)
  })
})

describe('removePerson', () => {
  it('clears the payer and drops the person from splitWith on existing expenses', () => {
    useTripStore.getState().addExpense()
    useTripStore.getState().removePerson('A')
    const { current } = useTripStore.getState()
    expect(current.people).toEqual(['B'])
    expect(current.expenses[0].payer).toBe('')
    expect(current.expenses[0].splitWith).toEqual(['B'])
  })
})

describe('toggleSettled', () => {
  it('adds then removes a settled-transfer key', () => {
    useTripStore.getState().toggleSettled('A', 'B')
    expect(useTripStore.getState().current.settledTransfers).toEqual(['A→B'])
    useTripStore.getState().toggleSettled('A', 'B')
    expect(useTripStore.getState().current.settledTransfers).toEqual([])
  })
})

describe('clearAllData', () => {
  it('resets to a single empty trip, dropping every prior trip from the index', () => {
    useTripStore.getState().addExpense()
    useTripStore.getState().clearAllData()
    const { current, trips } = useTripStore.getState()
    expect(current.expenses).toEqual([])
    expect(current.people).toEqual([])
    // the subscribe() side effect immediately re-indexes the fresh empty trip it just created
    expect(trips).toEqual([{ id: current.id, name: '', updatedAt: expect.any(Number) }])
  })
})

describe('cloud sync', () => {
  beforeEach(() => {
    vi.mocked(pushTrip).mockReset().mockResolvedValue({})
    vi.mocked(subscribeTrip).mockReset().mockReturnValue(vi.fn())
    vi.mocked(unlockTrip).mockReset().mockResolvedValue(true)
    vi.mocked(deleteCloudTrip).mockReset().mockResolvedValue({})
    useTripStore.setState({ cloudEnabled: true, syncStatus: 'idle', pendingPassword: null, autoApplyRemote: true, pendingRemoteTrip: null })
  })

  it('never pushes until cloud sync is explicitly enabled for the trip', () => {
    useTripStore.getState().addExpense({ amount: '10' })
    expect(pushTrip).not.toHaveBeenCalled()
  })

  it('loadSharedTrip of a cloud-synced trip pulls and starts subscribe without treating the load as a local edit', async () => {
    const remote = {
      ...useTripStore.getState().current,
      id: 'trip_shared_live',
      tripName: 'Shared Live',
      cloudSync: true,
      visibility: 'public' as const
    }
    vi.mocked(pullTrip).mockResolvedValueOnce({ trip: remote })
    useTripStore.getState().loadSharedTrip(remote)
    expect(subscribeTrip).toHaveBeenCalledWith(
      'trip_shared_live',
      expect.any(Function),
      4000,
      expect.any(Function),
      expect.any(Function)
    )
    expect(pushTrip).not.toHaveBeenCalled()
    await Promise.resolve()
    expect(pullTrip).toHaveBeenCalledWith('trip_shared_live')
    expect(useTripStore.getState().current.tripName).toBe('Shared Live')
    expect(useTripStore.getState().current.cloudSync).toBe(true)
  })

  it('loadSharedTrip of a local-only share does not subscribe or pull', () => {
    vi.mocked(subscribeTrip).mockClear()
    vi.mocked(pullTrip).mockClear()
    useTripStore.getState().loadSharedTrip({
      id: 'trip_local_share',
      tripName: 'Local Share',
      people: ['A'],
      expenses: [],
      settledTransfers: [],
      promptPay: {}
    })
    expect(subscribeTrip).not.toHaveBeenCalled()
    expect(pullTrip).not.toHaveBeenCalled()
    expect(useTripStore.getState().current.cloudSync).toBeFalsy()
  })

  it('pushes (debounced) on enable and on each further edit', async () => {
    vi.useFakeTimers()
    useTripStore.getState().enableCloudSync()
    await vi.advanceTimersByTimeAsync(800)
    expect(pushTrip).toHaveBeenCalledTimes(1)

    useTripStore.getState().addExpense({ amount: '10' })
    await vi.advanceTimersByTimeAsync(800)
    expect(pushTrip).toHaveBeenCalledTimes(2)
    vi.useRealTimers()
  })

  it('sets pendingPassword when a push comes back requiring one', async () => {
    vi.mocked(pushTrip).mockResolvedValueOnce({ requiresPassword: true })
    vi.useFakeTimers()
    const id = useTripStore.getState().current.id
    useTripStore.getState().enableCloudSync()
    await vi.advanceTimersByTimeAsync(800)
    expect(useTripStore.getState().syncStatus).toBe('locked')
    expect(useTripStore.getState().pendingPassword).toBe(id)
    vi.useRealTimers()
  })

  it('unlocking with a pending local edit pushes it, never pulls over it', async () => {
    const id = useTripStore.getState().current.id
    localStorage.setItem(`hk_pending_${id}`, '1')
    useTripStore.setState(s => ({ current: { ...s.current, cloudSync: true }, pendingPassword: id, syncStatus: 'locked' }))
    await useTripStore.getState().unlockCurrentTrip('secret')
    expect(useTripStore.getState().pendingPassword).toBeNull()
    expect(pushTrip).toHaveBeenCalled()
    expect(pullTrip).not.toHaveBeenCalled()
  })

  it('unlocking with no pending edit pulls the remote copy instead of pushing the stale local one', async () => {
    const id = useTripStore.getState().current.id
    vi.mocked(pullTrip).mockResolvedValueOnce({ trip: { ...useTripStore.getState().current, tripName: 'From server' } })
    useTripStore.setState({ pendingPassword: id, syncStatus: 'locked' })
    await useTripStore.getState().unlockCurrentTrip('secret')
    await Promise.resolve()
    expect(pullTrip).toHaveBeenCalled()
    expect(pushTrip).not.toHaveBeenCalled()
    expect(useTripStore.getState().current.tripName).toBe('From server')
  })

  it('does not touch a trip switched to while unlockCurrentTrip is still in flight', async () => {
    const id = useTripStore.getState().current.id
    useTripStore.setState({ pendingPassword: id, syncStatus: 'locked' })
    const unlockPromise = useTripStore.getState().unlockCurrentTrip('secret')
    // user switches trips before the unlock request resolves
    const otherTrip = { ...useTripStore.getState().current, id: 'trip_other', tripName: 'Other', cloudSync: false }
    useTripStore.setState({ current: otherTrip })
    await unlockPromise
    expect(useTripStore.getState().current.id).toBe('trip_other')
    expect(pullTrip).not.toHaveBeenCalled()
    expect(pushTrip).not.toHaveBeenCalled()
  })

  it('drops a poll update while a local edit is un-pushed, applies it once the push resolves', async () => {
    vi.useFakeTimers()
    useTripStore.getState().enableCloudSync() // schedules a push -> syncStatus 'dirty', pending marked
    const onChange = vi.mocked(subscribeTrip).mock.calls[0][1]
    const remote = { ...useTripStore.getState().current, tripName: 'Remote' }

    // still dirty/pending — the poll tick must not clobber the pending local edit
    onChange(remote)
    expect(useTripStore.getState().current.tripName).not.toBe('Remote')

    await vi.advanceTimersByTimeAsync(800) // debounced push resolves, clears pending
    onChange(remote)
    expect(useTripStore.getState().current.tripName).toBe('Remote')
    vi.useRealTimers()
  })

  it('reconciles a trip with an un-pushed edit by pushing, never by applying a stale pull over it', async () => {
    vi.mocked(pullTrip).mockResolvedValue({ trip: { ...useTripStore.getState().current, tripName: 'Stale server copy' } })
    const trip = { ...useTripStore.getState().current, cloudSync: true, tripName: 'Local unsynced edit' }
    localStorage.setItem(`hk_trip_${trip.id}`, JSON.stringify(trip))
    localStorage.setItem(`hk_pending_${trip.id}`, '1')
    // simulate reopening the app on a different trip, then switching back to this one
    useTripStore.getState().createTrip()

    useTripStore.getState().switchTrip(trip.id)
    await Promise.resolve()

    expect(pullTrip).not.toHaveBeenCalled()
    expect(pushTrip).toHaveBeenCalled()
    expect(useTripStore.getState().current.tripName).toBe('Local unsynced edit')
  })

  it('flushes a still-debouncing push immediately when switching away, instead of dropping it', () => {
    useTripStore.getState().enableCloudSync()
    const editedId = useTripStore.getState().current.id

    const otherTrip = { ...useTripStore.getState().current, id: 'trip_other', tripName: 'Other' }
    localStorage.setItem(`hk_trip_${otherTrip.id}`, JSON.stringify(otherTrip))

    // switch away before the 800ms debounce would have fired on its own
    useTripStore.getState().switchTrip(otherTrip.id)

    expect(pushTrip).toHaveBeenCalledWith(
      expect.objectContaining({ id: editedId }),
      expect.anything()
    )
  })

  it('does not re-index the trip (bump updatedAt) when a poll echoes back unchanged data', () => {
    useTripStore.getState().enableCloudSync()
    const onChange = vi.mocked(subscribeTrip).mock.calls[0][1]
    const id = useTripStore.getState().current.id
    useTripStore.setState({ syncStatus: 'idle' })
    localStorage.removeItem(`hk_pending_${id}`)
    const before = useTripStore.getState().trips.find(t => t.id === id)?.updatedAt

    // a fresh object with identical content, as a JSON round-trip through the server would produce
    onChange(JSON.parse(JSON.stringify(useTripStore.getState().current)))

    const after = useTripStore.getState().trips.find(t => t.id === id)?.updatedAt
    expect(after).toBe(before)
  })

  describe('autoApplyRemote toggle', () => {
    it('applies a poll update immediately when autoApplyRemote is on (default)', () => {
      useTripStore.getState().enableCloudSync()
      const onChange = vi.mocked(subscribeTrip).mock.calls[0][1]
      useTripStore.setState({ syncStatus: 'idle' })
      localStorage.removeItem(`hk_pending_${useTripStore.getState().current.id}`)
      const remote = { ...useTripStore.getState().current, tripName: 'Remote' }

      onChange(remote)
      expect(useTripStore.getState().current.tripName).toBe('Remote')
      expect(useTripStore.getState().pendingRemoteTrip).toBeNull()
    })

    it('holds a poll update in pendingRemoteTrip instead of applying it when off', () => {
      useTripStore.getState().enableCloudSync()
      const onChange = vi.mocked(subscribeTrip).mock.calls[0][1]
      useTripStore.setState({ syncStatus: 'idle', autoApplyRemote: false })
      localStorage.removeItem(`hk_pending_${useTripStore.getState().current.id}`)
      const remote = { ...useTripStore.getState().current, tripName: 'Remote' }

      onChange(remote)
      expect(useTripStore.getState().current.tripName).not.toBe('Remote')
      expect(useTripStore.getState().pendingRemoteTrip?.tripName).toBe('Remote')
    })

    it('ignores an echoed poll of unchanged data even with autoApplyRemote off', () => {
      useTripStore.getState().enableCloudSync()
      const onChange = vi.mocked(subscribeTrip).mock.calls[0][1]
      useTripStore.setState({ syncStatus: 'idle', autoApplyRemote: false })
      localStorage.removeItem(`hk_pending_${useTripStore.getState().current.id}`)

      onChange(JSON.parse(JSON.stringify(useTripStore.getState().current)))
      expect(useTripStore.getState().pendingRemoteTrip).toBeNull()
    })

    it('applyPendingRemoteTrip applies the held trip and clears it', () => {
      const remote = { ...useTripStore.getState().current, tripName: 'Remote' }
      useTripStore.setState({ pendingRemoteTrip: remote })
      useTripStore.getState().applyPendingRemoteTrip()
      expect(useTripStore.getState().current.tripName).toBe('Remote')
      expect(useTripStore.getState().pendingRemoteTrip).toBeNull()
    })

    it('dismissPendingRemoteTrip drops the held trip without applying it', () => {
      const remote = { ...useTripStore.getState().current, tripName: 'Remote' }
      useTripStore.setState({ pendingRemoteTrip: remote })
      useTripStore.getState().dismissPendingRemoteTrip()
      expect(useTripStore.getState().current.tripName).not.toBe('Remote')
      expect(useTripStore.getState().pendingRemoteTrip).toBeNull()
    })

    it('setAutoApplyRemote persists the choice to localStorage', () => {
      useTripStore.getState().setAutoApplyRemote(false)
      expect(localStorage.getItem('hk_autoapply')).toBe('0')
      useTripStore.getState().setAutoApplyRemote(true)
      expect(localStorage.getItem('hk_autoapply')).toBe('1')
    })
  })

  it('retries a failed push on its own after a delay, without waiting for another edit or a reload', async () => {
    vi.mocked(pushTrip).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({})
    vi.useFakeTimers()
    useTripStore.getState().enableCloudSync()
    await vi.advanceTimersByTimeAsync(800) // debounced push fires and fails
    expect(useTripStore.getState().syncStatus).toBe('error')

    await vi.advanceTimersByTimeAsync(5000) // retry fires and succeeds
    expect(pushTrip).toHaveBeenCalledTimes(2)
    expect(useTripStore.getState().syncStatus).toBe('idle')
    vi.useRealTimers()
  })

  it('gives up after a bounded number of retries instead of looping forever while offline', async () => {
    vi.mocked(pushTrip).mockRejectedValue(new Error('offline'))
    vi.useFakeTimers()
    useTripStore.getState().enableCloudSync()
    await vi.advanceTimersByTimeAsync(800) // initial push fails

    for (let i = 0; i < 3; i++) await vi.advanceTimersByTimeAsync(5000) // 3 retries, all fail
    expect(pushTrip).toHaveBeenCalledTimes(4) // 1 initial + 3 retries

    await vi.advanceTimersByTimeAsync(20000) // no more retries scheduled
    expect(pushTrip).toHaveBeenCalledTimes(4)
    expect(useTripStore.getState().syncStatus).toBe('error')
    vi.useRealTimers()
  })

  it('resumes a push that gave up retrying once the browser reports connectivity again', async () => {
    vi.mocked(pushTrip).mockRejectedValue(new Error('offline'))
    vi.useFakeTimers()
    useTripStore.getState().enableCloudSync()
    await vi.advanceTimersByTimeAsync(800) // initial push fails
    for (let i = 0; i < 3; i++) await vi.advanceTimersByTimeAsync(5000) // exhausts all 3 retries
    expect(pushTrip).toHaveBeenCalledTimes(4)
    expect(useTripStore.getState().syncStatus).toBe('error')

    vi.mocked(pushTrip).mockResolvedValueOnce({})
    window.dispatchEvent(new Event('online'))
    await vi.advanceTimersByTimeAsync(0)

    expect(pushTrip).toHaveBeenCalledTimes(5)
    expect(useTripStore.getState().syncStatus).toBe('idle')
    vi.useRealTimers()
  })

  it('does not resume on "online" when there is nothing pending or sync is not in error', async () => {
    useTripStore.getState().enableCloudSync()
    vi.mocked(pushTrip).mockClear()

    window.dispatchEvent(new Event('online'))
    await Promise.resolve()

    expect(pushTrip).not.toHaveBeenCalled()
  })

  it('cancels a retry armed for a trip once the user switches away from it', async () => {
    vi.mocked(pushTrip).mockRejectedValueOnce(new Error('offline'))
    vi.useFakeTimers()
    useTripStore.getState().enableCloudSync()
    await vi.advanceTimersByTimeAsync(800) // push fails, retry armed
    expect(useTripStore.getState().syncStatus).toBe('error')

    const otherTrip = { ...useTripStore.getState().current, id: 'trip_other', tripName: 'Other' }
    localStorage.setItem(`hk_trip_${otherTrip.id}`, JSON.stringify(otherTrip))
    useTripStore.getState().switchTrip(otherTrip.id)
    vi.mocked(pushTrip).mockClear()

    await vi.advanceTimersByTimeAsync(5000) // the cancelled retry must not fire
    expect(pushTrip).not.toHaveBeenCalled()
    vi.useRealTimers()
  })

  it('does not stamp error onto a trip switched to while a flushed push for the old trip is still in flight', async () => {
    let rejectPush!: (e: Error) => void
    vi.mocked(pushTrip).mockReturnValueOnce(new Promise((_, reject) => { rejectPush = reject }))
    useTripStore.getState().enableCloudSync() // schedules a push (not yet fired) for trip A

    const otherTrip = { ...useTripStore.getState().current, id: 'trip_b', tripName: 'B', cloudSync: false }
    localStorage.setItem(`hk_trip_${otherTrip.id}`, JSON.stringify(otherTrip))
    useTripStore.getState().switchTrip(otherTrip.id) // flushes trip A's push immediately (still in flight)
    expect(useTripStore.getState().current.id).toBe('trip_b')
    expect(useTripStore.getState().syncStatus).toBe('idle')

    rejectPush(new Error('offline')) // trip A's flushed push now fails
    await new Promise(resolve => setTimeout(resolve, 0)) // let the rejection's .catch run

    expect(useTripStore.getState().current.id).toBe('trip_b')
    expect(useTripStore.getState().syncStatus).toBe('idle') // must not have been stamped 'error' for trip B
  })

  describe('setVisibility', () => {
    it('pushes the new visibility inside the trip blob (not just the opts column) and applies it', async () => {
      const id = useTripStore.getState().current.id
      useTripStore.setState(s => ({ current: { ...s.current, cloudSync: true } }))
      const ok = await useTripStore.getState().setVisibility('private', 'hunter2')
      expect(ok).toBe(true)
      expect(pushTrip).toHaveBeenCalledWith(
        expect.objectContaining({ id, visibility: 'private' }),
        { visibility: 'private', password: 'hunter2' }
      )
      expect(useTripStore.getState().current.visibility).toBe('private')
      expect(useTripStore.getState().syncStatus).toBe('idle')
    })

    it('sets pendingPassword and returns false when the push requires a password', async () => {
      vi.mocked(pushTrip).mockResolvedValueOnce({ requiresPassword: true })
      const id = useTripStore.getState().current.id
      const ok = await useTripStore.getState().setVisibility('private', 'wrong')
      expect(ok).toBe(false)
      expect(useTripStore.getState().syncStatus).toBe('locked')
      expect(useTripStore.getState().pendingPassword).toBe(id)
      expect(useTripStore.getState().current.visibility).toBeUndefined()
    })

    it('sets syncStatus error and returns false on failure, without applying the visibility', async () => {
      vi.mocked(pushTrip).mockRejectedValueOnce(new Error('offline'))
      const ok = await useTripStore.getState().setVisibility('private', 'hunter2')
      expect(ok).toBe(false)
      expect(useTripStore.getState().syncStatus).toBe('error')
      expect(useTripStore.getState().current.visibility).toBeUndefined()
    })

    it('does not clobber a trip switched to while the push was still in flight', async () => {
      let resolvePush!: (v: { requiresPassword?: false }) => void
      vi.mocked(pushTrip).mockReturnValueOnce(new Promise(r => { resolvePush = r }))
      const setVisibilityPromise = useTripStore.getState().setVisibility('private', 'hunter2')

      const otherTrip = { ...useTripStore.getState().current, id: 'trip_b', tripName: 'B' }
      localStorage.setItem(`hk_trip_${otherTrip.id}`, JSON.stringify(otherTrip))
      useTripStore.getState().switchTrip(otherTrip.id)
      expect(useTripStore.getState().current.id).toBe('trip_b')

      resolvePush({})
      await setVisibilityPromise

      expect(useTripStore.getState().current.id).toBe('trip_b')
      expect(useTripStore.getState().current.visibility).not.toBe('private')
    })
  })

  describe('cloud row deleted server-side', () => {
    it('turns off cloudSync on a notFound pull instead of silently resurrecting the row on the next edit', async () => {
      vi.mocked(pullTrip).mockResolvedValueOnce({ notFound: true })
      const trip = { ...useTripStore.getState().current, id: 'trip_gone', cloudSync: true }
      localStorage.setItem(`hk_trip_${trip.id}`, JSON.stringify(trip))
      useTripStore.getState().switchTrip(trip.id)
      await Promise.resolve()
      await Promise.resolve()
      expect(useTripStore.getState().current.cloudSync).toBe(false)
    })

    it('turns off cloudSync when a poll tick finds the row gone server-side', () => {
      useTripStore.getState().enableCloudSync()
      const onNotFound = vi.mocked(subscribeTrip).mock.calls[0][4]
      onNotFound?.()
      expect(useTripStore.getState().current.cloudSync).toBe(false)
    })
  })

  describe('deleteTrip', () => {
    it('deletes the cloud row for a trip that had cloud sync enabled', () => {
      const trip = { ...useTripStore.getState().current, id: 'trip_other', cloudSync: true }
      localStorage.setItem(`hk_trip_${trip.id}`, JSON.stringify(trip))
      useTripStore.setState(s => ({ trips: [...s.trips, { id: trip.id, name: '', updatedAt: Date.now() }] }))

      useTripStore.getState().deleteTrip(trip.id)

      expect(deleteCloudTrip).toHaveBeenCalledWith(trip.id)
    })

    it('does not call the cloud API for a trip that never had cloud sync enabled', () => {
      const trip = { ...useTripStore.getState().current, id: 'trip_other' }
      localStorage.setItem(`hk_trip_${trip.id}`, JSON.stringify(trip))
      useTripStore.setState(s => ({ trips: [...s.trips, { id: trip.id, name: '', updatedAt: Date.now() }] }))

      useTripStore.getState().deleteTrip(trip.id)

      expect(deleteCloudTrip).not.toHaveBeenCalled()
    })

    it('resolves true when the trip never had cloud sync enabled', async () => {
      const trip = { ...useTripStore.getState().current, id: 'trip_other' }
      localStorage.setItem(`hk_trip_${trip.id}`, JSON.stringify(trip))
      useTripStore.setState(s => ({ trips: [...s.trips, { id: trip.id, name: '', updatedAt: Date.now() }] }))

      expect(await useTripStore.getState().deleteTrip(trip.id)).toBe(true)
    })

    it('resolves true when the cloud row is deleted successfully', async () => {
      const trip = { ...useTripStore.getState().current, id: 'trip_other', cloudSync: true }
      localStorage.setItem(`hk_trip_${trip.id}`, JSON.stringify(trip))
      useTripStore.setState(s => ({ trips: [...s.trips, { id: trip.id, name: '', updatedAt: Date.now() }] }))

      expect(await useTripStore.getState().deleteTrip(trip.id)).toBe(true)
    })

    it('resolves false when the cloud row is a locked private trip that could not be deleted', async () => {
      vi.mocked(deleteCloudTrip).mockResolvedValueOnce({ requiresPassword: true })
      const trip = { ...useTripStore.getState().current, id: 'trip_other', cloudSync: true }
      localStorage.setItem(`hk_trip_${trip.id}`, JSON.stringify(trip))
      useTripStore.setState(s => ({ trips: [...s.trips, { id: trip.id, name: '', updatedAt: Date.now() }] }))

      expect(await useTripStore.getState().deleteTrip(trip.id)).toBe(false)
    })

    it('resolves false when the cloud delete throws', async () => {
      vi.mocked(deleteCloudTrip).mockRejectedValueOnce(new Error('offline'))
      const trip = { ...useTripStore.getState().current, id: 'trip_other', cloudSync: true }
      localStorage.setItem(`hk_trip_${trip.id}`, JSON.stringify(trip))
      useTripStore.setState(s => ({ trips: [...s.trips, { id: trip.id, name: '', updatedAt: Date.now() }] }))

      expect(await useTripStore.getState().deleteTrip(trip.id)).toBe(false)
    })
  })

  describe('clearAllData cloud deletion', () => {
    function seedTrip(id: string, cloudSync: boolean) {
      const trip = { ...useTripStore.getState().current, id, cloudSync }
      localStorage.setItem(`hk_trip_${id}`, JSON.stringify(trip))
      useTripStore.setState(s => ({ trips: [...s.trips, { id, name: '', updatedAt: Date.now() }] }))
    }

    it('deletes the cloud row for every cloud-synced trip, ignoring non-synced ones', async () => {
      seedTrip('trip_a', true)
      seedTrip('trip_b', false)
      seedTrip('trip_c', true)

      const failures = await useTripStore.getState().clearAllData()

      expect(deleteCloudTrip).toHaveBeenCalledWith('trip_a')
      expect(deleteCloudTrip).toHaveBeenCalledWith('trip_c')
      expect(deleteCloudTrip).not.toHaveBeenCalledWith('trip_b')
      expect(failures).toBe(0)
    })

    it('resolves the count of rows that could not be deleted', async () => {
      seedTrip('trip_a', true)
      seedTrip('trip_b', true)
      vi.mocked(deleteCloudTrip)
        .mockResolvedValueOnce({ requiresPassword: true })
        .mockRejectedValueOnce(new Error('offline'))

      expect(await useTripStore.getState().clearAllData()).toBe(2)
    })

    it('resolves 0 without calling the cloud API when nothing was cloud-synced', async () => {
      seedTrip('trip_a', false)

      expect(await useTripStore.getState().clearAllData()).toBe(0)
      expect(deleteCloudTrip).not.toHaveBeenCalled()
    })

    it('always clears local state synchronously, before the cloud deletion resolves', async () => {
      seedTrip('trip_a', true)
      let resolveDelete!: (v: { requiresPassword?: false }) => void
      vi.mocked(deleteCloudTrip).mockReturnValueOnce(new Promise(r => { resolveDelete = r }))

      const failuresPromise = useTripStore.getState().clearAllData()
      // the subscribe() side effect re-indexes the fresh empty trip clearAllData just created
      expect(useTripStore.getState().trips).toEqual([{ id: useTripStore.getState().current.id, name: '', updatedAt: expect.any(Number) }])
      expect(localStorage.getItem('hk_trip_trip_a')).toBeNull()

      resolveDelete({})
      await failuresPromise
    })
  })

  describe('pendingCloudDeletes retry queue', () => {
    it('queues a trip whose deletion failed, and clears it on a successful retry', async () => {
      vi.mocked(deleteCloudTrip).mockResolvedValueOnce({ requiresPassword: true })
      const trip = { ...useTripStore.getState().current, id: 'trip_other', cloudSync: true }
      localStorage.setItem(`hk_trip_${trip.id}`, JSON.stringify(trip))
      useTripStore.setState(s => ({ trips: [...s.trips, { id: trip.id, name: '', updatedAt: Date.now() }] }))

      await useTripStore.getState().deleteTrip(trip.id)
      expect(useTripStore.getState().pendingCloudDeletes).toEqual(['trip_other'])

      vi.mocked(deleteCloudTrip).mockResolvedValueOnce({})
      await useTripStore.getState().retryPendingCloudDeletes()
      expect(useTripStore.getState().pendingCloudDeletes).toEqual([])
      expect(localStorage.getItem('hk_cloud_delete_queue')).toBeNull()
    })

    it('keeps a still-failing id queued when the retry itself throws', async () => {
      vi.mocked(deleteCloudTrip).mockResolvedValueOnce({ requiresPassword: true })
      const trip = { ...useTripStore.getState().current, id: 'trip_other', cloudSync: true }
      localStorage.setItem(`hk_trip_${trip.id}`, JSON.stringify(trip))
      useTripStore.setState(s => ({ trips: [...s.trips, { id: trip.id, name: '', updatedAt: Date.now() }] }))

      await useTripStore.getState().deleteTrip(trip.id)
      vi.mocked(deleteCloudTrip).mockRejectedValueOnce(new Error('offline'))
      await useTripStore.getState().retryPendingCloudDeletes()
      expect(useTripStore.getState().pendingCloudDeletes).toEqual(['trip_other'])
    })

    it('keeps a still-failing id queued after a retry', async () => {
      vi.mocked(deleteCloudTrip).mockResolvedValue({ requiresPassword: true })
      const trip = { ...useTripStore.getState().current, id: 'trip_other', cloudSync: true }
      localStorage.setItem(`hk_trip_${trip.id}`, JSON.stringify(trip))
      useTripStore.setState(s => ({ trips: [...s.trips, { id: trip.id, name: '', updatedAt: Date.now() }] }))

      await useTripStore.getState().deleteTrip(trip.id)
      await useTripStore.getState().retryPendingCloudDeletes()
      expect(useTripStore.getState().pendingCloudDeletes).toEqual(['trip_other'])
    })

    it('is a no-op with nothing queued', async () => {
      await useTripStore.getState().retryPendingCloudDeletes()
      expect(deleteCloudTrip).not.toHaveBeenCalled()
    })

    it('keeps an id queued by a failure that lands while a retry is still in flight', async () => {
      const tripA = { ...useTripStore.getState().current, id: 'trip_a', cloudSync: true }
      localStorage.setItem(`hk_trip_${tripA.id}`, JSON.stringify(tripA))
      useTripStore.setState(s => ({ trips: [...s.trips, { id: tripA.id, name: '', updatedAt: Date.now() }] }))
      vi.mocked(deleteCloudTrip).mockResolvedValueOnce({ requiresPassword: true })
      await useTripStore.getState().deleteTrip(tripA.id)
      expect(useTripStore.getState().pendingCloudDeletes).toEqual(['trip_a'])

      // trip_a's retry attempt hangs...
      let resolveRetryDelete!: (v: { requiresPassword?: false }) => void
      vi.mocked(deleteCloudTrip).mockReturnValueOnce(new Promise(r => { resolveRetryDelete = r }))
      const retryPromise = useTripStore.getState().retryPendingCloudDeletes()

      // ...while it's in flight, trip_b's own delete fails and queues independently
      const tripB = { ...useTripStore.getState().current, id: 'trip_b', cloudSync: true }
      localStorage.setItem(`hk_trip_${tripB.id}`, JSON.stringify(tripB))
      useTripStore.setState(s => ({ trips: [...s.trips, { id: tripB.id, name: '', updatedAt: Date.now() }] }))
      vi.mocked(deleteCloudTrip).mockResolvedValueOnce({ requiresPassword: true })
      await useTripStore.getState().deleteTrip(tripB.id)
      expect([...useTripStore.getState().pendingCloudDeletes].sort()).toEqual(['trip_a', 'trip_b'])

      resolveRetryDelete({})
      await retryPromise

      // trip_a's retry succeeded; trip_b, queued mid-flight, must not be clobbered by it
      expect(useTripStore.getState().pendingCloudDeletes).toEqual(['trip_b'])
      expect(JSON.parse(localStorage.getItem('hk_cloud_delete_queue') as string)).toEqual(['trip_b'])
    })

    it('sets retryingCloudDeletes while in flight and guards against a concurrent call', async () => {
      const trip = { ...useTripStore.getState().current, id: 'trip_other', cloudSync: true }
      localStorage.setItem(`hk_trip_${trip.id}`, JSON.stringify(trip))
      useTripStore.setState(s => ({ trips: [...s.trips, { id: trip.id, name: '', updatedAt: Date.now() }] }))
      vi.mocked(deleteCloudTrip).mockResolvedValueOnce({ requiresPassword: true })
      await useTripStore.getState().deleteTrip(trip.id)

      let resolveRetryDelete!: (v: { requiresPassword?: false }) => void
      vi.mocked(deleteCloudTrip).mockReturnValueOnce(new Promise(r => { resolveRetryDelete = r }))
      const first = useTripStore.getState().retryPendingCloudDeletes()
      expect(useTripStore.getState().retryingCloudDeletes).toBe(true)

      const second = useTripStore.getState().retryPendingCloudDeletes() // concurrent — must be a no-op
      resolveRetryDelete({})
      await Promise.all([first, second])

      // one call from deleteTrip's own failure, one from the single retry attempt — not two
      expect(deleteCloudTrip).toHaveBeenCalledTimes(2)
      expect(useTripStore.getState().retryingCloudDeletes).toBe(false)
      expect(useTripStore.getState().pendingCloudDeletes).toEqual([])
    })
  })
})

describe('restoreExpense', () => {
  function seed() {
    const s = useTripStore.getState()
    s.addExpense({ desc: 'one' })
    s.addExpense({ desc: 'two' })
    s.addExpense({ desc: 'three' })
    return useTripStore.getState().current.expenses
  }

  it('puts a removed expense back at its original index', () => {
    const [, two] = seed()
    useTripStore.getState().removeExpense(two.id)
    useTripStore.getState().restoreExpense(two, 1)
    expect(useTripStore.getState().current.expenses.map(e => e.desc)).toEqual(['one', 'two', 'three'])
  })

  it('clamps an index past the end to the end', () => {
    const [one] = seed()
    useTripStore.getState().removeExpense(one.id)
    useTripStore.getState().restoreExpense(one, 99)
    expect(useTripStore.getState().current.expenses.map(e => e.desc)).toEqual(['two', 'three', 'one'])
  })

  it('ignores an expense whose id is already present', () => {
    const [one] = seed()
    useTripStore.getState().restoreExpense(one, 0)
    expect(useTripStore.getState().current.expenses).toHaveLength(3)
  })

  it('resets settledTransfers, like every other balance-affecting change', () => {
    const [one] = seed()
    useTripStore.getState().removeExpense(one.id)
    useTripStore.setState(s => ({ current: { ...s.current, settledTransfers: ['A→B'] } }))
    useTripStore.getState().restoreExpense(one, 0)
    expect(useTripStore.getState().current.settledTransfers).toEqual([])
  })
})
