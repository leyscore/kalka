import * as v from 'valibot'

import type { SceneGraph, VariableType } from '@kalka/scene-graph'

import type { DesignTokenFile } from '#core/io/formats/design-tokens'
import { flag, oneOf, text } from '#core/tools/input'
import { RUN, defineTool } from '#core/tools/schema'

/** Variables to write: all of them, or those of one type, or of collections with this in the name. */
interface TokenFilter {
  type?: VariableType
  collection?: string
}

export interface TokenExportOptions extends TokenFilter {
  format: 'css' | 'tailwind'
}

export interface TokenExport {
  css: string
  /** W3C design token files, for the `dtcg` format, which has no stylesheet. */
  files?: DesignTokenFile[]
  /** Tokens and modes left out, and why. */
  issues: string[]
  tokenCount: number
}

/** Writes the variables as CSS or as a Tailwind theme. The app and the CLI call it as well. */
export async function exportTokenStylesheet(
  graph: SceneGraph,
  { format, collection, type }: TokenExportOptions
): Promise<TokenExport> {
  const wanted = (collection ?? '').toLowerCase()
  const chosen = new Set<string>()
  for (const { id, collectionId, type: kind } of graph.variables.values()) {
    const owner = graph.variableCollections.get(collectionId)
    if (!owner?.name.toLowerCase().includes(wanted)) continue
    if (!type || kind === type) chosen.add(id)
  }
  if (chosen.size === 0) return { css: '', tokenCount: 0, issues: [] }

  const { tokenStylesheet } = await import('@kalka/dom-css/export')
  const written = await tokenStylesheet(graph, { format, include: ({ id }) => chosen.has(id) })
  return {
    css: written.css,
    tokenCount: chosen.size,
    issues: written.issues.map(({ message }) => message)
  }
}

/** Writes variables and styles in the W3C format for design tokens. */
export async function exportTokenFiles(graph: SceneGraph) {
  const tokens = await import('#core/io/formats/design-tokens')
  const { files, issues } = tokens.exportDesignTokens(graph)
  return { files, issues: issues.map(tokens.designTokenIssueMessage) }
}

export const designToTokens = defineTool({
  name: 'design_to_tokens',
  description:
    'Turn the variables of the document into code. css: custom properties, with the default mode in :root and each other mode under what switches it on, a selector like [data-theme="dark"] or an @media query; an alias becomes a var(). tailwind: the same for Tailwind v4, with tokens it knows (--color-*, --spacing-*, --radius-*, --text-*, …) in @theme and a @custom-variant for each mode. dtcg: W3C design token files, one for each mode of a collection, with text and effect styles as typography and shadow tokens and a resolver file; it always covers the whole document. What could not be written is listed in issues.',
  execution: RUN.readAsync,
  input: v.strictObject({
    format: v.optional(
      oneOf(
        ['css', 'tailwind', 'dtcg'],
        'What to write: a CSS stylesheet, a Tailwind v4 theme, or W3C design token files (default: css)'
      ),
      'css'
    ),
    collection: v.optional(text('Only collections with this in their name, in any case')),
    type: v.optional(oneOf(['COLOR', 'FLOAT', 'STRING', 'BOOLEAN'], 'Only variables of this type'))
  }),
  execute: async (figma, args) => {
    const { format, ...filter } = args
    if (format === 'dtcg') return exportTokenFiles(figma.graph)
    const { css: output, ...rest } = await exportTokenStylesheet(figma.graph, { format, ...filter })
    return { output, ...rest }
  }
})

const tokenFile = v.object({ path: v.string(), text: v.string() })

/** Said when files parse and hold no token, which would otherwise read as nothing to do. */
const NO_TOKENS_NOTE =
  'No token was found. Each token is an object with $value and $type, such as {"color":{"ink":{"$type":"color","$value":"#1b1a17"}}}.'

export const importDesignTokens = defineTool({
  name: 'import_design_tokens',
  description:
    'Bring design token files (W3C DTCG) into the document: tokens become variables, typography and shadow tokens become text and effect styles. Three layouts work: folders with one file per mode, a .resolver.json along with the files it names, or one Tokens Studio file with $themes. Whatever has the same name in the document is updated, the rest is added, and nothing is ever deleted. The answer counts both, and says what was skipped and why.',
  execution: RUN.editAsync,
  input: v.strictObject({
    files: v.pipe(
      v.array(tokenFile),
      v.minLength(1),
      v.description('The files, with their paths: a folder name becomes a collection name')
    ),
    add_missing: v.optional(
      flag('Create the variables the document does not have yet (default: true)'),
      true
    ),
    styles: v.optional(flag('Create text and effect styles too (default: true)'), true)
  }),
  execute: async (figma, args) => {
    const tokens = await import('#core/io/formats/design-tokens')
    const bundle = tokens.readDesignTokens(args.files)
    const defaults = tokens.defaultTokenImportOptions(figma.graph, bundle)
    const wanted = { addMissing: args.add_missing, styles: args.styles }
    const plan = tokens.planTokenImport(figma.graph, bundle, { ...defaults, ...wanted })
    tokens.importTokensIntoGraph(figma.graph, plan)
    const { counts, skipped } = plan
    const { issues } = bundle
    const collections = plan.collections.map(({ name }) => name)
    const nothingRead = issues.length === 0 && counts.added + counts.updated + counts.skipped === 0
    return { ...counts, ...(nothingRead && { note: NO_TOKENS_NOTE }), collections, skipped, issues }
  }
})
