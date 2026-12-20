import { useTripStore } from '../store/tripStore'
import { useT } from '../i18n'

export default function RemoteChangeBanner() {
  const t = useT()
  const pendingRemoteTrip = useTripStore(s => s.pendingRemoteTrip)
  const applyPendingRemoteTrip = useTripStore(s => s.applyPendingRemoteTrip)
  const dismissPendingRemoteTrip = useTripStore(s => s.dismissPendingRemoteTrip)

  if (!pendingRemoteTrip) return null

  return (
    <div className="remote-change-banner">
      <span>👥 {t('friendChanged')}</span>
      <div className="remote-change-actions">
        <button className="btn btn-primary btn-xs" onClick={applyPendingRemoteTrip}>{t('apply')}</button>
        <button className="btn btn-soft btn-xs" onClick={dismissPendingRemoteTrip}>{t('dismiss')}</button>
      </div>
    </div>
  )
}
