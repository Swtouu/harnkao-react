import { useEffect, useState } from 'react'
import { useTripStore } from '../store/tripStore'
import { useToastStore } from '../store/toastStore'
import { pullTrip, unlockTrip } from '../services/cloudSyncService'

interface Props {
  tripId: string
  onClose: () => void
}

// Opens a private trip's `?t=` link — pulls live from the cloud instead of decoding
// data embedded in the URL, since a private trip's link never carries its data at all.
export default function PullSharedTripModal({ tripId, onClose }: Props) {
  const loadSharedTrip = useTripStore(s => s.loadSharedTrip)
  const showToast = useToastStore(s => s.show)
  const [needsPassword, setNeedsPassword] = useState(false)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    pullTrip(tripId).then(result => {
      if (cancelled) return
      if ('trip' in result) { loadSharedTrip(result.trip); onClose() }
      else if ('requiresPassword' in result) setNeedsPassword(true)
      else { showToast('This shared trip no longer exists.'); onClose() }
    })
    return () => { cancelled = true }
    // run once per mount only — onClose is an inline prop, re-running on its identity changing would double-fire the pull
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function handleUnlock() {
    if (!password) return
    setBusy(true)
    const ok = await unlockTrip(tripId, password)
    if (ok) {
      const result = await pullTrip(tripId)
      if ('trip' in result) { loadSharedTrip(result.trip); onClose() }
      else { showToast('Could not open this trip.'); onClose() }
    } else {
      showToast('Incorrect password, or too many attempts — try again later.')
    }
    setBusy(false)
  }

  if (!needsPassword) return null

  return (
    <div className="modal-backdrop" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal-box" role="dialog" aria-modal="true" aria-label="Shared trip password" style={{ maxWidth: 340 }}>
        <div className="modal-header">
          <span className="modal-title">🔒 Password required</span>
          <button className="modal-close" onClick={onClose} aria-label="Close">×</button>
        </div>
        <div className="modal-section">
          <p className="modal-desc">This shared trip is private. Enter its password to open it.</p>
          <div className="load-trip-row">
            <input
              type="password"
              placeholder="Password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleUnlock()}
              autoFocus
            />
            <button className="btn btn-primary" onClick={handleUnlock} disabled={busy}>
              {busy ? 'Checking…' : 'Open'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
