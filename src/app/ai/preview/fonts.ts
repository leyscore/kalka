import { uniq } from 'es-toolkit/array'

import { weightToStyle, type FontFamilyStyle } from '@kalka/scene-graph'

/** Families the browser always has: nothing to load for them. */
const GENERIC_FAMILIES = new Set([
  'serif',
  'sans-serif',
  'monospace',
  'cursive',
  'fantasy',
  'math',
  'emoji',
  'fangsong',
  'system-ui',
  '-apple-system',
  'blinkmacsystemfont',
  'inherit',
  'initial',
  'unset',
  'revert',
  'revert-layer'
])

/** Regular and Bold cover body text and the headings that are bold by default. */
const DEFAULT_WEIGHTS = [400, 700]

const NAMED_WEIGHTS: Record<string, number> = { normal: 400, bold: 700 }

function firstFamily(value: string): string | null {
  const first = value
    .split(',')[0]
    ?.trim()
    .replace(/^["']|["']$/g, '')
    .trim()
  if (!first || first.startsWith('var(') || first.startsWith('ui-')) return null
  return GENERIC_FAMILIES.has(first.toLowerCase()) ? null : first
}

function declarations(text: string, property: string): string[] {
  // Only finished declarations: a streamed sheet can stop in the middle of a family name.
  const pattern = new RegExp(`(?:^|[;{\\s])${property}\\s*:\\s*([^;}!]+)(?=[;}!])`, 'gi')
  return [...text.matchAll(pattern)].flatMap((match) => (match[1] ? [match[1].trim()] : []))
}

/** The CSS a draft carries: its style sheets and its inline styles, which the parser closed. */
export function draftCSS(fragment: DocumentFragment): string {
  return [
    ...[...fragment.querySelectorAll('style')].map((style) => style.textContent),
    ...[...fragment.querySelectorAll('[style]')].map((el) => `${el.getAttribute('style') ?? ''};`)
  ].join('\n')
}

/**
 * The font faces a streamed HTML draft names, so the preview can load them while the agent
 * writes instead of switching fonts when the layers are committed.
 */
export function draftFontFaces(text: string): FontFamilyStyle[] {
  const families = uniq(
    declarations(text, 'font-family').flatMap((value) => firstFamily(value) ?? [])
  )
  if (families.length === 0) return []
  const weights = uniq([
    ...DEFAULT_WEIGHTS,
    ...declarations(text, 'font-weight').flatMap((value) => {
      const weight = NAMED_WEIGHTS[value.toLowerCase()] ?? Number(value)
      return Number.isFinite(weight) && weight >= 100 && weight <= 900 ? [weight] : []
    })
  ])
  return families.flatMap((family) =>
    weights.map((weight) => ({ family, style: weightToStyle(weight) }))
  )
}
