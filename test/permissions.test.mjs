import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { TronWeb } from 'tronweb'
import { decodeOperations, describePermissions, diagnoseSigner, diffPermissions, encodeOperations, lintPermissions } from 'tron-permissions'

const read = (name) => JSON.parse(readFileSync(new URL(`fixtures/${name}.json`, import.meta.url), 'utf8'))
const accounts = Object.fromEntries(Object.entries(read('accounts')).map(([name, { account }]) => [name, account]))
const updates = read('updates').updates.map(({ value }) => value)

// Addresses 0 to 5 of the published test phrase. The keys are public: never use them for real funds.
const PHRASE = 'test test test test test test test test test test test junk'
const wallets = [0, 1, 2, 3, 4, 5].map((index) => TronWeb.fromMnemonic(PHRASE, `m/44'/195'/0'/0/${index}`))
const [A, B, C, D, E, F] = wallets.map(({ address }) => address)

const NARROW = encodeOperations(['TransferContract'])
const DEFAULT = accounts.newAccount.active_permission[0].operations
const key = (address, weight = 1) => ({ address, weight })
const owner = (keys = [key(A)], threshold = 1) => ({ permission_name: 'owner', threshold, keys })
const active = (keys = [key(A)], threshold = 1, operations = NARROW, permission_name = 'active') => ({ permission_name, threshold, operations, keys })
const update = (parts = {}) => ({ owner_address: A, owner: owner(), actives: [active()], ...parts })
const account = (parts = {}) => ({ address: A, owner_permission: owner(), active_permission: [{ ...active(), id: 2 }], ...parts })
const found = (issues) => issues.map(({ level, code, permissionId }) => `${level} ${code} ${permissionId}`)
const lint = (after, options) => found(lintPermissions(after, options))

test('describe: a real witness with three active permissions', () => {
  const permissions = describePermissions(accounts.witness)
  assert.deepEqual(permissions.map(({ id, type, name }) => [id, type, name]), [
    [0, 'owner', 'owner'],
    [1, 'witness', 'witness'],
    [2, 'active', 'active1'],
    [3, 'active', 'active2'],
    [4, 'active', 'active3'],
  ])
  assert.deepEqual(permissions[2].operations, ['WithdrawBalanceContract'])
  assert.deepEqual(permissions[4].operations, ['ProposalCreateContract', 'ProposalApproveContract', 'ProposalDeleteContract'])
  assert.equal(permissions[0].operations, undefined)
})

test('describe: an account without stored permissions has only its own owner key', () => {
  for (const name of ['noStoredPermission', 'contract']) {
    assert.equal(accounts[name].owner_permission, undefined)
    assert.deepEqual(describePermissions(accounts[name]), [
      { id: 0, type: 'owner', name: 'owner', threshold: 1, keys: [key(accounts[name].address)] },
    ])
  }
  assert.throws(() => describePermissions({}), /does not exist on the chain/)
})

test('describe: an update numbers active permissions by position, not by the id it carries', () => {
  const ids = describePermissions(update({ actives: [{ ...active(), id: 7 }, { ...active(), id: 2 }] })).map(({ id }) => id)
  assert.deepEqual(ids, [0, 2, 3])
})

test('describe: unknown bits stay visible, unsafe numbers and bad addresses throw', () => {
  const [, permission] = describePermissions(update({ actives: [active([key(A)], 1, encodeOperations(['TransferContract'], [200]))] }))
  assert.deepEqual([permission.operations, permission.unknownBits], [['TransferContract'], [200]])
  assert.throws(() => describePermissions(update({ owner: owner([key(A)], 2 ** 53) })), RangeError)
  assert.equal(describePermissions(update({ owner: owner([key(A)], '3') }))[0].threshold, 3)
  assert.equal(describePermissions(update({ owner: owner([key(A, 4n)]) }))[0].keys[0].weight, 4)
  for (const address of ['', `${A}x`, A.slice(1), '0x1234', undefined]) {
    assert.throws(() => describePermissions(update({ owner: owner([key(address)]) })), TypeError)
  }
  assert.throws(() => describePermissions(update({ actives: [{ ...active(), operations: undefined }] })), TypeError)
})

test('base58, 41-hex and 0x forms are the same address', () => {
  const hex = TronWeb.address.toHex(A)
  for (const same of [hex, hex.toUpperCase(), `0x${hex.slice(2)}`, `0x${hex}`]) {
    assert.deepEqual(diffPermissions(update(), update({ owner: owner([key(same)]), actives: [active([key(same)])] })), [])
  }
})

test('diff: two confirmed updates of one mainnet account', () => {
  const [weightBefore, weightAfter, ownerBefore, ownerAfter] = updates
  assert.deepEqual(diffPermissions(weightBefore, weightAfter), [
    { permissionId: 0, change: 'key_weight_changed', address: '41e446f5355b6a1fa7c0ef34ef53ae8068c5303f0c', before: 2, after: 1 },
  ])
  assert.deepEqual(diffPermissions(ownerBefore, ownerAfter).map(({ change }) => change), [
    'threshold_changed', 'key_removed', 'key_added', 'key_added', 'key_added',
  ])
  assert.deepEqual(diffPermissions(ownerAfter, accounts.twoOfThree), [])
})

test('diff: operations, names, added and removed permissions', () => {
  const before = update({ actives: [active([key(A)], 1, encodeOperations(['TransferContract'], [200]), 'pay'), active()] })
  const after = update({ actives: [active([key(A)], 1, encodeOperations(['TriggerSmartContract'], [201]), 'call')] })
  const changes = diffPermissions(before, after)
  assert.deepEqual(changes.slice(0, 5), [
    { permissionId: 2, change: 'name_changed', before: 'pay', after: 'call' },
    { permissionId: 2, change: 'operation_removed', operation: 'TransferContract' },
    { permissionId: 2, change: 'operation_removed', operation: 200 },
    { permissionId: 2, change: 'operation_added', operation: 'TriggerSmartContract' },
    { permissionId: 2, change: 'operation_added', operation: 201 },
  ])
  assert.equal(changes[5].change, 'permission_removed')
  assert.equal(changes[5].permission.id, 3)
  assert.deepEqual(diffPermissions(after, before).at(-1).change, 'permission_added')
})

test('lint: nothing to report for untouched accounts and an unchanged update', () => {
  for (const name of ['newAccount', 'accountFrom2020', 'noStoredPermission', 'contract', 'javaTron6468', 'twoOfThree']) {
    assert.deepEqual(lint(accounts[name]), [], name)
  }
  assert.deepEqual(lint(update(), { before: account(), myAddresses: [A] }), [])
})

test('lint: threshold_unreachable', () => {
  assert.deepEqual(lint(update({ owner: owner([key(A), key(B)], 3) })), ['error threshold_unreachable 0'])
  assert.deepEqual(lint(update({ owner: owner([key(A), key(B)], 2) })), [])
  const max = Number.MAX_SAFE_INTEGER
  assert.deepEqual(lint(update({ owner: owner([key(A, max - 1)], max) })), ['error threshold_unreachable 0'])
})

test('lint: you_lose_owner', () => {
  const toB = update({ owner: owner([key(B)]), actives: [active([key(B)])] })
  assert.deepEqual(lint(toB, { myAddresses: [A] }), ['error you_lose_owner 0'])
  assert.deepEqual(lint(toB, { before: account() }), ['error you_lose_owner 0'])
  assert.deepEqual(lint(toB, { before: account(), myAddresses: [B] }), [])
  assert.deepEqual(lint(toB), [], 'without before and myAddresses it cannot be known')

  const shared = update({ owner: owner([key(A), key(B), key(C)], 2), actives: [active([key(A)], 1, DEFAULT)] })
  assert.deepEqual(lint(shared, { myAddresses: [A] }), ['warning you_lose_owner 0', 'warning can_change_permissions 0', 'warning broad_rights 2'])
  assert.deepEqual(lint({ ...shared, actives: [active([key(A), key(B)], 2)] }, { myAddresses: [A, B] }), [])
})

test('lint: permission_removed', () => {
  const before = account({ active_permission: [{ ...active(), id: 2 }, { ...active(), id: 3 }] })
  assert.deepEqual(lint(update(), { before }), ['warning permission_removed 3'])
  assert.deepEqual(lint(update({ actives: [active(), active()] }), { before }), [])
  // java-tron issue 4944: "active permission is missed"
  assert.deepEqual(lint(update({ actives: [] }), { before: account() }), ['error permission_removed 2'])
  assert.deepEqual(lint(update({ actives: [null] })), ['error permission_removed 2'])
  assert.deepEqual(lint(update({ actives: [active([key(A)], 1, encodeOperations([]))] })), [])
  assert.deepEqual(lint(update({ owner: undefined }), { before: account() }), ['error permission_removed 0'])
})

test('lint: witness permission must be there exactly when the account is a witness', () => {
  const witness = { permission_name: 'witness', threshold: 1, keys: [key(A)] }
  const before = account({ is_witness: true, witness_permission: { ...witness, id: 1 } })
  assert.deepEqual(lint(update(), { before }), ['error permission_removed 1'])
  assert.deepEqual(lint(update(), { before: account({ is_witness: true }) }), ['error permission_removed 1'])
  assert.deepEqual(lint(update({ witness }), { before }), [])
  assert.deepEqual(lint(update({ witness }), { before: account() }), ['error invalid_update 1'])
  assert.deepEqual(lint(update({ witness: { ...witness, keys: [key(A), key(B)] } }), { before }), ['error invalid_update 1'])
})

test('lint: can_change_permissions', () => {
  const withUpdate = encodeOperations(['TransferContract', 'AccountPermissionUpdateContract'])
  assert.deepEqual(lint(update({ actives: [active([key(B)], 1, withUpdate)] })), ['error can_change_permissions 2'])
  assert.deepEqual(lint(update({ actives: [active([key(A)], 1, withUpdate)] })), ['warning can_change_permissions 2'])
  assert.deepEqual(lint(update({ actives: [active([key(B)], 1, encodeOperations(['TransferContract']))] })), [])
  assert.deepEqual(lint(accounts.allowsBit46), ['warning can_change_permissions 2'])
})

test('lint: a new owner key that can act alone', () => {
  const shared = update({ owner: owner([key(A), key(B)]) })
  assert.deepEqual(lint(shared, { myAddresses: [A] }), ['warning can_change_permissions 0'])
  assert.deepEqual(lint(shared, { before: account() }), ['warning can_change_permissions 0'])
  assert.match(lintPermissions(shared, { myAddresses: [A] })[0].message, new RegExp(B))
  assert.deepEqual(lint(shared, { myAddresses: [A, B] }), [])
  assert.deepEqual(lint(shared, { before: shared, myAddresses: [A] }), [], 'it could before')
  assert.deepEqual(lint(update({ owner: owner([key(A, 2), key(B)], 2) }), { myAddresses: [A] }), [])
  // Same keys, but the threshold drops from 2 to 1.
  const before = account({ owner_permission: owner([key(A), key(B)], 2) })
  assert.deepEqual(lint(shared, { before, myAddresses: [A] }), ['warning can_change_permissions 0'])
})

test('a failed read never passes as an account', () => {
  assert.throws(() => lintPermissions(update(), { before: null }), TypeError)
  assert.throws(() => lintPermissions(update(), { before: {} }), /does not exist on the chain/)
  for (const answer of [{ Error: 'request rate exceeded: \u592a\u591a' }, { success: false, statusCode: 429 }]) {
    assert.throws(() => describePermissions(answer), /not the JSON of an account.*error/)
  }
  for (const answer of [null, undefined, '<html>429</html>']) assert.throws(() => describePermissions(answer), TypeError)
})

test('lint: broad_rights', () => {
  assert.deepEqual(lint(update({ actives: [active([key(B)], 1, DEFAULT)] })), ['warning broad_rights 2'])
  assert.deepEqual(lint(update({ actives: [active([key(B)], 1, encodeOperations(['TriggerSmartContract']))] })), ['warning broad_rights 2'])
  assert.deepEqual(lint(update({ actives: [active([key(B)], 1, encodeOperations(['TransferContract', 'DelegateResourceContract']))] })), [])
  // The default bitmap from before Stake 2.0 can empty an account too.
  assert.deepEqual(lint(update({ actives: [active([key(B)], 1, accounts.accountFrom2020.active_permission[0].operations)] })), ['warning broad_rights 2'])
  // One of two owner keys is enough for the active permission, but not for the owner permission.
  assert.deepEqual(lint(update({ owner: owner([key(A), key(B)], 2), actives: [active([key(A), key(B)], 1, DEFAULT)] })), ['warning broad_rights 2'])
  assert.deepEqual(lint(update({ owner: owner([key(A), key(B)], 2), actives: [active([key(A), key(B)], 2, DEFAULT)] })), [])
})

test('lint: duplicate_key, also when the two forms differ', () => {
  assert.deepEqual(lint(update({ owner: owner([key(A), key(TronWeb.address.toHex(A))]) })), ['error duplicate_key 0'])
  assert.deepEqual(lint(update({ owner: owner([key(A), key(A)], 2) })), ['error duplicate_key 0', 'error threshold_unreachable 0'])
})

test('lint: unknown_operation', () => {
  assert.deepEqual(lint(update({ actives: [active([key(A)], 1, encodeOperations([], [7]))] })), ['error unknown_operation 2'])
  assert.deepEqual(lint(update({ actives: [active([key(A)], 1, encodeOperations(['MarketSellAssetContract']))] })), ['warning unknown_operation 2'])
})

test('lint: too_many_keys', () => {
  const keys = [A, B, C, D, E].map((address) => key(address))
  assert.deepEqual(lint(update({ owner: owner(keys) })), [])
  assert.deepEqual(lint(update({ owner: owner([...keys, key(F)]) })), ['error too_many_keys 0'])
})

test('lint: invalid_update', () => {
  assert.deepEqual(lint(update({ owner: owner([]) })), ['error invalid_update 0'])
  assert.deepEqual(lint(update({ owner: owner([key(A)], 0) })), ['error invalid_update 0'])
  assert.deepEqual(lint(update({ owner: owner([key(A), key(B, 0)]) })), ['error invalid_update 0'])
  assert.deepEqual(lint(update({ actives: [active([key(A)], 1, DEFAULT, 'n'.repeat(33))] })), ['error invalid_update 2'])
  assert.deepEqual(lint(update({ actives: [active([key(A)], 1, DEFAULT, 'n'.repeat(32))] })), [])
  assert.deepEqual(lint(update({ actives: Array(8).fill(active()) })), [])
  assert.deepEqual(lint(update({ actives: Array(9).fill(active()) })), ['error invalid_update 10'])
  assert.throws(() => lintPermissions(update({ owner: { ...owner(), operations: DEFAULT } })), TypeError)
})

test('diagnose: java-tron issue 6468, signed bytes differ from sent bytes', () => {
  const result = diagnoseSigner({
    account: accounts.javaTron6468,
    signerAddresses: ['TEfKHqv3QejPQZ5TZZRAMZ81okxe5fgyrs'],
    contractType: 'TriggerSmartContract',
  })
  assert.equal(result.reason, 'signer_not_in_permission')
  assert.deepEqual(result.usablePermissionIds, [])
  assert.match(result.hint, /signed bytes differ/)
})

test('diagnose: tronweb issue 525, right key but no permission id', () => {
  const input = { account: accounts.tronweb525, signerAddresses: ['TFLBdVmRNSGGH4Tb6JdbSaLjNws7a5MFtk'], contractType: 'TransferContract' }
  const result = diagnoseSigner(input)
  assert.equal(result.reason, 'signer_not_in_permission')
  assert.deepEqual(result.usablePermissionIds, [3])
  assert.match(result.hint, /build the transaction again with that id/)
  assert.deepEqual(diagnoseSigner({ ...input, permissionId: 3 }), { ok: true, reason: 'ok', usablePermissionIds: [3] })
})

test('diagnose: tronpy issue 70, 2 of 3 with one signature', () => {
  const multisig = account({ owner_permission: owner([key(A), key(B), key(C)], 2) })
  const one = diagnoseSigner({ account: multisig, signerAddresses: [B], contractType: 'TriggerSmartContract' })
  assert.equal(one.reason, 'weight_too_low')
  assert.ok(diagnoseSigner({ account: multisig, signerAddresses: [B, C], contractType: 'TriggerSmartContract' }).ok)
})

test('diagnose: the active permission of an old account cannot use Stake 2.0', () => {
  const { address } = accounts.accountFrom2020
  const result = diagnoseSigner({ account: accounts.accountFrom2020, signerAddresses: [address], contractType: 'DelegateResourceContract', permissionId: 2 })
  assert.equal(result.reason, 'operation_not_allowed')
  assert.deepEqual(result.usablePermissionIds, [0])
})

test('diagnose: the key of an account whose owner was replaced', () => {
  const taken = account({ owner_permission: owner([key(B)]), active_permission: [{ ...active([key(B)]), id: 2 }] })
  const { reason, hint } = diagnoseSigner({ account: taken, signerAddresses: [A], contractType: 'TransferContract' })
  assert.equal(reason, 'signer_not_in_permission')
  assert.match(hint, /its own key cannot sign for it any more/)
})

test('diagnose: a key that only produces blocks is a stranger for transactions', () => {
  const witness_permission = { permission_name: 'witness', id: 1, threshold: 1, keys: [key(B)] }
  const input = { account: account({ is_witness: true, witness_permission }), signerAddresses: [B], contractType: 'TransferContract' }
  assert.match(diagnoseSigner(input).hint, /is in no owner or active permission/)
})

test('diagnose: permission ids, repeated signatures and empty input', () => {
  const input = { account: account(), signerAddresses: [A], contractType: 'TransferContract' }
  assert.deepEqual(diagnoseSigner(input).usablePermissionIds, [0, 2])
  assert.equal(diagnoseSigner({ ...input, permissionId: 5 }).reason, 'wrong_permission_id')
  assert.equal(diagnoseSigner({ ...input, account: accounts.witness, permissionId: 1 }).reason, 'wrong_permission_id')
  assert.equal(diagnoseSigner({ ...input, account: accounts.noStoredPermission, permissionId: 2 }).reason, 'wrong_permission_id')
  assert.equal(diagnoseSigner({ ...input, signerAddresses: [A, A] }).reason, 'signed_twice')
  assert.equal(diagnoseSigner({ ...input, signerAddresses: [] }).reason, 'weight_too_low')
  assert.throws(() => diagnoseSigner({ ...input, contractType: 'Transfer' }), TypeError)
})

test('diagnose: signers recovered by TronWeb, and what changed bytes do', async () => {
  const tronWeb = new TronWeb({ fullHost: 'http://127.0.0.1:1' })
  // An invented block reference that expired in 1970: no network accepts this transaction.
  const block = { ref_block_bytes: '0000', ref_block_hash: '0000000000000000', timestamp: 0, expiration: 60000 }
  const build = (amount) => tronWeb.transactionBuilder.sendTrx(B, amount, A, { blockHeader: block })
  const signed = await tronWeb.trx.sign(await build(1), wallets[0].privateKey.slice(2))
  const diagnose = (transaction) =>
    diagnoseSigner({
      account: account(),
      signerAddresses: [tronWeb.trx.ecRecover(transaction)].flat(),
      contractType: transaction.raw_data.contract[0].type,
      permissionId: transaction.raw_data.contract[0].Permission_id,
    })
  assert.equal(diagnose(signed).ok, true)

  const changed = diagnose({ ...(await build(2)), signature: signed.signature })
  assert.equal(changed.reason, 'signer_not_in_permission')
  assert.match(changed.hint, /signed bytes differ/)
})

test('fixtures decode', () => {
  for (const { active_permission = [] } of Object.values(accounts)) {
    for (const { operations } of active_permission) assert.deepEqual(decodeOperations(operations).unknownBits, [])
  }
})
