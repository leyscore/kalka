import { uniq, uniqBy } from 'es-toolkit'
import { toRaw } from 'vue'

import {
  designReviews,
  failDesignReview,
  findDesignReview,
  handReviewFindingsTo,
  openReviewFindings,
  reviewedFrameOf,
  setCommentResolved,
  startDesignReview,
  takeBackReviewFindings,
  type ReviewFindingThread,
  type ReviewVerdictThread
} from '@kalka/scene-graph'

import { readProjectInstructions } from '@/app/ai/chat/instructions'
import { queueChatPrompt } from '@/app/ai/chat/queued-prompt'
import {
  findTeamAgent,
  idleTeamAgent,
  isChatWorking,
  joinTeam,
  leaveTeam,
  maxTeam,
  teamOf,
  type TeamAgent
} from '@/app/ai/chat/team'
import type { AgentToolset } from '@/app/ai/chat/tool-loop'
import { BUILT_IN_AGENT_MENTION, currentPersonName } from '@/app/comments/service'
import type { EditorStore } from '@/app/editor/active-store'
import { layerActivity } from '@/app/presence/activity'
import { recordDecision, removeDecision } from '@/app/project/decisions'
import type { WebAccess } from '@/app/settings/preferences/choices'

import REVIEWER_INSTRUCTIONS from './reviewer.md?raw'

/**
 * Design review: after an agent made something, a second agent, on the Review model when the
 * person assigned one, looks at it fresh with `/critique` and `/anti-slop` and pins numbered
 * findings on the canvas with a score. Each finding is fixed by the main chat's agent or ignored;
 * both go to the project's decision journal. The review itself lives in the document as comment
 * threads (`@kalka/scene-graph` review), so it is saved and reaches MCP agents.
 */

/** Frames one review looks at, at most: more would make a list nobody reads. */
export const MAX_REVIEWED_FRAMES = 3

/** Frames written within this long of the newest agent write count as the same piece of work. */
const SAME_WORK_MS = 10 * 60_000

/**
 * The reviewer reads and pins notes. It never moves the person's view or selection, and never
 * takes comment requests meant for the agent that made the design.
 */
export const REVIEWER_TOOLSET: AgentToolset = {
  readOnly: true,
  also: ['add_review_note', 'finish_review', 'get_screenshot', 'get_design_guide', 'lint'],
  never: [
    'get_comments',
    'reply_to_comment',
    'resolve_comment',
    'set_frame_review',
    'ask_user',
    'select_nodes',
    'switch_page',
    'viewport_set',
    'viewport_zoom_to_fit',
    'set_status',
    'plan_sections'
  ]
}

/**
 * The frames a review looks at: those holding the selection, or else the ones agents wrote last
 * on the current page. Empty when there is nothing to review.
 */
export function reviewTargets(store: EditorStore): string[] {
  const graph = store.graph
  const selected = [...store.state.selectedIds]
    .map((id) => reviewedFrameOf(graph, id))
    .filter((id): id is string => id !== null)
  if (selected.length > 0) return [...new Set(selected)].slice(0, MAX_REVIEWED_FRAMES)

  const written = graph
    .getChildren(store.state.currentPageId)
    .map((frame) => ({ id: frame.id, at: newestAgentWrite(store, frame.id) }))
    .filter((frame) => frame.at > 0)
  const newest = Math.max(0, ...written.map((frame) => frame.at))
  return written
    .filter((frame) => newest - frame.at <= SAME_WORK_MS)
    .sort((a, b) => b.at - a.at)
    .slice(0, MAX_REVIEWED_FRAMES)
    .map((frame) => frame.id)
}

/** When an agent last wrote any layer of a frame, or 0. */
function newestAgentWrite(store: EditorStore, frameId: string): number {
  let newest = 0
  const stack = [frameId]
  while (stack.length > 0) {
    const id = stack.pop() ?? ''
    newest = Math.max(newest, layerActivity(store, id)?.write?.at ?? 0)
    stack.push(...(store.graph.getNode(id)?.childIds ?? []))
  }
  return newest
}

export type StartReviewResult =
  | { review: ReviewVerdictThread }
  | { error: 'nothing' | 'busy' | 'unsupported' }

/**
 * Starts a review of `frames` by an agent named `reviewer`. It counts among the document's
 * agents, so it waits for a free place rather than making a fourth.
 */
export async function startReview(
  store: EditorStore,
  frames: readonly string[],
  reviewer: string,
  {
    onError,
    task,
    modelId,
    web
  }: {
    onError: (error: unknown) => void
    /** What the person asked this reviewer to look for, beside its usual job. */
    task?: string
    /** The model picked for it, before the Review one. */
    modelId?: string
    /** Whether it goes online, when that was chosen for it. */
    web?: WebAccess
  }
): Promise<StartReviewResult> {
  if (frames.length === 0) return { error: 'nothing' }
  const known = findTeamAgent(store, reviewer)
  if (known && isChatWorking(known.chat.status)) return { error: 'busy' }
  if (!known && teamOf(store).value.length >= maxTeam()) {
    // An idle named agent leaves its place to the reviewer; with none idle, all places are taken.
    const idle = idleTeamAgent(store)
    if (!idle) return { error: 'busy' }
    await leaveTeam(store, idle.name)
  }
  const joined = await joinTeam(store, reviewer, {
    onError,
    role: 'review',
    modelId,
    web,
    instructions: REVIEWER_INSTRUCTIONS,
    toolset: REVIEWER_TOOLSET
  })
  if ('error' in joined) return { error: joined.error === 'full' ? 'busy' : 'unsupported' }

  const graph = toRaw(store.graph)
  const review = startDesignReview(graph, frames, joined.agent.name)
  if (!review) return { error: 'nothing' }
  store.requestRefresh()
  const prompt = await reviewerPrompt(store, review, task)
  void runReviewer(store, review, joined.agent.chat, prompt, onError)
  return { review }
}

/** Sends the reviewer its task; a reviewer that ends without a score leaves its review stopped. */
async function runReviewer(
  store: EditorStore,
  review: ReviewVerdictThread,
  chat: TeamAgent['chat'],
  prompt: string,
  onError: (error: unknown) => void
): Promise<void> {
  const graph = toRaw(store.graph)
  const round = review.review.round
  try {
    await chat.sendMessage({ text: prompt })
  } catch (error) {
    onError(error)
  }
  if (findDesignReview(graph, round)?.review.score === undefined) failDesignReview(graph, round)
  store.requestRefresh()
}

async function reviewerPrompt(
  store: EditorStore,
  review: ReviewVerdictThread,
  task: string | undefined
): Promise<string> {
  const frames = review.review.frames
    .map((id) => store.graph.getNode(id))
    .filter((node) => node !== undefined)
    .map((node) => `- "${node.name}" (${node.id})`)
  const instructions = await readProjectInstructions(store, '/critique', true)
  return [
    `Review these frames (review id ${review.review.round}):`,
    frames.join('\n'),
    task ? `The person asked you to look for this, and only this: ${task.trim()}` : '',
    'Pin each problem with add_review_note, then end with finish_review.',
    instructions
  ]
    .filter((part) => part.length > 0)
    .join('\n\n')
}

/** The newest review of the document, or undefined when it has none. */
export function latestReview(store: EditorStore): ReviewVerdictThread | undefined {
  return designReviews(store.graph).at(-1)
}

/** What the agent is asked to fix for findings. */
export function fixPrompt(store: EditorStore, findings: readonly ReviewFindingThread[]): string {
  const lines = findings.map((finding) => {
    const layer = finding.anchor.nodeId ? store.graph.getNode(finding.anchor.nodeId) : undefined
    const on = layer ? ` on "${layer.name}" (${layer.id})` : ''
    const problem = finding.messages[0]?.text ?? ''
    return `${finding.review.number}. ${finding.review.severity}${on} (thread ${finding.id}): ${problem} Fix: ${finding.review.fix}`
  })
  return [
    'A design review found these problems. Fix each on the canvas as its note says, keeping what works. The reviewer can be wrong: when a note does not match what you see, or goes against what the person asked, leave the layer as it is. Then answer each thread with reply_to_comment { thread_id, text } in one sentence saying what you changed, or why you left it.',
    lines.join('\n')
  ].join('\n\n')
}

export interface ReviewActionUndo {
  undo: () => void
}

/**
 * Hands findings to the main chat's agent to fix, and notes the choice in the decision journal.
 * `labels` are the person's words for what the chat and the journal show.
 */
export function fixFindings(
  store: EditorStore,
  findings: readonly ReviewFindingThread[],
  labels: { request: string; title: string; chosen: string }
): ReviewActionUndo | null {
  const graph = toRaw(store.graph)
  const handed = handReviewFindingsTo(
    graph,
    findings.map((finding) => finding.id),
    BUILT_IN_AGENT_MENTION
  )
  if (handed.length === 0) return null
  const taken = findings.filter((finding) => handed.includes(finding.id))
  queueChatPrompt(store, fixPrompt(store, taken), {
    displayText: labels.request,
    nodes: uniqueLayers(store, taken)
  })
  const decision = recordDecision(store, {
    title: labels.title,
    chosen: labels.chosen,
    rejected: [],
    nodeIds: frameIds(store, taken),
    source: 'review'
  })
  store.requestRefresh()
  return {
    undo: () => {
      takeBackReviewFindings(graph, handed)
      removeDecision(store, decision.id)
      store.requestRefresh()
    }
  }
}

/** Sets a finding aside, as a choice the journal remembers. */
export function ignoreFinding(
  store: EditorStore,
  finding: ReviewFindingThread,
  labels: { title: string; chosen: string }
): ReviewActionUndo {
  const graph = toRaw(store.graph)
  setCommentResolved(graph, finding.id, true, currentPersonName())
  const decision = recordDecision(store, {
    title: labels.title,
    chosen: labels.chosen,
    rejected: [finding.review.fix],
    why: finding.messages[0]?.text,
    nodeIds: frameIds(store, [finding]),
    source: 'review'
  })
  store.requestRefresh()
  return {
    undo: () => {
      setCommentResolved(graph, finding.id, false)
      removeDecision(store, decision.id)
      store.requestRefresh()
    }
  }
}

/** Findings of the review still waiting for a choice. */
export function pendingFindings(store: EditorStore, round: string): ReviewFindingThread[] {
  return openReviewFindings(store.graph, round)
}

function frameIds(store: EditorStore, findings: readonly ReviewFindingThread[]): string[] {
  const ids = findings
    .map((finding) => finding.anchor.nodeId && reviewedFrameOf(store.graph, finding.anchor.nodeId))
    .filter((id): id is string => typeof id === 'string')
  return uniq(ids)
}

function uniqueLayers(store: EditorStore, findings: readonly ReviewFindingThread[]) {
  return uniqBy(
    findings
      .map((finding) =>
        finding.anchor.nodeId ? store.graph.getNode(finding.anchor.nodeId) : undefined
      )
      .filter((node) => node !== undefined)
      .map((node) => ({ id: node.id, name: node.name, type: node.type })),
    (node) => node.id
  )
}
