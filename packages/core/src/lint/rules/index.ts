import { keyBy } from 'es-toolkit/array'

import type { Rule } from '#core/lint/types'

import { imageDescribed, readingOrder, touchTargetSize, touchTargetSpacing } from './accessibility'
import { buttonGlow, colorContrast, effectStyleRequired, noHardcodedColors } from './color'
import { consistentRadius, consistentSpacing, pixelPerfect, preferAutoLayout } from './layout'
import {
  brokenImage,
  noDeeplyNested,
  noDefaultNames,
  noDetachedInstances,
  noEmptyFrames,
  noGroups,
  noHiddenLayers
} from './structure'
import {
  consistentFontSize,
  headingTracking,
  minTextSize,
  noMixedStyles,
  textStyleRequired,
  trackedCapsEyebrow
} from './text'

/** Every rule by its id, in the order interfaces list them. */
export const allRules: Record<string, Rule> = keyBy(
  [
    noHardcodedColors,
    noDefaultNames,
    preferAutoLayout,
    consistentSpacing,
    consistentRadius,
    consistentFontSize,
    colorContrast,
    touchTargetSize,
    touchTargetSpacing,
    imageDescribed,
    readingOrder,
    textStyleRequired,
    minTextSize,
    noHiddenLayers,
    noDeeplyNested,
    noEmptyFrames,
    pixelPerfect,
    noGroups,
    effectStyleRequired,
    noMixedStyles,
    noDetachedInstances,
    trackedCapsEyebrow,
    headingTracking,
    brokenImage,
    buttonGlow
  ],
  (rule) => rule.meta.id
)
