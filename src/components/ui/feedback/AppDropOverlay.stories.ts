import type { Meta, StoryObj } from '@storybook/vue3-vite'

import type dropTheme from '@/theme/feedback/drop-overlay'

import AppDropOverlay from './AppDropOverlay.vue'

interface DropOverlayArgs {
  visible: boolean
  label?: string
  shape?: keyof (typeof dropTheme)['variants']['shape']
  accepts?: boolean
}

const meta = {
  title: 'Design System/Drop Overlay',
  component: AppDropOverlay,
  parameters: { layout: 'centered' },
  args: { visible: true }
} satisfies Meta<DropOverlayArgs>

export default meta
type Story = StoryObj<DropOverlayArgs>

/** The chat composer with images dragged over it: the outline follows the field's corners. */
const composer: Story['render'] = (args) => ({
  components: { AppDropOverlay },
  setup: () => ({ args }),
  template: `
    <div class="relative h-24 w-72 rounded-xl border border-border bg-input p-3 text-xs text-muted">
      Ask for a change
      <AppDropOverlay v-bind="args" />
    </div>
  `
})

export const FieldAccepts: Story = {
  args: { shape: 'field', label: 'Drop images to attach them' },
  render: composer
}

/** A drop that cannot be taken is muted and says why. */
export const FieldRefuses: Story = {
  args: { shape: 'field', accepts: false, label: 'A message holds up to 4 images' },
  render: composer
}

export const Surface: Story = {
  render: (args) => ({
    components: { AppDropOverlay },
    setup: () => ({ args }),
    template: '<div class="relative h-48 w-80 bg-canvas"><AppDropOverlay v-bind="args" /></div>'
  })
}
