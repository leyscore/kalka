import { describe, expect, test } from 'bun:test'

import { interpretInstance } from '#fig/instance-overrides/interpret'

import type { NodeChange } from '@kalka/kiwi/fig/codec'

import { oracle, records } from './fixtures/name-provenance.json'

// The records come from a file that Figma saved, and the oracle from Figma itself: the name of each
// instance, and whether it says that the name was changed there.
const { names, variants } = oracle

/** What a file says of the name of an instance, in the override that is for the instance. */
function savedName(id: string) {
  const record = records.find(({ guid }) => `${guid.sessionID}:${guid.localID}` === id)
  return record?.symbolData?.symbolOverrides.map((override) => override.name)
}

describe('the name of an instance', () => {
  test.each([...names.instances, ...variants.unrelated])('is "$name" for $id', (instance) => {
    expect(interpretInstance(records as NodeChange[], instance.id).properties.name).toBe(
      instance.name
    )
    // A name changed to what it was is saved as well.
    expect(savedName(instance.id)).toEqual(instance.overrides.length > 0 ? [instance.name] : [])
  })

  // The same two instances, when they showed a variant and then another component.
  test('is that of the component set for a variant, unless it was changed', () => {
    const set = records.find(({ guid }) => variants.set.endsWith(`:${guid.localID}`))
    expect(set).toMatchObject({ isStateGroup: true, name: 'Control' })
    const [plain, renamed] = variants.variant
    expect(plain.name).toBe('Control')
    expect(renamed.name).toBe('Custom')
  })
})
