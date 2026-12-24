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
