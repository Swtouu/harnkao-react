import { useRef, useState, type ChangeEvent } from 'react'
import { useTripStore } from '../store/tripStore'
import { useToastStore } from '../store/toastStore'
import ExpenseCard from '../components/ExpenseCard'
import ExpenseList from '../components/ExpenseList'
import PersonList from '../components/PersonList'
import ReceiptGalleryModal from '../components/ReceiptGalleryModal'
import ReceiptReviewModal from '../components/ReceiptReviewModal'
import { scanReceiptLines, type ReceiptLineDraft, type ReceiptLinesScanResult } from '../services/receiptService'
import { uploadReceipt } from '../services/cloudSyncService'
import { useT } from '../i18n'

interface PendingReceiptReview {
  scan: ReceiptLinesScanResult
  receiptPath: string | null
  receiptNote: string
}

export default function TripScreen() {
  const t = useT()
  const current        = useTripStore(s => s.current)
  const addExpense      = useTripStore(s => s.addExpense)
  const updateTripMeta  = useTripStore(s => s.updateTripMeta)
  const showToast       = useToastStore(s => s.show)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [scanning, setScanning] = useState(false)
  const [galleryOpen, setGalleryOpen] = useState(false)
  const [listOpen, setListOpen] = useState(false)
  const [selectedExpenseId, setSelectedExpenseId] = useState<number | null>(null)
  const [collapsedIds, setCollapsedIds] = useState<Set<number>>(() => new Set())
  const [receiptReview, setReceiptReview] = useState<PendingReceiptReview | null>(null)
  const receiptCount = current.expenses.filter(e => e.receiptPath).length
  const allCollapsed = current.expenses.length > 0 && current.expenses.every(e => collapsedIds.has(e.id))

  async function handleReceiptFile(ev: ChangeEvent<HTMLInputElement>) {
    const file = ev.target.files?.[0]
    ev.target.value = ''
    if (!file) return

    setScanning(true)
    showToast(t('scanningReceipt'))
    // best-effort: a failed upload shouldn't block reviewing OCR lines
    const receiptPath = current.cloudSync
      ? await uploadReceipt(current.id, file).then(r => 'path' in r ? r.path : null, () => null)
      : null
    const receiptNote = current.cloudSync && !receiptPath ? t('receiptPhotoFail') : ''
    try {
      const scan = await scanReceiptLines(file, current.people)
      if (scan.lines.length === 0) {
        addExpense({ receiptPath })
        showToast(t('receiptDetectFail') + receiptNote)
      } else {
        setReceiptReview({ scan, receiptPath, receiptNote })
        showToast(t(scan.lines.length === 1 ? 'foundLinesOne' : 'foundLinesMany', { n: scan.lines.length }) + receiptNote)
      }
    } catch {
      addExpense({ receiptPath })
      showToast(t('receiptScanFail') + receiptNote)
    } finally {
      setScanning(false)
    }
  }

  function confirmReceiptLines(included: ReceiptLineDraft[]) {
    if (!receiptReview) return
    const { scan, receiptPath, receiptNote } = receiptReview
    setReceiptReview(null)
    const { date, payer } = scan
    for (const row of included) {
      addExpense({
        desc: row.desc || undefined,
        amount: row.amount || undefined,
        date: date ?? undefined,
        payer: payer ?? undefined,
        category: row.category || undefined,
        receiptPath
      })
    }
    showToast(t(included.length === 1 ? 'addedExpensesOne' : 'addedExpensesMany', { n: included.length }) + receiptNote)

    const { tripDateStart, tripDateEnd } = current
    const before = tripDateStart && date && date < tripDateStart
    const after  = tripDateEnd && date && date > tripDateEnd
    if (date && (before || after) && confirm(t('receiptDateOutside', { date }))) {
      if (before) updateTripMeta('tripDateStart', date)
      if (after)  updateTripMeta('tripDateEnd', date)
    }
  }

  function toggleCollapsed(id: number) {
    setCollapsedIds(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function toggleAllCollapsed() {
    setCollapsedIds(allCollapsed ? new Set() : new Set(current.expenses.map(e => e.id)))
  }

  function focusExpense(id: number) {
    setCollapsedIds(prev => {
      if (!prev.has(id)) return prev
      const next = new Set(prev)
      next.delete(id)
      return next
    })
    setSelectedExpenseId(id)
    document.getElementById(`expense-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  return (
    <div className="trip-screen-with-sidebar">
      <aside className="expenses-sidebar">
        <ExpenseList selectedId={selectedExpenseId} onSelect={focusExpense} />
      </aside>

      <div className="trip-screen">
        <div>
          <div className="section-eyebrow">{t('peopleInTrip')}</div>
          <PersonList />
        </div>

        <div>
          <div className="section-eyebrow">{t('expenses')}</div>
          <div className="card" style={{ padding: '1rem' }}>
            <div className="expenses-toolbar">
              {current.expenses.length > 1 && (
                <button type="button" className="btn btn-soft btn-xs" onClick={toggleAllCollapsed}>
                  {allCollapsed ? t('expandAll') : t('collapseAll')}
                </button>
              )}
              <button type="button" className="btn btn-soft list-toggle-btn" onClick={() => setListOpen(true)}>
                📋 {t('expenseList')} ({current.expenses.length})
              </button>
            </div>
            <div className="expenses-section">
              {current.expenses.length === 0 ? (
                <div className="empty-state">{t('noExpensesYet')}</div>
              ) : (
                current.expenses.map((expense, i) => (
                  <div
                    key={expense.id}
                    id={`expense-${expense.id}`}
                    className={selectedExpenseId === expense.id ? 'expense-card-highlighted' : ''}
                  >
                    <ExpenseCard
                      expense={expense}
                      index={i + 1}
                      collapsed={collapsedIds.has(expense.id)}
                      onToggleCollapsed={() => toggleCollapsed(expense.id)}
                    />
                  </div>
                ))
              )}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', paddingTop: '0.75rem' }}>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                style={{ display: 'none' }}
                onChange={handleReceiptFile}
              />
              <button
                className="btn btn-soft"
                onClick={() => fileInputRef.current?.click()}
                disabled={scanning}
              >
                {scanning ? t('scanning') : `📷 ${t('scanReceipt')}`}
              </button>
              {receiptCount > 0 && (
                <button className="btn btn-soft" onClick={() => setGalleryOpen(true)}>
                  🖼 {t('receiptsCount', { n: receiptCount })}
                </button>
              )}
              <button className="btn btn-soft" onClick={() => addExpense()}>
                {t('addExpense')}
              </button>
            </div>
          </div>
        </div>

        {galleryOpen && <ReceiptGalleryModal onClose={() => setGalleryOpen(false)} />}

        {receiptReview && (
          <ReceiptReviewModal
            lines={receiptReview.scan.lines}
            date={receiptReview.scan.date}
            payer={receiptReview.scan.payer}
            onCancel={() => setReceiptReview(null)}
            onConfirm={confirmReceiptLines}
          />
        )}

        {listOpen && (
          <div className="modal-backdrop" onClick={() => setListOpen(false)}>
            <div
              className="modal-box expense-list-sheet"
              role="dialog"
              aria-label={t('expenseList')}
              onClick={ev => ev.stopPropagation()}
            >
              <div className="modal-header">
                <div className="modal-title">{t('expenses')}</div>
                <button type="button" className="modal-close" aria-label={t('closeList')} onClick={() => setListOpen(false)}>×</button>
              </div>
              <div className="expense-list-sheet-body">
                <ExpenseList
                  selectedId={selectedExpenseId}
                  onSelect={id => { setListOpen(false); focusExpense(id) }}
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
