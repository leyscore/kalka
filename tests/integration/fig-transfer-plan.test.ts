import { describe, expect, test } from 'bun:test'

import { toUint8Array } from 'js-base64'
import * as v from 'valibot'

import { materializeFigFragment } from '@kalka/fig'
import { applyGraphTransfer, prepareGraphTransfer, SceneGraph } from '@kalka/scene-graph'

import { readFixtureObject } from '#tests/helpers/fig/fixtures'

/** What a copy in Figma puts on the clipboard: layers bound to variables, inside instances. */
const Copied = v.object({
  nodeChanges: v.array(v.record(v.string(), v.unknown())),
  blobs: v.array(v.pipe(v.string(), v.transform(toUint8Array)))
})
const copied = v.parse(Copied, readFixtureObject('nested-binding-ownership-records.json'))

/** An empty document, and the plan to paste the copied layers on its first page. */
function planPaste() {
  const { graph, rootIds, dependencyPageIds } = materializeFigFragment(
    copied.nodeChanges,
    copied.blobs
  )
  const document = new SceneGraph()
  const untouched = [...document.nodes.keys()]
  const [{ id: parentId }] = document.getPages()
  const plan = prepareGraphTransfer({
    source: graph,
    rootIds,
    dependencyPageIds,
    target: document,
    parentId
  })
  return { document, untouched, rootIds, plan }
}

describe('pasting layers copied in Figma', () => {
  test('is planned in full before the document changes', () => {
    const { document, untouched, rootIds, plan } = planPaste()
    expect([...document.nodes.keys()]).toEqual(untouched)
    expect(plan.rootIds).toHaveLength(rootIds.length)
    expect(plan.nodes.length).toBeGreaterThan(plan.rootIds.length)
    expect(plan.variables).not.toBeEmpty()

    // Every instance comes with its component.
    const planned = new Set(plan.nodes.map(({ id }) => id))
    const components = plan.nodes.flatMap(({ props }) => props.componentId ?? [])
    expect(components).not.toBeEmpty()
    expect(components.filter((id) => !planned.has(id))).toEqual([])
  })

  test('puts each layer, component and variable where the plan has it', () => {
    const { document, plan } = planPaste()
    applyGraphTransfer(document, plan)
    for (const id of plan.rootIds) expect(document.hasNode(id)).toBe(true)
    for (const { id, parentId } of plan.nodes) {
      const layer = document.getNode(id)
      expect(layer?.parentId).toBe(parentId)
      if (layer?.componentId) expect(document.hasNode(layer.componentId)).toBe(true)
    }
    expect(document.variables.size).toBe(plan.variables.length)
    expect(document.activeMode).toEqual(plan.activeModes)
  })
})
