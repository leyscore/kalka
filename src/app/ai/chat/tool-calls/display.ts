import { getToolName, isToolUIPart, type UIDataTypes, type UIMessagePart, type UITools } from 'ai'
import { isEmptyObject } from 'es-toolkit/predicate'
import { isValid } from 'js-base64'

import { isRecord, outputFailure } from '@/app/ai/chat/tool-calls/output'

export type ChatMessagePart = UIMessagePart<UIDataTypes, UITools>
export type ToolCallPart = Extract<ChatMessagePart, { toolCallId: string }>

/** The server an agent names before an MCP tool, such as `mcp__kalka__write_html`. */
const MCP_SERVER = /^mcp__[^_]+__/

/** The longest summary a call's row has room for. */
const SUMMARY_LENGTH = 60

/** The arguments that say the most about a call, the most telling first. */
const TELLING_ARGUMENTS = ['name', 'query', 'text', 'question', 'path', 'id'] as const

/** Where a call names the layers it works on, and where its answer names those it made. */
const INPUT_LAYERS = ['id', 'ids', 'replace_id', 'parent_id', 'parentId'] as const
const OUTPUT_LAYERS = ['id', 'ids', 'selection', 'results', 'created'] as const

const IMAGE_MEDIA_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp'])

/** What the call was given, or answered: its named fields, none while there are none. */
function inputOf(part: ToolCallPart): Record<string, unknown> {
  return isRecord(part.input) ? part.input : {}
}

function answerOf(part: ToolCallPart): Record<string, unknown> {
  return part.state === 'output-available' && isRecord(part.output) ? part.output : {}
}

export function toolName(part: ToolCallPart): string {
  return getToolName(part).replace(MCP_SERVER, '')
}

export function toolDisplayName(part: ToolCallPart): string {
  const spaced = toolName(part).replaceAll('_', ' ')
  return spaced.replace(/\b\w/g, (letter) => letter.toUpperCase())
}

/** The first line of `text`, cut to the room a row has. */
function headline(text: string): string {
  const [first = ''] = text.trim().split('\n', 1)
  const line = first.trim()
  return line.length <= SUMMARY_LENGTH ? line : `${line.slice(0, SUMMARY_LENGTH - 1)}…`
}

/** Names a JSX call after its root, as in `Frame “Pricing”`. */
function jsxHeadline(jsx: string): string {
  // The root's opening tag may still be streaming in. Only its own attributes are read: a
  // child's name must not label the root.
  const root = /<(?<element>[A-Z][\w.]*)(?<attributes>[^>]*)/.exec(jsx)?.groups
  if (!root) return ''
  const name = /\bname=["'{]+([^"'}]+)/.exec(root.attributes)?.[1]
  return name ? `${root.element} “${headline(name)}”` : root.element
}

/**
 * Explains a call in a few words under its title. The input may still be arriving, so any field can
 * be missing.
 */
export function toolSummary(part: ToolCallPart): string {
  const input = inputOf(part)
  const { jsx, code, ids } = input
  if (typeof jsx === 'string') return jsxHeadline(jsx)
  if (typeof code === 'string') return headline(code)
  if (Array.isArray(ids) && ids.length > 1) return `${ids.length} nodes`
  for (const argument of TELLING_ARGUMENTS) {
    const value = input[argument]
    if (typeof value === 'string' && value.trim()) return headline(value)
  }
  return ''
}

/** The layer ids in a field: one, several, or the layers themselves. */
function* layerIds(value: unknown): Generator<string> {
  for (const item of Array.isArray(value) ? value : [value]) {
    if (typeof item === 'string') yield item
    else if (Array.isArray(value) && isRecord(item) && typeof item.id === 'string') yield item.id
  }
}

/**
 * Collects layer ids from both the input and the answer; the card offers each as a chip that
 * selects it.
 */
export function toolNodeIds(part: ToolCallPart): string[] {
  const input = inputOf(part)
  const answer = answerOf(part)
  const ids = new Set(INPUT_LAYERS.flatMap((field) => [...layerIds(input[field])]))
  // A deleted layer is no longer there to show.
  if (typeof answer.deleted !== 'string') {
    for (const field of OUTPUT_LAYERS) for (const id of layerIds(answer[field])) ids.add(id)
  }
  return [...ids]
}

export function toolErrorText(part: ToolCallPart): string | null {
  if (part.state === 'output-error') return part.errorText
  return outputFailure(answerOf(part))?.message ?? null
}

/** A picture in the answer, such as the one from `export_image`, ready for an `img`. */
export function toolImage(part: ToolCallPart): string | null {
  const { base64, mimeType } = answerOf(part)
  if (typeof base64 !== 'string' || typeof mimeType !== 'string') return null
  const readable = IMAGE_MEDIA_TYPES.has(mimeType) && isValid(base64)
  return readable ? `data:${mimeType};base64,${base64}` : null
}

/**
 * The answer as the card prints it. Base64 images would fill the page, so only their size is told.
 */
export function displayedToolOutput(part: ToolCallPart): unknown {
  if (part.state !== 'output-available') return undefined
  const { base64, images } = answerOf(part)
  if (typeof base64 !== 'string') return part.output
  return {
    ...answerOf(part),
    base64: `<${base64.length} base64 characters>`,
    ...(Array.isArray(images) && { images: `<${images.length} more images>` })
  }
}

/** The arguments that hold source, which is shown highlighted rather than as a JSON string. */
const SOURCES = [
  { argument: 'jsx', language: 'design-jsx' },
  { argument: 'code', language: 'javascript' }
] as const

export function toolSource(part: ToolCallPart) {
  const input = inputOf(part)
  for (const { argument, language } of SOURCES) {
    const code = input[argument]
    if (typeof code === 'string') return { code, language }
  }
  return null
}

/** Whether a call was given anything worth showing. */
export const toolHasInput = (part: ToolCallPart): boolean => !isEmptyObject(inputOf(part))

/** A part and its place in the message. */
interface Placed<Part> {
  part: Part
  index: number
}

export type MessagePartGroup =
  | ({ kind: 'part' } & Placed<ChatMessagePart>)
  | { kind: 'tools'; parts: Placed<ToolCallPart>[] }

/**
 * Whether a part shows nothing, and so must not split a run of calls: a step's boundary, or
 * the empty text and reasoning agents send between two calls.
 */
function isBlank(part: ChatMessagePart): boolean {
  if (part.type === 'step-start') return true
  return (part.type === 'text' || part.type === 'reasoning') && !part.text.trim()
}

/**
 * Splits a reply into texts, reasoning and runs of tool calls; a run is shown as one foldable row.
 */
export function groupMessageParts(parts: readonly ChatMessagePart[]): MessagePartGroup[] {
  const groups: MessagePartGroup[] = []
  for (const [index, part] of parts.entries()) {
    if (isBlank(part)) continue
    if (!isToolUIPart(part)) {
      groups.push({ kind: 'part', part, index })
      continue
    }
    const run = groups.at(-1)
    if (run?.kind === 'tools') run.parts.push({ part, index })
    else groups.push({ kind: 'tools', parts: [{ part, index }] })
  }
  return groups
}
