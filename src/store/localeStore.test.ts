// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest'
import { detectLocale, useLocaleStore } from './localeStore'

beforeEach(() => {
  localStorage.clear()
  useLocaleStore.setState({ locale: 'en' })
})

describe('detectLocale', () => {
  it('returns en when nothing is stored and the browser is not Thai', () => {
    expect(detectLocale()).toBe('en')
  })

  it('returns the stored value when hk_lang is th or en', () => {
    localStorage.setItem('hk_lang', 'th')
    expect(detectLocale()).toBe('th')
  })

  it('ignores a garbage stored value', () => {
    localStorage.setItem('hk_lang', 'fr')
    expect(detectLocale()).toBe('en')
  })
})

describe('setLocale', () => {
  it('writes document.documentElement.lang', () => {
    useLocaleStore.getState().setLocale('th')
    expect(document.documentElement.lang).toBe('th')
  })
})
