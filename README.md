# tron-permissions: TRON multisig permissions without hand-made hex

English | [Русский](https://github.com/Tronergy/tron-permissions/blob/main/README.ru.md)

For everyone who has met one of these:

- `Validate signature error: ... is signed by T... but it is not contained of permission`
- `operations: "7fff1fc0033ec30f000000..."`, and no idea what it allows
- `7 isn't a validate ContractType`, `active permission is missed`, `Permission denied`
- the fear that one wrong `updateAccountPermissions` call locks the account

This library turns contract type names into the 32-byte `operations` bitmap and back, shows what a permission update changes, warns about known mistakes, and explains why a signature is refused.

One use is a key that may only delegate energy to the wallets that send USDT. In December 2026 each transfer needs 64,285 energy if the recipient holds USDT and 130,285 if it holds none. Without that energy the wallet burns 6.4285 or 13.0285 TRX, plus up to 0.345 TRX for bandwidth. Setting the permission costs 100 TRX for each update. You can read this price on any node: `getUpdateAccountPermissionFee` in `wallet/getchainparameters`.

It works offline. It has no dependencies, needs no private key, and never builds, signs or sends a transaction.

```sh
npm install tron-permissions
```

Node.js 20 or newer, ES modules and CommonJS, with types.

## Example: add a key that may only delegate energy

An update replaces **every** permission of the account. So start from the permissions it has now, change what you need, and check the result before you sign.

```js
import { decodeOperations, diffPermissions, encodeOperations, lintPermissions } from 'tron-permissions'

const address = 'TPjjvMwjPoDC32V2dGDYTkLH4E5LAtBZ6C' // public test account
const energyKey = 'TB7mhtkvfhsRBRhe5FuRa4tFXSEyGDe4eA' // a key that may only delegate

const response = await fetch('https://tron-rpc.publicnode.com/wallet/getaccount', {
  method: 'POST',
  body: JSON.stringify({ address, visible: true }),
})
const account = await response.json()

// An update replaces everything, so start from what the account has now.
const update = {
  owner: { type: 0, ...account.owner_permission },
  actives: [
    ...account.active_permission.map((active) => ({ ...active, type: 2 })),
    {
      type: 2,
      permission_name: 'energy',
      threshold: 1,
      operations: encodeOperations(['DelegateResourceContract', 'UnDelegateResourceContract']),
      keys: [{ address: energyKey, weight: 1 }],
    },
  ],
}

console.log(update.actives.at(-1).operations)
console.log(decodeOperations(update.actives.at(-1).operations))
console.log(diffPermissions(account, update).map(({ permissionId, change }) => `${permissionId} ${change}`))
console.log(lintPermissions(update, { before: account, myAddresses: [address] }))

// The same update with an owner key that is not yours:
update.owner.keys = [{ address: energyKey, weight: 1 }]
console.log(lintPermissions(update, { before: account, myAddresses: [address] }))
```

It prints:

```text
0000000000000006000000000000000000000000000000000000000000000000
{
  names: [ 'DelegateResourceContract', 'UnDelegateResourceContract' ],
  unknownBits: []
}
[ '3 permission_added' ]
[]
[
  {
    level: 'error',
    code: 'you_lose_owner',
    message: 'Your addresses are not in the new owner permission. Only its keys can undo this update.',
    permissionId: 0
  },
  {
    level: 'warning',
    code: 'broad_rights',
    message: 'Active permission 2 "active" lets keys that are not the owner call any contract, so they can move all tokens and TRX. A permission cannot be limited to one contract or amount.',
    permissionId: 2
  }
]
```

With TronWeb you then build the transaction like this: `tronWeb.transactionBuilder.updateAccountPermissions(address, update.owner, null, update.actives)`. Sign and send it yourself. The `null` is for the witness permission. A witness account must pass its own there.

**Before you send it:**

1. Do the same update on the [Nile test network](https://nileex.io) first, and sign a transaction there with each new key.
2. Read the fee from the chain: `getUpdateAccountPermissionFee` in `wallet/getchainparameters`. It was 100 TRX on 24 December 2026.
3. An empty lint result means **no known problem found**. It does not mean the update is safe.

## Example: why is my signature refused?

```js
import { diagnoseSigner } from 'tron-permissions'

// Key 0 of the public test phrase "test test ... junk". Somebody has replaced its owner.
const address = 'TWer2Ygk5TEheHp3TPuYeqxmB6SsGZmaL6'

const response = await fetch('https://tron-rpc.publicnode.com/wallet/getaccount', {
  method: 'POST',
  body: JSON.stringify({ address, visible: true }),
})

console.log(
  diagnoseSigner({
    account: await response.json(),
    signerAddresses: [address], // with TronWeb: [tronWeb.trx.ecRecover(signedTransaction)].flat()
    contractType: 'TransferContract', // signedTransaction.raw_data.contract[0].type
    permissionId: 0, // signedTransaction.raw_data.contract[0].Permission_id
  }),
)
```

```text
{
  ok: false,
  reason: 'signer_not_in_permission',
  usablePermissionIds: [],
  hint: 'A signer is not a key of permission 0. TWer2Ygk5TEheHp3TPuYeqxmB6SsGZmaL6 is in no owner or active permission of this account. It is the address of the account itself: its permissions were changed, and its own key cannot sign for it any more.'
}
```

The usual causes, in the words of the result:

| `reason` | What happened | What helps |
| --- | --- | --- |
| `signer_not_in_permission`, with ids in `usablePermissionIds` | The key belongs to another permission. Without a permission id the network checks the owner permission | Build the transaction with that `permissionId`, then sign. The id is part of the signed bytes |
| `signer_not_in_permission`, no ids | Wrong key, or the signed bytes are not the bytes you sent. Then the network recovers a random address you have never seen | Read the `hint` |
| `operation_not_allowed` | The active permission does not allow this contract type. The network says `Permission denied` | Use the owner permission, or update the bitmap |
| `weight_too_low` | More keys must sign | Collect the signatures on one transaction, then send it once |
| `wrong_permission_id` | No owner or active permission has this id. Old accounts and contracts may store none, then only id 0 works | Use an id from `usablePermissionIds` |
| `signed_twice` | One key signed two times | Remove one signature |

An account can also have an old bitmap. The default active permission of [an account from 2020](https://tronscan.org/#/address/TKHuVq1oKVruCGLvqVexFs6dawKv6fQgFs) still has no Stake 2.0 types (read on 24 December 2026), so permission id 2 cannot delegate energy there. The owner permission can.

## Functions

| Function | Result |
| --- | --- |
| `encodeOperations(names, unknownBits?)` | 64 hex characters. An unknown name throws |
| `decodeOperations(hex)` | `{ names, unknownBits }`. Bits without a name are never dropped. Pass them back to `encodeOperations` to keep them |
| `describePermissions(account)` | A list with `id`, `type`, `name`, `threshold`, `keys`, and for active permissions `operations` and `unknownBits` |
| `diffPermissions(before, after)` | A list of changes by permission id. If you delete one active permission, the later ones move to a lower id |
| `lintPermissions(after, { before?, myAddresses? })` | A list of `{ level, code, message, permissionId }` |
| `diagnoseSigner({ account, signerAddresses, contractType, permissionId? })` | `{ ok, reason, usablePermissionIds, hint? }` |
| `CONTRACT_TYPES` | Every contract type name with its number |

`account`, `before` and `after` can be the JSON of `wallet/getaccount` or the value of an `AccountPermissionUpdateContract`, which is `transaction.raw_data.contract[0].parameter.value` or an object with `owner`, `witness` and `actives`. Addresses can be base58, `41...` hex or `0x...`.

### What lint finds

| Code | Level | Meaning |
| --- | --- | --- |
| `you_lose_owner` | error | None of your addresses is in the new owner permission. A warning if they are, but need other signers |
| `threshold_unreachable` | error | All keys together have less weight than the threshold |
| `permission_removed` | error or warning | The update leaves out the owner, the witness or all active permissions (the network refuses it), or an active permission id that exists now (warning) |
| `can_change_permissions` | error or warning | An active permission allows `AccountPermissionUpdateContract`, so its keys can take the account. A warning if only owner keys can use it, or if new owner keys can act without yours |
| `broad_rights` | warning | Keys that are not the owner may use `TriggerSmartContract`. It is needed to send USDT, but it reaches every contract, all tokens and, as call value, all TRX |
| `duplicate_key` | error | An address is listed twice in one permission |
| `too_many_keys` | error | More than 5 keys |
| `unknown_operation` | error or warning | A bit without a known contract type. A warning for the three named types that mainnet refuses |
| `invalid_update` | error | Another rule of the network: no keys, a weight or threshold below 1, a name over 32 characters, more than 8 active permissions, a wrong witness permission |

`you_lose_owner` needs `myAddresses`. With only `before`, it checks the owner keys of today. With neither, it cannot check anything and stays silent, so always pass both.

Input that cannot be read, such as a broken address or a bitmap that is not 32 bytes, throws an error.

## How we checked it

- The contract types are generated from [`Tron.proto`](https://github.com/tronprotocol/java-tron/blob/d0c6f76fc811345e82d0567b61f4528156345ab5/protocol/src/main/protos/core/Tron.proto) in java-tron 4.8.3. A weekly check fails if java-tron adds a type.
- For every bit, the bitmap is compared with the result of java-tron's own [`checkPermissionOperations`](https://github.com/tronprotocol/java-tron/blob/d0c6f76fc811345e82d0567b61f4528156345ab5/chainbase/src/main/java/org/tron/common/utils/WalletUtil.java), and for every type with [gotron-sdk](https://github.com/fbsobreira/gotron-sdk) 0.27.1. If you use Go, use gotron-sdk: it does this well. `oracle/run.sh` repeats both.
- The rules in lint come from [`AccountPermissionUpdateActuator`](https://github.com/tronprotocol/java-tron/blob/d0c6f76fc811345e82d0567b61f4528156345ab5/actuator/src/main/java/org/tron/core/actuator/AccountPermissionUpdateActuator.java), and the order in `diagnoseSigner` from [`TransactionCapsule`](https://github.com/tronprotocol/java-tron/blob/d0c6f76fc811345e82d0567b61f4528156345ab5/chainbase/src/main/java/org/tron/core/capsule/TransactionCapsule.java).
- On 24 December 2026 we asked a mainnet node about bits 0 to 69, one by one. It accepted 38 of the 41 named types. It refused 51, 52 and 53 (`ShieldedTransferContract`, `MarketSellAssetContract`, `MarketCancelOrderContract`) and every bit without a name.
- The examples in the [TRON multi-signature docs](https://developers.tron.network/docs/multi-signature), recorded mainnet accounts, and the cases from [java-tron 6468](https://github.com/tronprotocol/java-tron/issues/6468), [java-tron 4944](https://github.com/tronprotocol/java-tron/issues/4944), [tronweb 525](https://github.com/tronprotocol/tronweb/issues/525) and [tronpy 70](https://github.com/bitcart/tronpy/issues/70) are tests.

`npm test` runs offline. `npm run test:live` reads GitHub and a public node.

## Limits

- The library knows only the JSON you give it. If the account changed after you read it, read it again. With TronWeb use `tronWeb.trx.getUnconfirmedAccount(address)`: `getAccount` reads the last confirmed block, which is about a minute old.
- It does not know who holds a key. An address you list in `myAddresses` counts as yours.
- It does not check the base58 checksum of an address, because it holds no crypto code. TronWeb does: `TronWeb.isAddress(address)`.
- It does not recover signers. Use `tronWeb.trx.ecRecover(signedTransaction)`.
- `diagnoseSigner` explains permission errors only, not energy, bandwidth, balance or expiration.
- Weights and thresholds above 9007199254740991 throw an error, because JavaScript numbers cannot hold them exactly.
- There is no way to undo a lost owner permission. This library reads and warns; you decide.

## About Tronergy

[Tronergy](https://tronergy.io) made this library. It is not an official TRON project. We rent out TRON energy. The library needs neither us nor rented energy, and it sends nothing to anyone.

A key limited to `DelegateResourceContract` and `UnDelegateResourceContract`, as in the first example, is useful in any energy setup, also with your own staked TRX. Renting energy can help if you send many token transfers and have no staked TRX. It does not help with permission updates: their fee is paid in TRX, whatever energy you have. It also does not help if your own stake already covers your transfers.

MIT licence.
