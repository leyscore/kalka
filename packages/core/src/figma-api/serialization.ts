import { pick } from 'es-toolkit/object'

import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

type JSONObject = Record<string, unknown>

const IDENTITY = ['id', 'type', 'name', 'x', 'y', 'width', 'height'] as const

const FONT = ['fontFamily', 'fontSize', 'fontWeight', 'italic'] as const
const FLOW = [
  'textAlignHorizontal',
  'textAlignVertical',
  'textAutoResize',
  'textDirection'
] as const
const TYPOGRAPHY = [...FONT, ...FLOW] as const

/** The fields `names` of a layer that hold something else than `usual`. */
function unusual(node: SceneNode, usual: Partial<Record<keyof SceneNode, unknown>>): JSONObject {
  const fields = Object.entries(usual).map(([name, value]) => {
    const current: unknown = Reflect.get(node, name)
    return { name, current, isUsual: (current ?? null) === value }
  })
  return Object.fromEntries(
    fields.flatMap(({ name, current, isUsual }) => (isUsual ? [] : [[name, current]]))
  )
}

/** The lists `names` of a layer that are not empty. */
function filled(node: SceneNode, ...names: Array<'effects' | 'fills' | 'strokes'>): JSONObject {
  return Object.fromEntries(
    names.flatMap((name) => (node[name].length > 0 ? [[name, node[name]]] : []))
  )
}

function typography(node: SceneNode): JSONObject {
  return {
    ...pick(node, TYPOGRAPHY),
    ...unusual(node, {
      lineHeight: null,
      letterSpacing: 0,
      textCase: 'ORIGINAL',
      textDecoration: 'NONE',
      maxLines: null
    })
  }
}

/** The variable behind each bound field, with the value it has in its default mode. */
function bindings(scene: SceneGraph, { boundVariables }: SceneNode): JSONObject {
  const bound = Object.entries(boundVariables).map(([field, variableId]) => {
    const variable = scene.variables.get(variableId)
    const variableName = variable?.name ?? variableId
    const resolvedValue = variable && scene.resolveVariable(variableId)
    return [field, { variableId, variableName, resolvedValue }]
  })
  return bound.length > 0 ? { boundVariables: Object.fromEntries(bound) } : {}
}

/**
 * A layer as plain data, leaving out what has its usual value. Layers deeper than `maxDepth`
 * below the first are only counted; without it the whole tree is there.
 */
export function layerJSON(
  scene: SceneGraph,
  layerId: string,
  maxDepth?: number,
  depth = 0
): JSONObject {
  const node = scene.getNode(layerId)
  if (!node) return { id: layerId, removed: true }

  const { id, type, cornerRadius } = node
  const { layoutMode, layoutDirection, itemSpacing } = node
  const inside = scene.getChildren(id)
  const tooDeep = maxDepth !== undefined && depth >= maxDepth
  const children = tooDeep
    ? { childCount: inside.length }
    : { children: inside.map((child) => layerJSON(scene, child.id, maxDepth, depth + 1)) }

  return {
    ...pick(node, IDENTITY),
    ...filled(node, 'fills', 'strokes', 'effects'),
    ...unusual(node, { opacity: 1 }),
    ...(cornerRadius > 0 && { cornerRadius }),
    ...(!node.visible && { visible: false }),
    ...(node.text && { characters: node.text }),
    ...(type === 'TEXT' && typography(node)),
    ...(layoutMode !== 'NONE' && { layoutMode, layoutDirection, itemSpacing }),
    ...bindings(scene, node),
    ...(inside.length > 0 && children)
  }
}
