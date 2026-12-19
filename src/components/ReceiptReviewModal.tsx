import { useState } from 'react'
import { CATEGORIES, CAT_EMOJI } from '../constants'
import type { Category } from '../models'
import type { ReceiptLineDraft } from '../services/receiptService'
import { useT, categoryLabel } from '../i18n'

interface Props {
  lines: ReceiptLineDraft[]
  date: string | null
  payer: string | null
  onConfirm: (included: ReceiptLineDraft[]) => void
  onCancel: () => void
}

export default function ReceiptReviewModal({ lines: initial, date, payer, onConfirm, onCancel }: Props) {
  const t = useT()
  const [rows, setRows] = useState<ReceiptLineDraft[]>(() => initial.map(r => ({ ...r })))

  function patch(key: string, over: Partial<ReceiptLineDraft>) {
    setRows(rs => rs.map(r => (r.key === key ? { ...r, ...over } : r)))
  }

  const included = rows.filter(r => r.include)
  const n = included.length

  return (
    <div className="modal-backdrop" onClick={e => e.target === e.currentTarget && onCancel()}>
      <div
        className="modal-box receipt-review-modal"
        role="dialog"
        aria-modal="true"
        aria-label={t('reviewReceiptLines')}
        onClick={e => e.stopPropagation()}
      >
        <div className="modal-header">
          <span className="modal-title">{t('reviewReceiptLines')}</span>
          <button type="button" className="modal-close" aria-label={t('cancelReview')} onClick={onCancel}>×</button>
        </div>

        <div className="modal-section receipt-review-body">
          <p className="modal-desc">
            {t('reviewHint', {
              date: date ? t('reviewDate', { date }) : '',
              payer: payer ? t('reviewPayer', { payer }) : ''
            })}
          </p>

          {rows.length === 0 ? (
            <div className="sidebar-empty">{t('noLineItems')}</div>
          ) : (
            <ul className="receipt-review-list">
              {rows.map(row => (
                <li key={row.key} className={`receipt-review-row${row.include ? '' : ' dimmed'}`}>
                  <label className="receipt-review-check">
                    <input
                      type="checkbox"
                      checked={row.include}
                      aria-label={t('includeLine', { name: row.desc || t('includeFallback') })}
                      onChange={e => patch(row.key, { include: e.target.checked })}
                    />
                  </label>
                  <input
                    type="text"
                    aria-label={t('description')}
                    className="receipt-review-desc"
                    value={row.desc}
                    disabled={!row.include}
                    onChange={e => patch(row.key, { desc: e.target.value })}
                    placeholder={t('whatWasIt')}
                  />
                  <input
                    type="text"
                    inputMode="decimal"
                    aria-label={t('amount')}
                    className="receipt-review-amount"
                    value={row.amount}
                    disabled={!row.include}
                    onChange={e => patch(row.key, { amount: e.target.value })}
                    placeholder="0.00"
                  />
                  <select
                    aria-label={t('category')}
                    className="receipt-review-category"
                    value={row.category}
                    disabled={!row.include}
                    onChange={e => patch(row.key, { category: e.target.value as Category })}
                  >
                    {CATEGORIES.map(c => (
                      <option key={c} value={c}>{CAT_EMOJI[c]} {categoryLabel(c)}</option>
                    ))}
                  </select>
                </li>
              ))}
            </ul>
          )}

          <div className="receipt-review-actions">
            <button type="button" className="btn btn-soft" onClick={onCancel}>{t('cancel')}</button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={n === 0}
              onClick={() => onConfirm(included)}
            >
              {n === 0 ? t('addExpenses') : t(n === 1 ? 'addNExpense' : 'addNExpenses', { n })}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
