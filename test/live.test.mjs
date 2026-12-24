// Read-only checks against live sources. Skipped unless LIVE=1.
import assert from 'node:assert/strict'
import test from 'node:test'
import { CONTRACT_TYPES, encodeOperations, describePermissions } from 'tron-permissions'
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
