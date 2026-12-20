import { useMemo } from 'react'
import { useTripStore } from '../store/tripStore'
import { useCurrencyStore } from '../store/currencyStore'
import { computePairwiseLedger } from '../services/settlementService'
import { formatTHB } from '../services/currencyService'
import type { Settlement } from '../models'
import { useT } from '../i18n'

function LedgerTable({ rows, emptyLabel }: { rows: Settlement[]; emptyLabel: string }) {
  const { displayCurrency, rates } = useCurrencyStore()

  if (!rows.length) {
    return <div className="empty-state">{emptyLabel}</div>
  }

  return (
    <ul className="ledger-list">
      {rows.map(r => {
        const fmt = formatTHB(r.amount, displayCurrency, rates)
        return (
          <li key={`${r.from}→${r.to}`} className="ledger-row">
            <span className="from">{r.from}</span>
            <span className="arrow">→</span>
            <span className="to">{r.to}</span>
            <span className="amount">{fmt.primary}</span>
          </li>
        )
      })}
    </ul>
  )
}

export default function LedgerScreen() {
  const t = useT()
  const current = useTripStore(s => s.current)

  const { raw, net } = useMemo(
    () => computePairwiseLedger(current.people, current.expenses),
    [current.people, current.expenses]
  )

  return (
    <div className="ledger-screen">
      <div className="card">
        <div className="hint">{t('ledgerHint')}</div>

        <div className="section-eyebrow" style={{ marginTop: '0.9rem' }}>{t('pairwiseTotals')}</div>
        <div className="hint">{t('pairwiseTotalsHint')}</div>
        <LedgerTable rows={raw} emptyLabel={t('noExpensesYetShort')} />

        <div className="section-eyebrow" style={{ marginTop: '1.1rem' }}>{t('netPairwise')}</div>
        <div className="hint">{t('netPairwiseHint')}</div>
        <LedgerTable rows={net} emptyLabel={t('nobodyOwes')} />
      </div>
    </div>
  )
}
