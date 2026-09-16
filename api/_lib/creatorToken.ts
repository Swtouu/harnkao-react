// The token a device mints when it first pushes a trip, proving it initiated that trip —
// required to privatize a currently-public trip, so knowing the id alone isn't enough.
async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input))
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('')
}

export async function hashCreatorToken(token: string): Promise<string> {
  return sha256Hex(token)
}

export async function verifyCreatorToken(token: string, stored: string): Promise<boolean> {
  return (await sha256Hex(token)) === stored
}
