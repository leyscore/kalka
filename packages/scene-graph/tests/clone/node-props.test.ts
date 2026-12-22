import { describe, expect, test } from 'bun:test'

import {
  type Fill,
  getInstanceOverride,
  type SceneNode,
  setInstanceOverride
} from '@kalka/scene-graph'
import { cloneNodeProps } from '@kalka/scene-graph/copy'

import { getNodeOrThrow } from '../helpers/assert'
import { box, component, stage } from '../helpers/stage'

const paint = (r: number): Fill => ({
  type: 'SOLID',
  color: { r, g: 0, b: 0, a: 1 },
  opacity: 1,
  visible: true
})

const still = { x: 0, y: 0 }

/** A layer with a value in every field that holds an object, as an import could make it. */
const RICH: Partial<SceneNode> = {
  fills: [paint(1)],
  boundVariables: { 'fills/0/color': 'v1' },
  instanceOverrides: { self: new Map(), descendants: new Map() },
  vectorNetwork: {
    vertices: [still, { x: 100, y: 50 }],
    segments: [{ start: 0, end: 1, tangentStart: still, tangentEnd: still }],
    regions: [{ windingRule: 'NONZERO', loops: [[0]] }]
  },
  source: {
    format: 'fig',
    id: '1:42',
    orderKey: 'a',
    editedFields: [],
    fig: {
      rawSize: { x: 100, y: 40 },
      rawTransform: null,
      rawNodeFields: { nested: { kept: true } },
      layout: null,
      symbolOverrides: [],
      componentPropAssignments: [],
      derivedSymbolData: [],
      derivedSymbolDataLayoutVersion: 1,
      uniformScaleFactor: 1
    }
  },
  textPicture: new Uint8Array([1, 2, 3]),
  derivedTextGlyphs: [{ commandsBlob: new Uint8Array([4, 5]), x: 0, y: 0, fontSize: 12 }],
  gridPosition: { column: 1, row: 1, columnSpan: 1, rowSpan: 1 }
}

/** The paths to the objects that two values share. */
function shared(a: unknown, b: unknown, path = ''): string[] {
  if (typeof a !== 'object' || a === null) return []
  if (a === b) return [path]
  const inB = new Map<string, unknown>(typeof b === 'object' && b ? Object.entries(b) : [])
  return Object.entries(a).flatMap(([key, value]) => shared(value, inB.get(key), `${path}/${key}`))
}

describe('a copied layer', () => {
  test('has equal fields, and shares no object with the original at any depth', () => {
    const s = stage(box('Rich', RICH))
    const original = s.layer('Rich')
    const { id: _, parentId: __, childIds: ___, ...copy } = cloneNodeProps(original, null)

    expect(shared(copy, original)).toEqual([])
    const { vectorNetwork, textPicture, derivedTextGlyphs, fills, gridPosition } = original
    expect(copy).toMatchObject({ fills, vectorNetwork, derivedTextGlyphs, gridPosition })
    expect(copy.textPicture).toEqual(textPicture)
    expect(copy.source?.fig.rawNodeFields).toEqual({ nested: { kept: true } })
  })

  test('is made of a layer that lacks some lists', () => {
    const s = stage(box('Bare'))
    s.graph.setNodeFieldsRaw(s.id('Bare'), {
      componentPropertyDefinitions: undefined,
      symbolLinks: undefined,
      exportSettings: undefined,
      pluginData: undefined,
      pluginRelaunchData: undefined
    })
    expect(s.graph.cloneTree(s.id('Bare'), s.page)?.name).toBe('Bare')
  })

  test('made while a file opens shares what never changes, and has no source', () => {
    const original = stage(box('Rich', RICH)).layer('Rich')
    const copy = cloneNodeProps(original, original.id, 'fig-import')
    expect(copy.fills).toBe(original.fills)
    expect(copy.boundVariables).toEqual(original.boundVariables)
    expect(copy.boundVariables).not.toBe(original.boundVariables)
    expect(copy.source).toMatchObject({ format: null, fig: { rawNodeFields: {} } })
  })
})

test('a copied instance has values of its own for what it changed', () => {
  const s = stage(component('Button', {}, box('Fill', { fills: [paint(1)] })))
  const instance = s.instance('Button')
  const [{ id: changed }] = s.graph.getChildren(instance.id)
  setInstanceOverride(instance.instanceOverrides, instance.id, changed, 'fills', [paint(0.2)])

  const copy = getNodeOrThrow(s.graph, s.graph.cloneTree(instance.id, s.page)?.id ?? '')
  const valueIn = ({ instanceOverrides, id }: SceneNode, layer: string) =>
    getInstanceOverride(instanceOverrides, id, layer, 'fills')
  const own = [changed, ...copy.childIds].map((id) => valueIn(copy, id)).find(Boolean)
  expect(own).toEqual([paint(0.2)])
  expect(shared(own, valueIn(instance, changed))).toEqual([])
})
