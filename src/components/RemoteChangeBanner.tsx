import { useTripStore } from '../store/tripStore'

export default function RemoteChangeBanner() {
  const pendingRemoteTrip = useTripStore(s => s.pendingRemoteTrip)
  const applyPendingRemoteTrip = useTripStore(s => s.applyPendingRemoteTrip)
  const dismissPendingRemoteTrip = useTripStore(s => s.dismissPendingRemoteTrip)

  if (!pendingRemoteTrip) return null

  return (
    <div className="remote-change-banner">
      <span>👥 A friend made changes to this trip.</span>
      <div className="remote-change-actions">
        <button className="btn btn-primary btn-xs" onClick={applyPendingRemoteTrip}>Apply</button>
        <button className="btn btn-soft btn-xs" onClick={dismissPendingRemoteTrip}>Dismiss</button>
      </div>
    </div>
  )
}
