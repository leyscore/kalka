import type { GUID } from '@kalka/kiwi/fig/codec'
import { guidToString } from '@kalka/kiwi/fig/guid'

import { sameGuid } from '../addresses'
import type { InstanceOccurrence, InstancePathDiagnostic } from './types'

/** A layer and all those in it, from the top down, what its instances show included. */
export function* occurrences(root: InstanceOccurrence): Generator<InstanceOccurrence> {
  const pending = [root]
  for (let layer = pending.pop(); layer; layer = pending.pop()) {
    yield layer
    pending.push(...layer.children.toReversed())
  }
}

/** The step where a path stops leading to one layer. */
export class LostStep {
  constructor(
    readonly step: GUID,
    /** How many layers have the name it looks for. */
    readonly found: number
  ) {}

  get message(): string {
    return `Expected one instance-path target for ${guidToString(this.step)}; found ${this.found}`
  }
}

export class InstancePathError extends Error {
  override name = 'InstancePathError'

  constructor(
    { id, mainComponentId }: { id: string; mainComponentId: string | null },
    path: readonly GUID[],
    lost: LostStep
  ) {
    const steps = path.map(guidToString).join(', ')
    super(`Override declared by ${id}, path [${steps}]: ${lost.message}`)
    this.diagnostic = {
      ownerId: id,
      mainComponentId,
      path: structuredClone(path),
      reason: lost.found > 0 ? 'ambiguous-target' : 'missing-target'
    }
  }

  readonly diagnostic: InstancePathDiagnostic
}

/** The layer a step leads to, among those in a layer that no further instance shows. */
export function followStep(from: InstanceOccurrence, step: GUID): InstanceOccurrence | LostStep {
  const id = guidToString(step)
  const found: InstanceOccurrence[] = []
  const pending = [...from.children]
  for (let layer = pending.pop(); layer; layer = pending.pop()) {
    if (layer.sourceId === id || sameGuid(layer.overrideKey, step)) found.push(layer)
    else if (layer.mainComponentId === null) pending.push(...layer.children)
  }
  return found.length === 1 ? found[0] : new LostStep(step, found.length)
}

/** Whether a step names the instance itself, by its component or the one it had before a swap. */
export function namesInstance(instance: InstanceOccurrence, step: GUID): boolean {
  return [
    instance.sourceComponentId,
    instance.sourceComponentOverrideKey,
    instance.mainComponentOverrideKey,
    instance.properties.symbolData?.symbolID
  ].some((name) => sameGuid(name, step))
}

export function followPath(
  owner: InstanceOccurrence,
  path: readonly GUID[]
): InstanceOccurrence | LostStep {
  const [first] = path as [GUID?]
  let layer = owner
  for (const step of first && namesInstance(owner, first) ? path.slice(1) : path) {
    const next = followStep(layer, step)
    if (next instanceof LostStep) return next
    layer = next
  }
  return layer
}

/** The layer of an instance that a path leads to, which has to exist. */
export function resolveOccurrencePath(
  owner: InstanceOccurrence,
  path: readonly GUID[]
): InstanceOccurrence {
  const layer = followPath(owner, path)
  if (layer instanceof LostStep) throw new Error(layer.message)
  return layer
}
