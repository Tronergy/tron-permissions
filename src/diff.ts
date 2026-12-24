import { addressToHex } from './address.js'
import type { ContractName } from './operations.js'
import { describePermissions, type PermissionInfo, type PermissionSource } from './permissions.js'

type On = { permissionId: number }

export type Change = On &
  (
    | { change: 'permission_added' | 'permission_removed'; permission: PermissionInfo }
    | { change: 'name_changed'; before: string; after: string }
    | { change: 'threshold_changed'; before: number; after: number }
    | { change: 'key_added' | 'key_removed'; address: string; weight: number }
    | { change: 'key_weight_changed'; address: string; before: number; after: number }
    /** A number is a bit that this version has no name for. */
    | { change: 'operation_added' | 'operation_removed'; operation: ContractName | number }
  )

const operationsOf = ({ operations = [], unknownBits = [] }: PermissionInfo) => [...operations, ...unknownBits]

function comparePermission(before: PermissionInfo, after: PermissionInfo): Change[] {
  const permissionId = after.id
  const changes: Change[] = []
  if (before.name !== after.name) {
    changes.push({ permissionId, change: 'name_changed', before: before.name, after: after.name })
  }
  if (before.threshold !== after.threshold) {
    changes.push({ permissionId, change: 'threshold_changed', before: before.threshold, after: after.threshold })
  }
  const keysBefore = new Map(before.keys.map((key) => [addressToHex(key.address), key]))
  const keysAfter = new Map(after.keys.map((key) => [addressToHex(key.address), key]))
  for (const [hex, key] of keysBefore) {
    if (!keysAfter.has(hex)) changes.push({ permissionId, change: 'key_removed', ...key })
  }
  for (const [hex, key] of keysAfter) {
    const old = keysBefore.get(hex)
    if (!old) changes.push({ permissionId, change: 'key_added', ...key })
    else if (old.weight !== key.weight) {
      changes.push({
        permissionId,
        change: 'key_weight_changed',
        address: key.address,
        before: old.weight,
        after: key.weight,
      })
    }
  }
  const operationsBefore = operationsOf(before)
  const operationsAfter = operationsOf(after)
  for (const operation of operationsBefore) {
    if (!operationsAfter.includes(operation)) changes.push({ permissionId, change: 'operation_removed', operation })
  }
  for (const operation of operationsAfter) {
    if (!operationsBefore.includes(operation)) changes.push({ permissionId, change: 'operation_added', operation })
  }
  return changes
}

/**
 * What an update changes. Permissions are compared by id, because a transaction names the id.
 * If you delete one active permission, the ones after it move to a lower id and show up as changed.
 */
export function diffPermissions(before: PermissionSource, after: PermissionSource): Change[] {
  const old = new Map(describePermissions(before).map((permission) => [permission.id, permission]))
  const next = new Map(describePermissions(after).map((permission) => [permission.id, permission]))
  const changes: Change[] = []
  for (const [permissionId, permission] of old) {
    const replacement = next.get(permissionId)
    if (replacement) changes.push(...comparePermission(permission, replacement))
    else changes.push({ permissionId, change: 'permission_removed', permission })
  }
  for (const [permissionId, permission] of next) {
    if (!old.has(permissionId)) changes.push({ permissionId, change: 'permission_added', permission })
  }
  return changes
}
