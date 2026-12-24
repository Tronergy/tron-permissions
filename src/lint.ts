import { addressToHex } from './address.js'
import { CONTRACT_TYPES } from './contract-types.js'
import type { ContractName } from './operations.js'
import { keyWeight, parseSource, reachesThreshold, type PermissionInfo, type PermissionSource } from './permissions.js'

export type LintCode =
  | 'threshold_unreachable'
  | 'you_lose_owner'
  | 'permission_removed'
  | 'can_change_permissions'
  | 'broad_rights'
  | 'duplicate_key'
  | 'unknown_operation'
  | 'too_many_keys'
  | 'invalid_update'

export interface LintIssue {
  level: 'error' | 'warning'
  code: LintCode
  message: string
  /** The permission the problem is in: 0 owner, 1 witness, 2 and up active. */
  permissionId: number
}

export interface LintOptions {
  /** The account as it is now. Finds permissions that the update removes. */
  before?: PermissionSource
  /** Addresses whose private keys you hold. Finds an update that locks you out. */
  myAddresses?: readonly string[]
}

// TOTAL_SIGN_NUM in DynamicPropertiesStore.java and the count check in AccountPermissionUpdateActuator.java
const MAX_KEYS = 5
const MAX_ACTIVE_PERMISSIONS = 8
const MAX_NAME_LENGTH = 32

// Named in java-tron, but mainnet answered "isn't a validate ContractType" on 2026-12-24. test/live.test.mjs repeats the check.
const REFUSED_ON_MAINNET: readonly ContractName[] = [
  'ShieldedTransferContract',
  'MarketSellAssetContract',
  'MarketCancelOrderContract',
]

const title = ({ id, type, name }: PermissionInfo) =>
  type === 'active' ? `Active permission ${id}${name ? ` "${name}"` : ''}` : `The ${type} permission`

/** True if some set of keys can use the active permission but cannot act as owner. */
function usableWithoutOwner(active: PermissionInfo, owner: PermissionInfo | undefined): boolean {
  const addresses = active.keys.map(({ address }) => addressToHex(address))
  if (!reachesThreshold(active, addresses)) return false
  if (!owner || addresses.length > MAX_KEYS) return true
  for (let mask = 1; mask < 1 << addresses.length; mask++) {
    const signers = addresses.filter((_, index) => mask & (1 << index))
    if (reachesThreshold(active, signers) && !reachesThreshold(owner, signers)) return true
  }
  return false
}

/**
 * Known problems in a permission update, or in the permissions an account has now.
 * An empty list means "no known problem found". It does not mean the update is safe.
 */
export function lintPermissions(after: PermissionSource, options: LintOptions = {}): LintIssue[] {
  const next = parseSource(after)
  // Not `options.before &&`: a null from a failed read must throw, not switch the checks off.
  const old = options.before === undefined ? undefined : parseSource(options.before)
  const issues: LintIssue[] = []
  const report = (level: LintIssue['level'], code: LintCode, permissionId: number, message: string) =>
    issues.push({ level, code, message, permissionId })

  const owner = next.permissions.find(({ type }) => type === 'owner')
  const witness = next.permissions.find(({ type }) => type === 'witness')
  const actives = next.permissions.filter(({ type }) => type === 'active')
  const missing = new Set<number>()

  if (next.kind === 'update') {
    if (!owner) {
      missing.add(0)
      report('error', 'permission_removed', 0, 'The update has no owner permission. An update replaces every permission, and the network refuses one without an owner.')
    }
    if (actives.length === 0) {
      missing.add(2)
      report('error', 'permission_removed', 2, 'The update has no active permission. The network refuses that: at least one must stay. To make it useless, allow no operations: encodeOperations([]).')
    }
    if (old?.kind === 'account') {
      if (old.isWitness && !witness) {
        missing.add(1)
        report('error', 'permission_removed', 1, 'The account is a witness, but the update has no witness permission. The network refuses that.')
      }
      if (!old.isWitness && witness) {
        report('error', 'invalid_update', 1, 'The account is not a witness, so the network refuses an update with a witness permission.')
      }
    }
  }

  for (const permission of old?.permissions ?? []) {
    if (missing.has(permission.id) || next.permissions.some(({ id }) => id === permission.id)) continue
    report('warning', 'permission_removed', permission.id, `${title(permission)} is gone after this update. Transactions that use permission id ${permission.id} will be refused.`)
  }

  if (actives.length > MAX_ACTIVE_PERMISSIONS) {
    report('error', 'invalid_update', actives[MAX_ACTIVE_PERMISSIONS]!.id, `There are ${actives.length} active permissions. The network allows ${MAX_ACTIVE_PERMISSIONS}.`)
  }

  for (const permission of next.permissions) {
    const { id, keys, name, threshold, type } = permission
    const addresses = keys.map(({ address }) => addressToHex(address))
    const refuse = (reason: string) => report('error', 'invalid_update', id, `${title(permission)} ${reason}. The network refuses that.`)

    if (keys.length === 0) refuse('has no keys')
    if (keys.length > MAX_KEYS) report('error', 'too_many_keys', id, `${title(permission)} has ${keys.length} keys. The network allows ${MAX_KEYS}.`)
    if (type === 'witness' && keys.length > 1) refuse('has more than one key')
    if (name.length > MAX_NAME_LENGTH) refuse(`has a name longer than ${MAX_NAME_LENGTH} characters`)
    if (threshold <= 0) refuse('has a threshold below 1')
    for (const { address, weight } of keys) if (weight <= 0) refuse(`gives ${address} a weight below 1`)
    keys.forEach(({ address }, index) => {
      if (addresses.indexOf(addresses[index]!) !== index) {
        report('error', 'duplicate_key', id, `${title(permission)} lists ${address} more than once. The network refuses that.`)
      }
    })
    if (keys.length > 0 && !reachesThreshold(permission, addresses)) {
      report('error', 'threshold_unreachable', id, `${title(permission)} needs a weight of ${threshold}, but all its keys together have less. Nobody could use it, and the network refuses the update.`)
    }
  }

  if (owner) {
    const mine = (options.myAddresses ?? old?.permissions.find(({ type }) => type === 'owner')?.keys.map(({ address }) => address))?.map(addressToHex)
    const who = options.myAddresses ? 'Your addresses' : 'The current owner keys'
    if (mine && !mine.some((address) => keyWeight(owner, address) > 0)) {
      report('error', 'you_lose_owner', 0, `${who} are not in the new owner permission. Only its keys can undo this update.`)
    } else if (mine && !reachesThreshold(owner, mine)) {
      report('warning', 'you_lose_owner', 0, `${who} do not reach the owner threshold of ${owner.threshold} without other signers.`)
    }
    const others = owner.keys.map(({ address }) => addressToHex(address)).filter((address) => !mine?.includes(address))
    const oldOwner = old?.permissions.find(({ type }) => type === 'owner')
    const couldBefore = oldOwner !== undefined && reachesThreshold(oldOwner, others)
    if (mine?.some((address) => keyWeight(owner, address) > 0) && others.length > 0 && reachesThreshold(owner, others) && !couldBefore) {
      const list = owner.keys.filter(({ address }) => others.includes(addressToHex(address))).map(({ address }) => address).join(', ')
      report('warning', 'can_change_permissions', 0, `${list} can act as owner without ${options.myAddresses ? 'your addresses' : 'the current owner keys'}, replace every key and take the account.`)
    }
  }

  for (const active of actives) {
    const operations = active.operations ?? []
    const others = usableWithoutOwner(active, owner)
    if (operations.includes('AccountPermissionUpdateContract')) {
      report(others ? 'error' : 'warning', 'can_change_permissions', active.id, `${title(active)} allows AccountPermissionUpdateContract${others ? ', so keys that are not the owner can replace the owner and take the account' : ''}.`)
    }
    if (others && operations.includes('TriggerSmartContract')) {
      report('warning', 'broad_rights', active.id, `${title(active)} lets keys that are not the owner call any contract, so they can move all tokens and TRX. A permission cannot be limited to one contract or amount.`)
    }
    if (active.unknownBits?.length) {
      report('error', 'unknown_operation', active.id, `${title(active)} sets bits without a known contract type: ${active.unknownBits.join(', ')}. The network refuses bits it does not know.`)
    }
    const refused = operations.filter((name) => REFUSED_ON_MAINNET.includes(name))
    if (refused.length) {
      report('warning', 'unknown_operation', active.id, `${title(active)} allows ${refused.map((name) => `${name} (${CONTRACT_TYPES[name]})`).join(', ')}. Mainnet refused these on 2026-12-24, test networks may accept them.`)
    }
  }
  return issues
}
