import { useTripStore } from '../store/tripStore'
import { useToastStore } from '../store/toastStore'
import { getReceiptUrl } from '../services/cloudSyncService'
import type { Expense } from '../models'

interface Props {
  onClose: () => void
}

export default function ReceiptGalleryModal({ onClose }: Props) {
  const current   = useTripStore(s => s.current)
  const showToast = useToastStore(s => s.show)
  const receipts = current.expenses.filter((e): e is Expense & { receiptPath: string } => !!e.receiptPath)

  async function view(path: string) {
    const url = await getReceiptUrl(current.id, path)
    if (url) window.open(url, '_blank')
    else showToast('Could not load the receipt photo')
  }

  return (
    <div className="modal-backdrop" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal-box" role="dialog" aria-modal="true" aria-label="Receipts">
        <div className="modal-header">
          <span className="modal-title">🖼 Receipts</span>
          <button className="modal-close" onClick={onClose} aria-label="Close">×</button>
        </div>

        <div className="modal-section">
          {receipts.length === 0 ? (
            <div className="empty-state">No receipts attached yet.</div>
          ) : (
            <div className="trips-list">
              {receipts.map(e => (
                <div key={e.id} className="trip-list-item" onClick={() => view(e.receiptPath)}>
                  <div className="trip-list-info">
                    <div className="trip-list-name">{e.desc || 'Untitled expense'}</div>
                    <div className="trip-list-meta">
                      {e.date || 'No date'}{e.amount ? ` · ${e.amount} ${e.currency}` : ''}
                    </div>
                  </div>
                  <div className="trip-list-actions">
                    <button type="button" className="btn btn-soft btn-xs" onClick={ev => { ev.stopPropagation(); view(e.receiptPath) }}>
                      📎 View
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
