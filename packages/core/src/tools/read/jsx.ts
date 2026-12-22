import * as v from 'valibot'

import { sceneNodeToJSX } from '@kalka/design-jsx'

import { jsxPatch } from '#core/tools/analyze/diff/jsx'
import { nodeComparisonInput, nodeIdInput } from '#core/tools/input'
import { notFound } from '#core/tools/layers'
import { RUN, defineTool } from '#core/tools/schema'

const MAX_INLINE_JSX_LENGTH = 12_000

export const getJSX = defineTool({
  name: 'get_jsx',
  description:
    'Read a node and its children as JSX, in the same syntax the render tool takes. Changes nothing. ' +
    `JSX longer than ${MAX_INLINE_JSX_LENGTH} characters is cut, and the result says so.`,
  execution: RUN.read,
  input: v.strictObject({
    id: nodeIdInput,
    path: v.optional(
      v.pipe(
        v.string(),
        v.minLength(1),
        v.description(
          'Write the complete JSX to this path instead of returning it (requires KALKA_MCP_ROOT)'
        )
      )
    )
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
    'Structural diff between two nodes in JSX format. Shows added/removed children, changed props.',
  execution: RUN.read,
  input: nodeComparisonInput,
  execute({ graph }, { from, to }) {
    const before = graph.getNode(from)
    if (!before) return notFound(from)
    const after = graph.getNode(to)
    if (!after) return notFound(to)
    const [old, current] = [from, to].map((id) => sceneNodeToJSX(id, graph))
    const diff = jsxPatch(before.name, after.name, old, current)
    return { diff, ...(diff === null && { message: 'No differences' }) }
  }
})
