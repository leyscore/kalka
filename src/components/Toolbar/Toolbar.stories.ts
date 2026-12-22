import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { ToolbarRoot } from 'reka-ui'
import { h, ref } from 'vue'

import { toolIcons } from '@/app/editor/icons/tools'

import ToolButton from './ToolButton.vue'

const TOOLS = [
  { value: 'SELECT', label: 'Move' },
  { value: 'RECTANGLE', label: 'Rectangle' },
  { value: 'TEXT', label: 'Text' }
] as const

/** The tool buttons, one of them pressed; clicking another moves the press. */
const meta = {
  title: 'App/Editor/Toolbar',
  render: () => ({
    setup() {
      const pressed = ref<string>('SELECT')
      return () =>
        h(
          ToolbarRoot,
          { 'aria-label': 'Design tools', class: 'flex w-fit gap-0.5 rounded-xl bg-panel p-1' },
          () =>
            TOOLS.map(({ value, label }) =>
              h(ToolButton, {
                key: value,
                label,
                icon: toolIcons[value],
                active: value === pressed.value,
                onClick: () => (pressed.value = value)
              })
            )
        )
    }
  })
} satisfies Meta

export default meta
export const Default: StoryObj<typeof meta> = {}
