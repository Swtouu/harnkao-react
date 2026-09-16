import { describe, it, expect } from 'vitest'
import { computeBalances, computePairwiseLedger, computeSettlements } from './settlementService'
import type { Expense } from '../models'

function expense(overrides: Partial<Expense>): Expense {
  return {
    id: Math.random(),
    desc: '', notes: '', date: '', amount: '0',
    currency: 'THB', currencyRate: 1,
    payer: '', splitMode: 'equal', splitWith: [], customAmounts: {}, category: '',
    ...overrides
  }
}

describe('computeBalances', () => {
  it('splits an equal expense among its members', () => {
    const people = ['A', 'B', 'C']
    const expenses = [expense({ payer: 'A', amount: '300', splitWith: ['A', 'B', 'C'] })]
    const { paid, owed } = computeBalances(people, expenses)
    expect(paid).toEqual({ A: 300, B: 0, C: 0 })
    expect(owed.A).toBeCloseTo(100)
    expect(owed.B).toBeCloseTo(100)
    expect(owed.C).toBeCloseTo(100)
  })

  it('converts foreign-currency amounts to THB via currencyRate ("foreign units per 1 THB")', () => {
    const people = ['A', 'B']
    const expenses = [expense({ payer: 'A', amount: '10', currency: 'USD', currencyRate: 0.02, splitWith: ['A', 'B'] })]
    const { paid, owed } = computeBalances(people, expenses)
    expect(paid.A).toBeCloseTo(500) // 10 / 0.02
    expect(owed.A).toBeCloseTo(250)
    expect(owed.B).toBeCloseTo(250)
  })

  it('ignores an expense with no rate available for a foreign currency', () => {
    const people = ['A', 'B']
    const expenses = [expense({ payer: 'A', amount: '10', currency: 'USD', currencyRate: null, splitWith: ['A', 'B'] })]
    const { paid, owed } = computeBalances(people, expenses)
    expect(paid).toEqual({ A: 0, B: 0 })
    expect(owed).toEqual({ A: 0, B: 0 })
  })

  it('ignores an expense whose payer is not (or no longer) a trip member', () => {
    const people = ['A', 'B']
    const expenses = [expense({ payer: 'Ghost', amount: '100', splitWith: ['A', 'B'] })]
    const { paid, owed } = computeBalances(people, expenses)
    expect(paid).toEqual({ A: 0, B: 0 })
    expect(owed).toEqual({ A: 0, B: 0 })
  })

  it('ignores a zero or negative amount', () => {
    const people = ['A', 'B']
    const expenses = [expense({ payer: 'A', amount: '0', splitWith: ['A', 'B'] })]
    const { paid } = computeBalances(people, expenses)
    expect(paid).toEqual({ A: 0, B: 0 })
  })

  it('splits a custom-mode expense by each person\'s customAmounts entry', () => {
    const people = ['A', 'B', 'C']
    const expenses = [expense({
      payer: 'A', amount: '300', splitMode: 'custom',
      customAmounts: { A: '100', B: '150', C: '50' }
    })]
    const { owed } = computeBalances(people, expenses)
    expect(owed).toEqual({ A: 100, B: 150, C: 50 })
  })

  it('excludes a person dropped from splitWith after the trip roster changed', () => {
    const people = ['A', 'B']
    const expenses = [expense({ payer: 'A', amount: '100', splitWith: ['A', 'B', 'Removed'] })]
    const { owed } = computeBalances(people, expenses)
    expect(owed).toEqual({ A: 50, B: 50 })
  })
})

describe('computeSettlements', () => {
  it('produces the minimum transfer plan for a simple two-person imbalance', () => {
    const result = computeSettlements({ A: 100, B: -100 })
    expect(result).toEqual([{ from: 'B', to: 'A', amount: 100 }])
  })

  it('nets a three-person cycle down to two transfers, largest debts first', () => {
    // A paid 300 total but is owed 200 net; B owes 150; C owes 50
    const result = computeSettlements({ A: 200, B: -150, C: -50 })
    expect(result).toEqual([
      { from: 'B', to: 'A', amount: 150 },
      { from: 'C', to: 'A', amount: 50 }
    ])
  })

  it('produces no transfers when everyone is already settled', () => {
    expect(computeSettlements({ A: 0, B: 0 })).toEqual([])
  })

  it('treats balances within the 0.005 epsilon as settled', () => {
    expect(computeSettlements({ A: 0.004, B: -0.004 })).toEqual([])
  })
})

describe('computePairwiseLedger', () => {
  it('records a direct debt from each non-payer to the payer', () => {
    const people = ['A', 'B', 'C']
    const expenses = [expense({ payer: 'A', amount: '300', splitWith: ['A', 'B', 'C'] })]
    const { raw } = computePairwiseLedger(people, expenses)
    expect(raw).toEqual(expect.arrayContaining([
      { from: 'B', to: 'A', amount: 100 },
      { from: 'C', to: 'A', amount: 100 }
    ]))
    expect(raw).toHaveLength(2)
  })

  it('nets opposing pairwise debts into a single direction', () => {
    const people = ['A', 'B']
    const expenses = [
      expense({ payer: 'A', amount: '100', splitWith: ['A', 'B'] }), // B owes A 50
      expense({ payer: 'B', amount: '20', splitWith: ['A', 'B'] })   // A owes B 10
    ]
    const { net } = computePairwiseLedger(people, expenses)
    expect(net).toEqual([{ from: 'B', to: 'A', amount: 40 }])
  })

  it('does not double-count the payer\'s own share as a debt to themself', () => {
    const people = ['A', 'B']
    const expenses = [expense({ payer: 'A', amount: '100', splitWith: ['A', 'B'] })]
    const { raw } = computePairwiseLedger(people, expenses)
    expect(raw.find(s => s.from === 'A' && s.to === 'A')).toBeUndefined()
  })
})
