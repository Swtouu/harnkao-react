import { useState } from 'react'
import { useTripStore } from '../store/tripStore'
import { useToastStore } from '../store/toastStore'
import { useLocaleStore } from '../store/localeStore'
import { useT } from '../i18n'

interface Props {
  onClose: () => void
}

export default function TripsModal({ onClose }: Props) {
  const t = useT()
  const locale = useLocaleStore(s => s.locale)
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
  const dateLocale = locale === 'th' ? 'th-TH' : 'en-GB'

  async function handleGoPrivate() {
    if (!pwDraft) return
    if (pwDraft.length < 8) { showToast(t('passwordTooShort')); return }
    const ok = await setVisibility('private', pwDraft)
    if (ok) { setPwDraft(''); setSettingPrivate(false) }
    else showToast(t('privateFail'))
  }

  async function handleGoPublic() {
    if (!confirm(t('confirmMakePublic'))) return
    const ok = await setVisibility('public')
    if (!ok) showToast(t('publicFail'))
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
    if (!confirm(t('confirmDeleteTrip'))) return
    const cloudDeleted = await deleteTrip(id)
    if (!cloudDeleted) showToast(t('cloudDeleteFail'))
  }

  function handleClearAll() {
    const message = cloudEnabled ? t('confirmClearCloud') : t('confirmClear')
    if (!confirm(message)) return
    const cloudFailures = clearAllData()
    onClose()
    cloudFailures.then(failures => {
      if (failures === 0) return
      showToast(failures === 1 ? t('clearCloudFailOne') : t('clearCloudFailMany', { n: failures }))
    })
  }

  return (
    <div className="modal-backdrop" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal-box" role="dialog" aria-modal="true" aria-label={t('myTrips')}>
        <div className="modal-header">
          <span className="modal-title">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
            </svg>
            {t('myTrips')}
          </span>
          <button className="modal-close" onClick={onClose} aria-label={t('close')}>×</button>
        </div>

        <div className="modal-section" style={{ paddingBottom: '0.75rem' }}>
          <button className="btn btn-primary" onClick={handleCreate} style={{ width: '100%', justifyContent: 'center' }}>
            {t('newTrip')}
          </button>
        </div>

        <div className="modal-divider" />

        <div className="modal-section">
          {sorted.length === 0 ? (
            <div className="empty-state">{t('noSavedTrips')}</div>
          ) : (
            <div className="trips-list">
              {sorted.map(trip => (
                <div
                  key={trip.id}
                  className={`trip-list-item${trip.id === current.id ? ' active' : ''}`}
                  onClick={() => handleSwitch(trip.id)}
                >
                  <div className="trip-list-info">
                    <div className="trip-list-name">{trip.name || t('untitledTrip')}</div>
                    <div className="trip-list-meta">
                      {new Date(trip.updatedAt).toLocaleDateString(dateLocale, {
                        day: 'numeric', month: 'short', year: 'numeric'
                      })}
                    </div>
                  </div>
                  <div className="trip-list-actions">
                    {trip.id === current.id && (
                      <span className="badge">{t('active')}</span>
                    )}
                    <button
                      className="btn btn-danger btn-xs"
                      onClick={e => handleDelete(e, trip.id)}
                      aria-label={t('deleteTrip')}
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
                    ☁ {visBusy ? t('cloudSyncSaving') : syncStatus === 'error' ? t('cloudSyncError') : t('cloudSyncOn')}
                  </p>
                  {current.visibility === 'private' ? (
                    <button className="btn" onClick={handleGoPublic} disabled={visBusy} style={{ width: '100%', justifyContent: 'center' }}>
                      {visBusy ? t('saving') : `🔒 ${t('makePublic')}`}
                    </button>
                  ) : settingPrivate ? (
                    <div className="load-trip-row">
                      <input
                        type="password"
                        placeholder={t('setPassword')}
                        value={pwDraft}
                        onChange={e => setPwDraft(e.target.value)}
                        onKeyDown={e => e.key === 'Enter' && handleGoPrivate()}
                        disabled={visBusy}
                        autoFocus
                      />
                      <button className="btn btn-primary" onClick={handleGoPrivate} disabled={visBusy}>
                        {visBusy ? t('saving') : t('save')}
                      </button>
                    </div>
                  ) : (
                    <button className="btn" onClick={() => setSettingPrivate(true)} disabled={visBusy} style={{ width: '100%', justifyContent: 'center' }}>
                      {visBusy ? t('saving') : `🌐 ${t('makePrivate')}`}
                    </button>
                  )}
                </>
              ) : (
                <button className="btn" onClick={enableCloudSync} style={{ width: '100%', justifyContent: 'center' }}>
                  ☁ {t('enableCloudSync')}
                </button>
              )}
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={autoApplyRemote}
                  onChange={e => setAutoApplyRemote(e.target.checked)}
                />
                {t('autoApplyRemote')}
              </label>
              {pendingCloudDeletes.length > 0 && (
                <p className="modal-desc" style={{ marginTop: '0.5rem' }}>
                  {pendingCloudDeletes.length === 1
                    ? t('pendingDeleteOne')
                    : t('pendingDeleteMany', { n: pendingCloudDeletes.length })}
                  {' '}
                  <button className="btn btn-xs" onClick={retryPendingCloudDeletes} disabled={retrying}>
                    {retrying ? t('retrying') : t('retryNow')}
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
            {t('resetAll')}
          </button>
        </div>
      </div>
    </div>
  )
}
