import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'

import type { Color, Fill } from '@kalka/scene-graph'

import FillSwatchTrigger from './FillSwatchTrigger.vue'

const VIOLET: Color = { r: 0.5, g: 0.25, b: 0.9, a: 1 }
const CYAN: Color = { r: 0.1, g: 0.8, b: 0.9, a: 1 }

const SOLID: Fill = { type: 'SOLID', color: VIOLET, opacity: 1, visible: true }

interface SwatchArgs {
  fill: Fill
  label: string
}

const meta = {
  title: 'Design System/Paint/Fill Swatch',
  component: FillSwatchTrigger,
  args: { fill: SOLID, label: 'Fill' },
  render: (args) => ({
    components: { FillSwatchTrigger },
    setup: () => ({ args }),
    template: `
      <div class="flex items-center gap-4 bg-panel p-6">
        <FillSwatchTrigger v-bind="args" />
        <FillSwatchTrigger v-bind="args" size="md" label="Page background" />
        <FillSwatchTrigger v-bind="args" disabled label="Disabled fill" />
      </div>
    `
  })
} satisfies Meta<SwatchArgs>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const Transparent: Story = {
  args: { fill: { ...SOLID, color: { ...VIOLET, a: 0.35 } } }
}

export const Gradient: Story = {
  args: {
    fill: {
      ...SOLID,
      type: 'GRADIENT_LINEAR',
      gradientStops: [
        { position: 0, color: VIOLET },
        { position: 1, color: CYAN }
      ]
    }
  }
}

export const ImagePlaceholder: Story = {
  args: { fill: { ...SOLID, type: 'IMAGE', imageHash: 'unavailable-preview' } }
}

export const PopoverComposition: Story = {
  name: 'Picker Trigger',
  render: (args) => ({
    components: { FillSwatchTrigger, PopoverRoot, PopoverTrigger, PopoverPortal, PopoverContent },
    setup: () => ({ args }),
    template: `
      <div class="bg-panel p-6">
        <PopoverRoot>
          <PopoverTrigger as-child><FillSwatchTrigger v-bind="args" /></PopoverTrigger>
          <PopoverPortal>
            <PopoverContent class="rounded border border-border bg-panel p-4 text-xs text-surface" :side-offset="8">Swatch trigger composition</PopoverContent>
          </PopoverPortal>
        </PopoverRoot>
      </div>
    `
  })
}
