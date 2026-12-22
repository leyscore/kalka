import type { Meta, StoryObj } from '@storybook/vue3-vite'

import DesignSystem from './examples/DesignSystem.vue'

interface FrameArgs {
  /** How wide the panel's frame is, which decides its layout. */
  width?: number
}

const meta: Meta<FrameArgs> = {
  title: 'App/Editor/Tokens Panel',
  component: DesignSystem,
  parameters: {
    layout: 'centered',
    docs: {
      description: {
        component:
          'The variables of a document as design tokens: their CSS names and units, a value or an expression for each mode, what turns a mode on, and the stylesheet that comes out.'
      }
    }
  }
}
export default meta

type Story = StoryObj<FrameArgs>

/** Room for everything: the sidebar, the list, and the inspector and stylesheet when asked for. */
export const DesignSystemTokens: Story = {}

/** As wide as a dialog: collections become tabs over the list. */
export const Medium: Story = { args: { width: 800 } }

/** Too narrow for an inspector: one mode shows, and a token opens over the list. */
export const Compact: Story = { args: { width: 380 } }

/** The same on a phone, where the panel is the whole screen. */
export const Mobile: Story = {
  globals: { viewport: { value: 'mobile2', isRotated: false } },
  parameters: { layout: 'fullscreen' }
}
