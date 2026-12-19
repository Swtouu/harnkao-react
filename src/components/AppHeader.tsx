import { useState } from 'react'
import { useTripStore } from '../store/tripStore'
import { useCurrencyStore } from '../store/currencyStore'
import { useLocaleStore, type Locale } from '../store/localeStore'
import { CURRENCIES } from '../constants'
import { useT } from '../i18n'
import TripsModal from './TripsModal'
import DatePicker from './DatePicker'

interface Props {
  theme: 'light' | 'dark'
  onToggleTheme: () => void
}

export default function AppHeader({ theme, onToggleTheme }: Props) {
  const t = useT()
  const [tripsOpen, setTripsOpen] = useState(false)

  const tripName      = useTripStore(s => s.current.tripName)
  const tripDateStart = useTripStore(s => s.current.tripDateStart)
  const tripDateEnd   = useTripStore(s => s.current.tripDateEnd)
  const updateTripMeta = useTripStore(s => s.updateTripMeta)
  const cloudEnabled  = useTripStore(s => s.cloudEnabled)
  const cloudSync     = useTripStore(s => s.current.cloudSync)
  const visibility    = useTripStore(s => s.current.visibility)

  const displayCurrency   = useCurrencyStore(s => s.displayCurrency)
  const setDisplayCurrency = useCurrencyStore(s => s.setDisplayCurrency)
  const locale = useLocaleStore(s => s.locale)
  const setLocale = useLocaleStore(s => s.setLocale)

  return (
    <>
      <header className="app-header">
        <div className="header-inner">
          <div className="header-top">
            <div className="logo-block">
              <div className="logo-icon">
                <img src="/Harnkao.png" alt="HarnKao" onError={e => { (e.target as HTMLImageElement).style.display = 'none' }} />
              </div>
              <div className="logo-text">
                <h1>HarnKao</h1>
                <p>หารข้าว — {t('appTagline')}</p>
              </div>
            </div>

            <div className="header-actions">
              {cloudEnabled && cloudSync && (
                <span className="visibility-pill" title={t('visibilityTitle')}>
                  {visibility === 'private' ? `🔒 ${t('private')}` : `🌐 ${t('public')}`}
                </span>
              )}

              <div className="currency-pill">
                <select
                  value={locale}
                  onChange={e => setLocale(e.target.value as Locale)}
                  title={t('language')}
                  aria-label={t('language')}
                >
                  <option value="en">{t('langEn')}</option>
                  <option value="th">{t('langTh')}</option>
                </select>
              </div>

              <div className="currency-pill">
                <select
                  value={displayCurrency}
                  onChange={e => setDisplayCurrency(e.target.value)}
                  title={t('displayCurrency')}
                  aria-label={t('displayCurrency')}
                >
                  {CURRENCIES.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>

              <button
                className="theme-toggle"
                onClick={onToggleTheme}
                title={t('toggleTheme')}
                aria-label={t('toggleTheme')}
              >
                {theme === 'light' ? '🌙' : '☀️'}
              </button>

              <button
                className="btn-trips"
                onClick={() => setTripsOpen(true)}
                title={t('myTrips')}
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
                </svg>
                {t('myTrips')}
              </button>
            </div>
          </div>

          <div className="header-trip-meta">
            <input
              className="trip-name-input"
              type="text"
              placeholder={t('tripNamePlaceholder')}
              maxLength={60}
              value={tripName}
              onChange={e => updateTripMeta('tripName', e.target.value)}
            />
            <div className="trip-dates-row">
              <DatePicker
                value={tripDateStart}
                onChange={v => updateTripMeta('tripDateStart', v)}
                placeholder={t('startDate')}
                className="trip-date-input"
              />
              <span className="trip-date-sep">→</span>
              <DatePicker
                value={tripDateEnd}
                onChange={v => updateTripMeta('tripDateEnd', v)}
                placeholder={t('endDate')}
                className="trip-date-input"
                alignRight
              />
            </div>
          </div>
        </div>
      </header>

      {tripsOpen && <TripsModal onClose={() => setTripsOpen(false)} />}
    </>
  )
}
