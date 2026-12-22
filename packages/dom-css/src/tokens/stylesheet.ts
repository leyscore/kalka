import type {
  SceneGraph,
  Variable,
  VariableCollection,
  VariableCollectionMode,
  VariableValue
} from '@kalka/scene-graph'

import { aliasTarget, tokenText } from './literals'
import { defaultModeCondition, modeSlug } from './modes'
import { collectionVariables, tokenSlug, variableCSSNames, variableNamespace } from './names'
import { createTokenValidator, parseWithBrowser, type TokenValidator } from './validate'

/** Plain custom properties, or a Tailwind theme with a variant per mode. */
export type TokenStylesheetFormat = 'css' | 'tailwind'

/** Something the document asks for that the stylesheet leaves out, and where it comes from. */
export type TokenStylesheetIssue = {
  message: string
  variableId?: string
  collectionId?: string
  modeId?: string
}

export type TokenStylesheetOptions = {
  format: TokenStylesheetFormat
  /** Which tokens to declare. The others still count for naming, so aliases to them resolve. */
  include?: (variable: Variable) => boolean
}

export type TokenStylesheet = {
  css: string
  issues: TokenStylesheetIssue[]
}

type TokenSource = Pick<SceneGraph, 'variables' | 'variableCollections'>

/** Custom properties by variable id: the property's name and its value. */
type Declarations = Map<string, { property: string; value: string }>

/** A mode other than its collection's default, with what it changes and where that applies. */
interface Override {
  collection: VariableCollection
  mode: VariableCollectionMode
  condition: string
  declarations: Declarations
}

const isAtRule = (condition: string) => condition.trimStart().startsWith('@')

/** Reads a document's variables as CSS, noting in `issues` whatever has no CSS. */
class TokenReader {
  readonly issues: TokenStylesheetIssue[] = []
  readonly #source: TokenSource
  readonly #validate: TokenValidator
  readonly #names: ReadonlyMap<string, string>
  readonly #variables: Variable[]
  /** What the variables are worth before any mode is chosen. */
  readonly defaults: Declarations = new Map()

  constructor(
    source: TokenSource,
    validate: TokenValidator,
    include: (variable: Variable) => boolean
  ) {
    const everything = collectionVariables(source)
    this.#source = source
    this.#validate = validate
    this.#names = variableCSSNames(everything)
    this.#variables = everything.filter(include)
    for (const variable of this.#variables)
      this.#declare(this.defaults, variable, this.#defaultMode(variable), this.#restValue(variable))
  }

  /** The included variables of `declarations`, in document order. */
  *entries(declarations: Declarations): Generator<[Variable, string]> {
    for (const variable of this.#variables) {
      const declared = declarations.get(variable.id)
      if (declared) yield [variable, `${declared.property}: ${declared.value};`]
    }
  }

  /** The modes that change something, collection by collection. */
  overrides(): Override[] {
    return [...this.#source.variableCollections.values()].flatMap((collection) =>
      collection.modes.flatMap((mode) => {
        if (mode.modeId === collection.defaultModeId) return []
        const condition = this.#condition(collection, mode)
        if (condition === undefined) return []
        const declarations = this.#changedIn(collection, mode)
        return declarations.size > 0 ? [{ collection, mode, condition, declarations }] : []
      })
    )
  }

  #defaultMode(variable: Variable): string {
    return this.#source.variableCollections.get(variable.collectionId)?.defaultModeId ?? ''
  }

  #restValue(variable: Variable): VariableValue | undefined {
    return variable.valuesByMode[this.#defaultMode(variable)]
  }

  #declare(
    into: Declarations,
    variable: Variable,
    modeId: string,
    value: VariableValue | undefined
  ): void {
    const report = (message: string) =>
      this.issues.push({ message: `${variable.name} ${message}`, variableId: variable.id, modeId })
    const name = this.#names.get(variable.id) ?? variable.id
    const text = tokenText(variable, modeId, value, this.#names)
    if ('problem' in text) report(text.problem)
    else if (this.#validate.declaration(name, text.css))
      into.set(variable.id, { property: `--${name}`, value: text.css })
    else report(`is not a valid CSS declaration: --${name}: ${text.css}`)
  }

  #condition(collection: VariableCollection, mode: VariableCollectionMode): string | undefined {
    const condition = mode.condition ?? defaultModeCondition(collection, mode)
    if (this.#validate.condition(condition)) return condition
    this.issues.push({
      message: `${collection.name}: ${mode.name} has a condition that is not a selector or a @media, @supports or @container query: ${condition}`,
      collectionId: collection.id,
      modeId: mode.modeId
    })
    return undefined
  }

  /**
   * What has to be declared again for a mode: the collection's own tokens it gives another value,
   * then every token, of any collection, aliased to one of those. The alias itself reads the same
   * in both, but a custom property is inherited already resolved, so `--primary: var(--blue)` left
   * on `:root` would go on giving the blue of `:root`.
   */
  #changedIn(collection: VariableCollection, mode: VariableCollectionMode): Declarations {
    const inMode = new Map(this.defaults)
    const valueOf = (variable: Variable) =>
      variable.collectionId === collection.id
        ? (variable.valuesByMode[mode.modeId] ?? this.#restValue(variable))
        : this.#restValue(variable)

    /** Whether each token reads differently in the mode, for the tokens settled so far. */
    const differs = new Map<string, boolean>()
    for (const variable of this.#variables) {
      if (variable.collectionId !== collection.id) continue
      this.#declare(inMode, variable, mode.modeId, valueOf(variable))
      const { id } = variable
      if (inMode.get(id)?.value !== this.defaults.get(id)?.value) differs.set(id, true)
    }

    const included = new Map(this.#variables.map((variable) => [variable.id, variable]))
    for (const { id: start } of this.#variables) {
      const chain: string[] = []
      let id: string | undefined = start
      while (id !== undefined && !differs.has(id)) {
        const variable: Variable | undefined = inMode.has(id) ? included.get(id) : undefined
        // Settled as unchanged until the end of the chain says otherwise, which also stops loops.
        differs.set(id, false)
        chain.push(id)
        id = variable && aliasTarget(valueOf(variable))
      }
      if (id !== undefined && differs.get(id)) for (const link of chain) differs.set(link, true)
    }
    return new Map([...inMode].filter(([id]) => differs.get(id)))
  }
}

const block = (selector: string, lines: Iterable<string>, indent = '') =>
  [
    `${indent}${selector} {`,
    ...Array.from(lines, (line) => `${indent}  ${line}`),
    `${indent}}`
  ].join('\n')

function overrideBlock({ collection, mode, condition }: Override, lines: string[]): string {
  const body = isAtRule(condition)
    ? `${condition} {\n${block(':root', lines, '  ')}\n}`
    : block(condition, lines)
  return `/* ${collection.name}: ${mode.name} */\n${body}`
}

/**
 * A `@custom-variant` per mode, named after it, so markup can say `dark:`. When two collections
 * have a mode of the same name, both variants say which collection they are of.
 */
function customVariants(overrides: Override[]): string {
  const slugs = overrides.map(({ collection, mode }) => modeSlug(collection, mode))
  return overrides
    .map(({ collection, condition }, at) => {
      const slug = slugs[at]
      const ambiguous = slugs.indexOf(slug) !== slugs.lastIndexOf(slug)
      const name = ambiguous ? `${tokenSlug(collection.name)}-${slug}` : slug
      const when = isAtRule(condition) ? condition : `&:where(${condition}, ${condition} *)`
      return `@custom-variant ${name} (${when});`
    })
    .join('\n')
}

/**
 * Writes variables as custom properties. Default modes come first, in `:root`; for Tailwind the
 * tokens of a theme namespace go in `@theme`, where they make utilities. A block per other mode
 * follows with what it changes, under its condition. Aliases are written as `var()`.
 */
export function buildTokenStylesheet(
  source: TokenSource,
  { format, include = () => true }: TokenStylesheetOptions,
  validate: TokenValidator
): TokenStylesheet {
  const reader = new TokenReader(source, validate, include)
  const linesOf = (declarations: Declarations) =>
    Array.from(reader.entries(declarations), ([, line]) => line)

  const theme: string[] = []
  const root: string[] = []
  for (const [variable, line] of reader.entries(reader.defaults)) {
    const themed = format === 'tailwind' && variableNamespace(variable) !== undefined
    ;(themed ? theme : root).push(line)
  }
  const overrides = reader.overrides()

  const sections = [
    ...(theme.length > 0 ? [block('@theme', theme)] : []),
    ...(root.length > 0 ? [block(':root', root)] : []),
    ...overrides.map((override) => overrideBlock(override, linesOf(override.declarations))),
    ...(format === 'tailwind' && overrides.length > 0 ? [customVariants(overrides)] : [])
  ]
  return {
    css: sections.length > 0 ? `${sections.join('\n\n')}\n` : '',
    issues: reader.issues
  }
}

/**
 * The validator for where this runs. A page has the browser's own CSS parser; the CLI and the MCP
 * server load a headless one the first time they need it. That package is empty when bundled for
 * browsers, so a page must never get there.
 */
export async function loadTokenValidator(): Promise<TokenValidator> {
  if (typeof CSSStyleSheet !== 'function') return (await import('./cssom-validator')).tokenValidator
  return createTokenValidator(parseWithBrowser)
}

/** `buildTokenStylesheet` with the validator of the current environment. */
export async function tokenStylesheet(
  source: TokenSource,
  options: TokenStylesheetOptions
): Promise<TokenStylesheet> {
  const validate = await loadTokenValidator()
  return buildTokenStylesheet(source, options, validate)
}
