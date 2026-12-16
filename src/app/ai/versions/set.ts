import { shallowRef, type ShallowRef } from 'vue'

import type { EditorStore } from '@/app/editor/active-store'

import type { VersionTheme } from './themes'

/** One version or state: the artboard it is written in. */
export interface VersionFrame {
  /** The artboard the version is written in. */
  id: string
  /** A, B, C for versions; empty for states, which are not chosen between. */
  letter: string
  theme: VersionTheme
  /** What the artboard is called, as the person reads it: "Version B · Bold". */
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

const sets = new WeakMap<EditorStore, ShallowRef<readonly VersionSet[]>>()

/** The version sets of a document, oldest first. App state: closing the document forgets them. */
export function versionSetsOf(store: EditorStore): ShallowRef<readonly VersionSet[]> {
  let list = sets.get(store)
  if (!list) {
    list = shallowRef([])
    sets.set(store, list)
  }
  return list
}

export function findVersionSet(store: EditorStore, id: string): VersionSet | undefined {
  return versionSetsOf(store).value.find((set) => set.id === id)
}

export function addVersionSet(store: EditorStore, set: VersionSet): void {
  const list = versionSetsOf(store)
  list.value = [...list.value, set]
}

export function updateVersionSet(
  store: EditorStore,
  id: string,
  change: Partial<Omit<VersionSet, 'id'>>
): void {
  const list = versionSetsOf(store)
  list.value = list.value.map((set) => (set.id === id ? { ...set, ...change } : set))
}

/** The versions of a set that are still on the canvas: a deleted artboard drops out. */
export function liveFrames(store: EditorStore, set: VersionSet): VersionFrame[] {
  return set.frames.filter((frame) => {
    const node = store.graph.getNode(frame.id)
    return node !== undefined && node.parentId === set.pageId
  })
}
