import { useState } from 'react'
import { useTripStore } from '../store/tripStore'
import { useToastStore } from '../store/toastStore'
import { useT } from '../i18n'

interface Props {
  onClose: () => void
}

export default function PasswordPromptModal({ onClose }: Props) {
  const t = useT()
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
    else showToast(t('badPassword'))
  }

  return (
    <div className="modal-backdrop" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal-box" role="dialog" aria-modal="true" aria-label={t('tripPassword')} style={{ maxWidth: 340 }}>
        <div className="modal-header">
          <span className="modal-title">🔒 {t('passwordRequired')}</span>
          <button className="modal-close" onClick={onClose} aria-label={t('close')}>×</button>
        </div>
        <div className="modal-section">
          <p className="modal-desc">{t('privateTripUnlock')}</p>
          <div className="load-trip-row">
            <input
              type="password"
              placeholder={t('passwordPlaceholder')}
              value={password}
              onChange={e => setPassword(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleUnlock()}
              autoFocus
            />
            <button className="btn btn-primary" onClick={handleUnlock} disabled={busy}>
              {busy ? t('checking') : t('unlock')}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
