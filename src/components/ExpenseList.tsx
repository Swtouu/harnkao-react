import { useMemo, useState } from 'react'
import { useTripStore } from '../store/tripStore'
import { useCurrencyStore } from '../store/currencyStore'
import { CATEGORIES, CAT_EMOJI, SYM } from '../constants'
import { formatTHB } from '../services/currencyService'
import {
  NO_FILTERS, filterExpenses, sortExpenses, groupByDate, sumTHB, formatDayLabel, previewDesc,
  type ListFilters, type SortMode
} from '../services/expenseListService'
import type { Expense } from '../models'
import { useT, categoryLabel } from '../i18n'

interface Props {
  selectedId: number | null
  onSelect: (id: number) => void
}

function Row({ e, selected, showDate, onSelect }: { e: Expense; selected: boolean; showDate: boolean; onSelect: () => void }) {
  const fullDesc = e.desc.trim()
  const label = previewDesc(e.desc)
  return (
    <li>
      <button
        type="button"
        className={`expense-list-item${selected ? ' active' : ''}`}
        aria-current={selected ? 'true' : undefined}
        title={fullDesc || undefined}
        onClick={onSelect}
      >
        <span className="expense-list-emoji" aria-hidden="true">{CAT_EMOJI[e.category] ?? '•'}</span>
        <span className="expense-list-content">
          <span className="expense-list-desc">{label}</span>
          <span className="expense-list-meta">
            {showDate && e.date && <span>{e.date}</span>}
            {e.payer && <span>{e.payer}</span>}
          </span>
        </span>
        <span className="expense-list-amount">{e.amount ? `${SYM[e.currency] ?? e.currency}${e.amount}` : '—'}</span>
      </button>
    </li>
  )
}

export default function ExpenseList({ selectedId, onSelect }: Props) {
  const t = useT()
  const current = useTripStore(s => s.current)
  const { displayCurrency, rates } = useCurrencyStore()
  const [filters, setFilters] = useState<ListFilters>(NO_FILTERS)
  const [sort, setSort] = useState<SortMode>('date-asc')

  const filtering = !!(filters.search.trim() || filters.payer || filters.category)
  const visible = useMemo(
    () => sortExpenses(filterExpenses(current.expenses, filters), sort),
    [current.expenses, filters, sort]
  )
  const grouped = sort === 'date-asc' || sort === 'date-desc'
  const groups = useMemo(() => (grouped ? groupByDate(visible) : []), [grouped, visible])
  const total = formatTHB(sumTHB(visible), displayCurrency, rates)

  const n = current.expenses.length
  const count = filtering
    ? t('itemCountOf', { visible: visible.length, n })
    : t(n === 1 ? 'itemCountOne' : 'itemCountMany', { n })

  const rowFor = (e: Expense) => (
    <Row key={e.id} e={e} selected={selectedId === e.id} showDate={!grouped} onSelect={() => onSelect(e.id)} />
  )

  return (
    <>
      <div className="sidebar-header">
        <div className="sidebar-title">{t('expenses')}</div>
        <div className="sidebar-count">{count}</div>
      </div>

      {n > 0 && (
        <>
          <div className="sidebar-total">
            <span className="sidebar-total-label">{filtering ? t('matchingTotal') : t('total')}</span>
            <span className="sidebar-total-value">{total.primary}</span>
            {total.secondary && <span className="sidebar-total-converted">{total.secondary}</span>}
          </div>

          <div className="sidebar-controls">
            <input
              type="text"
              aria-label={t('searchExpenses')}
              placeholder={t('searchExpensesPlaceholder')}
              value={filters.search}
              onChange={ev => setFilters(f => ({ ...f, search: ev.target.value }))}
            />
            <div className="sidebar-controls-row">
              <select
                aria-label={t('filterByPayer')}
                value={filters.payer}
                onChange={ev => setFilters(f => ({ ...f, payer: ev.target.value }))}
              >
                <option value="">{t('allPayers')}</option>
                {current.people.map(p => <option key={p} value={p}>{p}</option>)}
              </select>
              <select
                aria-label={t('filterByCategory')}
                value={filters.category}
                onChange={ev => setFilters(f => ({ ...f, category: ev.target.value }))}
              >
                <option value="">{t('allCategories')}</option>
                {CATEGORIES.map(c => <option key={c} value={c}>{CAT_EMOJI[c]} {categoryLabel(c)}</option>)}
              </select>
            </div>
            <div className="sidebar-controls-row">
              <select aria-label={t('sortExpenses')} value={sort} onChange={ev => setSort(ev.target.value as SortMode)}>
                <option value="date-asc">{t('sortOldest')}</option>
                <option value="date-desc">{t('sortNewest')}</option>
                <option value="amount-desc">{t('sortHighest')}</option>
                <option value="entered">{t('sortEntered')}</option>
              </select>
              {filtering && (
                <button type="button" className="btn btn-soft btn-xs" aria-label={t('clearFilters')} onClick={() => setFilters(NO_FILTERS)}>
                  {t('clear')}
                </button>
              )}
            </div>
          </div>
        </>
      )}

      {n === 0 ? (
        <div className="sidebar-empty">{t('noExpenses')}</div>
      ) : visible.length === 0 ? (
        <div className="sidebar-empty">{t('noMatchingExpenses')}</div>
      ) : grouped ? (
        <ul className="expenses-list">
          {groups.map(g => (
            <li key={g.date || 'none'} className="expense-list-group">
              <h3 className="expense-list-day">
                <span>{formatDayLabel(g.date)}</span>
                <span>{formatTHB(g.totalTHB, 'THB', {}).primary}</span>
              </h3>
              <ul>{g.expenses.map(rowFor)}</ul>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="expenses-list">{visible.map(rowFor)}</ul>
      )}
    </>
  )
}
