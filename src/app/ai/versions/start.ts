import type { ChatSubmission } from '@/app/ai/chat/submission/types'
import type { EditorStore } from '@/app/editor/active-store'

import { createVersionFrames, screenOf, showFrames, type VersionPlan } from './frames'
import { freeHelpers, sendToHelper } from './helpers'
import { mixRequest, statesRequest } from './prompt'
import { runVersionSet } from './run'
import { addVersionSet, findVersionSet, liveFrames, updateVersionSet, type VersionSet } from './set'
import {
  SCREEN_STATES,
  VERSION_LOOKS,
  versionLetter,
  type ScreenState,
  type VersionCount,
  type VersionLook
} from './themes'

/** The names the person reads, in their language. */
export interface VersionNames {
  version: (letter: string, look: VersionLook | 'mix') => string
  state: (screen: string, state: ScreenState) => string
  /** What the conversation shows when versions go back to the main chat. */
  handedBack: (names: readonly string[]) => string
}

export interface VersionStartOptions {
  /** Sends a message to the main chat and resolves once its reply ends. */
  sendMain: (message: ChatSubmission) => Promise<boolean>
  names: VersionNames
}

async function run(
  store: EditorStore,
  set: VersionSet,
  submission: ChatSubmission,
  options: VersionStartOptions
): Promise<void> {
  addVersionSet(store, set)
  showFrames(
    store,
    set.frames.map((frame) => frame.id)
  )
  const helpers = await freeHelpers(store, set.frames.length - 1)
  await runVersionSet(store, set, submission, helpers, {
    sendMain: options.sendMain,
    sendHelper: (name, text, display) => sendToHelper(store, name, text, display),
    describe: (frames) => options.names.handedBack(frames.map((frame) => frame.label))
  })
}

/**
 * Writes several versions of what a message asks for, side by side. A message about layers
 * makes copies of their screen with only those layers changed; a message about a whole screen
 * reworks copies of it; any other message starts each version on an empty artboard.
 */
export async function startVersions(
  store: EditorStore,
  submission: ChatSubmission,
  count: VersionCount,
  options: VersionStartOptions
): Promise<void> {
  const pageId = store.state.currentPageId
  const first = submission.nodes.at(0)
  const screen = first ? screenOf(store.graph, first.id) : undefined
  const source =
    first && screen?.parentId === pageId ? { screenId: screen.id, targetId: first.id } : undefined
  const plans: VersionPlan[] = VERSION_LOOKS.slice(0, count).map((look, index) => {
    const letter = versionLetter(index)
    return { theme: look, letter, label: options.names.version(letter, look) }
  })
  const frames = createVersionFrames(store, pageId, plans, source)
  await run(
    store,
    {
      id: crypto.randomUUID(),
      kind: 'versions',
      pageId,
      request: submission.displayText,
      frames,
      originalId: source?.screenId ?? null,
      status: 'working'
    },
    submission,
    options
  )
}

/** Writes states of a screen beside it: empty, loading, error and long text, or some of them. */
export async function startStates(
  store: EditorStore,
  screenId: string,
  options: VersionStartOptions,
  states: readonly ScreenState[] = SCREEN_STATES
): Promise<boolean> {
  const screen = screenOf(store.graph, screenId)
  if (!screen?.parentId) return false
  const pageId = screen.parentId
  const plans: VersionPlan[] = states.map((state) => ({
    theme: state,
    letter: '',
    label: options.names.state(screen.name, state)
  }))
  const frames = createVersionFrames(store, pageId, plans, {
    screenId: screen.id,
    targetId: screen.id
  })
  const text = statesRequest(screen.name, screen.id)
  await run(
    store,
    {
      id: crypto.randomUUID(),
      kind: 'states',
      pageId,
      request: screen.name,
      frames,
      originalId: screen.id,
      status: 'working'
    },
    { modelText: text, displayText: text, images: [], nodes: [] },
    options
  )
  return true
}

/**
 * Adds a version to a set that takes from the versions the person picked what they asked for,
 * written by the main chat beside the others.
 */
export async function startMix(
  store: EditorStore,
  setId: string,
  frameIds: readonly string[],
  wish: string,
  options: VersionStartOptions
): Promise<boolean> {
  const set = findVersionSet(store, setId)
  const frames = set ? liveFrames(store, set) : []
  const picked = frames.filter((frame) => frameIds.includes(frame.id))
  if (!set || picked.length < 2 || !wish.trim()) return false
  const letter = versionLetter(set.frames.length)
  const original = set.originalId ? store.graph.getNode(set.originalId) : undefined
  const mix = createVersionFrames(
    store,
    set.pageId,
    [{ theme: 'mix', letter, label: options.names.version(letter, 'mix') }],
    original?.parentId === set.pageId ? { screenId: original.id, targetId: original.id } : undefined
  ).at(0)
  if (!mix) return false
  const mixSet: VersionSet = { ...set, frames: [mix], status: 'working' }
  updateVersionSet(store, set.id, { frames: [...set.frames, mix], status: 'working' })
  showFrames(
    store,
    [...frames, mix].map((frame) => frame.id)
  )
  const text = mixRequest(picked, wish)
  try {
    await runVersionSet(
      store,
      mixSet,
      { modelText: text, displayText: wish.trim(), images: [], nodes: [] },
      [],
      {
        sendMain: options.sendMain,
        sendHelper: async () => false,
        describe: (list) => options.names.handedBack(list.map((frame) => frame.label))
      }
    )
  } finally {
    // The mix ran as a set of its own; the set the person chooses from is the whole one.
    updateVersionSet(store, set.id, { status: 'ready' })
  }
  return true
}
