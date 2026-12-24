import { addressToHex } from './address.js'
import { CONTRACT_TYPES } from './contract-types.js'
import { contractTypeId, type ContractName } from './operations.js'
import { describePermissions, keyWeight, reachesThreshold, type AccountJson, type PermissionInfo, type PermissionSource } from './permissions.js'

export interface DiagnoseInput {
  account: PermissionSource
  /** One address per signature, recovered from the exact transaction you send. */
  signerAddresses: readonly string[]
  /** `transaction.raw_data.contract[0].type` */
  contractType: ContractName
  /** `transaction.raw_data.contract[0].Permission_id`. Missing means 0, the owner permission. */
  permissionId?: number
}

export type DiagnoseReason =
  | 'ok'
  | 'signer_not_in_permission'
  | 'operation_not_allowed'
  | 'weight_too_low'
  | 'wrong_permission_id'
  | 'signed_twice'

export interface Diagnosis {
  ok: boolean
  reason: DiagnoseReason
  /** Permission ids that these signers can use for this contract type, without more signatures. */
  usablePermissionIds: number[]
  /** What to do next. Missing if `ok` is true. */
  hint?: string
}

function check(permission: PermissionInfo | undefined, signers: string[], contractType: ContractName): DiagnoseReason {
  // The order of the checks is the order in java-tron: TransactionCapsule.validateSignature.
  if (!permission || permission.type === 'witness') return 'wrong_permission_id'
  if (permission.type === 'active' && !permission.operations?.includes(contractType)) return 'operation_not_allowed'
  if (signers.some((signer) => keyWeight(permission, signer) === 0)) return 'signer_not_in_permission'
  if (new Set(signers).size !== signers.length) return 'signed_twice'
  return signers.length > 0 && reachesThreshold(permission, signers) ? 'ok' : 'weight_too_low'
}

/** Why the network refuses the signatures of a transaction, and which permission id would work. */
export function diagnoseSigner({ account, signerAddresses, contractType, permissionId = 0 }: DiagnoseInput): Diagnosis {
  contractTypeId(contractType)
  const permissions = describePermissions(account)
  const signers = signerAddresses.map(addressToHex)
  const permission = permissions.find(({ id }) => id === permissionId)
  const reason = check(permission, signers, contractType)
  const usablePermissionIds = permissions
    .filter((candidate) => check(candidate, signers, contractType) === 'ok')
    .map(({ id }) => id)
  if (reason === 'ok') return { ok: true, reason, usablePermissionIds }

  const strangers = signerAddresses.filter((_, index) =>
    permissions.every((candidate) => candidate.type === 'witness' || keyWeight(candidate, signers[index]!) === 0),
  )
  const hints: Record<Exclude<DiagnoseReason, 'ok'>, string> = {
    wrong_permission_id: `The account has no owner or active permission with id ${permissionId}.`,
    operation_not_allowed: `Permission ${permissionId} does not allow ${contractType} (${CONTRACT_TYPES[contractType]}).`,
    signer_not_in_permission: `A signer is not a key of permission ${permissionId}.`,
    signed_twice: 'The same key signed twice. The network refuses that.',
    weight_too_low: `The signatures do not reach the threshold of ${permission?.threshold}. More keys of permission ${permissionId} must sign the same transaction.`,
  }
  let hint = hints[reason]
  if (strangers.length > 0) {
    const self = 'owner_address' in account ? account.owner_address : (account as AccountJson).address
    hint += ` ${strangers.join(', ')} is in no owner or active permission of this account.`
    hint +=
      self && strangers.every((stranger) => addressToHex(stranger) === addressToHex(self))
        ? ' It is the address of the account itself: its permissions were changed, and its own key cannot sign for it any more.'
        : ' Either the wrong key signed, or the signed bytes differ from the bytes you send: then a random address comes out. Compare the txID you signed with the SHA-256 of raw_data_hex and with the txid in the answer of the node.'
  } else if (usablePermissionIds.length > 0) {
    hint += ` These signers can use permission id ${usablePermissionIds.join(' or ')}. The id is part of the signed bytes, so build the transaction again with that id and sign again.`
  }
  return { ok: false, reason, usablePermissionIds, hint }
}
