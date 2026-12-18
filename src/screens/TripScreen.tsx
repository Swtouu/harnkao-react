import { useRef, useState, type ChangeEvent } from 'react'
import { useTripStore } from '../store/tripStore'
import { useToastStore } from '../store/toastStore'
import ExpenseCard from '../components/ExpenseCard'
import PersonList from '../components/PersonList'
import ReceiptGalleryModal from '../components/ReceiptGalleryModal'
import { scanReceipt } from '../services/receiptService'
import { uploadReceipt } from '../services/cloudSyncService'

export default function TripScreen() {
  const current        = useTripStore(s => s.current)
  const addExpense      = useTripStore(s => s.addExpense)
  const updateTripMeta  = useTripStore(s => s.updateTripMeta)
  const showToast       = useToastStore(s => s.show)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [scanning, setScanning] = useState(false)
  const [galleryOpen, setGalleryOpen] = useState(false)
  const [selectedExpenseId, setSelectedExpenseId] = useState<number | null>(null)
  const receiptCount = current.expenses.filter(e => e.receiptPath).length

  async function handleReceiptFile(ev: ChangeEvent<HTMLInputElement>) {
    const file = ev.target.files?.[0]
    ev.target.value = ''
    if (!file) return

    setScanning(true)
    showToast('Scanning receipt…')
    // best-effort: a failed upload shouldn't block adding the expense from OCR
    const receiptPath = current.cloudSync
      ? await uploadReceipt(current.id, file).then(r => 'path' in r ? r.path : null, () => null)
      : null
    // an attempted (cloudSync on) upload that came back with no path failed silently otherwise
    const receiptNote = current.cloudSync && !receiptPath ? ' (receipt photo could not be saved)' : ''
    try {
      const { amount, date, merchant, payer } = await scanReceipt(file, current.people)
      addExpense({ amount: amount ?? undefined, date: date ?? undefined, desc: merchant ?? undefined, payer: payer ?? undefined, receiptPath })
      const found = [merchant, amount, date, payer].filter(Boolean)
      showToast((found.length ? `Detected ${found.join(' · ')} — check it and adjust if needed` : 'Could not detect receipt details — expense added, fill it in') + receiptNote)

      const { tripDateStart, tripDateEnd } = current
      const before = tripDateStart && date && date < tripDateStart
      const after  = tripDateEnd && date && date > tripDateEnd
      if (date && (before || after) && confirm(`This receipt's date (${date}) is outside the trip's dates. Update the trip's dates to include it?`)) {
        if (before) updateTripMeta('tripDateStart', date)
        if (after)  updateTripMeta('tripDateEnd', date)
      }
    } catch {
      addExpense({ receiptPath })
      showToast('Could not scan receipt — expense added, fill it in' + receiptNote)
    } finally {
      setScanning(false)
    }
  }

  return (
    <div className="trip-screen-with-sidebar">
      <aside className="expenses-sidebar">
        <div className="sidebar-header">
          <div className="sidebar-title">Expenses</div>
          <div className="sidebar-count">{current.expenses.length} {current.expenses.length === 1 ? 'item' : 'items'}</div>
        </div>
        {current.expenses.length === 0 ? (
          <div className="sidebar-empty">No expenses</div>
        ) : (
          <ul className="expenses-list">
            {current.expenses.map(expense => (
              <li
                key={expense.id}
                className={`expense-list-item ${selectedExpenseId === expense.id ? 'active' : ''}`}
                onClick={() => {
                  setSelectedExpenseId(expense.id)
                  document.getElementById(`expense-${expense.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
                }}
              >
                <div className="expense-list-content">
                  <div className="expense-list-desc">{expense.desc || '(no description)'}</div>
                  <div className="expense-list-meta">
                    <span className="expense-list-date">{expense.date || '—'}</span>
                  </div>
                </div>
                <div className="expense-list-amount">
                  {expense.amount}
                  <span className="expense-list-currency">{expense.currency}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </aside>

      <div className="trip-screen">
        <div>
          <div className="section-eyebrow">People in the trip</div>
          <PersonList />
        </div>

        <div>
          <div className="section-eyebrow">Expenses</div>
          <div className="card" style={{ padding: '1rem' }}>
            <div className="expenses-section">
              {current.expenses.length === 0 ? (
                <div className="empty-state">No expenses yet — add one below.</div>
              ) : (
                current.expenses.map((expense, i) => (
                  <div
                    key={expense.id}
                    id={`expense-${expense.id}`}
                    className={selectedExpenseId === expense.id ? 'expense-card-highlighted' : ''}
                  >
                    <ExpenseCard expense={expense} index={i + 1} />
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
                {scanning ? 'Scanning…' : '📷 Scan receipt'}
              </button>
              {receiptCount > 0 && (
                <button className="btn btn-soft" onClick={() => setGalleryOpen(true)}>
                  🖼 Receipts ({receiptCount})
                </button>
              )}
              <button className="btn btn-soft" onClick={() => addExpense()}>
                + Add expense
              </button>
            </div>
          </div>
        </div>

        {galleryOpen && <ReceiptGalleryModal onClose={() => setGalleryOpen(false)} />}
      </div>
    </div>
  )
}
