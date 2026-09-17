import type { CATEGORIES } from '../constants'

export type SplitMode = 'equal' | 'custom'

export type Category = '' | (typeof CATEGORIES)[number]

export interface Expense {
  id: number
  desc: string
  notes: string
  date: string
  amount: string
  currency: string
  currencyRate: number | null
  payer: string
  splitMode: SplitMode
  splitWith: string[]
  customAmounts: Record<string, string>
  category: Category
  // Supabase Storage object path (cloud-synced trips only) — absent on every expense
  // saved before this existed, and on any expense created for a non-synced trip
  receiptPath?: string | null
}

export interface Trip {
  id: string
  tripName: string
  tripDateStart: string
  tripDateEnd: string
  people: string[]
  expenses: Expense[]
  settledTransfers: string[]
  promptPay: Record<string, string>
  // v2 cloud sync opt-in, per trip — absent/false on every trip saved before this existed
  cloudSync?: boolean
  visibility?: 'public' | 'private'
}

export interface TripIndex {
  id: string
  name: string
  updatedAt: number
}

export interface Settlement {
  from: string
  to: string
  amount: number
}

export interface RateCache {
  ts: number
  rates: Record<string, number>
}
