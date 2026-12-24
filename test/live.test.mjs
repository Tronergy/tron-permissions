// Read-only checks against live sources. Skipped unless LIVE=1.
import assert from 'node:assert/strict'
import test from 'node:test'
import { CONTRACT_TYPES, encodeOperations, describePermissions, lintPermissions } from 'tron-permissions'
import { JAVA_TRON_COMMIT, fetchContractTypes } from '../scripts/java-tron.mjs'

const skip = process.env.LIVE !== '1' && 'set LIVE=1 to run'
const NODE = 'https://tron-rpc.publicnode.com'
const ADDRESS = 'T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb'

async function post(path, body) {
  await new Promise((resolve) => setTimeout(resolve, 600))
  const response = await fetch(`${NODE}/wallet/${path}`, { method: 'POST', body: JSON.stringify(body) })
  return response.json()
}

// The node validates and builds the update. Nothing is signed or sent.
async function mainnetAnswer(names) {
  const keys = [{ address: ADDRESS, weight: 1 }]
  const answer = await post('accountpermissionupdate', {
    owner_address: ADDRESS,
    owner: { type: 0, permission_name: 'owner', threshold: 1, keys },
    actives: [{ type: 2, permission_name: 'active', threshold: 1, operations: encodeOperations(names), keys }],
    visible: true,
  })
  return answer.txID ? 'accepted' : answer.Error
}

test('the names match java-tron at the pinned commit', { skip }, async () => {
  assert.deepEqual(CONTRACT_TYPES, await fetchContractTypes(JAVA_TRON_COMMIT))
})

test('java-tron master has no new contract type', { skip }, async () => {
  assert.deepEqual(CONTRACT_TYPES, await fetchContractTypes('master'))
})

test('mainnet accepts all names except the three that lint reports', { skip }, async () => {
  const refused = ['ShieldedTransferContract', 'MarketSellAssetContract', 'MarketCancelOrderContract']
  assert.equal(await mainnetAnswer(Object.keys(CONTRACT_TYPES).filter((name) => !refused.includes(name))), 'accepted')
  for (const name of refused) assert.match(await mainnetAnswer([name]), /isn't a validate ContractType/)
})

test('a live account without stored permissions', { skip }, async () => {
  const account = await post('getaccount', { address: ADDRESS, visible: true })
  assert.equal(describePermissions(account)[0].keys[0].address, ADDRESS)
})

test('lint reports an error exactly when the node refuses the update', { skip }, async () => {
  const before = await post('getaccount', { address: ADDRESS, visible: true })
  const keys = [{ address: ADDRESS, weight: 1 }]
  const owner = (parts) => ({ type: 0, permission_name: 'owner', threshold: 1, keys, ...parts })
  const active = (parts) => ({ type: 2, permission_name: 'active', threshold: 1, operations: encodeOperations(['TransferContract']), keys, ...parts })
  const cases = {
    plain: { owner: owner(), actives: [active()] },
    'no owner': { actives: [active()] },
    'no active': { owner: owner(), actives: [] },
    'no operations allowed': { owner: owner(), actives: [active({ operations: encodeOperations([]) })] },
    'unknown bit': { owner: owner(), actives: [active({ operations: encodeOperations([], [7]) })] },
    'threshold too high': { owner: owner({ threshold: 2 }), actives: [active()] },
    'threshold 0': { owner: owner({ threshold: 0 }), actives: [active()] },
    'no keys': { owner: owner({ keys: [] }), actives: [active()] },
    'same key twice': { owner: owner({ keys: [...keys, ...keys] }), actives: [active()] },
    'weight 2^53 - 1': { owner: owner({ keys: [{ address: ADDRESS, weight: 9007199254740991 }] }), actives: [active()] },
    '8 active': { owner: owner(), actives: Array(8).fill(active()) },
    '9 active': { owner: owner(), actives: Array(9).fill(active()) },
    '16 emoji are 32 characters': { owner: owner(), actives: [active({ permission_name: '\u{1F511}'.repeat(16) })] },
    '17 emoji': { owner: owner(), actives: [active({ permission_name: '\u{1F511}'.repeat(17) })] },
    'witness permission without a witness': { owner: owner(), witness: { ...owner(), type: 1 }, actives: [active()] },
  }
  for (const [name, update] of Object.entries(cases)) {
    const answer = await post('accountpermissionupdate', { owner_address: ADDRESS, ...update, visible: true })
    assert.ok(answer.txID || answer.Error, `${name}: unexpected answer`)
    const errors = lintPermissions(update, { before }).filter(({ level }) => level === 'error')
    assert.equal(errors.length > 0, !answer.txID, `${name}: ${answer.Error ?? 'accepted'}`)
  }
})
