import { toBase64Url, fromBase64Url } from './base64url'

// PBKDF2 via Web Crypto (no native bindings, so it runs on the Edge runtime). 600k
// iterations matches OWASP's current PBKDF2-SHA256 guidance — ~70ms/call, measured.
const ITERATIONS = 600_000

async function deriveBits(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: 'SHA-256' }, key, 256)
  return new Uint8Array(bits)
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const hash = await deriveBits(password, salt, ITERATIONS)
  return `pbkdf2$${ITERATIONS}$${toBase64Url(salt)}$${toBase64Url(hash)}`
}

// Constant-time compare so a mismatch can't be timed to learn how many bytes matched.
function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i]
  return diff === 0
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, iterStr, saltB64, hashB64] = stored.split('$')
  if (scheme !== 'pbkdf2' || !iterStr || !saltB64 || !hashB64) return false
  const salt = fromBase64Url(saltB64)
  const expected = fromBase64Url(hashB64)
  const actual = await deriveBits(password, salt, parseInt(iterStr, 10))
  return timingSafeEqual(actual, expected)
}
