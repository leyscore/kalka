import { figmaSchema } from '@kalka/kiwi/fig'
import type { NodeChange } from '@kalka/kiwi/fig/codec'
import type { FontFeature } from '@kalka/scene-graph'

/**
 * A record has three places for OpenType features: a switch for each of the common ones, a
 * choice for each group of features that exclude one another, and two lists for the rest.
 */
const SWITCHES = [
  ['LIGA', 'fontVariantCommonLigatures'],
  ['CALT', 'fontVariantContextualLigatures'],
  ['DLIG', 'fontVariantDiscretionaryLigatures'],
  ['HLIG', 'fontVariantHistoricalLigatures'],
  ['ORDN', 'fontVariantOrdinal'],
  ['ZERO', 'fontVariantSlashedZero']
] as const

interface FeatureChoice {
  tag: string
  field: keyof NodeChange
  choice: string
  alsoBy?: string
}

/** What each feature is written as in its group, and the choice that also turns it on when read. */
const CHOICES = [
  { tag: 'LNUM', field: 'fontVariantNumericFigure', choice: 'LINING' },
  { tag: 'ONUM', field: 'fontVariantNumericFigure', choice: 'OLDSTYLE' },
  { tag: 'PNUM', field: 'fontVariantNumericSpacing', choice: 'PROPORTIONAL' },
  { tag: 'TNUM', field: 'fontVariantNumericSpacing', choice: 'TABULAR' },
  { tag: 'FRAC', field: 'fontVariantNumericFraction', choice: 'DIAGONAL' },
  { tag: 'AFRC', field: 'fontVariantNumericFraction', choice: 'STACKED' },
  // Turning capitals small as well keeps the small letters small.
  { tag: 'SMCP', field: 'fontVariantCaps', choice: 'SMALL', alsoBy: 'ALL_SMALL' },
  { tag: 'PCAP', field: 'fontVariantCaps', choice: 'PETITE', alsoBy: 'ALL_PETITE' },
  { tag: 'C2SC', field: 'fontVariantCaps', choice: 'ALL_SMALL' },
  { tag: 'C2PC', field: 'fontVariantCaps', choice: 'ALL_PETITE' },
  { tag: 'UNIC', field: 'fontVariantCaps', choice: 'UNICASE' },
  { tag: 'TITL', field: 'fontVariantCaps', choice: 'TITLING' }
] as const satisfies FeatureChoice[]

const SWITCH_OF = new Map<string, (typeof SWITCHES)[number][1]>(SWITCHES)
const CHOICE_OF = new Map<string, (typeof CHOICES)[number]>(
  CHOICES.map((feature) => [feature.tag, feature])
)

/** The features Figma's schema has a name for: writing any other in a list fails the whole file. */
const LISTED: ReadonlySet<string> = new Set(
  figmaSchema.definitions
    .find(({ name }) => name === 'OpenTypeFeature')
    ?.fields.map(({ name }) => name)
)

/** The features a record sets. One named in several places is as the first of them says. */
export function convertFontFeatures(nc: NodeChange): FontFeature[] {
  const features = new Map<string, boolean>()
  const read = (name: string, enabled: boolean) => {
    const tag = name.toUpperCase()
    if (!features.has(tag)) features.set(tag, enabled)
  }
  for (const [tag, field] of SWITCHES) {
    const enabled = nc[field]
    if (enabled !== undefined) read(tag, enabled)
  }
  for (const feature of CHOICES) {
    const chosen = nc[feature.field]
    if (chosen === undefined) continue
    if (chosen === feature.choice || ('alsoBy' in feature && chosen === feature.alsoBy))
      read(feature.tag, true)
  }
  for (const tag of nc.toggledOnOTFeatures ?? []) read(tag, true)
  for (const tag of nc.toggledOffOTFeatures ?? []) read(tag, false)
  return Array.from(features, ([tag, enabled]) => ({ tag, enabled }))
}

/** Sets features on a record, leaving out those Figma's files cannot name. */
export function applyFontFeaturesToKiwi(nc: NodeChange, features: FontFeature[]): void {
  const on: string[] = []
  const off: string[] = []
  const turnedOff = new Set<(typeof CHOICES)[number]['field']>()
  for (const { tag: name, enabled } of features) {
    const tag = name.toUpperCase()
    const switched = SWITCH_OF.get(tag)
    const choice = CHOICE_OF.get(tag)
    if (switched) nc[switched] = enabled
    else if (choice) {
      if (enabled) nc[choice.field] = choice.choice
      else turnedOff.add(choice.field)
    } else if (LISTED.has(tag)) (enabled ? on : off).push(tag)
  }
  // Turning a feature off picks none of its group, unless another of them is on.
  for (const field of turnedOff) nc[field] ??= 'NORMAL'
  if (on.length > 0) nc.toggledOnOTFeatures = on
  if (off.length > 0) nc.toggledOffOTFeatures = off
}
