import type { Meta, StoryObj } from '@storybook/vue3-vite'

import type { ToolCallPart } from '@/app/ai/chat/tool-calls/display'

import { framed } from '../stories/frame'
import ToolCallGroup from './ToolCallGroup.vue'

const PICTURE =
  'iVBORw0KGgoAAAANSUhEUgAAAGAAAAA4CAYAAAACRf2iAAAAgElEQVR42u3boQ0AIAxE0e5Kwv4VCBRMQCqbkCf+Avf0Ra591FcYAQAAAQAgAAAEAIAAAKgaM/UIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAActIDIAAABACAAAAQgH+7S7Yd8vOtmqgAAAAASUVORK5CYII='

const PRICING = `<Frame name="Pricing" w={1200} flex="col" gap={32} p={64} bg="#FFFFFF">
  <Text size={40} weight="bold">Simple pricing</Text>
  <Frame flex="row" gap={24}>
    <Frame name="Starter" w="fill" p={24} rounded={16} bg="#F1F5F9" />
  </Frame>
</Frame>`

/** A call with its input; one with an output has come back, one without still runs. */
function call(tool: string, id: string, input: object, output?: object): ToolCallPart {
  const part = {
    type: `tool-${tool}`,
    toolCallId: id,
    state: output ? 'output-available' : 'input-available',
    input,
    output
  }
  return part as ToolCallPart
}
/** The same call while its input is still being written. */
function drafting(id: string): ToolCallPart {
  const part = { ...call('render', id, { jsx: PRICING.slice(0, 140) }), state: 'input-streaming' }
  return part as ToolCallPart
}

const rendered = call(
  'render',
  'render',
  { jsx: PRICING },
  { id: '12:4', name: 'Pricing', children: 3 }
)
const pictured = call(
  'export_image',
  'export',
  { ids: ['12:4'], maxEdge: 640 },
  { base64: PICTURE, height: 56, mimeType: 'image/png', width: 96 }
)
const missed = call(
  'set_fill',
  'failed',
  { id: '99:1', color: '#3B82F6' },
  { error: 'Node "99:1" not found' }
)
const described = call(
  'describe',
  'describe',
  { id: '12:4', depth: 2 },
  { id: '12:4', role: 'section', issues: ['Text overflows its frame'] }
)

const SECTIONS = { Hero: 720, Roasts: 480, Story: 700, Subscribe: 400, Footer: 280 }
const planned = call(
  'plan_sections',
  'plan',
  { sections: Object.entries(SECTIONS).map(([name, height]) => ({ name, height })) },
  { sections: [] }
)
const section = (id: string) =>
  call('write_html', id, { html: '<section></section>' }, { id: '12:9' })

const meta = {
  title: 'App/Chat/Tool Calls',
  args: { parts: [rendered] },
  render: framed(ToolCallGroup, 'w-80')
} satisfies Meta<{ parts: ToolCallPart[] }>
export default meta
type Story = StoryObj<typeof meta>

const showing = (...parts: ToolCallPart[]): Story => ({ args: { parts } })

export const Rendered: Story = {}
export const StreamingRender: Story = showing(drafting('render-streaming'))
export const ExportedImage: Story = showing(pictured)
export const Failed: Story = showing(missed)
export const LongRun: Story = showing(described, rendered, missed, pictured, drafting('last'))
/** The agent announced five sections and built two; the last write is still streaming. */
export const PlannedSections: Story = showing(
  planned,
  ...['shell', 'hero', 'roasts'].map(section),
  call('write_html', 'story', { html: '<section>' })
)
