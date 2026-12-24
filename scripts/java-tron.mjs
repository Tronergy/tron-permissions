export const JAVA_TRON_VERSION = 'GreatVoyage-v4.8.3'
export const JAVA_TRON_COMMIT = 'd0c6f76fc811345e82d0567b61f4528156345ab5'

export async function fetchContractTypes(ref) {
  const url = `https://raw.githubusercontent.com/tronprotocol/java-tron/${ref}/protocol/src/main/protos/core/Tron.proto`
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url} answered ${response.status}`)
  const body = (await response.text()).match(/enum ContractType \{([^}]*)\}/)?.[1]
  if (!body) throw new Error('No ContractType enum found in Tron.proto')
  const entries = [...body.replace(/\/\/.*$/gm, '').matchAll(/(\w+)\s*=\s*(\d+)\s*;/g)]
  return Object.fromEntries(entries.map(([, name, id]) => [name, Number(id)]))
}
