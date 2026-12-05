const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'

function randomId(length: number): string {
  let out = ''
  // rejection sampling: 248 = 62 * 4, so bytes >= 248 are discarded to avoid modulo bias
  while (out.length < length) {
    const bytes = crypto.getRandomValues(new Uint8Array(length * 2))
    for (const b of bytes) {
      if (b < 248 && out.length < length) out += ALPHABET[b % 62]
    }
  }
  return out
}

/** What a gift id looks like: ten letters and digits. Anything else is not looked up. */
export const GIFT_ID_RE = /^[0-9A-Za-z]{10}$/

export function newGiftId(): string {
  return randomId(10)
}
export function newGiverKey(): string {
  return randomId(24)
}
export async function sha256Hex(s: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}
