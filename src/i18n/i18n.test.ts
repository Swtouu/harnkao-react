// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest'
import { en, th } from './messages'
import { t, categoryLabel, monthShort, monthLong, weekdayShort } from './index'
import { useLocaleStore, detectLocale } from '../store/localeStore'

describe('i18n catalogs', () => {
  it('gives Thai and English the exact same keys', () => {
    expect(Object.keys(th).sort()).toEqual(Object.keys(en).sort())
  })

  it('has a non-empty string for every key in both languages', () => {
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      expect(en[key].length, `en.${key}`).toBeGreaterThan(0)
      expect(th[key].length, `th.${key}`).toBeGreaterThan(0)
    }
  })

  it('keeps the same interpolation placeholders in both languages', () => {
    const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort()
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      expect(vars(th[key]), key).toEqual(vars(en[key]))
    }
  })

  it('translates every English UI key to a different Thai string, except shared tokens', () => {
    const shared = new Set(['langEn', 'langTh'])
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      if (shared.has(key)) continue
      expect(th[key], key).not.toBe(en[key])
    }
  })
})

describe('t()', () => {
  beforeEach(() => {
    useLocaleStore.setState({ locale: 'en' })
  })

  it('returns the English string by default after the test pin', () => {
    expect(t('tabExpenses')).toBe('Expenses')
    expect(t('addExpense')).toBe('+ Add expense')
    expect(t('scanReceipt')).toBe('Scan receipt')
  })

  it('returns the Thai string when the locale is th', () => {
    useLocaleStore.setState({ locale: 'th' })
    expect(t('tabExpenses')).toBe('ค่าใช้จ่าย')
    expect(t('addExpense')).toBe('+ เพิ่มรายการ')
    expect(t('scanReceipt')).toBe('สแกนใบเสร็จ')
    expect(t('myTrips')).toBe('ทริปของฉัน')
  })

  it('interpolates {placeholders}', () => {
    expect(t('itemCountOne', { n: 1 })).toBe('1 item')
    useLocaleStore.setState({ locale: 'th' })
    expect(t('removePerson', { name: 'แอน' })).toBe('ลบ แอน')
    expect(t('receiptsCount', { n: 3 })).toBe('ใบเสร็จ (3)')
  })

  it('lets a caller force a locale without changing the store', () => {
    expect(t('tabSummary', undefined, 'th')).toBe('สรุป')
    expect(useLocaleStore.getState().locale).toBe('en')
  })
})

describe('category and date helpers', () => {
  it('labels stored English category keys in the current language', () => {
    useLocaleStore.setState({ locale: 'en' })
    expect(categoryLabel('Food')).toBe('Food')
    expect(categoryLabel('Cafe')).toBe('Cafe')
    useLocaleStore.setState({ locale: 'th' })
    expect(categoryLabel('Food')).toBe('อาหาร')
    expect(categoryLabel('Hotel')).toBe('ที่พัก')
    expect(categoryLabel('Other')).toBe('อื่น ๆ')
  })

  it('leaves an unknown category unchanged', () => {
    expect(categoryLabel('Mystery')).toBe('Mystery')
  })

  it('formats months and weekdays in both languages', () => {
    useLocaleStore.setState({ locale: 'en' })
    expect(monthShort(1)).toBe('Jan')
    expect(monthLong(1)).toBe('January')
    expect(weekdayShort(0)).toBe('Su')
    useLocaleStore.setState({ locale: 'th' })
    expect(monthShort(1)).toBe('ม.ค.')
    expect(monthLong(1)).toBe('มกราคม')
    expect(weekdayShort(0)).toBe('อา')
    expect(weekdayShort(6)).toBe('ส')
  })
})

describe('localeStore', () => {
  it('persists the chosen language to hk_lang', () => {
    useLocaleStore.getState().setLocale('th')
    expect(useLocaleStore.getState().locale).toBe('th')
    expect(localStorage.getItem('hk_lang')).toBe('th')
    useLocaleStore.getState().setLocale('en')
    expect(localStorage.getItem('hk_lang')).toBe('en')
  })

  it('detectLocale prefers a stored hk_lang over the browser language', () => {
    localStorage.setItem('hk_lang', 'th')
    expect(detectLocale()).toBe('th')
    localStorage.setItem('hk_lang', 'en')
    expect(detectLocale()).toBe('en')
  })
})
