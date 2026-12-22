import { beforeAll, describe, expect, test } from 'bun:test'

import { bufferOf } from '#core-tests/helpers/fig/file'
import { readFixtureArrayBuffer } from '#core-tests/helpers/fig/fixtures'

import { exportFigFile, parseFigFile } from '@kalka/core/io'
import { parseFigBuffer } from '@kalka/fig'
import type { NodeChange } from '@kalka/kiwi/fig/codec'
import { slotPropertyId, type SceneGraph } from '@kalka/scene-graph'

import { releaseFigPopulationWorker } from '#core/kiwi/fig/population/client'

/** The fields of a record that are about slots, which the codec has no types for. */
interface SlotFields {
  isSlotContent?: boolean
  componentPropDefs?: { type?: string; slotPropConfig?: unknown }[]
  componentPropAssignments?: { varValue?: { dataType?: string } }[]
  parameterConsumptionMap?: { entries?: { variableField?: string }[] }
}

const slotFieldsOf = (record: NodeChange) => record as NodeChange & SlotFields

/** What is in the slot of each instance on the page, as paths of layer names. */
function slotContents(graph: SceneGraph): Map<string, string[]> {
  const page = graph.getPages().find(({ name }) => name === 'Slots fixture')
  const pathsIn = (id: string): string[] =>
    graph
      .getChildren(id)
      .flatMap(({ id: child, name }) => [name, ...pathsIn(child).map((path) => `${name}/${path}`)])
  const contents = new Map<string, string[]>()
  for (const { id, name, type } of graph.getChildren(page?.id ?? '')) {
    const slot = graph.getChildren(id).find(slotPropertyId)
    if (type === 'INSTANCE' && slot) contents.set(name, pathsIn(slot.id))
  }
  return contents
}

describe('a file with slots, written from the document alone', () => {
  let opened: SceneGraph
  let saved: ArrayBuffer
  let records: ReturnType<typeof slotFieldsOf>[]

  beforeAll(async () => {
    const file = readFixtureArrayBuffer('slots.fig')
    opened = await parseFigFile(file.slice(0))
    // Otherwise the records of the file would be written again as they were.
    releaseFigPopulationWorker(opened)
    saved = bufferOf(await exportFigFile(opened))
    expect(Buffer.from(saved).equals(Buffer.from(file))).toBe(false)
    records = parseFigBuffer(saved).nodeChanges.map(slotFieldsOf)
  })

  test('has the same layers in the slot of every instance', async () => {
    const before = slotContents(opened)
    expect(before.get('A filled')).toEqual(['Added text', 'Added rectangle'])
    expect(slotContents(await parseFigFile(saved.slice(0)))).toEqual(before)
  })

  test('has the slot properties of components with their settings', () => {
    const slots = records
      .flatMap(({ componentPropDefs }) => componentPropDefs ?? [])
      .filter(({ type }) => type === 'SLOT')
    // Two cards, a list and a panel have one. So do the two variants of the panel, which Figma
    // would only point at the property of their set: Kalka writes any property of them in full.
    expect(slots).toHaveLength(6)
    expect(slots.filter(({ slotPropConfig }) => slotPropConfig)).toHaveLength(1)
  })

  test('has the frames that are slots tied to their property', () => {
    const tied = records.flatMap(({ name = '', parameterConsumptionMap }) =>
      (parameterConsumptionMap?.entries ?? []).some(
        ({ variableField }) => variableField === 'SLOT_CONTENT_ID'
      )
        ? name
        : []
    )
    expect(tied.toSorted()).toEqual(['Body', 'Content', 'Content', 'Content', 'Items'])
  })

  test('has what instances put in their slots on its internal page', () => {
    const contents = records.filter(({ isSlotContent }) => isSlotContent)
    const assigned = records
      .flatMap(({ componentPropAssignments }) => componentPropAssignments ?? [])
      .filter(({ varValue }) => varValue?.dataType === 'SLOT_CONTENT_ID')
    // An instance that was reset has none; one that was emptied has an empty one.
    expect(contents).toHaveLength(9)
    expect(assigned).toHaveLength(9)

    const internal = records.find(({ type, internalOnly }) => type === 'CANVAS' && internalOnly)
    expect(internal).toBeDefined()
    for (const { parentIndex, parameterConsumptionMap } of contents) {
      expect(parentIndex?.guid).toEqual(internal?.guid)
      expect(parameterConsumptionMap).toBeUndefined()
    }
  })
})
