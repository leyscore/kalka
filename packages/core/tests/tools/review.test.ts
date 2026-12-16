import { describe, expect, test } from 'bun:test'

import { FigmaAPI } from '@kalka/core/figma-api'
import { addReviewNote, CORE_TOOLS, EXTENDED_TOOLS, finishReview } from '@kalka/core/tools'
import { findDesignReview, reviewFindings, SceneGraph, startDesignReview } from '@kalka/scene-graph'

function reviewing() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const frame = graph.createNode('FRAME', page.id, { name: 'Landing', width: 800, height: 600 })
  const review = startDesignReview(graph, [frame.id], 'Reviewer')
  if (!review) throw new Error('no review')
  const figma = new FigmaAPI(graph)
  figma.commentAuthorName = 'Reviewer'
  return { graph, frame, figma, round: review.review.round }
}

describe('review tools', () => {
  test('are offered only to an agent asked to review, not to every chat', () => {
    expect(CORE_TOOLS.some((tool) => tool.name === 'add_review_note')).toBe(false)
    expect(EXTENDED_TOOLS.map((tool) => tool.name)).toEqual(
      expect.arrayContaining(['add_review_note', 'finish_review'])
    )
  })

  test('a note is pinned under the reviewer’s name and numbered', () => {
    const { graph, frame, figma, round } = reviewing()
    const added = addReviewNote.execute(figma, {
      review_id: round,
      layer_id: frame.id,
      severity: 'blocking',
      problem: 'Nothing says what to do first.',
      fix: 'Make “Book” the only filled button.'
    })
    expect(added).toMatchObject({ number: 1 })
    const [finding] = reviewFindings(graph, round)
    expect(finding?.messages[0]?.author).toEqual({ kind: 'agent', name: 'Reviewer' })
    expect(finding?.review).toMatchObject({ severity: 'blocking', number: 1 })
  })

  test('errors name what is missing', () => {
    const { figma, round } = reviewing()
    const input = { severity: 'minor' as const, problem: 'p', fix: 'f' }
    expect(addReviewNote.execute(figma, { ...input, review_id: round, layer_id: 'x' })).toEqual({
      error: 'No layer "x".'
    })
    expect(finishReview.execute(figma, { review_id: 'x', score: 5, summary: 's' })).toEqual({
      error: 'No review "x".'
    })
  })

  test('finishing records the score and the verdict', () => {
    const { graph, figma, round } = reviewing()
    expect(finishReview.execute(figma, { review_id: round, score: 6, summary: 'Solid.' })).toEqual({
      review_id: round,
      score: 6
    })
    expect(findDesignReview(graph, round)?.review.score).toBe(6)
  })
})
