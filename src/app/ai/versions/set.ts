import * as v from 'valibot'
import { shallowRef, toRaw, type ShallowRef } from 'vue'

import {
  jsonPluginDataField,
  readPluginData,
  withPluginData,
  type SceneGraph
} from '@kalka/scene-graph'

import type { EditorStore } from '@/app/editor/active-store'

import { SCREEN_STATES, VERSION_LOOKS, type VersionTheme } from './themes'

/** One version or state: the artboard it is written in. */
export interface VersionFrame {
  /** The artboard the version is written in. */
  id: string
  /** A, B, C for versions; empty for states, which are not chosen between. */
  letter: string
  theme: VersionTheme
  /** What the artboard is called, as the person reads it: "Version B (Bold)". */
  label: string
  /**
   * The layer the version changes: the artboard itself, or in a copy of a screen the copy of
   * the layer the person selected.
   */
  targetId: string
}

export type VersionSetKind = 'versions' | 'states'

/**
 * Versions written side by side for one request, until the person keeps one. States are made
 * the same way and kept all at once.
 */
export interface VersionSet {
  id: string
  kind: VersionSetKind
  pageId: string
  /** What the person asked for, as they wrote it, or the screen the states are of. */
  request: string
  frames: VersionFrame[]
  /** The screen the versions are copies of, which a kept version takes the place of. */
  originalId: string | null
  status: 'working' | 'ready' | 'decided'
}

const frameSchema: v.GenericSchema<unknown, VersionFrame> = v.object({
  id: v.string(),
  letter: v.string(),
  theme: v.picklist([...VERSION_LOOKS, ...SCREEN_STATES, 'mix']),
  label: v.string(),
  targetId: v.string()
})

const setSchema: v.GenericSchema<unknown, VersionSet> = v.object({
  id: v.string(),
  kind: v.picklist(['versions', 'states']),
  pageId: v.string(),
  request: v.string(),
  frames: v.array(frameSchema),
  originalId: v.nullable(v.string()),
  status: v.picklist(['working', 'ready', 'decided'])
})

/**
 * The sets of a page still waiting for a choice, on the page, so the choice survives closing the
 * document, a crash and its recovery. Bookkeeping: a copied page leaves them behind.
 */
const PAGE_VERSION_SETS = jsonPluginDataField('versionSets', 'bookkeeping', v.array(setSchema))

/**
 * The sets kept in a document, as it opens. Nothing writes any more after a reopen, so a set
 * still being written when the document closed comes back ready to choose from.
 */
function readVersionSets(graph: SceneGraph): VersionSet[] {
  return graph.getPages().flatMap((page) =>
    (readPluginData(page.pluginData, PAGE_VERSION_SETS) ?? []).map((set) => ({
      ...set,
      pageId: page.id,
      status: set.status === 'working' ? 'ready' : set.status
    }))
  )
}

/** Keeps each page's undecided sets on the page, and clears the pages that have none left. */
function writeVersionSets(store: EditorStore, list: readonly VersionSet[]): void {
  const graph = toRaw(store.graph)
  for (const page of graph.getPages()) {
    const open = list.filter((set) => set.pageId === page.id && set.status !== 'decided')
    const stored = readPluginData(page.pluginData, PAGE_VERSION_SETS)
    if (!stored && open.length === 0) continue
    graph.updateNode(page.id, {
      pluginData: withPluginData(
        page.pluginData,
        PAGE_VERSION_SETS,
        open.length > 0 ? open : undefined
      )
    })
  }
}

/** Per graph, since a store's graph is replaced when another document is loaded into it. */
const sets = new WeakMap<SceneGraph, ShallowRef<readonly VersionSet[]>>()

/**
 * The version sets of a document, oldest first. The undecided ones are kept in the document, so
 * a reopened or recovered document still offers the choice.
 */
export function versionSetsOf(store: EditorStore): ShallowRef<readonly VersionSet[]> {
  const graph = toRaw(store.graph)
  let list = sets.get(graph)
  if (!list) {
    list = shallowRef(readVersionSets(graph))
    sets.set(graph, list)
  }
  return list
}

function setVersionSets(store: EditorStore, next: readonly VersionSet[]): void {
  versionSetsOf(store).value = next
  writeVersionSets(store, next)
}

export function findVersionSet(store: EditorStore, id: string): VersionSet | undefined {
  return versionSetsOf(store).value.find((set) => set.id === id)
}

export function addVersionSet(store: EditorStore, set: VersionSet): void {
  setVersionSets(store, [...versionSetsOf(store).value, set])
}

export function updateVersionSet(
  store: EditorStore,
  id: string,
  change: Partial<Omit<VersionSet, 'id'>>
): void {
  const list = versionSetsOf(store).value
  setVersionSets(
    store,
    list.map((set) => (set.id === id ? { ...set, ...change } : set))
  )
}

/** The versions of a set that are still on the canvas: a deleted artboard drops out. */
export function liveFrames(store: EditorStore, set: VersionSet): VersionFrame[] {
  return set.frames.filter((frame) => {
    const node = store.graph.getNode(frame.id)
    return node !== undefined && node.parentId === set.pageId
  })
}
