import { documentComments, type CommentAuthor, type CommentThread } from '../comments'
import type { SceneGraph } from '../index'
import { randomHex } from '../random'
import {
  REVIEW_MAX_SCORE,
  type DesignReviewFinding,
  type DesignReviewVerdict,
  type ReviewSeverity
} from './model'

export * from './model'

/** Where a review's pins sit on their layer: just inside its top-left corner. */
const PIN_INSET = 12

/** A thread that belongs to a design review, verdict or finding. */
export function isReviewThread(thread: CommentThread): boolean {
  return thread.review !== undefined
}

export type ReviewVerdictThread = CommentThread & { review: DesignReviewVerdict }
export type ReviewFindingThread = CommentThread & { review: DesignReviewFinding }

function isVerdict(thread: CommentThread): thread is ReviewVerdictThread {
  return thread.review?.kind === 'verdict'
}

function isFinding(thread: CommentThread): thread is ReviewFindingThread {
  return thread.review?.kind === 'finding'
}

/** The document's reviews, oldest first. */
export function designReviews(graph: SceneGraph): ReviewVerdictThread[] {
  return documentComments(graph).filter(isVerdict)
}

export function findDesignReview(
  graph: SceneGraph,
  round: string
): ReviewVerdictThread | undefined {
  return designReviews(graph).find((thread) => thread.review.round === round)
}

/** A review's findings, in the order they were found. */
export function reviewFindings(graph: SceneGraph, round: string): ReviewFindingThread[] {
  return documentComments(graph)
    .filter(isFinding)
    .filter((thread) => thread.review.round === round)
    .sort((a, b) => a.review.number - b.review.number)
}

/** Findings nobody acted on yet: not ignored, not handed to an agent, not fixed. */
export function openReviewFindings(graph: SceneGraph, round: string): ReviewFindingThread[] {
  return reviewFindings(graph, round).filter((thread) => !thread.resolved && !thread.agent)
}

function replaceThreads(graph: SceneGraph, threads: CommentThread[]): void {
  graph.updateNode(graph.rootId, { comments: threads })
}

/**
 * Opens a review of `frames`, all on one page, by `reviewer`. Its verdict pin sits at the first
 * frame's top-left corner, shown as working until the reviewer finishes. Null with no frame.
 */
export function startDesignReview(
  graph: SceneGraph,
  frames: readonly string[],
  reviewer: string,
  now = Date.now()
): ReviewVerdictThread | null {
  const first = frames.map((id) => graph.getNode(id)).find((node) => node !== undefined)
  const page = first ? pageOf(graph, first.id) : null
  if (!first || !page) return null
  const id = randomHex(8)
  const thread: ReviewVerdictThread = {
    id,
    anchor: { pageId: page, nodeId: first.id, x: 0, y: 0 },
    messages: [
      {
        id: randomHex(8),
        author: { kind: 'agent', name: reviewer },
        text: '',
        createdAt: now
      }
    ],
    resolved: false,
    agent: { name: reviewer, state: 'working' },
    review: { kind: 'verdict', round: id, frames: frames.filter((frame) => graph.getNode(frame)) }
  }
  replaceThreads(graph, [...documentComments(graph), thread])
  return thread
}

function pageOf(graph: SceneGraph, id: string): string | null {
  return graph.closest(id, (node) => node.type === 'CANVAS')?.id ?? null
}

export interface ReviewFindingInput {
  nodeId: string
  severity: ReviewSeverity
  problem: string
  fix: string
}

/** Pins one finding of a review on its layer, numbered after the review's last. */
export function addReviewFinding(
  graph: SceneGraph,
  round: string,
  input: ReviewFindingInput,
  from: CommentAuthor,
  now = Date.now()
): ReviewFindingThread | { error: string } {
  if (!findDesignReview(graph, round)) return { error: `No review "${round}".` }
  const node = graph.getNode(input.nodeId)
  const page = node ? pageOf(graph, node.id) : null
  if (!node || !page) return { error: `No layer "${input.nodeId}".` }
  const problem = input.problem.trim()
  if (!problem) return { error: 'Say what is wrong.' }
  const number = Math.max(0, ...reviewFindings(graph, round).map((f) => f.review.number)) + 1
  const inset = Math.min(PIN_INSET, node.width / 2, node.height / 2)
  const thread: ReviewFindingThread = {
    id: randomHex(8),
    anchor: { pageId: page, nodeId: node.id, x: inset, y: inset },
    messages: [
      { id: randomHex(8), author: { ...from }, text: problem.slice(0, 4000), createdAt: now }
    ],
    resolved: false,
    review: {
      kind: 'finding',
      round,
      number,
      severity: input.severity,
      fix: input.fix.trim().slice(0, 2000)
    }
  }
  replaceThreads(graph, [...documentComments(graph), thread])
  return thread
}

/** The reviewer is done: its score, out of ten, and the verdict in a few sentences. */
export function finishDesignReview(
  graph: SceneGraph,
  round: string,
  verdict: { score: number; summary: string }
): ReviewVerdictThread | undefined {
  const score = Math.round(Math.min(REVIEW_MAX_SCORE, Math.max(0, verdict.score)) * 2) / 2
  let updated: ReviewVerdictThread | undefined
  const threads = documentComments(graph).map((thread) => {
    if (!isVerdict(thread) || thread.review.round !== round) return thread
    const [first, ...rest] = thread.messages
    const next: ReviewVerdictThread = {
      ...thread,
      messages: [{ ...first, text: verdict.summary.trim().slice(0, 4000) }, ...rest],
      agent: thread.agent ? { ...thread.agent, state: 'answered' } : undefined,
      review: { ...thread.review, score }
    }
    updated = next
    return next
  })
  if (updated) replaceThreads(graph, threads)
  return updated
}

/** A review stopped before its reviewer finished: its pin says so. */
export function failDesignReview(graph: SceneGraph, round: string): void {
  const threads = documentComments(graph).map((thread) =>
    isVerdict(thread) && thread.review.round === round && thread.agent?.state === 'working'
      ? { ...thread, agent: { ...thread.agent, state: 'failed' as const } }
      : thread
  )
  replaceThreads(graph, threads)
}

/** Removes a review with its findings, as closing it does. */
export function deleteDesignReview(graph: SceneGraph, round: string): void {
  replaceThreads(
    graph,
    documentComments(graph).filter((thread) => thread.review?.round !== round)
  )
}

/**
 * Hands findings to the agent that fixes them: their pins show it at work, and it answers each
 * when its reply ends. A finding ignored or already handed over is left alone.
 */
export function handReviewFindingsTo(
  graph: SceneGraph,
  ids: readonly string[],
  agent: string
): string[] {
  const wanted = new Set(ids)
  const handed: string[] = []
  const threads = documentComments(graph).map((thread) => {
    if (!wanted.has(thread.id) || !isFinding(thread) || thread.resolved || thread.agent)
      return thread
    handed.push(thread.id)
    return { ...thread, agent: { name: agent, state: 'working' as const } }
  })
  if (handed.length > 0) replaceThreads(graph, threads)
  return handed
}

/** Takes findings back from the agent, as undoing Fix does, if it has not answered yet. */
export function takeBackReviewFindings(graph: SceneGraph, ids: readonly string[]): void {
  const wanted = new Set(ids)
  replaceThreads(
    graph,
    documentComments(graph).map((thread) =>
      wanted.has(thread.id) && isFinding(thread) && thread.agent?.state === 'working'
        ? { ...thread, agent: undefined }
        : thread
    )
  )
}
