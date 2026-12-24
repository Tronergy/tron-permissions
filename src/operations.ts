import { CONTRACT_TYPES } from './contract-types.js'

export type ContractName = keyof typeof CONTRACT_TYPES

const NAMES = new Map(Object.entries(CONTRACT_TYPES).map(([name, id]) => [id as number, name as ContractName]))

export function contractTypeId(name: ContractName): number {
  if (!Object.prototype.hasOwnProperty.call(CONTRACT_TYPES, name)) {
    throw new TypeError(`Unknown contract type: ${JSON.stringify(name)}. The names are the keys of CONTRACT_TYPES.`)
  }
  return CONTRACT_TYPES[name]
}

/**
 * The 32-byte `operations` value of an active permission, as 64 hex characters.
 * Pass the `unknownBits` of decodeOperations as second argument to keep them when you edit a bitmap.
 */
export function encodeOperations(names: readonly ContractName[], unknownBits: readonly number[] = []): string {
  if (!Array.isArray(names)) throw new TypeError('encodeOperations needs an array of contract type names')
  const bytes = new Uint8Array(32)
  for (const bit of [...names.map(contractTypeId), ...unknownBits]) {
    if (!Number.isInteger(bit) || bit < 0 || bit > 255) throw new RangeError(`Not a bit of the bitmap: ${bit}`)
    bytes[bit >> 3]! |= 1 << (bit & 7)
  }
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** The contract types an `operations` value allows. Bits without a name are listed in `unknownBits`. */
export function decodeOperations(hex: string): { names: ContractName[]; unknownBits: number[] } {
  const digits = typeof hex === 'string' ? hex.replace(/^0x/i, '') : ''
  if (!/^[0-9a-f]{64}$/i.test(digits)) {
    throw new TypeError(`operations must be 32 bytes, written as 64 hex characters: ${JSON.stringify(hex)}`)
  }
  const names: ContractName[] = []
  const unknownBits: number[] = []
  for (let bit = 0; bit < 256; bit++) {
    const byte = parseInt(digits.slice((bit >> 3) * 2, (bit >> 3) * 2 + 2), 16)
    if ((byte & (1 << (bit & 7))) === 0) continue
    const name = NAMES.get(bit)
    if (name) names.push(name)
    else unknownBits.push(bit)
  }
  return { names, unknownBits }
}
