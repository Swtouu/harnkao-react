import { useState } from 'react'
import { useTripStore } from '../store/tripStore'
import { useToastStore } from '../store/toastStore'

interface Props {
  onClose: () => void
}

export default function PasswordPromptModal({ onClose }: Props) {
  const unlockCurrentTrip = useTripStore(s => s.unlockCurrentTrip)
  const showToast = useToastStore(s => s.show)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)

  async function handleUnlock() {
    if (!password) return
    setBusy(true)
    const ok = await unlockCurrentTrip(password)
    setBusy(false)
    if (ok) onClose()
    else showToast('Incorrect password, or too many attempts — try again later.')
  }

  return (
    <div className="modal-backdrop" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal-box" role="dialog" aria-modal="true" aria-label="Trip password" style={{ maxWidth: 340 }}>
        <div className="modal-header">
          <span className="modal-title">🔒 Password required</span>
          <button className="modal-close" onClick={onClose} aria-label="Close">×</button>
        </div>
        <div className="modal-section">
          <p className="modal-desc">This trip is private. Enter its password to keep syncing.</p>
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
              {busy ? 'Checking…' : 'Unlock'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
