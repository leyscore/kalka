import { uniq } from 'es-toolkit/array'

import type { GUID, NodeChange } from '@kalka/kiwi/fig/codec'
import { guidToString, isUnsetGuid } from '@kalka/kiwi/fig/guid'

import { idOf, type SourceIndex } from './source-index'

/**
 * Overrides name layers by GUID, or by a key that a layer keeps when it is copied. A step of a
 * path is looked for in a component down to the instances in it: what those show belongs to
 * other components, and takes a further step.
 */

export function sameGuid(left: GUID | undefined, right: GUID): boolean {
  return left?.localID === right.localID && left.sessionID === right.sessionID
}

/** A record's key; layers without one all carry the unset GUID, which finds none of them. */
export function readOverrideKey(record: NodeChange | undefined): GUID | undefined {
  const key = record?.overrideKey as Partial<GUID> | null | undefined
  if (typeof key?.sessionID !== 'number' || typeof key.localID !== 'number') return undefined
  const guid = { sessionID: key.sessionID, localID: key.localID }
  return isUnsetGuid(guid) ? undefined : guid
}

/** Everything that names the top layer of a component's expansion. */
export function namesOfComponent({ sources }: SourceIndex, component: GUID | undefined): GUID[] {
  if (!component) return []
  const key = readOverrideKey(sources.get(guidToString(component)))
  return key ? [component, key] : [component]
}

export interface SourceMatch {
  /** How many layers have the name. It leads somewhere only when one does. */
  count: number
  /** The direct child that holds the first of them, or is it. */
  childId: string
  isChild: boolean
  /** The component that layer shows, when it is an instance. */
  componentId?: string
}

const NO_MATCH: Readonly<SourceMatch> = { count: 0, childId: '', isChild: false }

/** Where each step of a path leads among saved records, remembered by the record it starts from. */
export class SourceAddresses {
  private readonly scopes = new Map<string, ReadonlyMap<string, SourceMatch>>()

  constructor(private readonly index: SourceIndex) {}

  locate(parentId: string, step: GUID): Readonly<SourceMatch> {
    let scope = this.scopes.get(parentId)
    if (!scope) {
      scope = this.namesIn(parentId)
      this.scopes.set(parentId, scope)
    }
    return scope.get(guidToString(step)) ?? NO_MATCH
  }

  /** Whether a path leads to a layer of a component as it was saved, before anything replaced it. */
  leadsSomewhere(component: GUID, path: readonly GUID[]): boolean {
    const start = guidToString(component)
    const root = this.index.sources.get(start)
    if (!root) return false
    const fromRoot = path.length > 0 && namesOf(root).includes(guidToString(path[0]))
    const steps = fromRoot ? path.slice(1) : path
    let scope: string | undefined = start
    for (const step of steps) {
      if (scope === undefined || !this.index.sources.has(scope)) return false
      const match = this.locate(scope, step)
      if (match.count !== 1) return false
      scope = match.componentId
    }
    return steps.length > 0
  }

  private namesIn(parentId: string): ReadonlyMap<string, SourceMatch> {
    const matches = new Map<string, SourceMatch>()
    const { children } = this.index
    /** `around` are the names of the layers a layer is in: those find them, and stop there. */
    const visit = (
      layer: NodeChange,
      childId: string,
      isChild: boolean,
      around: string[]
    ): void => {
      const shown = layer.symbolData?.symbolID
      const names = namesOf(layer)
      for (const name of names) {
        if (around.includes(name)) continue
        const known = matches.get(name)
        if (known) known.count++
        else
          matches.set(name, {
            count: 1,
            childId,
            isChild,
            componentId: shown && guidToString(shown)
          })
      }
      if (shown !== undefined) return
      const inside = children.get(idOf(layer) ?? '')
      if (!inside) return
      const holders = [...around, ...names]
      for (const child of inside) visit(child, childId, false, holders)
    }
    for (const child of children.get(parentId) ?? []) visit(child, idOf(child) ?? '', true, [])
    return matches
  }
}

/** The names a record answers to, each once. */
function namesOf(record: NodeChange): string[] {
  const id = idOf(record)
  const override = readOverrideKey(record)
  const key = override && guidToString(override)
  return uniq([id, key]).filter((name) => name !== undefined)
}
