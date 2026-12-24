import { addressToHex } from './address.js'
import { decodeOperations, type ContractName } from './operations.js'

type Integer = number | string | bigint

export interface PermissionJson {
  id?: number
  type?: string | number
  permission_name?: string
  threshold?: Integer
  operations?: string
  keys?: { address: string; weight?: Integer }[]
}

/**
 * The answer of wallet/getaccount or tronWeb.trx.getUnconfirmedAccount. Other fields are ignored.
 * tronWeb.trx.getAccount reads the last confirmed block, so it misses a change of the last minute.
 */
export interface AccountJson {
  address?: string
  is_witness?: boolean
  owner_permission?: PermissionJson
  witness_permission?: PermissionJson
  active_permission?: PermissionJson[]
}

/** The value of an AccountPermissionUpdateContract: `transaction.raw_data.contract[0].parameter.value`. */
export interface PermissionUpdateJson {
  owner_address?: string
  owner?: PermissionJson
  witness?: PermissionJson
  actives?: PermissionJson[]
}

export type PermissionSource = AccountJson | PermissionUpdateJson

export interface PermissionInfo {
  id: number
  type: 'owner' | 'witness' | 'active'
  name: string
  threshold: number
  keys: { address: string; weight: number }[]
  /** Active permissions only: the contract types it may sign. */
  operations?: ContractName[]
  /** Active permissions only: allowed bits that this version has no name for. */
  unknownBits?: number[]
}

export interface ParsedSource {
  kind: 'account' | 'update'
  isWitness: boolean
  permissions: PermissionInfo[]
}

function toInteger(value: Integer | undefined, field: string): number {
  const number = Number(value ?? 0)
  if (!Number.isSafeInteger(number)) {
    throw new RangeError(`${field} is not an integer that JavaScript can hold exactly: ${String(value)}`)
  }
  return number
}

function readPermission(json: PermissionJson, type: PermissionInfo['type'], id: number): PermissionInfo {
  const permission: PermissionInfo = {
    id,
    type,
    name: json.permission_name ?? '',
    threshold: toInteger(json.threshold, 'threshold'),
    keys: (json.keys ?? []).map(({ address, weight }) => {
      addressToHex(address)
      return { address, weight: toInteger(weight, 'weight') }
    }),
  }
  if (type === 'active') {
    const { names, unknownBits } = decodeOperations(json.operations as string)
    permission.operations = names
    permission.unknownBits = unknownBits
  } else if (json.operations) {
    throw new TypeError(`operations belong to active permissions only, not to the ${type} permission`)
  }
  return permission
}

export function parseSource(source: PermissionSource): ParsedSource {
  if (typeof source !== 'object' || source === null) throw new TypeError('Expected the JSON of an account')

  if ('owner_address' in source || 'owner' in source || 'actives' in source) {
    const { owner, witness, actives } = source as PermissionUpdateJson
    const permissions: PermissionInfo[] = []
    if (owner) permissions.push(readPermission(owner, 'owner', 0))
    if (witness) permissions.push(readPermission(witness, 'witness', 1))
    // java-tron ignores the ids in an update and numbers the active permissions by position, from 2.
    ;(actives ?? []).filter(Boolean).forEach((active, index) => permissions.push(readPermission(active, 'active', index + 2)))
    return { kind: 'update', isWitness: Boolean(witness), permissions }
  }

  const account = source as AccountJson
  if (!account.address) {
    const fields = Object.keys(account)
    throw new TypeError(
      fields.length === 0
        ? 'The account JSON has no address. getaccount answers {} for an address that does not exist on the chain yet.'
        : `This is not the JSON of an account: it has no address, only ${fields.slice(0, 5).join(', ')}. The node may have answered with an error.`,
    )
  }
  // An account without a stored owner permission is controlled by its own address.
  const owner = account.owner_permission ?? {
    permission_name: 'owner',
    threshold: 1,
    keys: [{ address: account.address, weight: 1 }],
  }
  const permissions = [readPermission(owner, 'owner', 0)]
  if (account.witness_permission) permissions.push(readPermission(account.witness_permission, 'witness', 1))
  ;(account.active_permission ?? []).forEach((active, index) =>
    permissions.push(readPermission(active, 'active', active.id ?? index + 2)),
  )
  return { kind: 'account', isWitness: Boolean(account.is_witness || account.witness_permission), permissions }
}

/**
 * The weight a key has in a permission. 0 means the network does not accept it as a signer.
 * If an address is listed twice, the first entry counts, as in java-tron.
 */
export function keyWeight(permission: PermissionInfo, addressHex: string): number {
  return permission.keys.find(({ address }) => addressToHex(address) === addressHex)?.weight ?? 0
}

export function reachesThreshold(permission: PermissionInfo, addressesHex: Iterable<string>): boolean {
  let total = 0n
  for (const address of new Set(addressesHex)) total += BigInt(keyWeight(permission, address))
  return total >= BigInt(permission.threshold)
}

/**
 * The permissions of an account, or of an update that is not sent yet, in readable form.
 * An old account or a contract that stores no permissions has only its owner permission.
 */
export function describePermissions(source: PermissionSource): PermissionInfo[] {
  return parseSource(source).permissions
}
