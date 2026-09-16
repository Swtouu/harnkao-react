import { describe, it, expect } from 'vitest'
import { encodeTrip, decodeTrip } from './shareService'
import type { Trip } from '../models'

function trip(overrides: Partial<Trip>): Trip {
  return {
    id: 'trip_abc123',
    tripName: 'Chiang Mai',
    tripDateStart: '2026-01-10',
    tripDateEnd: '2026-01-15',
    people: ['A', 'B'],
    expenses: [],
    settledTransfers: [],
    promptPay: {},
    ...overrides
  }
}

describe('encodeTrip / decodeTrip round trip', () => {
  it('preserves the trip id, name, dates, and people', async () => {
    const t = trip({})
    const decoded = await decodeTrip(await encodeTrip(t))
    expect(decoded.id).toBe(t.id)
    expect(decoded.tripName).toBe('Chiang Mai')
    expect(decoded.tripDateStart).toBe('2026-01-10')
    expect(decoded.tripDateEnd).toBe('2026-01-15')
    expect(decoded.people).toEqual(['A', 'B'])
  })

  it('round-trips an expense including notes', async () => {
    const t = trip({
      expenses: [{
        id: 1, desc: 'Dinner', notes: 'split the bill', date: '2026-01-11',
        amount: '500', currency: 'THB', currencyRate: 1, payer: 'A',
        splitMode: 'equal', splitWith: ['A', 'B'], customAmounts: {}, category: 'Food'
      }]
    })
    const decoded = await decodeTrip(await encodeTrip(t))
    expect(decoded.expenses).toHaveLength(1)
    const e = decoded.expenses![0]
    expect(e.desc).toBe('Dinner')
    expect(e.notes).toBe('split the bill')
    expect(e.amount).toBe('500')
    expect(e.splitWith).toEqual(['A', 'B'])
    expect(e.category).toBe('Food')
  })

  it('omits notes from the payload when empty and decodes back to an empty string', async () => {
    const t = trip({
      expenses: [{
        id: 1, desc: 'Snack', notes: '', date: '2026-01-11',
        amount: '50', currency: 'THB', currencyRate: 1, payer: 'A',
        splitMode: 'equal', splitWith: ['A'], customAmounts: {}, category: ''
      }]
    })
    const decoded = await decodeTrip(await encodeTrip(t))
    expect(decoded.expenses![0].notes).toBe('')
  })

  it('round-trips settledTransfers and promptPay only when non-empty', async () => {
    const withData = trip({ settledTransfers: ['A→B'], promptPay: { A: '0812345678' } })
    const decoded = await decodeTrip(await encodeTrip(withData))
    expect(decoded.settledTransfers).toEqual(['A→B'])
    expect(decoded.promptPay).toEqual({ A: '0812345678' })

    const empty = trip({})
    const decodedEmpty = await decodeTrip(await encodeTrip(empty))
    expect(decodedEmpty.settledTransfers).toEqual([])
    expect(decodedEmpty.promptPay).toEqual({})
  })

  it('is URL-safe (no +, /, or = characters)', async () => {
    const encoded = await encodeTrip(trip({ tripName: 'a'.repeat(50) }))
    expect(encoded).not.toMatch(/[+/=]/)
  })

  it('defensively drops non-string entries and non-object maps from a malformed payload', async () => {
    // build a raw payload by hand (not via encodeTrip) to exercise decodeTrip's own guards
    const raw = { p: ['A', 1, 'B', null], e: [], st: 'not-an-array', pp: ['not', 'a', 'map'] }
    const stream = new Blob([JSON.stringify(raw)]).stream().pipeThrough(new CompressionStream('gzip'))
    const buf = await new Response(stream).arrayBuffer()
    const bytes = new Uint8Array(buf)
    let bin = ''
    for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192))
    const encoded = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')

    const decoded = await decodeTrip(encoded)
    expect(decoded.people).toEqual(['A', 'B'])
    expect(decoded.settledTransfers).toEqual([])
    expect(decoded.promptPay).toEqual({})
  })
})
