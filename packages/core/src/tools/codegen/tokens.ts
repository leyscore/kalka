import * as v from 'valibot'

import type { SceneGraph, VariableType } from '@kalka/scene-graph'

import type { DesignTokenFile } from '#core/io/formats/design-tokens'
import { flag, oneOf, text } from '#core/tools/input'
import { RUN, defineTool } from '#core/tools/schema'

export type TokenExportOptions = {
  format: 'css' | 'tailwind'
  /** Collection name, matched as a case-insensitive substring. */
  collection?: string
  type?: VariableType
}

export type TokenExport = {
  css: string
  tokenCount: number
  issues: string[]
  /** W3C design token files, for the `dtcg` format. */
  files?: DesignTokenFile[]
}

/** The document's variables as a token stylesheet, shared by the tool, the CLI, and the app. */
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

/** The document's variables and styles as W3C design token files. */
export async function exportTokenFiles(graph: SceneGraph) {
  const tokens = await import('#core/io/formats/design-tokens')
  const { files, issues } = tokens.exportDesignTokens(graph)
  return { files, issues: issues.map(tokens.designTokenIssueMessage) }
}

export const designToTokens = defineTool({
  name: 'design_to_tokens',
  description:
    'Write the document variables as a stylesheet of CSS custom properties: defaults in :root, every other mode under its condition (a selector such as [data-theme="dark"] or an @media query), aliases as var() references. The tailwind format puts tokens with a Tailwind v4 namespace (--color-*, --spacing-*, --radius-*, --text-*, …) in @theme and adds a @custom-variant per mode. The dtcg format returns W3C design token files instead: one per collection mode, text and effect styles as typography and shadow tokens, and a resolver document; collection and type filters do not apply to it. Issues lists tokens or modes that could not be written.',
  execution: RUN.readAsync,
  input: v.strictObject({
    format: v.optional(
      oneOf(
        ['css', 'tailwind', 'dtcg'],
        'css: :root and mode scopes; tailwind: @theme, mode scopes and variants; dtcg: W3C design token files'
      ),
      'css'
    ),
    collection: v.optional(text('Filter by collection name (substring, case-insensitive)')),
    type: v.optional(oneOf(['COLOR', 'FLOAT', 'STRING', 'BOOLEAN'], 'Filter by variable type'))
  }),
  execute: async (figma, args) => {
    if (args.format === 'dtcg') return exportTokenFiles(figma.graph)
    const { css, tokenCount, issues } = await exportTokenStylesheet(figma.graph, {
      ...args,
      format: args.format
    })
    return { output: css, tokenCount, issues }
  }
})

/** Said when files parse and hold no token, which would otherwise read as nothing to do. */
const NO_TOKENS_NOTE =
  'No token was found. Each token is an object with $value and $type, such as {"color":{"ink":{"$type":"color","$value":"#1b1a17"}}}.'

export const importDesignTokens = defineTool({
  name: 'import_design_tokens',
  description:
    'Import W3C design token (DTCG) files into the document as variables, and typography and shadow tokens as text and effect styles. Pass each file with its path: a file per mode grouped by folder, a .resolver.json with the files it refers to, or a Tokens Studio file with $themes. Collections and modes with the same names as existing ones are updated, variables are matched by name, and nothing is deleted. Returns what was added, updated, and skipped and why.',
  execution: RUN.editAsync,
  input: v.strictObject({
    files: v.pipe(
      v.array(v.object({ path: v.string(), text: v.string() })),
      v.minLength(1),
      v.description('Token files, each with its path (folders name collections) and JSON text')
    ),
    add_missing: v.optional(flag('Add tokens that match no variable (default true)'), true),
    styles: v.optional(flag('Make text and effect styles (default true)'), true)
  }),
  execute: async (figma, args) => {
    const tokens = await import('#core/io/formats/design-tokens')
    const bundle = tokens.readDesignTokens(args.files)
    const options = {
      ...tokens.defaultTokenImportOptions(figma.graph, bundle),
      addMissing: args.add_missing,
      styles: args.styles
    }
    const plan = tokens.planTokenImport(figma.graph, bundle, options)
    tokens.importTokensIntoGraph(figma.graph, figma.currentPageId, plan)
    const read = plan.counts.added + plan.counts.updated + plan.counts.skipped
    return {
      ...plan.counts,
      ...(read === 0 && bundle.issues.length === 0 ? { note: NO_TOKENS_NOTE } : {}),
      collections: plan.collections.map((collection) => collection.name),
      skipped: plan.skipped,
      issues: bundle.issues
    }
  }
})
