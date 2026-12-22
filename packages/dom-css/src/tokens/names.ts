import { claimName } from '#dom-css/names'
import { compact } from 'es-toolkit/array'
import valueParser from 'postcss-value-parser'
import { themeNamespaces, type ThemeNamespace } from 'twirlwind'

import type { SceneGraph, Variable, VariableScope } from '@kalka/scene-graph'

/**
 * How documents say each Tailwind namespace: the scopes Figma restricts a variable to, and the
 * group names people give their tokens besides the namespace's own.
 */
const NAMESPACE_SIGNS: Partial<
  Record<ThemeNamespace, { scopes?: VariableScope[]; groups?: string[] }>
> = {
  color: { groups: ['colors', 'colour', 'colours'] },
  spacing: { scopes: ['GAP', 'WIDTH_HEIGHT'], groups: ['space'] },
  radius: { scopes: ['CORNER_RADIUS'], groups: ['radii', 'rounded', 'corner', 'corners'] },
  text: { scopes: ['FONT_SIZE'], groups: ['font-size'] },
  leading: { scopes: ['LINE_HEIGHT'], groups: ['line-height'] },
  tracking: { scopes: ['LETTER_SPACING'], groups: ['letter-spacing'] },
  font: { scopes: ['FONT_FAMILY'], groups: ['fonts', 'font-family'] },
  'font-weight': { scopes: ['FONT_STYLE'], groups: ['weight'] },
  shadow: { groups: ['shadows'] },
  blur: { scopes: ['EFFECT_FLOAT'] }
}

const namespaceOfScope = new Map<VariableScope, ThemeNamespace>()
const namespaceOfGroup = new Map<string, ThemeNamespace>()
for (const namespace of themeNamespaces) {
  const signs = NAMESPACE_SIGNS[namespace]
  for (const scope of signs?.scopes ?? []) namespaceOfScope.set(scope, namespace)
  for (const group of [namespace, ...(signs?.groups ?? [])]) namespaceOfGroup.set(group, namespace)
}

/** The document's variables in the order its collections list them. */
export function collectionVariables(
  source: Pick<SceneGraph, 'variables' | 'variableCollections'>
): Variable[] {
  const ordered: Variable[] = []
  for (const { variableIds } of source.variableCollections.values())
    for (const id of variableIds) {
      const variable = source.variables.get(id)
      if (variable) ordered.push(variable)
    }
  return ordered
}

/**
 * Text as a Tailwind theme key: lowercase words with dashes between, `brandPrimary` giving
 * `brand-primary`. A digit stays with its word (`Heading/H1` is `heading-h1`, `Text/2xl` is
 * `text-2xl`), which is why this is not es-toolkit's `kebabCase`: that one would cut them apart.
 */
export function tokenSlug(text: string): string {
  const spaced = text.normalize('NFKC').replaceAll(/(?<=\p{Ll})(?=\p{Lu})/gu, ' ')
  return compact(spaced.toLowerCase().split(/[^\p{L}\p{N}]+/u)).join('-')
}

/**
 * Which Tailwind namespace a token falls in. Colors say it by their type; the rest by scopes that
 * all agree, or failing that by the group their name starts with.
 */
export function variableNamespace(variable: Variable): ThemeNamespace | undefined {
  if (variable.type === 'COLOR') return 'color'
  const [first, ...others] = (variable.scopes ?? []).map((scope) => namespaceOfScope.get(scope))
  if (first && others.every((other) => other === first)) return first
  const [group = ''] = variable.name.split('/', 1)
  return namespaceOfGroup.get(tokenSlug(group))
}

/**
 * Reads the custom property out of a token's code snippet, dashes removed: `brand` for `--brand`,
 * `var(--brand)` and `var(--brand, red)`. Snippets of any other kind, a utility class for
 * instance, hold no name.
 */
export function parseCSSName(snippet: string | undefined): string | undefined {
  if (!snippet) return undefined
  const written = valueParser(snippet).nodes.filter(({ type }) => type !== 'space')
  if (written.length !== 1) return undefined
  let [word] = written
  if (word.type === 'function' && word.value === 'var') {
    const argument = word.nodes.find(({ type }) => type !== 'space')
    if (!argument) return undefined
    word = argument
  }
  const property = word.type === 'word' ? /^--(.+)$/su.exec(word.value) : null
  return property?.[1]
}

/** The name the document itself chose for the token, through its web code syntax. */
export function explicitCSSName(variable: Variable): string | undefined {
  return parseCSSName(variable.codeSyntax?.WEB)
}

/** Whether `name` is `prefix` or carries on from it with a dash. */
const extendsName = (name: string, prefix: string) =>
  name === prefix || name.startsWith(`${prefix}-`)

/**
 * A custom property name made from the token's own: `Gray/50` gives `color-gray-50` for a color,
 * `Space/small` gives `spacing-small`. Groups that only repeat the namespace or the segment after
 * them are dropped, as in `Gap/gap-1`. Tokens may share the result; `variableCSSNames` settles that.
 */
export function deriveCSSName(variable: Variable): string {
  const namespace = variableNamespace(variable)
  const path = compact(variable.name.split('/').map(tokenSlug))
  const saysNamespace = namespace !== undefined && namespaceOfGroup.get(path[0]) === namespace
  const kept = saysNamespace && path.length > 1 ? path.slice(1) : path
  const name =
    kept
      .filter((segment, at) => at === kept.length - 1 || !extendsName(kept[at + 1], segment))
      .join('-') || 'token'
  return namespace === undefined || extendsName(name, namespace) ? name : `${namespace}-${name}`
}

/**
 * One custom property name per variable, dashes removed, unique across the document. Names given
 * in code syntax are served first, each to the first token that asks for it. Every other token
 * gets its derived name, numbered when that one is gone.
 */
export function variableCSSNames(variables: Iterable<Variable>): Map<string, string> {
  const names = new Map<string, string>()
  const taken = new Set<string>()
  const unnamed: Variable[] = []
  for (const variable of variables) {
    const wanted = explicitCSSName(variable)
    if (wanted && !taken.has(wanted)) names.set(variable.id, claimName(wanted, taken))
    else unnamed.push(variable)
  }
  for (const variable of unnamed)
    if (!names.has(variable.id))
      names.set(variable.id, claimName(deriveCSSName(variable), taken, { separator: '-' }))
  return names
}

/** The web code syntax that `parseCSSName` reads `name` back from. */
export function cssNameCodeSyntax(name: string): string {
  return `var(--${name})`
}
