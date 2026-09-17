import { useState } from 'react'
import { useTripStore } from '../store/tripStore'
import { useToastStore } from '../store/toastStore'

interface Props {
  onClose: () => void
}

export default function TripsModal({ onClose }: Props) {
  const trips           = useTripStore(s => s.trips)
  const current         = useTripStore(s => s.current)
  const createTrip      = useTripStore(s => s.createTrip)
  const switchTrip      = useTripStore(s => s.switchTrip)
  const deleteTrip      = useTripStore(s => s.deleteTrip)
  const clearAllData    = useTripStore(s => s.clearAllData)
  const cloudEnabled    = useTripStore(s => s.cloudEnabled)
  const syncStatus      = useTripStore(s => s.syncStatus)
  const enableCloudSync = useTripStore(s => s.enableCloudSync)
  const setVisibility   = useTripStore(s => s.setVisibility)
  const autoApplyRemote = useTripStore(s => s.autoApplyRemote)
  const setAutoApplyRemote = useTripStore(s => s.setAutoApplyRemote)
  const pendingCloudDeletes = useTripStore(s => s.pendingCloudDeletes)
  const retrying         = useTripStore(s => s.retryingCloudDeletes)
  const retryPendingCloudDeletes = useTripStore(s => s.retryPendingCloudDeletes)
  const showToast       = useToastStore(s => s.show)

  const [settingPrivate, setSettingPrivate] = useState(false)
  const [pwDraft, setPwDraft] = useState('')
  // read from the store, not local state — a request stays in flight across a modal
  // close/reopen (a fresh component instance), so a local "busy" flag would forget it
  const visBusy = syncStatus === 'syncing'

  const sorted = [...trips].sort((a, b) => b.updatedAt - a.updatedAt)

  async function handleGoPrivate() {
    if (!pwDraft) return
    const ok = await setVisibility('private', pwDraft)
    if (ok) { setPwDraft(''); setSettingPrivate(false) }
    else showToast('Could not make trip private — try again.')
  }

  async function handleGoPublic() {
    if (!confirm('Make this trip public? Anyone with the link will be able to view its expenses and receipt photos, with no password.')) return
    const ok = await setVisibility('public')
    if (!ok) showToast('Could not make trip public — try again.')
  }

  function handleCreate() {
    createTrip()
    onClose()
  }

  function handleSwitch(id: string) {
    if (id !== current.id) switchTrip(id)
    onClose()
  }

  async function handleDelete(e: React.MouseEvent, id: string) {
    e.stopPropagation()
    if (!confirm('Delete this trip? This cannot be undone.')) return
    const cloudDeleted = await deleteTrip(id)
    if (!cloudDeleted) showToast('Trip removed here, but its cloud copy could not be deleted.')
  }

  function handleClearAll() {
    const message = cloudEnabled
      ? 'Delete all trips and start fresh? This also deletes any cloud-synced trips permanently.'
      : 'Delete all trips and start fresh? This cannot be undone.'
    if (!confirm(message)) return
    const cloudFailures = clearAllData()
    onClose()
    cloudFailures.then(failures => {
      if (failures === 0) return
      showToast(failures === 1
        ? 'All trips cleared, but 1 cloud copy could not be deleted.'
        : `All trips cleared, but ${failures} cloud copies could not be deleted.`)
    })
  }

  return (
    <div className="modal-backdrop" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal-box" role="dialog" aria-modal="true" aria-label="My Trips">
        <div className="modal-header">
          <span className="modal-title">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
            </svg>
            My Trips
          </span>
          <button className="modal-close" onClick={onClose} aria-label="Close">×</button>
        </div>

        <div className="modal-section" style={{ paddingBottom: '0.75rem' }}>
          <button className="btn btn-primary" onClick={handleCreate} style={{ width: '100%', justifyContent: 'center' }}>
            + New Trip
          </button>
        </div>

        <div className="modal-divider" />

        <div className="modal-section">
          {sorted.length === 0 ? (
            <div className="empty-state">No saved trips yet.</div>
          ) : (
            <div className="trips-list">
              {sorted.map(t => (
                <div
                  key={t.id}
                  className={`trip-list-item${t.id === current.id ? ' active' : ''}`}
                  onClick={() => handleSwitch(t.id)}
                >
                  <div className="trip-list-info">
                    <div className="trip-list-name">{t.name || 'Untitled trip'}</div>
                    <div className="trip-list-meta">
                      {new Date(t.updatedAt).toLocaleDateString('en-GB', {
                        day: 'numeric', month: 'short', year: 'numeric'
                      })}
                    </div>
                  </div>
                  <div className="trip-list-actions">
                    {t.id === current.id && (
                      <span className="badge">Active</span>
                    )}
                    <button
                      className="btn btn-danger btn-xs"
                      onClick={e => handleDelete(e, t.id)}
                      aria-label="Delete trip"
                    >✕</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {cloudEnabled && (
          <>
            <div className="modal-divider" />
            <div className="modal-section">
              {current.cloudSync ? (
                <>
                  <p className="modal-desc">
                    ☁ Cloud sync {visBusy ? 'is saving…' : syncStatus === 'error' ? 'ran into a problem' : 'is on'} for this trip.
                  </p>
                  {current.visibility === 'private' ? (
                    <button className="btn" onClick={handleGoPublic} disabled={visBusy} style={{ width: '100%', justifyContent: 'center' }}>
                      {visBusy ? 'Saving…' : '🔒 Private — make public'}
                    </button>
                  ) : settingPrivate ? (
                    <div className="load-trip-row">
                      <input
                        type="password"
                        placeholder="Set a password"
                        value={pwDraft}
                        onChange={e => setPwDraft(e.target.value)}
                        onKeyDown={e => e.key === 'Enter' && handleGoPrivate()}
                        disabled={visBusy}
                        autoFocus
                      />
                      <button className="btn btn-primary" onClick={handleGoPrivate} disabled={visBusy}>
                        {visBusy ? 'Saving…' : 'Save'}
                      </button>
                    </div>
                  ) : (
                    <button className="btn" onClick={() => setSettingPrivate(true)} disabled={visBusy} style={{ width: '100%', justifyContent: 'center' }}>
                      {visBusy ? 'Saving…' : '🌐 Public — make private'}
                    </button>
                  )}
                </>
              ) : (
                <button className="btn" onClick={enableCloudSync} style={{ width: '100%', justifyContent: 'center' }}>
                  ☁ Enable cloud sync for this trip
                </button>
              )}
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={autoApplyRemote}
                  onChange={e => setAutoApplyRemote(e.target.checked)}
                />
                Auto-apply a friend's changes when they sync
              </label>
              {pendingCloudDeletes.length > 0 && (
                <p className="modal-desc" style={{ marginTop: '0.5rem' }}>
                  {pendingCloudDeletes.length === 1
                    ? '1 deleted trip\'s cloud copy could not be removed.'
                    : `${pendingCloudDeletes.length} deleted trips' cloud copies could not be removed.`}
                  {' '}
                  <button className="btn btn-xs" onClick={retryPendingCloudDeletes} disabled={retrying}>
                    {retrying ? 'Retrying…' : 'Retry now'}
                  </button>
                </p>
              )}
            </div>
          </>
        )}

        <div className="modal-divider" />

        <div className="modal-section" style={{ paddingTop: '0.75rem' }}>
          <button
            className="btn btn-danger"
            onClick={handleClearAll}
            style={{ width: '100%', justifyContent: 'center', fontSize: '0.8rem' }}
          >
            Reset all data
          </button>
        </div>
      </div>
    </div>
  )
}
