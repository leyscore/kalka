import { describe, expect, test } from 'bun:test'

import {
  displayedToolOutput,
  groupMessageParts,
  toolErrorText,
  toolHasInput,
  toolImage,
  toolNodeIds,
  toolSource,
  toolSummary,
  type ChatMessagePart,
  type ToolCallPart
} from '@/app/ai/chat/tool-calls/display'

/** A call of `tool` still at work. */
function working(tool: string, input: object = {}): ToolCallPart {
  return { type: `tool-${tool}`, toolCallId: tool, state: 'input-available', input }
}

/** A call of `tool` that answered. */
function answered(tool: string, output: object, input: object = {}): ToolCallPart {
  return { type: `tool-${tool}`, toolCallId: tool, state: 'output-available', input, output }
}

describe('the line that sums a call up', () => {
  test.each([
    ['the root layer JSX names', 'render', { jsx: '<Frame name="Pricing" />' }, 'Frame “Pricing”'],
    [
      'the root element, never a named child',
      'render',
      { jsx: '<Frame w={320}>\n  <Text name="Price">$9</Text>\n</Frame>' },
      'Frame'
    ],
    ['the first line of a script', 'eval', { code: 'const a = 1\nreturn a' }, 'const a = 1'],
    ['what is searched', 'find_nodes', { query: 'Button' }, 'Button'],
    ['how many layers are changed', 'batch_update', { ids: ['1:2', '1:3'] }, '2 nodes']
  ])('is %s', (_, tool, input, summary) => {
    expect(toolSummary(working(tool, input))).toBe(summary)
  })

  test('is there, with the source, while the JSX still arrives', () => {
    const code = '<Frame name="Pricing" w={1200}>\n  <Text>Pl'
    const arriving: ToolCallPart = {
      type: 'tool-render',
      toolCallId: 'draw',
      state: 'input-streaming',
      input: { jsx: code }
    }
    expect(toolSummary(arriving)).toBe('Frame “Pricing”')
    expect(toolSource(arriving)).toEqual({ code, language: 'design-jsx' })
  })
})

describe('the layers a call links to', () => {
  test('are those it was given and those it made', () => {
    const output = { id: '2:1', results: [{ id: '2:2' }] }
    const replaced = answered('render', output, { replace_id: '1:1' })
    expect(toolNodeIds(replaced)).toEqual(['1:1', '2:1', '2:2'])
  })

  test('leave out one it deleted', () => {
    expect(toolNodeIds(answered('delete_node', { deleted: '1:5', id: '1:5' }))).toEqual([])
  })
})

describe('the error a call shows', () => {
  test('is the one it failed with', () => {
    const failed: ToolCallPart = {
      type: 'tool-render',
      toolCallId: 'failed',
      state: 'output-error',
      input: {},
      errorText: 'Boom'
    }
    expect(toolErrorText(failed)).toBe('Boom')
  })

  test('is the one its answer tells, also when an MCP server wrapped it', () => {
    expect(toolErrorText(answered('get_node', { error: 'Not found' }))).toBe('Not found')
    const result = { isError: true, content: [{ type: 'text', text: 'Missing layer' }] }
    expect(toolErrorText(answered('get_node', { result, error: null }))).toBe('Missing layer')
  })
})

describe('a picture a tool returns', () => {
  const base64 = 'iVBORw=='

  test('is shown as one, and its data is only counted in the answer', () => {
    const exported = answered('export_image', { base64, mimeType: 'image/png', width: 10 })
    expect(toolImage(exported)).toBe('data:image/png;base64,iVBORw==')
    const shown = { base64: '<8 base64 characters>', mimeType: 'image/png', width: 10 }
    expect(displayedToolOutput(exported)).toEqual(shown)
  })

  test('is not shown when it is SVG, which could run scripts', () => {
    expect(toolImage(answered('export_image', { base64, mimeType: 'image/svg+xml' }))).toBeNull()
  })
})

describe('calls in a row', () => {
  /** Each group as the places of its parts: a list for a row of calls, a number for the rest. */
  const places = (parts: ChatMessagePart[]) =>
    groupMessageParts(parts).map((group) =>
      group.kind === 'part' ? group.index : group.parts.map(({ index }) => index)
    )
  const look = working('get_selection')
  const draw = working('render')
  const words = (text: string): ChatMessagePart => ({ type: 'text', text })

  test('stand together until the agent says something', () => {
    const told = [words('Plan'), look, draw, words('Done'), working('describe')]
    expect(places(told)).toEqual([0, [1, 2], 3, [4]])
  })

  test.each<[string, ChatMessagePart]>([
    ['an empty text', words('')],
    ['blank reasoning', { type: 'reasoning', text: '  ' }],
    ['a new step', { type: 'step-start' }]
  ])('are not parted by %s', (_, silent) => {
    expect(places([look, silent, draw])).toEqual([[0, 2]])
    expect(places([look, draw, silent, words('Done')])).toEqual([[0, 1], 3])
  })
})

test('a call given nothing has no input to open', () => {
  expect(toolHasInput(working('render', { jsx: '<Frame />' }))).toBe(true)
  expect(toolHasInput(working('get_node', { id: '1:2' }))).toBe(true)
  expect(toolHasInput(working('get_selection'))).toBe(false)
  expect(toolHasInput({ ...working('get_selection'), input: undefined } as ToolCallPart)).toBe(
    false
  )
})
