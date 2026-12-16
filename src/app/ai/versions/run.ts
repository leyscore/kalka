import type { ChatSubmission } from '@/app/ai/chat/submission/types'
import type { EditorStore } from '@/app/editor/active-store'

import { versionPrompt } from './prompt'
import { updateVersionSet, type VersionFrame, type VersionSet } from './set'

/** Which agent writes which versions: `null` is the main chat, a name is a named agent. */
export interface VersionLane {
  agent: string | null
  frames: VersionFrame[]
}

/**
 * Shares the versions out between the main chat and the named agents free to help, in turn, so
 * three versions with two helpers are written at once, and four states with two helpers leave
 * the main chat two, one after the other.
 */
export function assignLanes(
  frames: readonly VersionFrame[],
  helpers: readonly string[]
): VersionLane[] {
  const agents = [null, ...helpers].slice(0, Math.max(1, frames.length))
  const lanes: VersionLane[] = agents.map((agent) => ({ agent, frames: [] }))
  frames.forEach((frame, index) => lanes[index % lanes.length]?.frames.push(frame))
  return lanes
}

export interface VersionRunOptions {
  /** Sends a message to the main chat and resolves once its reply ends: false if never sent. */
  sendMain: (message: ChatSubmission) => Promise<boolean>
  /**
   * Gives a named agent its message and resolves once its reply ends: false if the agent could
   * not join or take it.
   */
  sendHelper: (name: string, text: string, displayText: string) => Promise<boolean>
  /** What the conversation shows for versions handed back to the main chat. */
  describe: (frames: readonly VersionFrame[]) => string
}

/**
 * Writes the versions of a set, all at once where agents are free, and marks the set ready to
 * choose from once every reply ended. Versions a named agent could not take go back to the main
 * chat, after its own.
 */
export async function runVersionSet(
  store: EditorStore,
  set: VersionSet,
  submission: ChatSubmission,
  helpers: readonly string[],
  options: VersionRunOptions
): Promise<void> {
  const lanes = assignLanes(set.frames, helpers)
  const request = submission.modelText
  const leftOver: VersionFrame[] = []
  const runLane = async (lane: VersionLane): Promise<void> => {
    const text = versionPrompt(request, set, lane.frames)
    if (lane.agent === null) {
      await options.sendMain({ ...submission, modelText: text })
      return
    }
    const sent = await options
      .sendHelper(lane.agent, text, submission.displayText)
      .catch(() => false)
    if (!sent) leftOver.push(...lane.frames)
  }
  try {
    await Promise.all(lanes.map(runLane))
    if (leftOver.length > 0) {
      const ordered = set.frames.filter((frame) => leftOver.includes(frame))
      await options.sendMain({
        modelText: versionPrompt(request, set, ordered),
        displayText: options.describe(ordered),
        images: [],
        nodes: []
      })
    }
  } finally {
    updateVersionSet(store, set.id, { status: set.kind === 'states' ? 'decided' : 'ready' })
  }
}
