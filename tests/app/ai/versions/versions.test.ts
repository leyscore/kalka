import { afterEach, beforeAll, beforeEach, expect, test } from 'bun:test'

import { exportFigFile, initCodec, parseFigFile } from '@kalka/core'
import { projectMemoryOf, SceneGraph } from '@kalka/scene-graph'

import { createVersionFrames, screenOf } from '@/app/ai/versions/frames'
import {
  dismissVersionSet,
  keepAllVersions,
  keepVersion,
  type KeepLabels
} from '@/app/ai/versions/keep'
import { versionPrompt } from '@/app/ai/versions/prompt'
import { assignLanes } from '@/app/ai/versions/run'
import {
  addVersionSet,
  findVersionSet,
  updateVersionSet,
  versionSetsOf,
  type VersionSet
} from '@/app/ai/versions/set'
import { createEditorStore, type EditorStore } from '@/app/editor/session'

let store: EditorStore

const labels: KeepLabels = {
  discardedPage: 'Set-aside versions',
  decisionTitle: (request) => `Versions of “${request}”`,
  original: (name) => `${name} (before)`,
  keptAll: 'Kept all'
}

beforeAll(async () => {
  await initCodec()
})

beforeEach(() => {
  store = createEditorStore(new SceneGraph())
})

afterEach(() => {
  store.preparationController.dispose()
})

/** The entry at `index`, which the test made sure exists. */
function nth<T>(list: readonly T[], index: number): T {
  const entry = list.at(index)
  if (entry === undefined) throw new Error(`No entry ${index}`)
  return entry
}

function page(): string {
  return store.state.currentPageId
}

function plans(count: number) {
  return ['classic', 'bold', 'minimal'].slice(0, count).map((theme, index) => ({
    theme: theme as 'classic' | 'bold' | 'minimal',
    letter: String.fromCharCode(65 + index),
    label: `Version ${String.fromCharCode(65 + index)}`
  }))
}

function screen(): { screenId: string; heroId: string } {
  const frame = store.graph.createNode('FRAME', page(), {
    name: 'Home',
    x: 0,
    y: 0,
    width: 800,
    height: 600
  })
  store.graph.createNode('FRAME', frame.id, { name: 'Nav', width: 800, height: 60 })
  const hero = store.graph.createNode('FRAME', frame.id, { name: 'Hero', width: 800, height: 400 })
  return { screenId: frame.id, heroId: hero.id }
}

function versionSet(frames: VersionSet['frames'], originalId: string | null): VersionSet {
  const set: VersionSet = {
    id: 'set',
    kind: 'versions',
    pageId: page(),
    request: 'A pricing page',
    frames,
    originalId,
    status: 'ready'
  }
  addVersionSet(store, set)
  return set
}

test('versions are shared out between the main chat and the free named agents', () => {
  const frames = plans(3).map((plan, index) => ({
    ...plan,
    id: `f${index}`,
    targetId: `f${index}`
  }))
  expect(assignLanes(frames, ['Bravo', 'Charlie']).map((lane) => lane.frames.length)).toEqual([
    1, 1, 1
  ])
  const alone = assignLanes(frames, [])
  expect(alone).toHaveLength(1)
  expect(alone[0]?.agent).toBeNull()
  expect(alone[0]?.frames).toHaveLength(3)
  const states = ['a', 'b', 'c', 'd'].map((id) => ({ ...nth(frames, 0), id, targetId: id }))
  expect(assignLanes(states, ['Bravo', 'Charlie']).map((lane) => lane.frames.length)).toEqual([
    2, 1, 1
  ])
})

test('empty versions stand side by side to the right of the page, in one undo step', () => {
  const { screenId } = screen()
  const frames = createVersionFrames(store, page(), plans(3))
  expect(frames).toHaveLength(3)
  const nodes = frames.map((frame) => store.graph.getNode(frame.id))
  expect(nodes.map((node) => node?.name)).toEqual(['Version A', 'Version B', 'Version C'])
  expect(nodes.every((node) => node?.width === 800 && node.childIds.length === 0)).toBe(true)
  const xs = nodes.map((node) => node?.x ?? 0)
  expect(xs[0]).toBeGreaterThan(800)
  expect(xs[1]).toBeGreaterThan(xs[0] ?? 0)
  expect(frames.every((frame) => frame.targetId === frame.id)).toBe(true)
  store.undoAction()
  expect(frames.every((frame) => !store.graph.getNode(frame.id))).toBe(true)
  expect(store.graph.getNode(screenId)).toBeDefined()
})

test('versions of a layer are copies of its screen that point at the copied layer', () => {
  const { screenId, heroId } = screen()
  expect(screenOf(store.graph, heroId)?.id).toBe(screenId)
  const frames = createVersionFrames(store, page(), plans(2), { screenId, targetId: heroId })
  for (const frame of frames) {
    const target = store.graph.getNode(frame.targetId)
    expect(target?.name).toBe('Hero')
    expect(target?.id).not.toBe(heroId)
    expect(screenOf(store.graph, frame.targetId)?.id).toBe(frame.id)
  }
})

test('each agent is told its own versions and to leave the others alone', () => {
  const frames = plans(3).map((plan, index) => ({
    ...plan,
    id: `f${index}`,
    targetId: `f${index}`
  }))
  const set: VersionSet = {
    id: 's',
    kind: 'versions',
    pageId: 'p',
    request: 'A pricing page',
    frames,
    originalId: null,
    status: 'working'
  }
  const prompt = versionPrompt('A pricing page', set, [nth(frames, 1)])
  expect(prompt.startsWith('A pricing page')).toBe(true)
  expect(prompt).toContain('"Version B" (frame f1)')
  expect(prompt).toContain('Bold:')
  expect(prompt).toContain('leave their frames alone')
  expect(prompt).toContain('parent_id')
})

test('keeping a version sets the others and the old screen aside, and Undo brings them back', () => {
  const { screenId } = screen()
  const frames = createVersionFrames(store, page(), plans(3), {
    screenId,
    targetId: screenId
  })
  const set = versionSet(frames, screenId)
  const kept = nth(frames, 1)
  expect(keepVersion(store, set, kept.id, labels)).toBe(true)

  const aside = store.graph.getPages().find((candidate) => candidate.name === labels.discardedPage)
  expect(aside).toBeDefined()
  expect(store.graph.getNode(screenId)?.parentId).toBe(aside?.id)
  expect(store.graph.getNode(nth(frames, 0).id)?.parentId).toBe(aside?.id)
  const keptNode = store.graph.getNode(kept.id)
  expect(keptNode?.parentId).toBe(page())
  expect(keptNode?.name).toBe('Home')
  expect(keptNode?.x).toBe(0)
  expect(findVersionSet(store, set.id)?.status).toBe('decided')
  const journal = projectMemoryOf(store.graph).decisions
  expect(journal.at(-1)?.chosen).toBe('Version B')
  expect(journal.at(-1)?.rejected).toEqual(['Version A', 'Version C', 'Home (before)'])

  store.undoAction()
  expect(store.graph.getNode(screenId)?.parentId).toBe(page())
  expect(store.graph.getNode(kept.id)?.name).toBe('Version B')
  expect(findVersionSet(store, set.id)?.status).toBe('ready')
  expect(projectMemoryOf(store.graph).decisions).toHaveLength(0)

  store.redoAction()
  expect(store.graph.getNode(screenId)?.parentId).toBe(aside?.id)
  expect(projectMemoryOf(store.graph).decisions).toHaveLength(1)
})

test('keeping every version settles the set where it is, and Undo brings the choice back', () => {
  const frames = createVersionFrames(store, page(), plans(2))
  const set = versionSet(frames, null)
  expect(keepAllVersions(store, set, labels)).toBe(true)
  expect(findVersionSet(store, set.id)?.status).toBe('decided')
  expect(frames.every((frame) => store.graph.getNode(frame.id)?.parentId === page())).toBe(true)
  expect(projectMemoryOf(store.graph).decisions.at(-1)?.nodeIds).toEqual(
    frames.map((frame) => frame.id)
  )

  store.undoAction()
  expect(findVersionSet(store, set.id)?.status).toBe('ready')
  expect(projectMemoryOf(store.graph).decisions).toHaveLength(0)
})

test('a set waiting for a choice comes back when the document is reopened', async () => {
  const frames = createVersionFrames(store, page(), plans(3))
  const set = versionSet(frames, null)
  updateVersionSet(store, set.id, { status: 'working' })

  const reopened = await parseFigFile((await exportFigFile(store.graph)).buffer as ArrayBuffer)
  const next = createEditorStore(reopened)
  try {
    const restored = versionSetsOf(next).value
    expect(restored.map((entry) => entry.id)).toEqual([set.id])
    // Nothing is writing after a reopen, so the set is ready to choose from.
    expect(restored[0]?.status).toBe('ready')
    expect(restored[0]?.frames.map((frame) => frame.id)).toEqual(frames.map((frame) => frame.id))
  } finally {
    next.preparationController.dispose()
  }
})

test('a decided set is not kept in the document', async () => {
  const frames = createVersionFrames(store, page(), plans(2))
  const set = versionSet(frames, null)
  keepAllVersions(store, set, labels)

  const reopened = await parseFigFile((await exportFigFile(store.graph)).buffer as ArrayBuffer)
  const next = createEditorStore(reopened)
  try {
    expect(versionSetsOf(next).value).toHaveLength(0)
  } finally {
    next.preparationController.dispose()
  }
})

test('closing a set takes the versions left empty off the canvas, and Undo puts them back', () => {
  const frames = createVersionFrames(store, page(), plans(3))
  const set = versionSet(frames, null)
  const written = nth(frames, 0)
  store.graph.createNode('FRAME', written.id, { name: 'Hero', width: 100, height: 100 })

  dismissVersionSet(store, set)
  expect(store.graph.getNode(written.id)?.parentId).toBe(page())
  expect(store.graph.getNode(nth(frames, 1).id)).toBeUndefined()
  expect(store.graph.getNode(nth(frames, 2).id)).toBeUndefined()
  expect(findVersionSet(store, set.id)?.status).toBe('decided')

  store.undoAction()
  expect(store.graph.getNode(nth(frames, 1).id)?.parentId).toBe(page())
  expect(findVersionSet(store, set.id)?.status).toBe('ready')
})
