import { useState } from 'react'
import { useTripStore } from '../store/tripStore'
import { useToastStore } from '../store/toastStore'
import { encodeTrip } from '../services/shareService'
import { useT } from '../i18n'

interface Props {
  onClose: () => void
}

export default function ShareModal({ onClose }: Props) {
  const t = useT()
  const current   = useTripStore(s => s.current)
  const showToast = useToastStore(s => s.show)
  const isCloudSynced = !!current.cloudSync
  const isPrivate = isCloudSynced && current.visibility === 'private'

  const [longUrl, setLongUrl]     = useState('')
  const [shortUrl, setShortUrl]   = useState('')
  const [copying, setCopying]     = useState(false)
  const [shortening, setShortening] = useState(false)

  // any cloud-synced trip shares as ?t=<id> so the opener pulls/subscribes live —
  // a ?d= snapshot would drop cloudSync and never push friend's edits back
  async function buildUrl(): Promise<string> {
    if (isCloudSynced) return `${window.location.origin}/?t=${current.id}`
    const encoded = await encodeTrip(current)
    return `${window.location.origin}/?d=${encoded}`
  }

  async function handleCopyLink() {
    setCopying(true)
    try {
      const url = await buildUrl()
      setLongUrl(url)
      await navigator.clipboard.writeText(url)
      showToast(t('linkCopied'))
    } catch {
      showToast(t('copyFailed'))
    } finally {
      setCopying(false)
    }
  }

  async function handleShorten() {
    setShortening(true)
    setShortUrl('')
    try {
      const url = await buildUrl()
      const res = await fetch('/api/shorten', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url })
      })
      if (!res.ok) throw new Error()
      const { short } = await res.json() as { short: string }
      setShortUrl(short)
    } catch {
      showToast(t('shortenFailed'))
    } finally {
      setShortening(false)
    }
  }

  async function handleCopyShort() {
    try {
      await navigator.clipboard.writeText(shortUrl)
      showToast(t('shortCopied'))
    } catch {
      showToast(t('couldNotCopy'))
    }
  }

  async function handleNativeShare() {
    if (!longUrl) return
    try {
      await navigator.share({ title: current.tripName || t('shareTitleFallback'), url: longUrl })
    } catch (err) {
      if (err instanceof Error && err.name !== 'AbortError') {
        showToast(t('shareSheetFail'))
      }
    }
  }

  return (
    <div className="modal-backdrop" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal-box" role="dialog" aria-modal="true" aria-label={t('shareTrip')}>
        <div className="modal-header">
          <span className="modal-title">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/>
              <line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/>
              <line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/>
            </svg>
            {t('shareThisTrip')}
          </span>
          <button className="modal-close" onClick={onClose} aria-label={t('close')}>×</button>
        </div>

        <div className="modal-section">
          <div className="modal-section-label">
            {isPrivate
              ? `🔒 ${t('privateLink')}`
              : isCloudSynced
                ? `☁ ${t('liveCloudLink')}`
                : `⚡ ${t('quickLink')}`}
          </div>
          <p className="modal-desc">
            {isPrivate
              ? t('privateLinkDesc')
              : isCloudSynced
                ? t('liveLinkDesc')
                : t('quickLinkDesc')}
          </p>

          <button
            className="btn btn-primary"
            onClick={handleCopyLink}
            disabled={copying}
            style={{ width: '100%', justifyContent: 'center' }}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/>
              <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>
            </svg>
            {copying ? t('copying') : t('copyLink')}
          </button>

          {longUrl && (
            <div className="quick-link-row">
              <span className="quick-link-url">{longUrl}</span>
              <button
                className="btn btn-soft"
                onClick={() => navigator.clipboard.writeText(longUrl).then(() => showToast(t('linkCopied'))).catch(() => showToast(t('couldNotCopyShort')))}
                style={{ flexShrink: 0, fontSize: '0.75rem', padding: '0.3rem 0.6rem' }}
              >
                {t('copy')}
              </button>
              {'share' in navigator && (
                <button
                  className="btn btn-soft"
                  onClick={handleNativeShare}
                  style={{ flexShrink: 0, fontSize: '0.75rem', padding: '0.3rem 0.6rem' }}
                >
                  {t('shareNative')}
                </button>
              )}
            </div>
          )}

          <button
            className="btn btn-soft"
            onClick={handleShorten}
            disabled={shortening}
            style={{ width: '100%', justifyContent: 'center', marginTop: '0.5rem' }}
          >
            {shortening ? t('shortening') : `✂️ ${t('shortenLink')}`}
          </button>

          {shortUrl && (
            <div className="quick-link-row">
              <span className="quick-link-url">{shortUrl}</span>
              <button
                className="btn btn-soft"
                onClick={handleCopyShort}
                style={{ flexShrink: 0, fontSize: '0.75rem', padding: '0.3rem 0.6rem' }}
              >
                {t('copy')}
              </button>
              {'share' in navigator && (
                <button
                  className="btn btn-soft"
                  onClick={() => navigator.share({ title: current.tripName || t('shareTitleFallback'), url: shortUrl }).catch(() => {})}
                  style={{ flexShrink: 0, fontSize: '0.75rem', padding: '0.3rem 0.6rem' }}
                >
                  {t('shareNative')}
                </button>
              )}
            </div>
          )}
        </div>

      </div>
    </div>
  )
}
