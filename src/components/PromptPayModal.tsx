import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { useTripStore } from '../store/tripStore'
import { useToastStore } from '../store/toastStore'
import { buildPromptPayPayload, normalizePromptPayId } from '../services/promptpayService'
import type { Settlement } from '../models'
import { useT } from '../i18n'

interface Props {
  settlement: Settlement
  onClose: () => void
}

export default function PromptPayModal({ settlement: s, onClose }: Props) {
  const t = useT()
  const promptPay    = useTripStore(st => st.current.promptPay)
  const setPromptPay = useTripStore(st => st.setPromptPay)
  const showToast    = useToastStore(st => st.show)

  const savedId = promptPay?.[s.to] ?? ''
  const [input, setInput]   = useState(savedId)
  const [editing, setEditing] = useState(!savedId)
  const [qrUrl, setQrUrl]   = useState('')

  const amount = Math.round(s.amount * 100) / 100

  useEffect(() => {
    // no QR to fetch — and the JSX below only renders the <img> when !editing anyway
    if (!savedId || editing) return
    QRCode.toDataURL(buildPromptPayPayload(savedId, amount), { width: 260, margin: 2 })
      .then(setQrUrl)
      .catch(() => showToast(t('promptPayQrFail')))
  }, [savedId, editing, amount, showToast, t])

  function handleSave() {
    const normalized = normalizePromptPayId(input)
    if (!normalized) {
      showToast(t('promptPayInvalid'))
      return
    }
    setPromptPay(s.to, normalized)
    setEditing(false)
  }

  return (
    <div className="modal-backdrop" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal-box" role="dialog" aria-modal="true" aria-label={t('promptPayQr')} style={{ maxWidth: 340 }}>
        <div className="modal-header">
          <span className="modal-title">📱 {t('promptPay')}</span>
          <button className="modal-close" onClick={onClose} aria-label={t('close')}>×</button>
        </div>

        <div className="modal-section" style={{ textAlign: 'center' }}>
          <p className="modal-desc" style={{ marginBottom: '0.5rem' }}>
            <strong>{s.from}</strong> {t('promptPayPays')} <strong>{s.to}</strong>
          </p>
          <div style={{ fontSize: '1.5rem', fontWeight: 700, marginBottom: '0.75rem' }}>
            ฿{amount.toFixed(2)}
          </div>

          {editing ? (
            <>
              <p className="modal-desc">{t('promptPayNumberFor', { name: s.to })}</p>
              <div className="load-trip-row">
                <input
                  type="tel"
                  placeholder="08X XXX XXXX"
                  value={input}
                  onChange={e => setInput(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && handleSave()}
                  autoFocus
                />
                <button className="btn btn-primary" onClick={handleSave}>{t('save')}</button>
              </div>
            </>
          ) : (
            <>
              {qrUrl && (
                <img
                  src={qrUrl}
                  alt={t('promptPayAlt', { name: s.to, amount: amount.toFixed(2) })}
                  style={{ width: 260, maxWidth: '100%', borderRadius: 12 }}
                />
              )}
              <p className="modal-desc" style={{ marginTop: '0.5rem' }}>
                {t('promptPayScanHint')}
              </p>
              <button
                className="btn btn-soft btn-xs"
                onClick={() => { setInput(savedId); setEditing(true) }}
              >
                {t('promptPayEdit', { id: savedId })}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
