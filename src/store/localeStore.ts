import { create } from 'zustand'

export type Locale = 'en' | 'th'

const KEY = 'hk_lang'

function readStored(): Locale | null {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'th' || v === 'en' ? v : null
  } catch {
    return null
  }
}

export function detectLocale(): Locale {
  const stored = readStored()
  if (stored) return stored
  try {
    if (typeof navigator !== 'undefined' && navigator.language.toLowerCase().startsWith('th')) return 'th'
  } catch { /* node / privacy mode */ }
  return 'en'
}

interface LocaleStore {
  locale: Locale
  setLocale: (locale: Locale) => void
}

export const useLocaleStore = create<LocaleStore>(set => ({
  locale: detectLocale(),
  setLocale(locale) {
    try { localStorage.setItem(KEY, locale) } catch { /* ignore */ }
    if (typeof document !== 'undefined') document.documentElement.lang = locale
    set({ locale })
  }
}))
