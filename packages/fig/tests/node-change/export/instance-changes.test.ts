import { expect, test } from 'bun:test'

import { recordsOf } from '#fig-tests/helpers/records'
import { symbolDataOf, type SymbolOverride } from '#fig/instance-overrides/types'

import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

type Changes = Partial<Pick<SceneNode, 'type'>> & Partial<SceneNode>

const keyed = (localID: number) => ({ guidPath: { guids: [{ sessionID: 2, localID }] } })

/**
 * The overrides written for an instance, once the layers in it have been changed. The first layer
 * of its component goes by key 2:20 in the file, the next by 2:21.
 */
function overridesFor(
  layers: Array<{ type: SceneNode['type']; drawn: Changes; changed: Changes }>,
  { scale = 1, saved = [] }: { scale?: number; saved?: SymbolOverride[] } = {}
) {
  const graph = new SceneGraph()
  const [{ id: pageId }] = graph.getPages()
  const component = graph.createNode('COMPONENT', pageId)
  for (const [index, { type, drawn }] of layers.entries())
    graph.createNode(type, component.id, { overrideKey: `2:${20 + index}`, ...drawn })
  const instance = graph.createInstance(component.id, pageId)
  if (!instance) throw new Error('The component has no instance')

  const descendants = new Map<string, Map<string, unknown>>()
  for (const [index, { id }] of graph.getChildren(instance.id).entries()) {
    const { changed } = layers[index]
    graph.updateNode(id, changed)
    descendants.set(id, new Map(Object.entries(changed)))
  }
  const { source } = instance
  graph.updateNode(instance.id, {
    componentScale: scale,
    instanceOverrides: { self: new Map(), descendants },
    source: { ...source, fig: { ...source.fig, symbolOverrides: saved } }
  })
  return symbolDataOf(recordsOf(graph, instance.id)[0])?.symbolOverrides
}

test('text changed in an instance takes the place of what the file had, and of nothing else', () => {
  const stale = { ...keyed(20), textData: { characters: 'Stale' }, opacity: 0.5 }
  const label = {
    type: 'TEXT' as const,
    drawn: { text: 'Default' },
    changed: { text: 'Edited' }
  }
  // Figma saves the lines of a text with it.
  const textData = { characters: 'Edited', lines: [{ lineType: 'PLAIN' }] }
  expect<unknown>(overridesFor([label], { saved: [stale] })).toEqual([{ ...stale, textData }])
})

test('a style on some letters is written with all of them, as Figma does', () => {
  const styleRuns = [{ start: 0, length: 5, style: { fontSize: 30 } }]
  const [override] =
    overridesFor([
      {
        type: 'TEXT',
        drawn: { text: 'Hello world', fontSize: 12 },
        changed: { styleRuns }
      }
    ]) ?? []
  expect(override.textData).toMatchObject({
    characters: 'Hello world',
    // Style 0 is that of the layer.
    characterStyleIDs: [...'Hello world'].map((_letter, index) => (index < 5 ? 1 : 0)),
    styleOverrideTable: [{ styleID: 1, fontSize: 30 }]
  })
})

test('sizes in an instance at twice the scale are written as they are in the component', () => {
  const box = {
    type: 'RECTANGLE' as const,
    drawn: { strokeWeight: 2 },
    changed: { strokeWeight: 8, strokeAlign: 'CENTER' as const, cornerSmoothing: 0.6 }
  }
  const text = {
    type: 'TEXT' as const,
    drawn: { text: 'A', lineHeight: 30 },
    changed: { lineHeight: null, letterSpacing: 4 }
  }
  const saved = [{ ...keyed(20), strokeWeight: 1 }]
  expect<unknown>(overridesFor([box, text], { scale: 2, saved })).toEqual([
    // Centred is also what Figma takes a missing alignment for, so it has to be said.
    { ...keyed(20), strokeWeight: 4, strokeAlign: 'CENTER', cornerSmoothing: 0.6 },
    {
      ...keyed(21),
      lineHeight: { value: 100, units: 'PERCENT' },
      letterSpacing: { value: 2, units: 'PIXELS' }
    }
  ])
})
