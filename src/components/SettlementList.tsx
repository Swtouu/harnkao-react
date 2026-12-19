import { useState } from 'react'
import { useTripStore } from '../store/tripStore'
import { useCurrencyStore } from '../store/currencyStore'
import { formatTHB } from '../services/currencyService'
import PromptPayModal from './PromptPayModal'
import type { Settlement } from '../models'
import { useT } from '../i18n'

interface Props {
  settlements: Settlement[]
}

export default function SettlementList({ settlements }: Props) {
  const t = useT()
  const current = useTripStore(s => s.current)
  const toggleSettled = useTripStore(s => s.toggleSettled)
  const { displayCurrency, rates } = useCurrencyStore()
  const [qrFor, setQrFor] = useState<Settlement | null>(null)

  if (!settlements.length) {
    return <div className="empty-state">{t('allSettled')}</div>
  }

  return (
    <>
      <ul className="settlement-list">
        {settlements.map(s => {
          const key = `${s.from}→${s.to}`
          const settled = current.settledTransfers.includes(key)
          const fmt = formatTHB(s.amount, displayCurrency, rates)
          return (
            <li key={key} className={`settlement-row ${settled ? 'settled' : ''}`}>
              <span className="from">{s.from}</span>
              <span className="arrow">→</span>
              <span className="to">{s.to}</span>
              <span className="amount">{fmt.primary}</span>
              {!settled && (
                <button
                  className="btn btn-soft btn-xs"
                  onClick={() => setQrFor(s)}
                  title={t('promptPayQr')}
                  aria-label={t('promptPayQrFor', { name: s.to })}
                >
                  📱 QR
                </button>
              )}
              <button
                className={`btn btn-xs ${settled ? 'btn-settled' : 'btn-soft'}`}
                onClick={() => toggleSettled(s.from, s.to)}
              >
                {settled ? `✓ ${t('paidMark')}` : t('markPaid')}
              </button>
            </li>
          )
        })}
      </ul>
      {qrFor && <PromptPayModal settlement={qrFor} onClose={() => setQrFor(null)} />}
    </>
  )
}
