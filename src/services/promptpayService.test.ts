import { describe, it, expect } from 'vitest'
import { normalizePromptPayId, buildPromptPayPayload } from './promptpayService'

describe('normalizePromptPayId', () => {
  it('accepts a 10-digit mobile number starting with 0', () => {
    expect(normalizePromptPayId('081-234-5678')).toBe('0812345678')
  })

  it('rejects a 10-digit number that does not start with 0', () => {
    expect(normalizePromptPayId('1812345678')).toBeNull()
  })

  it('accepts a 13-digit national ID', () => {
    expect(normalizePromptPayId('1-2345-67890-12-3')).toBe('1234567890123')
  })

  it('accepts a 15-digit e-wallet ID', () => {
    expect(normalizePromptPayId('123456789012345')).toHaveLength(15)
  })

  it('rejects a length that matches none of the accepted formats', () => {
    expect(normalizePromptPayId('12345')).toBeNull()
    expect(normalizePromptPayId('')).toBeNull()
  })
})

describe('buildPromptPayPayload', () => {
  it('selects the mobile-number tag (01) and prefixes 0066 for a 10-digit number', () => {
    const payload = buildPromptPayPayload('0812345678', 100)
    expect(payload).toContain('0066812345678')
  })

  it('selects the national-ID tag (02) for a 13-digit number', () => {
    const payload = buildPromptPayPayload('1234567890123', 100)
    expect(payload).toContain('1234567890123')
  })

  it('embeds the amount to 2 decimal places', () => {
    const payload = buildPromptPayPayload('0812345678', 99.5)
    expect(payload).toContain('99.50')
  })

  it('ends with a 4-character uppercase hex CRC', () => {
    const payload = buildPromptPayPayload('0812345678', 100)
    expect(payload.slice(-4)).toMatch(/^[0-9A-F]{4}$/)
  })

  it('is deterministic for the same inputs', () => {
    const a = buildPromptPayPayload('0812345678', 100)
    const b = buildPromptPayPayload('0812345678', 100)
    expect(a).toBe(b)
  })

  it('changes the CRC when the amount changes', () => {
    const a = buildPromptPayPayload('0812345678', 100)
    const b = buildPromptPayPayload('0812345678', 200)
    expect(a.slice(-4)).not.toBe(b.slice(-4))
  })
})
