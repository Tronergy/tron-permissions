const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'

/**
 * Lower case 41-prefixed hex form of a base58, 41-hex or 0x address, used to compare addresses.
 * The base58 checksum is not checked, because that needs SHA-256.
 */
export function addressToHex(address: string): string {
  if (typeof address === 'string') {
    if (/^(0x)?41[0-9a-f]{40}$/i.test(address)) return address.slice(-42).toLowerCase()
    if (/^0x[0-9a-f]{40}$/i.test(address)) return `41${address.slice(2).toLowerCase()}`
    if (/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(address)) {
      let value = 0n
      for (const char of address) value = value * 58n + BigInt(BASE58.indexOf(char))
      const hex = value.toString(16).padStart(50, '0')
      if (hex.length === 50 && hex.startsWith('41')) return hex.slice(0, 42)
    }
  }
  throw new TypeError(`Not a TRON address: ${JSON.stringify(address)}`)
}
