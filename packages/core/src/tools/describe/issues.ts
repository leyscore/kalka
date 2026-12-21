import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import * as appearance from './checks/appearance'
import * as flex from './checks/flex'
import * as spacing from './checks/spacing'
import * as structure from './checks/structure'
import * as text from './checks/text'
import { isContainer, isFlex, subjectOf, type Check, type DescribeIssue } from './subject'

/** Every check, in the order their findings are reported, and which layers it is meant for. */
const CHECKS: Array<{ on?: (layer: SceneNode) => boolean; checks: Check[] }> = [
  {
    checks: [
      structure.offPixel,
      appearance.emptyFrame,
      appearance.unpaintedShape,
      appearance.emptyIcon,
      appearance.smallTouchTarget,
      spacing.gapOffGrid,
      appearance.halfStroke,
      appearance.unclippedImage,
      structure.needlessWrappers,
      appearance.lostInParent,
      appearance.missingImage,
      appearance.faintPaint,
      text.fadedText
    ]
  },
  {
    on: isContainer,
    checks: [
      text.unreadableText,
      structure.sharedNames,
      structure.fillsWithoutFlex,
      structure.sliver
    ]
  },
  {
    on: (layer) => isContainer(layer) && isFlex(layer),
    checks: [
      flex.wrapWithoutRowGap,
      flex.idleJustifyBetween,
      flex.idleStretch,
      flex.packedAtStart,
      flex.turnedDivider,
      flex.growInHug,
      flex.growOverSize,
      flex.spilledContent,
      flex.tooManyChildren,
      flex.collapsedHug,
      text.looseText,
      flex.wideAcross,
      flex.oddSibling,
      flex.shrunkenFlex
    ]
  },
  {
    checks: [
      appearance.mismatchedRadius,
      text.largeCapitals,
      spacing.gapOverPadding,
      spacing.spacingOffStep,
      spacing.unevenSiblings,
      text.nestedText,
      spacing.textWithoutPadding,
      spacing.tightButton,
      spacing.topHeavyRow
    ]
  }
]

/** What looks wrong with a layer, for the agent that drew it to fix. */
export function detectIssues(layer: SceneNode, grid: number, graph: SceneGraph): DescribeIssue[] {
  const subject = subjectOf(layer, graph, grid)
  return CHECKS.filter(({ on }) => on?.(layer) ?? true).flatMap(({ checks }) =>
    checks.flatMap((check) => [...check(subject)])
  )
}
