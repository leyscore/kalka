import type { Meta, StoryObj } from '@storybook/vue3-vite'

import type { AttachmentPresentation } from '@/app/ai/attachment/presentation/types'

import { png } from '../stories/fixtures'
import { framed } from '../stories/frame'
import AttachmentList from './AttachmentList.vue'

const shared = {
  messageId: 'message',
  preview: png(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAEAQH/69cbGAAAAABJRU5ErkJggg=='
  )
}
const picture: AttachmentPresentation = {
  ...shared,
  kind: 'image',
  id: 'image',
  name: 'reference.png',
  mediaType: 'image/png',
  originalSize: { x: 1280, y: 720 }
}
const layer: AttachmentPresentation = {
  ...shared,
  kind: 'node',
  id: 'node',
  name: 'Checkout card',
  nodeId: '12:34',
  nodeType: 'FRAME',
  originalSize: { x: 320, y: 240 }
}

const meta = {
  title: 'App/Chat/Attachments',
  parameters: { layout: 'centered' },
  args: { attachments: [layer, picture] },
  render: framed(AttachmentList, 'w-96 rounded-xl bg-panel p-3')
} satisfies Meta<{ attachments: AttachmentPresentation[] }>
export default meta
type Story = StoryObj<typeof meta>

export const Image: Story = { args: { attachments: [picture] } }
export const Node: Story = { args: { attachments: [layer] } }
export const Mixed: Story = {}
