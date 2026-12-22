import type { SceneNode } from './types'

/**
 * A test-only lock on the layers a `SceneGraph` holds. Once on, writing a layer field from
 * outside the graph throws, and so does changing an array or plain object inside a layer, so a
 * test fails where code edits a layer behind the graph's back instead of through `updateNode`.
 * The graph itself writes inside `writingNodes`. Off, as it is outside tests, every function
 * here returns at once and layers stay plain objects.
 */
let locking = false
let writeDepth = 0

/** Turns the lock on or off for layers the graph stores from now on; the test preload turns it on. */
export function lockNodeWrites(on = true): void {
  locking = on
}

/** Whether layers stored from now on are locked. */
export function isLockingNodeWrites(): boolean {
  return locking
}

/** Runs the graph's own writes to layers, which the lock lets through. */
export function writingNodes<T>(write: () => T): T {
  writeDepth++
  try {
    return write()
  } finally {
    writeDepth--
  }
}

function isPlainContainer(value: unknown): value is object {
  if (typeof value !== 'object' || value === null) return false
  if (Array.isArray(value)) return true
  const proto: unknown = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

/**
 * Past this length an array stays unfrozen: the graph copies a frozen child list to change it,
 * and copying on every child added to a large flat frame would make building it quadratic.
 */
const LONGEST_FROZEN_ARRAY = 2_000

function freezeDeep<T>(value: T): T {
  if (!isPlainContainer(value) || Object.isFrozen(value)) return value
  if (Array.isArray(value) && value.length > LONGEST_FROZEN_ARRAY) return value
  for (const item of Object.values(value)) freezeDeep(item)
  return Object.freeze(value)
}

/** Where a locked layer keeps its field values, out of sight of spreads and copies. */
const values = Symbol('locked layer values')

type LockedNode = SceneNode & { [values]: Record<string, unknown> }

const accessors = new Map<string, PropertyDescriptor>()

/** One getter and setter per field name, shared by every locked layer. */
function accessor(key: string): PropertyDescriptor {
  let descriptor = accessors.get(key)
  if (!descriptor) {
    descriptor = {
      enumerable: true,
      configurable: true,
      get(this: LockedNode) {
        return this[values][key]
      },
      set(this: LockedNode, next: unknown) {
        if (writeDepth === 0) {
          throw new TypeError(
            `Layer field "${key}" of ${this.id} was written outside the scene graph; use graph.updateNode`
          )
        }
        this[values][key] = freezeDeep(next)
      }
    }
    accessors.set(key, descriptor)
  }
  return descriptor
}

/**
 * Past this many layers a graph stores new ones unlocked. A locked layer costs some 20 KB and
 * reads slower, so the large documents fixture tests open stay within memory and time.
 */
const LARGEST_LOCKED_GRAPH = 5_000

function lockFields(node: object, store: Record<string, unknown>): void {
  for (const key of Object.keys(node)) {
    const descriptor = Object.getOwnPropertyDescriptor(node, key)
    if (!descriptor || !('value' in descriptor)) continue
    store[key] = freezeDeep(descriptor.value)
    Object.defineProperty(node, key, accessor(key))
  }
}

/** Locks a layer a graph of `graphSize` layers stores, when the lock is on. */
export function lockNode(node: SceneNode, graphSize: number): void {
  if (!locking || graphSize > LARGEST_LOCKED_GRAPH) return
  if ((node as Partial<LockedNode>)[values]) return relockNode(node)
  const store: Record<string, unknown> = {}
  // Configurable, so a Vue proxy of the layer may hand out its own proxy of the store.
  Object.defineProperty(node, values, { value: store, configurable: true })
  lockFields(node, store)
}

/** Locks the fields a graph write added to a locked layer. */
export function relockNode(node: object): void {
  const store = (node as Partial<LockedNode>)[values]
  if (store) lockFields(node, store)
}

/**
 * An array or object of a layer for the graph to change and assign back to the field: a copy, as
 * undo steps keep `{ ...node }` and would otherwise see a list they hold change under them. Only
 * an array too long to copy on every child added is changed in place, unless the lock froze it.
 */
export function editableCopy<T extends object>(value: T): T {
  if (!Array.isArray(value)) return { ...value }
  if (value.length > LONGEST_FROZEN_ARRAY && !Object.isFrozen(value)) return value
  return [...value] as T
}

/**
 * Drops the text picture a renderer kept on a layer it holds without its graph, once the fonts
 * it was drawn with changed. The picture is a render cache, so the write is silent.
 */
export function clearTextPicture(node: Readonly<SceneNode>): void {
  writingNodes(() => {
    ;(node as SceneNode).textPicture = null
  })
}
