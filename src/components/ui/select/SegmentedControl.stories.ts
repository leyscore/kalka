import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { ref } from 'vue'

import { stage } from '@/components/ui/story'

import SegmentedControl from './SegmentedControl.vue'

const DIRECTIONS = [
  { value: 'row', label: 'Horizontal' },
  { value: 'column', label: 'Vertical' },
  { value: 'wrap', label: 'Wrap' }
]

const meta = {
  title: 'Design System/Selection/Segmented Control',
  render: stage(
    { SegmentedControl },
    `
      <div class="flex w-64 flex-col gap-3">
        <SegmentedControl v-model="direction" :options="options" label="Layout direction" />
        <p class="m-0 text-xs text-muted">Direction: {{ direction }}</p>
      </div>`,
    () => ({ direction: ref('row'), options: DIRECTIONS })
  )
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

/**
 * With `preview`, the segment under the pointer is tried out before it is chosen; the control
 * keeps showing the chosen one, and leaving ends the preview.
 */
export const HoverPreview: Story = {
  render: () => ({
    components: { SegmentedControl },
    setup() {
      const trying = ref<string | null>(null)
      return {
        direction: ref('row'),
        trying,
        options: DIRECTIONS,
        preview: (value: string | null) => (trying.value = value)
      }
    },
    template: `
      <div class="flex w-64 flex-col gap-3">
        <SegmentedControl v-model="direction" :options="options" label="Layout direction" :preview="preview" />
        <p class="m-0 text-xs text-muted">Direction: {{ direction }}, trying: {{ trying ?? 'none' }}</p>
      </div>`
  })
}
