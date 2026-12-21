import { useState } from 'react'
import { useTripStore } from '../store/tripStore'
import { useCurrencyStore } from '../store/currencyStore'
import { useToastStore } from '../store/toastStore'
import { CURRENCIES, CATEGORIES, CAT_EMOJI, SYM, NODEC, AVATAR_CLASSES } from '../constants'
import { formatTHB } from '../services/currencyService'
import { getReceiptUrl, deleteReceipt } from '../services/cloudSyncService'
import DatePicker from './DatePicker'
import type { Expense } from '../models'
import { useT, categoryLabel } from '../i18n'

interface Props {
  expense: Expense
  index: number
  collapsed?: boolean
  onToggleCollapsed?: () => void
}

function ExpenseFooter({ e, people }: { e: Expense; people: string[] }) {
  const t = useT()
  const { displayCurrency, rates } = useCurrencyStore()
  const amt  = parseFloat(e.amount)
  const rate = e.currency === 'THB' ? 1 : e.currencyRate

  if (!rate || rate <= 0 || !amt || amt <= 0) {
    return null
  }

  const amtTHB = amt / rate

  if (e.splitMode === 'equal') {
    const members = e.splitWith.filter(p => people.includes(p))
    if (members.length === 0) return null

    const perTHB = amtTHB / members.length
    const fmt = formatTHB(perTHB, displayCurrency, rates)

    return (
      <div className="expense-footer">
        <div className="footer-amounts">
          <span>
            {e.currency !== 'THB'
              ? `${SYM[e.currency] ?? e.currency}${amt.toFixed(NODEC.has(e.currency) ? 0 : 2)} ÷ ${members.length}`
              : `฿${amt.toFixed(2)} ÷ ${members.length}`
            }
          </span>
          <span className="per-person-pill">{fmt.primary} {t('perPerson')}</span>
          {fmt.secondary && (
            <span className="per-person-converted">{fmt.secondary}</span>
          )}
        </div>
      </div>
    )
  }

  // Custom split: show running total vs expense amount
  const customTotal = people.reduce((sum, p) => {
    return sum + (parseFloat(e.customAmounts[p]) || 0)
  }, 0)
  const customTotalTHB = customTotal / rate
  const diff = customTotal - amt
  const isMatch = Math.abs(diff) < 0.005
  const sym = SYM[e.currency] ?? e.currency
  const dec = NODEC.has(e.currency) ? 0 : 2

  return (
    <div className="expense-footer">
      <div className="custom-total-bar">
        <span className={isMatch ? 'total-match' : 'total-mismatch'}>
          {isMatch ? `✓ ${t('balanced')}` : `${sym}${customTotal.toFixed(dec)}`}
        </span>
        {!isMatch && (
          <span className="total-diff">
            {diff > 0 ? '+' : '−'}{sym}{Math.abs(diff).toFixed(dec)} {diff > 0 ? t('over') : t('under')}
          </span>
        )}
        {isMatch && displayCurrency !== 'THB' && rates[displayCurrency] && (
          <span className="per-person-converted">
            {formatTHB(customTotalTHB, displayCurrency, rates).secondary}
          </span>
        )}
      </div>
    </div>
  )
}

export default function ExpenseCard({ expense: e, index, collapsed, onToggleCollapsed }: Props) {
  const t = useT()
  const current             = useTripStore(s => s.current)
  const showToast           = useToastStore(s => s.show)
  const updateExpense       = useTripStore(s => s.updateExpense)
  const rates               = useCurrencyStore(s => s.rates)
  const tripMin = current.tripDateStart || undefined
  const tripMax = current.tripDateEnd   || undefined
  const dateOutOfRange = !!(e.date && ((tripMin && e.date < tripMin) || (tripMax && e.date > tripMax)))
  const removeExpense       = useTripStore(s => s.removeExpense)
  const restoreExpense      = useTripStore(s => s.restoreExpense)
  const duplicateExpense    = useTripStore(s => s.duplicateExpense)
  const repeatExpense       = useTripStore(s => s.repeatExpense)
  const toggleSplit         = useTripStore(s => s.toggleSplit)
  const setSplitMode        = useTripStore(s => s.setSplitMode)
  const updateCustomAmount  = useTripStore(s => s.updateCustomAmount)
  const [repeatOpen, setRepeatOpen] = useState(false)
  const [repeatUntil, setRepeatUntil] = useState('')

  function handleDelete() {
    const idx = current.expenses.findIndex(x => x.id === e.id)
    removeExpense(e.id)
    showToast(
      t('expenseDeleted'),
      { label: t('undo'), onClick: () => restoreExpense(e, idx) },
      e.receiptPath && current.cloudSync
        ? () => { void deleteReceipt(current.id, e.receiptPath!) }
        : undefined
    )
  }

  function handleRepeat() {
    if (!repeatUntil) return
    repeatExpense(e.id, repeatUntil)
    setRepeatOpen(false)
    setRepeatUntil('')
  }

  async function viewReceipt() {
    const url = await getReceiptUrl(current.id, e.receiptPath!)
    if (url) window.open(url, '_blank')
    else showToast(t('receiptPhotoLoadFail'))
  }

  function openRepeat() {
    if (!repeatOpen && e.date) {
      // seed with the day after so the picker opens on the expense's own month, not today's
      const next = new Date(e.date + 'T00:00:00Z')
      next.setUTCDate(next.getUTCDate() + 1)
      setRepeatUntil(next.toISOString().slice(0, 10))
    }
    setRepeatOpen(o => !o)
  }

  if (collapsed) {
    const sym = SYM[e.currency] ?? e.currency
    return (
      <button
        type="button"
        className="expense-card-collapsed"
        aria-expanded="false"
        aria-label={t('expandExpense', { n: index })}
        onClick={onToggleCollapsed}
      >
        <span className="expense-index">{index}</span>
        {e.category && <span aria-hidden="true">{CAT_EMOJI[e.category]}</span>}
        <span className="expense-collapsed-desc">{e.desc || t('noDescription')}</span>
        <span className="expense-collapsed-meta">
          {e.date && <span>{e.date}</span>}
          {e.payer && <span>{e.payer}</span>}
        </span>
        <span className="expense-collapsed-amount">{e.amount ? `${sym}${e.amount}` : '—'}</span>
      </button>
    )
  }

  return (
    <div className="expense-card">
      {onToggleCollapsed && (
        <button
          type="button"
          className="expense-collapse-btn"
          onClick={onToggleCollapsed}
          title={t('collapseExpense')}
          aria-label={t('collapseExpense')}
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <polyline points="18 15 12 9 6 15" />
          </svg>
        </button>
      )}
      <div className="expense-header">
        <span className="expense-index">{index}</span>

        <div className="expense-fields">
          <input
            className="field-desc"
            type="text"
            placeholder={t('whatWasIt')}
            value={e.desc}
            onChange={ev => updateExpense(e.id, 'desc', ev.target.value)}
          />

          <select
            className="field-category"
            value={e.category}
            onChange={ev => updateExpense(e.id, 'category', ev.target.value as Expense['category'])}
          >
            <option value="">{t('categoryPlaceholder')}</option>
            {CATEGORIES.map(c => (
              <option key={c} value={c}>{CAT_EMOJI[c]} {categoryLabel(c)}</option>
            ))}
          </select>

          <div className="amount-cur-wrap">
            <input
              className="field-amount"
              type="number"
              placeholder={t('amount')}
              value={e.amount}
              onChange={ev => updateExpense(e.id, 'amount', ev.target.value)}
            />
            <select
              className="field-currency"
              value={e.currency}
              onChange={ev => {
                const cur = ev.target.value
                updateExpense(e.id, 'currency', cur)
                // pin the THB rate at selection time; null triggers the rate-unavailable warning
                updateExpense(e.id, 'currencyRate', cur === 'THB' ? 1 : rates[cur] ?? null)
              }}
            >
              {CURRENCIES.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>

          <DatePicker
            value={e.date}
            onChange={v => updateExpense(e.id, 'date', v)}
            placeholder={t('date')}
            className="field-date"
            min={tripMin}
            max={tripMax}
          />
          {dateOutOfRange && (
            <span className="date-range-warn">{t('outsideTripDates')}</span>
          )}

          <input
            className="field-notes"
            type="text"
            placeholder={t('notesOptional')}
            value={e.notes ?? ''}
            onChange={ev => updateExpense(e.id, 'notes', ev.target.value)}
          />

          {e.receiptPath && (
            <button type="button" className="btn btn-soft btn-xs" onClick={viewReceipt}>📎 {t('receipt')}</button>
          )}

          <div className="payer-wrap">
            <span className="payer-lbl">{t('paidBy')}</span>
            <select
              className="field-payer"
              value={e.payer}
              title={t('whoPaid')}
              onChange={ev => updateExpense(e.id, 'payer', ev.target.value)}
            >
              <option value="">{t('selectPlaceholder')}</option>
              {current.people.map(p => <option key={p} value={p}>{p}</option>)}
            </select>
          </div>
        </div>

        <button
          className="btn btn-soft btn-icon"
          onClick={() => duplicateExpense(e.id)}
          title={t('duplicateExpense')}
          aria-label={t('duplicateExpense')}
        >⧉</button>
        <button
          className="btn btn-soft btn-icon"
          onClick={openRepeat}
          title={e.date ? t('repeatHint') : t('repeatNeedDate')}
          aria-label={t('repeatExpense')}
          disabled={!e.date}
        >🔁</button>
        <button
          className="btn btn-danger btn-icon"
          onClick={handleDelete}
          title={t('deleteExpense')}
          aria-label={t('deleteExpense')}
        >✕</button>
      </div>

      {repeatOpen && (
        <div className="repeat-row">
          <span className="hint">{t('repeatDailyUntil')}</span>
          <DatePicker
            value={repeatUntil}
            onChange={setRepeatUntil}
            placeholder={t('endDate')}
            className="field-date"
            min={e.date}
            max={tripMax}
          />
          <button className="btn btn-primary btn-xs" onClick={handleRepeat} disabled={!repeatUntil}>{t('repeat')}</button>
          <button className="btn btn-soft btn-xs" onClick={() => setRepeatOpen(false)}>{t('cancel')}</button>
        </div>
      )}

      <div className="split-section">
        <div className="split-mode-row">
          <span className="split-label">{t('split')}</span>
          <button
            className={`split-mode-btn${e.splitMode === 'equal' ? ' active' : ''}`}
            onClick={() => setSplitMode(e.id, 'equal')}
          >= {t('equal')}</button>
          <button
            className={`split-mode-btn${e.splitMode === 'custom' ? ' active' : ''}`}
            onClick={() => setSplitMode(e.id, 'custom')}
          >$ {t('custom')}</button>
        </div>

        {current.people.length === 0 ? (
          <span className="hint">{t('addPeopleFirst')}</span>
        ) : e.splitMode === 'equal' ? (
          <div className="split-people">
            {current.people.map((p, i) => (
              <button
                key={p}
                className={`split-toggle${e.splitWith.includes(p) ? ' active' : ''}`}
                onClick={() => toggleSplit(e.id, p)}
              >
                <span className={`avatar ${AVATAR_CLASSES[i % AVATAR_CLASSES.length]}`} style={{ width: 16, height: 16, fontSize: '0.55rem' }}>
                  {p.trim().slice(0, 2).toUpperCase()}
                </span>
                {p.trim().toUpperCase() !== p.trim().slice(0, 2).toUpperCase() && p}
              </button>
            ))}
          </div>
        ) : (
          <div className="custom-amounts-grid">
            {current.people.map((p, i) => (
              <div key={p} className="custom-amount-row">
                <span className="person-cell">
                  <span className={`avatar ${AVATAR_CLASSES[i % AVATAR_CLASSES.length]}`} style={{ width: 18, height: 18, fontSize: '0.58rem', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: '50%', flexShrink: 0 }}>
                    {p.trim().slice(0, 2).toUpperCase()}
                  </span>
                  {p}
                </span>
                <input
                  className="custom-amount-input"
                  type="number"
                  placeholder="0"
                  value={e.customAmounts[p] ?? ''}
                  onChange={ev => updateCustomAmount(e.id, p, ev.target.value)}
                />
              </div>
            ))}
          </div>
        )}
      </div>

      <ExpenseFooter e={e} people={current.people} />
    </div>
  )
}
