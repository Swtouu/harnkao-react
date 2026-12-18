import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { Trip, TripIndex, Expense } from '../models'
import { pushTrip, pullTrip, subscribeTrip, unlockTrip, deleteCloudTrip } from '../services/cloudSyncService'
import { isCloudSyncEnabled } from '../services/featureFlags'

function genId(): string {
  // crypto-random, not Math.random() — this id doubles as the bearer secret for a public cloud trip
  return 'trip_' + crypto.randomUUID().replace(/-/g, '')
}

function emptyTrip(): Trip {
  return {
    id: genId(),
    tripName: '',
    tripDateStart: '',
    tripDateEnd: '',
    people: [],
    expenses: [],
    settledTransfers: [],
    promptPay: {}
  }
}

const BALANCE_FIELDS = new Set<keyof Expense>(['amount', 'currency', 'currencyRate', 'payer', 'splitWith', 'customAmounts'])

interface TripStore {
  trips: TripIndex[]
  current: Trip
  // v2 cloud sync — cloudEnabled is the global kill-switch flag; a trip only ever
  // syncs when that's true AND current.cloudSync was explicitly turned on for it
  cloudEnabled: boolean
  syncStatus: 'idle' | 'dirty' | 'syncing' | 'locked' | 'error'
  pendingPassword: string | null
  // when false, an incoming poll update is held in pendingRemoteTrip instead of applied
  autoApplyRemote: boolean
  pendingRemoteTrip: Trip | null
  // cloud trip ids whose row failed to delete — retried on app load and on 'online'
  pendingCloudDeletes: string[]
  // read by TripsModal instead of local state, same reason as syncStatus/visBusy above —
  // a request in flight must survive the modal closing and reopening
  retryingCloudDeletes: boolean

  createTrip: () => void
  switchTrip: (id: string) => void
  // resolves false when the trip had cloud sync on but its Supabase row could not be
  // deleted (e.g. a locked private trip with no live session) — queued, see pendingCloudDeletes
  deleteTrip: (id: string) => Promise<boolean>
  updateTripMeta: (field: 'tripName' | 'tripDateStart' | 'tripDateEnd', value: string) => void
  loadSharedTrip: (partial: Partial<Trip>) => void

  addPerson: (name: string) => void
  removePerson: (name: string) => void
  setPromptPay: (name: string, id: string) => void

  addExpense: (fields?: Partial<Pick<Expense, 'amount' | 'date' | 'desc' | 'payer' | 'category' | 'receiptPath'>>) => void
  duplicateExpense: (id: number) => void
  repeatExpense: (id: number, untilDate: string) => void
  removeExpense: (id: number) => void
  restoreExpense: (expense: Expense, index: number) => void
  updateExpense: <K extends keyof Expense>(id: number, field: K, value: Expense[K]) => void
  toggleSplit: (id: number, person: string) => void
  setSplitMode: (id: number, mode: Expense['splitMode']) => void
  updateCustomAmount: (id: number, person: string, value: string) => void

  toggleSettled: (from: string, to: string) => void
  // resolves the count of cloud-synced trips whose Supabase row could not be deleted
  clearAllData: () => Promise<number>

  initCloudSync: () => void
  enableCloudSync: () => void
  unlockCurrentTrip: (password: string) => Promise<boolean>
  setVisibility: (visibility: 'public' | 'private', password?: string) => Promise<boolean>
  applyRemoteTrip: (trip: Trip) => void
  setAutoApplyRemote: (enabled: boolean) => void
  applyPendingRemoteTrip: () => void
  dismissPendingRemoteTrip: () => void
  retryPendingCloudDeletes: () => Promise<void>
}

export const useTripStore = create<TripStore>()(
  persist(
    (set, get) => ({
      trips: [],
      current: emptyTrip(),
      cloudEnabled: false,
      syncStatus: 'idle',
      pendingPassword: null,
      autoApplyRemote: localStorage.getItem('hk_autoapply') !== '0',
      pendingRemoteTrip: null,
      pendingCloudDeletes: readPendingCloudDeletes(),
      retryingCloudDeletes: false,

      createTrip() {
        set({ current: emptyTrip() })
      },

      switchTrip(id) {
        const raw = localStorage.getItem(`hk_trip_${id}`)
        if (raw) {
          try {
            // spread over emptyTrip to backfill fields missing from older saves
            const next = { ...emptyTrip(), ...JSON.parse(raw) as Trip }
            // don't abandon a push the trip we're leaving is still waiting on
            flushPendingPush()
            // a retry armed for the trip we're leaving must not fire against whatever's current later
            cancelRetry()
            unsubscribePoll?.()
            unsubscribePoll = null
            // loading an existing trip is not a local edit — don't schedule a push for it
            skipDirtyTracking = true
            set({ current: next, syncStatus: 'idle', pendingPassword: null, pendingRemoteTrip: null })
            skipDirtyTracking = false
            loadCloudTrip(next)
          } catch { /* ignore */ }
        }
      },

      async deleteTrip(id) {
        const raw = localStorage.getItem(`hk_trip_${id}`)
        let hadCloudSync = false
        if (raw) { try { hadCloudSync = !!(JSON.parse(raw) as Trip).cloudSync } catch { /* ignore */ } }
        localStorage.removeItem(`hk_trip_${id}`)
        clearPending(id)
        const wasActive = id === get().current.id
        if (wasActive) { cancelPendingPush(); unsubscribePoll?.(); unsubscribePoll = null }
        skipDirtyTracking = true
        set(s => {
          const trips = s.trips.filter(t => t.id !== id)
          if (id !== s.current.id) return { trips }
          // deleted the active trip — switch to the most recent remaining one
          const latest = [...trips].sort((a, b) => b.updatedAt - a.updatedAt)[0]
          let current = emptyTrip()
          if (latest) {
            const raw = localStorage.getItem(`hk_trip_${latest.id}`)
            if (raw) { try { current = { ...emptyTrip(), ...JSON.parse(raw) as Trip } } catch { /* ignore */ } }
          }
          return { trips, current, syncStatus: 'idle', pendingPassword: null, pendingRemoteTrip: null }
        })
        skipDirtyTracking = false
        if (wasActive) loadCloudTrip(get().current)

        if (!get().cloudEnabled || !hadCloudSync) return true
        try {
          const result = await deleteCloudTrip(id)
          // requiresPassword means a locked private trip's row survives — queue it for retry
          const ok = !('requiresPassword' in result && result.requiresPassword)
          if (!ok) queueFailedCloudDelete(id)
          return ok
        } catch {
          queueFailedCloudDelete(id)
          return false
        }
      },

      updateTripMeta(field, value) {
        set(s => ({ current: { ...s.current, [field]: value } }))
      },

      loadSharedTrip(partial) {
        const t: Trip = { ...emptyTrip(), ...partial }
        // union with the local copy's PAID marks so reopening a link never loses them
        if (partial.id) {
          const raw = localStorage.getItem(`hk_trip_${partial.id}`)
          if (raw) {
            try {
              const local = JSON.parse(raw) as Trip
              t.settledTransfers = [...new Set([...t.settledTransfers, ...local.settledTransfers])]
              // local numbers take priority — the incoming share may not have them
              t.promptPay = { ...(t.promptPay ?? {}), ...(local.promptPay ?? {}) }
            } catch { /* ignore */ }
          }
        }
        // same leave-trip hygiene as switchTrip — don't drop a pending push or leave
        // the previous trip's poll running against the newly loaded id
        flushPendingPush()
        cancelRetry()
        unsubscribePoll?.()
        unsubscribePoll = null
        // loading a share is not a local edit — don't schedule a push for the snapshot
        skipDirtyTracking = true
        set({ current: t, syncStatus: 'idle', pendingPassword: null, pendingRemoteTrip: null })
        skipDirtyTracking = false
        // join push/subscribe when the opened trip is cloud-synced (e.g. ?t= pull)
        loadCloudTrip(t)
      },

      addPerson(name) {
        set(s => ({ current: { ...s.current, people: [...s.current.people, name] } }))
      },

      removePerson(name) {
        set(s => {
          const promptPay = { ...s.current.promptPay }
          delete promptPay[name]
          return {
            current: {
              ...s.current,
              people: s.current.people.filter(p => p !== name),
              expenses: s.current.expenses.map(e => ({
                ...e,
                payer: e.payer === name ? '' : e.payer,
                splitWith: e.splitWith.filter(p => p !== name)
              })),
              settledTransfers: [],
              promptPay
            }
          }
        })
      },

      setPromptPay(name, id) {
        set(s => {
          const promptPay = { ...s.current.promptPay }
          if (id) promptPay[name] = id
          else delete promptPay[name]
          return { current: { ...s.current, promptPay } }
        })
      },

      addExpense(fields) {
        const { current } = get()
        // skip any id already in use so a multi-row receipt confirm in the same ms can't collide
        const used = new Set(current.expenses.map(e => e.id))
        let id = Date.now()
        while (used.has(id)) id -= 1
        const exp: Expense = {
          id,
          desc: fields?.desc ?? '', notes: '', date: fields?.date ?? '', amount: fields?.amount ?? '',
          currency: 'THB', currencyRate: 1,
          payer: fields?.payer ?? current.people[0] ?? '',
          splitMode: 'equal',
          splitWith: [...current.people],
          customAmounts: {},
          category: fields?.category ?? '',
          receiptPath: fields?.receiptPath ?? null
        }
        set(s => ({
          current: {
            ...s.current,
            expenses: [...s.current.expenses, exp],
            // a receipt-scanned amount is immediately balance-affecting — same invariant as updateExpense's BALANCE_FIELDS
            settledTransfers: fields?.amount ? [] : s.current.settledTransfers
          }
        }))
      },

      duplicateExpense(id) {
        set(s => {
          const idx = s.current.expenses.findIndex(e => e.id === id)
          if (idx === -1) return s
          const clone: Expense = { ...s.current.expenses[idx], id: Date.now() }
          const next = [...s.current.expenses]
          next.splice(idx + 1, 0, clone)
          return { current: { ...s.current, expenses: next, settledTransfers: [] } }
        })
      },

      repeatExpense(id, untilDate) {
        set(s => {
          const idx = s.current.expenses.findIndex(e => e.id === id)
          if (idx === -1) return s
          const original = s.current.expenses[idx]
          if (!original.date || untilDate <= original.date) return s

          const clones: Expense[] = []
          const end = new Date(untilDate + 'T00:00:00Z')
          let d = new Date(original.date + 'T00:00:00Z')
          // count down from now, skipping any id already in use — ids stay below Date.now(),
          // so a real future add (id >= Date.now()) can never land on one, unlike an ascending block
          const usedIds = new Set(s.current.expenses.map(e => e.id))
          let nextId = Date.now()
          while (true) {
            d = new Date(d.getTime() + 86_400_000)
            if (d > end) break
            do { nextId -= 1 } while (usedIds.has(nextId))
            usedIds.add(nextId)
            clones.push({ ...original, id: nextId, date: d.toISOString().slice(0, 10) })
          }
          if (clones.length === 0) return s

          const next = [...s.current.expenses]
          next.splice(idx + 1, 0, ...clones)
          return { current: { ...s.current, expenses: next, settledTransfers: [] } }
        })
      },

      removeExpense(id) {
        set(s => ({
          current: {
            ...s.current,
            expenses: s.current.expenses.filter(e => e.id !== id),
            settledTransfers: []
          }
        }))
      },

      restoreExpense(expense, index) {
        set(s => {
          if (s.current.expenses.some(e => e.id === expense.id)) return s
          const next = [...s.current.expenses]
          next.splice(Math.min(index, next.length), 0, expense)
          return { current: { ...s.current, expenses: next, settledTransfers: [] } }
        })
      },

      updateExpense(id, field, value) {
        set(s => ({
          current: {
            ...s.current,
            expenses: s.current.expenses.map(e => e.id === id ? { ...e, [field]: value } : e),
            settledTransfers: BALANCE_FIELDS.has(field) ? [] : s.current.settledTransfers
          }
        }))
      },

      toggleSplit(id, person) {
        set(s => ({
          current: {
            ...s.current,
            expenses: s.current.expenses.map(e => {
              if (e.id !== id) return e
              const sw = e.splitWith.includes(person)
                ? e.splitWith.filter(p => p !== person)
                : [...e.splitWith, person]
              return { ...e, splitWith: sw }
            }),
            settledTransfers: []
          }
        }))
      },

      setSplitMode(id, mode) {
        set(s => ({
          current: {
            ...s.current,
            expenses: s.current.expenses.map(e =>
              e.id === id ? { ...e, splitMode: mode, customAmounts: {} } : e
            ),
            settledTransfers: []
          }
        }))
      },

      updateCustomAmount(id, person, value) {
        set(s => ({
          current: {
            ...s.current,
            expenses: s.current.expenses.map(e =>
              e.id === id
                ? { ...e, customAmounts: { ...e.customAmounts, [person]: value } }
                : e
            ),
            settledTransfers: []
          }
        }))
      },

      async clearAllData() {
        const cloudTripIds: string[] = []
        Object.keys(localStorage)
          .filter(k => k.startsWith('hk_trip_'))
          .forEach(k => {
            try {
              const trip = JSON.parse(localStorage.getItem(k) as string) as Trip
              if (trip.cloudSync) cloudTripIds.push(trip.id)
            } catch { /* ignore */ }
          })

        Object.keys(localStorage)
          .filter(k => k.startsWith('hk_trip_') || k.startsWith('hk_pending_'))
          .forEach(k => localStorage.removeItem(k))
        cancelPendingPush()
        unsubscribePoll?.()
        unsubscribePoll = null
        set({ trips: [], current: emptyTrip(), syncStatus: 'idle', pendingPassword: null, pendingRemoteTrip: null })

        if (!get().cloudEnabled || cloudTripIds.length === 0) return 0
        const outcomes = await Promise.all(cloudTripIds.map(async id => {
          try {
            const result = await deleteCloudTrip(id)
            const ok = !('requiresPassword' in result && result.requiresPassword)
            if (!ok) queueFailedCloudDelete(id)
            return ok
          } catch {
            queueFailedCloudDelete(id)
            return false
          }
        }))
        return outcomes.filter(ok => !ok).length
      },

      toggleSettled(from, to) {
        const key = `${from}→${to}`
        set(s => {
          const next = s.current.settledTransfers.includes(key)
            ? s.current.settledTransfers.filter(k => k !== key)
            : [...s.current.settledTransfers, key]
          return { current: { ...s.current, settledTransfers: next } }
        })
      },

      initCloudSync() {
        isCloudSyncEnabled().then(enabled => {
          set({ cloudEnabled: enabled })
          if (enabled) { loadCloudTrip(get().current); retryPendingCloudDeletes() }
        })
      },

      enableCloudSync() {
        // flipping cloudSync on IS the edit — the dirty-push subscribe below picks it up
        set(s => ({ current: { ...s.current, cloudSync: true } }))
        const { current, cloudEnabled } = get()
        if (cloudEnabled) startPolling(current.id)
      },

      async unlockCurrentTrip(password) {
        const { current } = get()
        const tripId = current.id
        const ok = await unlockTrip(tripId, password)
        // the user may have switched trips while this was in flight — don't touch whatever's current now
        if (ok && get().current.id === tripId) {
          set({ pendingPassword: null })
          // an un-pushed local edit (closed mid-debounce, offline) must be pushed, never pulled over —
          // same reconciliation loadCloudTrip already does
          if (isPending(tripId)) pushNow(tripId)
          else {
            set({ syncStatus: 'syncing' })
            pullTrip(tripId).then(result => {
              if (get().current.id !== tripId) return
              if ('trip' in result) get().applyRemoteTrip(result.trip)
              set({ syncStatus: 'idle' })
            })
          }
        }
        return ok
      },

      async setVisibility(visibility, password) {
        const { current } = get()
        const tripId = current.id
        // push the new visibility inside the blob too, not just the opts column —
        // otherwise another device's pull sees the old visibility in current.visibility
        const next = { ...current, visibility }
        set({ syncStatus: 'syncing' })
        try {
          const result = await pushTrip(next, { visibility, password })
          // the user may have switched trips while this was in flight — don't clobber
          // whatever's current now with this (possibly no-longer-active) trip's result
          if (get().current.id !== tripId) return !('requiresPassword' in result && result.requiresPassword)
          if ('requiresPassword' in result && result.requiresPassword) {
            set({ syncStatus: 'locked', pendingPassword: tripId })
            return false
          }
          clearPending(tripId)
          // this IS the confirmed-pushed state, not a local edit — skip the dirty tracker
          skipDirtyTracking = true
          set({ current: next, syncStatus: 'idle' })
          skipDirtyTracking = false
          return true
        } catch {
          if (get().current.id === tripId) set({ syncStatus: 'error' })
          return false
        }
      },

      applyRemoteTrip(trip) {
        // an echoed poll of our own just-pushed data is a no-op — applying it anyway would
        // bump the trip's index entry's updatedAt on every tick even though nothing changed
        if (stableStringify(trip) === stableStringify(get().current)) return
        // a poll pulled newer remote data, not a local edit — don't schedule a push for it
        skipDirtyTracking = true
        set({ current: trip })
        skipDirtyTracking = false
      },

      setAutoApplyRemote(enabled) {
        localStorage.setItem('hk_autoapply', enabled ? '1' : '0')
        set({ autoApplyRemote: enabled })
      },

      applyPendingRemoteTrip() {
        const { pendingRemoteTrip } = get()
        if (!pendingRemoteTrip) return
        get().applyRemoteTrip(pendingRemoteTrip)
        set({ pendingRemoteTrip: null })
      },

      dismissPendingRemoteTrip() {
        set({ pendingRemoteTrip: null })
      },

      retryPendingCloudDeletes
    }),
    {
      name: 'hk_store',
      partialize: s => ({ trips: s.trips, current: s.current })
    }
  )
)

// Persist current to hk_trip_{id} and upsert its index entry on every change
useTripStore.subscribe((s, prev) => {
  if (s.current === prev.current || !s.current.id) return
  localStorage.setItem(`hk_trip_${s.current.id}`, JSON.stringify(s.current))
  const entry: TripIndex = { id: s.current.id, name: s.current.tripName, updatedAt: Date.now() }
  useTripStore.setState(st => {
    const i = st.trips.findIndex(t => t.id === entry.id)
    if (i === -1) return { trips: [entry, ...st.trips] }
    const trips = [...st.trips]
    trips[i] = entry
    return { trips }
  })
})

// v2 cloud sync. Set true around a `set()` that loads `current` from an external
// source (switchTrip, deleteTrip, applyRemoteTrip) so it isn't re-pushed as an edit.
let skipDirtyTracking = false
let pushTimer: ReturnType<typeof setTimeout> | null = null
let pushTimerTripId: string | null = null
let unsubscribePoll: (() => void) | null = null
let retryTimer: ReturnType<typeof setTimeout> | null = null
let retryCount = 0

const PUSH_RETRY_MS = 5000
const MAX_PUSH_RETRIES = 3

function clearRetryTimer() {
  if (retryTimer) clearTimeout(retryTimer)
  retryTimer = null
}

// Gives up on this trip's retry chain entirely — a different trip is now active,
// or a fresh local edit supersedes whatever retry was pending.
function cancelRetry() {
  clearRetryTimer()
  retryCount = 0
}

// A trip with a local edit the server hasn't confirmed yet — persisted (not just in
// memory) so it survives a reload that happens before the debounced push lands.
function pendingKey(tripId: string): string { return `hk_pending_${tripId}` }
function markPending(tripId: string): void { localStorage.setItem(pendingKey(tripId), '1') }
function clearPending(tripId: string): void { localStorage.removeItem(pendingKey(tripId)) }
function isPending(tripId: string): boolean { return localStorage.getItem(pendingKey(tripId)) === '1' }

// A cloud row whose deletion failed — retried on the next app load and on 'online'. Not
// "hk_pending_..." — that prefix is swept wholesale by clearAllData below.
const PENDING_CLOUD_DELETES_KEY = 'hk_cloud_delete_queue'
function readPendingCloudDeletes(): string[] {
  try { return JSON.parse(localStorage.getItem(PENDING_CLOUD_DELETES_KEY) ?? '[]') as string[] } catch { return [] }
}
function writePendingCloudDeletes(ids: string[]): void {
  if (ids.length === 0) localStorage.removeItem(PENDING_CLOUD_DELETES_KEY)
  else localStorage.setItem(PENDING_CLOUD_DELETES_KEY, JSON.stringify(ids))
}
function queueFailedCloudDelete(id: string): void {
  const ids = readPendingCloudDeletes()
  if (!ids.includes(id)) writePendingCloudDeletes([...ids, id])
  useTripStore.setState({ pendingCloudDeletes: readPendingCloudDeletes() })
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  if (value && typeof value === 'object') {
    const entries = Object.keys(value as Record<string, unknown>).sort()
      .map(k => `${JSON.stringify(k)}:${stableStringify((value as Record<string, unknown>)[k])}`)
    return `{${entries.join(',')}}`
  }
  return JSON.stringify(value)
}

function pushNow(tripId: string) {
  const { current, cloudEnabled } = useTripStore.getState()
  if (!cloudEnabled || !current.cloudSync || current.id !== tripId) return
  clearRetryTimer()
  useTripStore.setState({ syncStatus: 'syncing' })
  pushTrip(current, { visibility: current.visibility })
    .then(result => {
      if (useTripStore.getState().current.id !== tripId) return
      if ('requiresPassword' in result && result.requiresPassword) {
        useTripStore.setState({ syncStatus: 'locked', pendingPassword: tripId })
      } else {
        clearPending(tripId)
        retryCount = 0
        useTripStore.setState({ syncStatus: 'idle' })
      }
    })
    .catch(() => {
      // this push may have been a flush for a trip the user has since switched away
      // from — don't stamp 'error' (or arm a retry) onto whatever trip is current now
      if (useTripStore.getState().current.id !== tripId) return
      useTripStore.setState({ syncStatus: 'error' })
      // the edit is still marked pending — retry a bounded number of times, in case the
      // failure (network blip, brief outage) is transient, without looping forever offline
      if (retryCount >= MAX_PUSH_RETRIES) return
      retryCount++
      retryTimer = setTimeout(() => { retryTimer = null; pushNow(tripId) }, PUSH_RETRY_MS)
    })
}

function schedulePush(tripId: string) {
  if (pushTimer) clearTimeout(pushTimer)
  pushTimerTripId = tripId
  pushTimer = setTimeout(() => { pushTimer = null; pushTimerTripId = null; pushNow(tripId) }, 800)
}

// Push immediately instead of letting a scheduled push get silently dropped by
// schedulePush's own stale-id check when the trip it was scheduled for changes under it
function flushPendingPush() {
  if (!pushTimer || !pushTimerTripId) return
  const tripId = pushTimerTripId
  clearTimeout(pushTimer)
  pushTimer = null
  pushTimerTripId = null
  pushNow(tripId)
}

function cancelPendingPush() {
  if (pushTimer) clearTimeout(pushTimer)
  pushTimer = null
  pushTimerTripId = null
  cancelRetry()
}

// Re-attempts every queued row from a delete/clearAllData that failed server-side —
// a wrong outcome (requiresPassword) just re-queues, so this is safe to call freely.
let retryInFlight = false
async function retryPendingCloudDeletes(): Promise<void> {
  if (retryInFlight) return
  const ids = readPendingCloudDeletes()
  if (ids.length === 0) return
  retryInFlight = true
  useTripStore.setState({ retryingCloudDeletes: true })
  const succeededIds = (await Promise.all(ids.map(async id => {
    try {
      const result = await deleteCloudTrip(id)
      return 'requiresPassword' in result && result.requiresPassword ? null : id
    } catch {
      return null
    }
  }))).filter((id): id is string => id !== null)
  // merge, not overwrite — a delete that failed and queued while this call was still in
  // flight (network round trip above) must survive even though it wasn't in our own snapshot
  const remaining = readPendingCloudDeletes().filter(id => !succeededIds.includes(id))
  writePendingCloudDeletes(remaining)
  useTripStore.setState({ pendingCloudDeletes: remaining, retryingCloudDeletes: false })
  retryInFlight = false
}

// The 3-attempt cap only bounds retries while still offline — once the browser reports
// connectivity again, resume a push that gave up instead of waiting for an edit or reload.
window.addEventListener('online', () => {
  if (useTripStore.getState().cloudEnabled) retryPendingCloudDeletes()
  const { current, cloudEnabled, syncStatus } = useTripStore.getState()
  if (cloudEnabled && current.cloudSync && syncStatus === 'error' && isPending(current.id)) {
    retryCount = 0
    pushNow(current.id)
  }
})

function startPolling(tripId: string) {
  unsubscribePoll?.()
  unsubscribePoll = subscribeTrip(
    tripId,
    remote => {
      const s = useTripStore.getState()
      // drop a stale poll instead of clobbering an un-pushed local edit — the next
      // push (once idle) supersedes it anyway
      if (s.syncStatus !== 'idle' || isPending(tripId) || s.current.id !== tripId) return
      if (s.autoApplyRemote) { s.applyRemoteTrip(remote); return }
      // same no-op guard applyRemoteTrip does internally — an echo of our own data
      // shouldn't surface a "friend made changes" prompt for nothing
      if (stableStringify(remote) !== stableStringify(s.current)) useTripStore.setState({ pendingRemoteTrip: remote })
    },
    4000,
    () => {
      if (useTripStore.getState().current.id === tripId) {
        useTripStore.setState({ syncStatus: 'locked', pendingPassword: tripId })
      }
    },
    () => {
      // the row is gone server-side — don't let the next local edit silently resurrect it
      if (useTripStore.getState().current.id !== tripId) return
      unsubscribePoll?.()
      unsubscribePoll = null
      skipDirtyTracking = true
      useTripStore.setState(s => ({ current: { ...s.current, cloudSync: false }, syncStatus: 'idle' }))
      skipDirtyTracking = false
    }
  )
}

function loadCloudTrip(trip: Trip) {
  if (!useTripStore.getState().cloudEnabled || !trip.cloudSync) return
  if (isPending(trip.id)) {
    // the local copy may hold an edit the server never received (closed mid-debounce,
    // offline, a prior push that errored) — reconcile by pushing it, never by pulling over it
    pushNow(trip.id)
  } else {
    pullTrip(trip.id).then(result => {
      if (useTripStore.getState().current.id !== trip.id) return
      if ('trip' in result) useTripStore.getState().applyRemoteTrip(result.trip)
      else if ('requiresPassword' in result) useTripStore.setState({ syncStatus: 'locked', pendingPassword: trip.id })
      else if ('notFound' in result) {
        // the row is gone server-side — don't let the next local edit silently resurrect it
        skipDirtyTracking = true
        useTripStore.setState(s => ({ current: { ...s.current, cloudSync: false }, syncStatus: 'idle' }))
        skipDirtyTracking = false
      }
    })
  }
  startPolling(trip.id)
}

// Debounced push on local edits — only for a trip with cloud sync explicitly enabled
useTripStore.subscribe((s, prev) => {
  if (s.current === prev.current || skipDirtyTracking) return
  if (!s.cloudEnabled || !s.current.cloudSync) return
  markPending(s.current.id)
  retryCount = 0
  useTripStore.setState({ syncStatus: 'dirty' })
  schedulePush(s.current.id)
})
