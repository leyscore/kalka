import type { CapturedNode } from '#visual/document/node'
import { countBy, range, uniq } from 'es-toolkit'

type Field = Exclude<keyof CapturedNode, 'path'>

export interface NodeDifference {
  path: number[]
  category: 'structure' | 'semantic' | `${'visible' | 'hidden'}-${'geometry' | 'paint'}`
  field: Field | 'node'
  expected: unknown
  actual: unknown
}

/** What to compare, in the order differences are reported. */
const ASPECTS: ReadonlyArray<{
  name: 'semantic' | 'paint' | 'geometry'
  fields: readonly Field[]
}> = [
  { name: 'semantic', fields: ['type', 'name', 'visible', 'text', 'main'] },
  { name: 'paint', fields: ['fills', 'strokes'] },
  { name: 'geometry', fields: ['x', 'y', 'width', 'height'] }
]

type Tree = ReadonlyMap<string, CapturedNode>

function treeOf(nodes: readonly CapturedNode[]): Tree {
  const tree = new Map<string, CapturedNode>()
  for (const node of nodes) {
    const address = node.path.join('/')
    if (tree.has(address)) throw new Error(`Duplicate occurrence path [${node.path.join(',')}]`)
    tree.set(address, node)
  }
  return tree
}

/** Nobody sees a layer that is hidden or sits in a hidden one. */
function isHidden({ path }: CapturedNode, tree: Tree): boolean {
  return range(path.length + 1).some(
    (depth) => tree.get(path.slice(0, depth).join('/'))?.visible === false
  )
}

function isSame(expected: unknown, actual: unknown, field: Field, tolerance: number): boolean {
  // A difference with NaN or between infinities is NaN, which is not within any tolerance.
  if (typeof expected === 'number' && typeof actual === 'number')
    return Math.abs(expected - actual) <= tolerance
  if (Array.isArray(expected) && Array.isArray(actual))
    return expected.join(' | ') === actual.join(' | ')
  // Figma calls a rounded rectangle a RECTANGLE.
  const kind = (value: unknown) =>
    field === 'type' && value === 'ROUNDED_RECTANGLE' ? 'RECTANGLE' : value
  return kind(expected) === kind(actual)
}

/** Every way two captures of the same document differ, layer by layer. */
export function compareCaptures(
  expected: readonly CapturedNode[],
  actual: readonly CapturedNode[],
  tolerance = 0.01
): NodeDifference[] {
  const before = treeOf(expected)
  const after = treeOf(actual)
  return uniq([...before.keys(), ...after.keys()]).flatMap((address): NodeDifference[] => {
    const left = before.get(address)
    const right = after.get(address)
    if (!left || !right) {
      const path = (left ?? right)?.path ?? []
      const sides = { expected: left ?? null, actual: right ?? null }
      return [{ path, category: 'structure', field: 'node', ...sides }]
    }
    const visibility = isHidden(left, before) && isHidden(right, after) ? 'hidden' : 'visible'
    return ASPECTS.flatMap(({ name, fields }) =>
      fields
        .filter((field) => !isSame(left[field], right[field], field, tolerance))
        .map((field) => ({
          path: left.path,
          category: name === 'semantic' ? name : (`${visibility}-${name}` as const),
          field,
          expected: left[field],
          actual: right[field]
        }))
    )
  })
}

export function countCategories(
  differences: readonly NodeDifference[]
): Partial<Record<NodeDifference['category'], number>> {
  return countBy(differences, (difference) => difference.category)
}
