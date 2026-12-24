import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import * as fc from 'fast-check'
import { CONTRACT_TYPES, decodeOperations, encodeOperations } from 'tron-permissions'

const read = (name) => JSON.parse(readFileSync(new URL(`fixtures/${name}.json`, import.meta.url), 'utf8'))
const names = Object.keys(CONTRACT_TYPES)
const pad = (hex) => hex.padEnd(64, '0')

test('every contract type sets the bit that java-tron itself checks', () => {
  const { singleBit } = read('java-tron')
  for (const name of names) {
    assert.equal(encodeOperations([name]), singleBit[CONTRACT_TYPES[name]], name)
    assert.deepEqual(decodeOperations(singleBit[CONTRACT_TYPES[name]]), { names: [name], unknownBits: [] })
  }
})

test('random bitmaps allow exactly what java-tron allows', () => {
  for (const { operations, allowed } of read('java-tron').random) {
    const { names: decoded, unknownBits } = decodeOperations(operations)
    assert.deepEqual([...decoded.map((name) => CONTRACT_TYPES[name]), ...unknownBits].sort((a, b) => a - b), allowed)
  }
})

test('names and bitmaps agree with gotron-sdk', () => {
  const { types, vectors } = read('gotron-sdk')
  assert.deepEqual(CONTRACT_TYPES, types)
  for (const vector of vectors) {
    const { names: decoded, unknownBits } = decodeOperations(vector.operations)
    assert.deepEqual(decoded.sort(), vector.names)
    assert.deepEqual(unknownBits, [])
    assert.equal(encodeOperations(vector.names), vector.operations)
  }
})

// https://developers.tron.network/docs/multi-signature, read on 2026-12-24
test('the two examples in the TRON docs', () => {
  assert.equal(
    encodeOperations(['TransferContract', 'VoteWitnessContract', 'FreezeBalanceV2Contract']),
    pad('12000000000040'),
  )
  assert.deepEqual(
    decodeOperations(pad('120000000000c00f')).names.map((name) => CONTRACT_TYPES[name]),
    [1, 4, 54, 55, 56, 57, 58, 59],
  )
})

test('the default of a new mainnet account leaves out the permission update', () => {
  const { names: allowed, unknownBits } = decodeOperations(read('accounts').newAccount.account.active_permission[0].operations)
  assert.deepEqual(unknownBits, [])
  const accepted = names.filter((name) => read('mainnet-bits').accepted.includes(CONTRACT_TYPES[name]))
  assert.deepEqual(allowed, accepted.filter((name) => name !== 'AccountPermissionUpdateContract'))
})

test('mainnet refuses every bit that has no name', () => {
  const { accepted, refused } = read('mainnet-bits')
  const ids = Object.values(CONTRACT_TYPES)
  assert.deepEqual(accepted.filter((bit) => !ids.includes(bit)), [])
  assert.deepEqual(refused.filter((bit) => ids.includes(bit)), [51, 52, 53])
})

test('round trip for any set of names', () => {
  fc.assert(
    fc.property(fc.uniqueArray(fc.constantFrom(...names)), (subset) => {
      const decoded = decodeOperations(encodeOperations(subset))
      assert.deepEqual(new Set(decoded.names), new Set(subset))
      assert.deepEqual(decoded.unknownBits, [])
    }),
  )
})

test('round trip for any 32 bytes, no bit is dropped', () => {
  fc.assert(
    fc.property(fc.uint8Array({ minLength: 32, maxLength: 32 }), (bytes) => {
      const hex = Buffer.from(bytes).toString('hex')
      const { names: decoded, unknownBits } = decodeOperations(hex)
      assert.equal(encodeOperations(decoded, unknownBits), hex)
      assert.ok(unknownBits.every((bit) => !Object.values(CONTRACT_TYPES).includes(bit)))
    }),
  )
})

test('bad input throws', () => {
  for (const names of [['Transfer'], ['toString'], [1], 'TransferContract']) assert.throws(() => encodeOperations(names), TypeError)
  for (const bit of [-1, 256, 1.5]) assert.throws(() => encodeOperations([], [bit]), RangeError)
  for (const hex of ['', '02', pad('0g'), `${pad('02')}00`, undefined]) assert.throws(() => decodeOperations(hex), TypeError)
  assert.deepEqual(decodeOperations(`0x${pad('02').toUpperCase()}`).names, ['TransferContract'])
  assert.equal(encodeOperations([]), '0'.repeat(64))
})
