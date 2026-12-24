import * as v from 'valibot'

import { sceneNodeToJSX } from '@kalka/design-jsx'

import { jsxPatch, type NamedJSX } from '#core/tools/analyze/diff/jsx'
import { nodeComparisonInput, nodeIdInput, text } from '#core/tools/input'
import { notFound } from '#core/tools/layers'
import { RUN, defineTool } from '#core/tools/schema'

const MAX_INLINE_JSX_LENGTH = 12_000

const FILE_NOTE = 'File to save all of the JSX in, rather than returning it (needs KALKA_MCP_ROOT)'

export const getJSX = defineTool({
  name: 'get_jsx',
  description:
    'Get a layer with all inside it as JSX that the render tool would take back. The document stays as it is. ' +
    `Past ${MAX_INLINE_JSX_LENGTH} characters the JSX is cut, with a note about it.`,
  execution: RUN.read,
  input: v.strictObject({
    id: nodeIdInput,
    path: v.optional(v.pipe(text(FILE_NOTE), v.minLength(1), v.description(FILE_NOTE)))
  }),
  // Only the MCP server with a root writes files; elsewhere a path would return all the JSX inline.
  inputExposure: { path: { ai: false, webmcp: false } },
  execute(figma, { id, path }) {
    const layer = figma.graph.getNode(id)
    if (!layer) return notFound(id)
    const { name } = layer
    const jsx = sceneNodeToJSX(id, figma.graph)
    const totalLength = jsx.length
    if (path !== undefined || totalLength <= MAX_INLINE_JSX_LENGTH) return { id, name, jsx }
    return {
      id,
      name,
      jsx: jsx.slice(0, MAX_INLINE_JSX_LENGTH),
      truncated: true,
      totalLength,
      note: `JSX cut at ${MAX_INLINE_JSX_LENGTH} of ${totalLength} characters.`
    }
  }
})

export const diffJSX = defineTool({
  name: 'diff_jsx',
  description:
    'Compare two layers by their JSX and return a unified diff: children that come or go, attributes that differ.',
  execution: RUN.read,
  input: nodeComparisonInput,
  execute({ graph }, { from, to }) {
    const sources: NamedJSX[] = []
    for (const id of [from, to]) {
      const layer = graph.getNode(id)
      if (!layer) return notFound(id)
      sources.push({ name: layer.name, jsx: sceneNodeToJSX(id, graph) })
    }
    const diff = jsxPatch(sources[0], sources[1])
    return diff === null ? { diff, message: 'No differences' } : { diff }
  }
})
