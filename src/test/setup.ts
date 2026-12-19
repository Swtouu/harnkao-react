import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach } from 'vitest'
import { cleanup } from '@testing-library/react'
import { useLocaleStore } from '../store/localeStore'

beforeEach(() => {
  try { localStorage.setItem('hk_lang', 'en') } catch { /* node env */ }
  useLocaleStore.setState({ locale: 'en' })
  if (typeof document !== 'undefined') document.documentElement.lang = 'en'
})

afterEach(cleanup)
