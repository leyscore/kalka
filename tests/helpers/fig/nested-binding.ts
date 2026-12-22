import { symbolOverridesOf } from '@kalka/fig/instance-overrides'
import type { NodeChange } from '@kalka/kiwi/fig/codec'

import records from '#tests/fixtures/nested-binding-ownership-records.json' with { type: 'json' }
import { expectDefined } from '#tests/helpers/assert'

/** The captured records, where the placed owner 293733:8 no longer says what its overrides bind. */
export function inheritedNestedBindingRecords(): NodeChange[] {
  const all = structuredClone(records.nodeChanges) as NodeChange[]
  const isOwner = ({ guid }: NodeChange) => guid?.sessionID === 293733 && guid.localID === 8
  const owner = expectDefined(all.find(isOwner), 'placed owner')
  symbolOverridesOf(owner).forEach((override) =>
    Reflect.deleteProperty(override, 'parameterConsumptionMap')
  )
  return all
}
