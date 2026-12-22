import type { NodeChange } from '@kalka/kiwi/fig/codec'
import { guidToString } from '@kalka/kiwi/fig/guid'

import { idOf } from '../instance-overrides/source-index'

type Reference = NodeChange['variableSetID']

const UNVERSIONED = ''

/**
 * Finds the variables, styles and components of a file by what other records call them: a GUID,
 * or the key and version they have in a library. A key alone means the record without a version,
 * or else the only one there is.
 */
export function createResourceResolver(
  records: readonly NodeChange[]
): (reference: Reference) => string | undefined {
  /** The GUID of each version, by key. */
  const byKey = new Map<string, Map<string, string>>()
  for (const record of records) {
    const { key } = record
    const id = idOf(record)
    if (id === undefined || typeof key !== 'string') continue
    const version = typeof record.version === 'string' ? record.version : UNVERSIONED
    const versions = byKey.get(key) ?? new Map<string, string>()
    byKey.set(key, versions.set(version, versions.get(version) ?? id))
    if (versions.get(version) !== id)
      throw new Error(`Ambiguous resource ${key} version ${version}`)
  }
  return (reference) => {
    if (reference?.guid) return guidToString(reference.guid)
    const asset = reference?.assetRef
    const versions = asset && byKey.get(asset.key)
    if (!versions) return undefined
    if (asset.version) return versions.get(asset.version)
    const [only] = versions.values()
    return versions.get(UNVERSIONED) ?? (versions.size === 1 ? only : undefined)
  }
}
