import { useEffect, useState } from 'react'
import TripScreen from './screens/TripScreen'
import SummaryScreen from './screens/SummaryScreen'
import LedgerScreen from './screens/LedgerScreen'
import AppHeader from './components/AppHeader'
import RateBanner from './components/RateBanner'
import Toast from './components/Toast'
import ShareModal from './components/ShareModal'
import PasswordPromptModal from './components/PasswordPromptModal'
import PullSharedTripModal from './components/PullSharedTripModal'
import RemoteChangeBanner from './components/RemoteChangeBanner'
import { useTripStore } from './store/tripStore'
import { useCurrencyStore } from './store/currencyStore'
import { useLocaleStore } from './store/localeStore'
import { useExchangeRates } from './hooks/useExchangeRates'
import { decodeTrip } from './services/shareService'
import { useT } from './i18n'

type Tab = 'expenses' | 'summary' | 'ledger'

export default function App() {
  const t = useT()
  const [tab, setTab]         = useState<Tab>('expenses')
  const [shareOpen, setShareOpen] = useState(false)
  const [pullSharedTripId, setPullSharedTripId] = useState<string | null>(
    () => new URLSearchParams(window.location.search).get('t')
  )
  const [theme, setTheme]     = useState<'light' | 'dark'>(() => {
    return (localStorage.getItem('hk_theme') as 'light' | 'dark') ?? 'light'
  })

  const loadSharedTrip    = useTripStore(s => s.loadSharedTrip)
  const initCloudSync     = useTripStore(s => s.initCloudSync)
  const pendingPassword   = useTripStore(s => s.pendingPassword)
  const displayCurrency   = useCurrencyStore(s => s.displayCurrency)
  const locale            = useLocaleStore(s => s.locale)
  useExchangeRates()

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
  }, [theme])

  useEffect(() => {
    document.documentElement.lang = locale
    document.title = `HarnKao — ${t('appTagline')}`
  }, [locale, t])

  useEffect(() => {
    initCloudSync()
  }, [initCloudSync])

  function toggleTheme() {
    const next = theme === 'light' ? 'dark' : 'light'
    setTheme(next)
    localStorage.setItem('hk_theme', next)
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const d = params.get('d')
    const tParam = params.get('t')
    if (d) {
      decodeTrip(d)
        .then(partial => {
          loadSharedTrip(partial)
          window.history.replaceState({}, '', '/')
        })
        .catch(() => {})
    } else if (tParam) {
      window.history.replaceState({}, '', '/')
    }
  }, [loadSharedTrip])

  return (
    <div className="app">
      <div className="sticky-shell">
        <AppHeader
          theme={theme}
          onToggleTheme={toggleTheme}
        />

        <nav className="tab-bar">
        <button
          className={tab === 'expenses' ? 'active' : ''}
          onClick={() => setTab('expenses')}
        >
          {t('tabExpenses')}
        </button>
        <button
          className={tab === 'summary' ? 'active' : ''}
          onClick={() => setTab('summary')}
        >
          {t('tabSummary')}
        </button>
        <button
          className={tab === 'ledger' ? 'active' : ''}
          onClick={() => setTab('ledger')}
        >
          {t('tabLedger')}
        </button>
      </nav>
      </div>

      <main className="app-main">
        {displayCurrency !== 'THB' && <RateBanner />}
        <RemoteChangeBanner />
        {tab === 'expenses' ? <TripScreen /> : tab === 'summary' ? <SummaryScreen /> : <LedgerScreen />}
      </main>

      <button className="share-fab" onClick={() => setShareOpen(true)}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
          <circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/>
          <line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/>
          <line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/>
        </svg>
        {t('shareTrip')}
      </button>

      {shareOpen && <ShareModal onClose={() => setShareOpen(false)} />}
      {pendingPassword && <PasswordPromptModal onClose={() => useTripStore.setState({ pendingPassword: null })} />}
      {pullSharedTripId && <PullSharedTripModal tripId={pullSharedTripId} onClose={() => setPullSharedTripId(null)} />}

      <Toast />
    </div>
  )
}
