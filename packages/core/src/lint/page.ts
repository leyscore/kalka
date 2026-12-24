import { isEqual } from 'es-toolkit/predicate'

import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import type { ComponentCatalog } from './components'
import type { Linter } from './linter'
import { layersIn, Place } from './place'
import { lintResult } from './result'
import { DesignSystem, variablesFingerprint } from './system'
import type { LintMessage, LintResult } from './types'

/** The one visible layer inside `holder`, or null when there are none or several. */
function onlyVisible(graph: SceneGraph, holder: SceneNode): SceneNode | null {
  let only: SceneNode | null = null
  for (const layer of layersIn(graph, holder)) {
    if (!layer.visible) continue
    if (only) return null
    only = layer
  }
  return only
}

/**
 * The findings of one page, kept between checks. {@link touch} it with every layer edits create,
 * change, move or delete, and {@link check} looks again only at what they can have changed:
 *
 * - the touched layers with everything inside them, which read their ancestors;
 * - the containers around them, up to the page, which read what they hold;
 * - text beside or above them, whose rules read the text that follows.
 *
 * A change to the variables or to what a component's copies look like can change any layer's
 * findings, so the page is checked whole. The result is what {@link Linter.lintGraph} gives.
 */
export class PageLint {
  private readonly touched = new Set<string>()
  /** Containers that touched layers left. */
  private readonly left = new Set<string>()
  private readonly components: ComponentCatalog | null
  /** Whether the list of findings may differ from the last one given. */
  private outdated = true
  private variables: string | null = null
  private system: DesignSystem
  private found = new Map<string, readonly LintMessage[]>()
  private result: LintResult = lintResult([])

  constructor(
    private readonly linter: Linter,
    private readonly graph: SceneGraph,
    readonly pageId: string
  ) {
    this.components = linter.listComponents(graph)
    this.system = new DesignSystem(graph, this.components)
  }

  /** Notes an edit to a layer and, when it was moved or deleted, the container it was in. */
  touch(id: string, formerParentId?: string | null): void {
    this.touched.add(id)
    if (formerParentId) this.left.add(formerParentId)
  }

  /** The page's findings now: the same object as last time when none changed. */
  check(): LintResult {
    const containers = this.containersOfEdits()
    const variables = variablesFingerprint(this.graph)
    const systemChanged = variables !== this.variables
    const componentsChanged =
      this.components?.update(new Set([...this.touched, ...containers])) ?? false
    if (systemChanged) {
      this.variables = variables
      this.system = new DesignSystem(this.graph, this.components)
    }
    if (systemChanged || componentsChanged) this.lintInside(this.pageId, new Map())
    else if (this.touched.size > 0) this.lintEdits(containers)
    else return this.result
    // Layers that moved take their findings along, which changes the order if nothing else.
    if (this.outdated || this.left.size > 0) this.collect()
    this.touched.clear()
    this.left.clear()
    return this.result
  }

  /** Every container of a touched layer, now or before the edit, up to the document. */
  private containersOfEdits(): Set<string> {
    const containers = new Set<string>()
    const climb = (from: string | null | undefined) => {
      for (let id = from; id && !containers.has(id); id = this.graph.getNode(id)?.parentId)
        containers.add(id)
    }
    for (const id of this.touched) climb(this.graph.getNode(id)?.parentId)
    for (const id of this.left) climb(id)
    return containers
  }

  private lintEdits(containers: ReadonlySet<string>): void {
    const places = new Map<string, Place | null>()
    const covered = new Set<string>()
    for (const id of this.touched) if (!this.isInsideTouched(id)) covered.add(id)
    for (const id of covered) this.lintInside(id, places)
    for (const id of containers) {
      const holder = this.graph.getNode(id)
      if (!holder) continue
      this.lintAlone(holder, places)
      if (!this.placeInside(holder, places)) continue
      for (const layer of layersIn(this.graph, holder)) {
        // A label may sit in wrappers that hold nothing else.
        let label: SceneNode | null = layer
        while (label && label.type !== 'TEXT') label = onlyVisible(this.graph, label)
        if (label) this.lintAlone(label, places)
      }
    }
  }

  private isInsideTouched(id: string): boolean {
    for (let up = this.graph.getNode(id)?.parentId; up; up = this.graph.getNode(up)?.parentId)
      if (this.touched.has(up)) return true
    return false
  }

  private lintInside(id: string, places: Map<string, Place | null>): void {
    const layer = this.graph.getNode(id)
    const place = layer && this.placeOf(layer, places)
    if (!layer || place === undefined) return
    this.linter.walk(this.graph, this.system, layer, place, (inner, found) =>
      this.keep(inner, found)
    )
  }

  private lintAlone(layer: SceneNode, places: Map<string, Place | null>): void {
    const place = this.placeOf(layer, places)
    if (place !== undefined) this.keep(layer, this.linter.lintLayer(this.system, layer, place))
  }

  /** Where a layer sits: null for the page itself, undefined for a layer the page does not check. */
  private placeOf(layer: SceneNode, places: Map<string, Place | null>): Place | null | undefined {
    if (layer.id === this.pageId) return null
    const holder = layer.parentId ? this.graph.getNode(layer.parentId) : undefined
    return (holder && this.placeInside(holder, places)) ?? undefined
  }

  /** The inside of `holder`, or null when it is off the page or belongs to an instance. */
  private placeInside(holder: SceneNode, places: Map<string, Place | null>): Place | null {
    const known = places.get(holder.id)
    if (known !== undefined) return known
    const outer = holder.type === 'INSTANCE' ? undefined : this.placeOf(holder, places)
    const place = outer === undefined ? null : new Place(this.graph, holder, outer)
    places.set(holder.id, place)
    return place
  }

  /** Records a layer's findings, keeping the objects of ones that did not change. */
  private keep(layer: SceneNode, found: readonly LintMessage[]): void {
    const before = this.found.get(layer.id)
    if (before ? isEqual(before, found) : found.length === 0) return
    this.outdated = true
    if (found.length > 0) this.found.set(layer.id, found)
    else this.found.delete(layer.id)
  }

  /** Lists the findings in page order and drops those of layers that are gone. */
  private collect(): void {
    const reached = new Map<string, readonly LintMessage[]>()
    const messages: LintMessage[] = []
    const visit = (layer: SceneNode) => {
      const found = this.found.get(layer.id)
      if (found) {
        reached.set(layer.id, found)
        for (const message of found) messages.push(message)
      }
      if (layer.type !== 'INSTANCE') for (const inner of layersIn(this.graph, layer)) visit(inner)
    }
    const page = this.graph.getNode(this.pageId)
    if (page) visit(page)
    this.found = reached
    this.outdated = false
    const before = this.result.messages
    if (messages.length === before.length && messages.every((message, i) => message === before[i]))
      return
    this.result = lintResult(messages)
  }
}
