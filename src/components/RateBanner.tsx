import { useCurrencyStore } from '../store/currencyStore'
import { SYM, NODEC } from '../constants'
import { useT } from '../i18n'

export default function RateBanner() {
  const t = useT()
  const { displayCurrency, rates, source, ageMinutes } = useCurrencyStore()

  const rate = rates[displayCurrency]
  const sym  = SYM[displayCurrency] ?? displayCurrency
  const dec  = NODEC.has(displayCurrency) ? 0 : 4

  const dotClass =
    source === 'live'  ? 'dot dot-live'  :
    source === 'cache' ? 'dot dot-cache' :
                         'dot dot-off'

  const statusText =
    source === 'live'  ? t('rateLive')                        :
    source === 'cache' ? t('rateCached', { n: ageMinutes }) :
                         t('rateOffline')

  return (
    <div className="rate-banner">
      <span className={dotClass} />
      {rate
        ? <span>฿1 = {sym}{rate.toFixed(dec)}</span>
        : <span>{t('rateUnavailable')}</span>
      }
      <span className="rate-status">{statusText}</span>
    </div>
  )
}
