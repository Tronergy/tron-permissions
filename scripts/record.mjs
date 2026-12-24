// Records test/fixtures/accounts.json from public nodes. Reads only. Run it again to refresh the answers.
import { writeFileSync } from 'node:fs'

const MAINNET = 'https://tron-rpc.publicnode.com'
const NILE = 'https://nile.trongrid.io'
const SOURCES = {
  newAccount: [MAINNET, '419ab5d6636f98f895e7b7697ef75524ad049587df', 'created on 2026-12-24, permissions never changed'],
  accountFrom2020: [MAINNET, 'TKHuVq1oKVruCGLvqVexFs6dawKv6fQgFs', 'created before Stake 2.0, permissions never changed'],
  noStoredPermission: [MAINNET, 'T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb', 'stores no permission'],
  contract: [MAINNET, 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t', 'the USDT contract, stores no permission'],
  witness: [MAINNET, '414cdd560ded17f30e2c2d5422669cc86a14c8c3ba', 'a witness with three active permissions'],
  twoOfThree: [MAINNET, '41f8d3797266da0c144ef762f0a170ca646a34c333', '2 of 3 for owner and active'],
  allowsBit46: [MAINNET, '41c67f97f7450234fc74baccbf9a8e834018bf3f4c', 'active permission with AccountPermissionUpdateContract'],
  javaTron6468: [MAINNET, 'TKFtmnkMgmKrRJQtcf9S8eP1dheQ7VxNrU', 'sender in java-tron issue 6468'],
  tronweb525: [NILE, 'TRuyvihAEe3YVPwjG1p8uVLAZroLmV3Lyt', 'account in tronweb issue 525, Nile'],
}

const answers = {}
for (const [name, [node, address, note]] of Object.entries(SOURCES)) {
  const response = await fetch(`${node}/wallet/getaccount`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ address, visible: address.startsWith('T') }),
  })
  const { type, create_time, is_witness, owner_permission, witness_permission, active_permission, ...rest } = await response.json()
  if (!rest.address) throw new Error(`${name}: no account in the answer`)
  answers[name] = {
    note,
    node,
    readAt: new Date().toISOString(),
    account: { address: rest.address, type, create_time, is_witness, owner_permission, witness_permission, active_permission },
  }
  await new Promise((resolve) => setTimeout(resolve, 600))
}
writeFileSync(new URL('../test/fixtures/accounts.json', import.meta.url), `${JSON.stringify(answers, null, 2)}\n`)
