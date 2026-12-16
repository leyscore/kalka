import * as v from 'valibot'

/**
 * A design review: a second agent looks at frames another one made, with the `/critique` and
 * `/anti-slop` skills, and leaves its verdict and numbered findings as comment threads. Kept as
 * comments, they are saved with the document, reach MCP agents, and never enter the undo history.
 */

/** How much a finding weighs, as `/critique` ranks them: the task fails, worth fixing, or polish. */
export const REVIEW_SEVERITIES = ['blocking', 'important', 'minor'] as const
export type ReviewSeverity = (typeof REVIEW_SEVERITIES)[number]

/** The highest score a review gives. */
export const REVIEW_MAX_SCORE = 10

/** The review as a whole: what it looked at, and its score once it is done. */
export interface DesignReviewVerdict {
  kind: 'verdict'
  /** The review's id, which its findings carry: the id of this thread. */
  round: string
  /** The frames it reviews. */
  frames: string[]
  /** Out of {@link REVIEW_MAX_SCORE}, set when the reviewer finishes. */
  score?: number
}

/** One problem the reviewer found, pinned on its layer. */
export interface DesignReviewFinding {
  kind: 'finding'
  round: string
  /** Its number on the canvas, from 1 in the order found. */
  number: number
  severity: ReviewSeverity
  /** The concrete change that fixes it, with values. */
  fix: string
}

export type DesignReviewMark = DesignReviewVerdict | DesignReviewFinding

const round = v.pipe(v.string(), v.minLength(1), v.maxLength(64))

export const designReviewSchema = v.variant('kind', [
  v.object({
    kind: v.literal('verdict'),
    round,
    frames: v.pipe(v.array(v.pipe(v.string(), v.maxLength(64))), v.maxLength(50)),
    score: v.optional(v.pipe(v.number(), v.finite(), v.minValue(0), v.maxValue(REVIEW_MAX_SCORE)))
  }),
  v.object({
    kind: v.literal('finding'),
    round,
    number: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(999)),
    severity: v.picklist(REVIEW_SEVERITIES),
    fix: v.pipe(v.string(), v.maxLength(2000))
  })
])
