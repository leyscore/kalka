import type { NodeType } from '@kalka/scene-graph'

import { REKA_PARTS, rekaRole, type RekaRole } from '../behaviours'

export interface DesignJSXElementDefinition {
  /** The name authors write, such as `ComponentSet`. */
  name: string
  /** The `TreeNode` type the name stands for, such as `component-set`. */
  runtimeType: string
  description: string
}

type LayerElement = readonly [name: string, type: string, layer: NodeType, description: string]

/** The elements that draw one layer each: how they are written and the layer they make. */
const LAYER_ELEMENTS: readonly LayerElement[] = [
  ['Frame', 'frame', 'FRAME', 'A frame or auto-layout container.'],
  ['Text', 'text', 'TEXT', 'A text layer.'],
  ['Rectangle', 'rectangle', 'RECTANGLE', 'A rectangle layer.'],
  ['Ellipse', 'ellipse', 'ELLIPSE', 'An ellipse layer.'],
  ['Line', 'line', 'LINE', 'A line layer.'],
  ['Star', 'star', 'STAR', 'A star layer.'],
  ['Polygon', 'polygon', 'POLYGON', 'A polygon layer.'],
  ['Vector', 'vector', 'VECTOR', 'A vector layer.'],
  ['Group', 'group', 'GROUP', 'A group of layers.'],
  ['Section', 'section', 'SECTION', 'A canvas section.'],
  ['Component', 'component', 'COMPONENT', 'A reusable component.'],
  ['ComponentSet', 'component-set', 'COMPONENT_SET', 'A component variant set.'],
  ['Instance', 'instance', 'INSTANCE', 'An instance of a component.']
]

/** HTML tag names and spellings that `renderTree` accepts beside the documented elements. */
const TOLERATED_TYPES: ReadonlyArray<readonly [layer: NodeType, types: string]> = [
  ['FRAME', 'view div main header footer nav article aside'],
  ['TEXT', 'span p h1 h2 h3 h4 h5 h6'],
  ['RECTANGLE', 'rect'],
  ['COMPONENT_SET', 'componentset']
]

const layerTypes = new Map<string, NodeType>([
  ...LAYER_ELEMENTS.map(([, type, layer]) => [type, layer] as const),
  ...TOLERATED_TYPES.flatMap(([layer, types]) =>
    types.split(' ').map((type) => [type, layer] as const)
  )
])

/** The layer an element type draws; undefined for an unknown one or one drawn another way. */
export function layerTypeOf(type: string): NodeType | undefined {
  return layerTypes.get(type)
}

/** The element types JSX can write in lowercase, without importing anything. */
export const INTRINSIC_ELEMENTS: readonly string[] = LAYER_ELEMENTS.map(([, type]) => type)

function describeRekaPart(namespace: string, part: string, role: RekaRole | undefined): string {
  if (role && 'behavesAs' in role)
    return `A main component that behaves as Reka UI's ${namespace} ${part}.`
  if (role && 'shows' in role) return `The text layer of a ${namespace}'s text property.`
  return `The ${namespace} ${part}, drawn by a slot of its component.`
}

function* elementDefinitions(): Generator<DesignJSXElementDefinition> {
  for (const [name, runtimeType, , description] of LAYER_ELEMENTS)
    yield { name, runtimeType, description }
  yield { name: 'View', runtimeType: 'frame', description: 'An alias for Frame.' }
  yield { name: 'Rect', runtimeType: 'rectangle', description: 'An alias for Rectangle.' }
  yield { name: 'Icon', runtimeType: 'icon', description: 'An Iconify icon.' }
  for (const [namespace, parts] of Object.entries(REKA_PARTS)) {
    for (const part of Object.keys(parts)) {
      // Reka parts keep their dotted name as their type.
      const name = `${namespace}.${part}`
      const description = describeRekaPart(namespace, part, rekaRole(name))
      yield { name, runtimeType: name, description }
    }
  }
}

/** Every element authors can write, as completion, the sandbox, and the reference list them. */
export const DESIGN_JSX_ELEMENTS: DesignJSXElementDefinition[] = [...elementDefinitions()]
