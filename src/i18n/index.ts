import { en, th, type MessageKey } from './messages'
import { useLocaleStore, type Locale } from '../store/localeStore'
import type { Category } from '../models'

export type { Locale, MessageKey }

const TABLES = { en, th }

export function t(key: MessageKey, vars?: Record<string, string | number>, locale?: Locale): string {
  const lang = locale ?? useLocaleStore.getState().locale
  let s = TABLES[lang][key] ?? en[key]
  if (vars) {
    for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v))
  }
  return s
}

export function useT() {
  useLocaleStore(s => s.locale)
  return t
}

const CAT_KEYS: Record<Exclude<Category, ''>, MessageKey> = {
  Food: 'catFood', Cafe: 'catCafe', Dessert: 'catDessert', Drinks: 'catDrinks',
  Groceries: 'catGroceries', Hotel: 'catHotel', Transport: 'catTransport',
  Flight: 'catFlight', Activity: 'catActivity', Entertainment: 'catEntertainment',
  Shopping: 'catShopping', Health: 'catHealth', Gift: 'catGift', Other: 'catOther'
}

export function categoryLabel(category: string): string {
  const key = CAT_KEYS[category as Exclude<Category, ''>]
  return key ? t(key) : category
}

export function monthShort(month1to12: number): string {
  return t(`month${month1to12}` as MessageKey)
}

export function monthLong(month1to12: number): string {
  return t(`monthLong${month1to12}` as MessageKey)
}

export function weekdayShort(dow0to6: number): string {
  return t(`dow${dow0to6}` as MessageKey)
}
