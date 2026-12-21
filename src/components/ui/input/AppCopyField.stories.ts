import type { Meta, StoryObj } from '@storybook/vue3-vite'

import type copyTheme from '@/theme/input/copy-field'

import AppCopyField from './AppCopyField.vue'

interface CopyFieldArgs {
  value: string
  copyLabel: string
  copiedLabel: string
  look?: keyof (typeof copyTheme)['variants']['look']
}

const meta = {
  title: 'Design System/Inputs/Copy Field',
  component: AppCopyField,
  args: {
    value: 'claude mcp add kalka -- npx -y kalka-mcp',
    copyLabel: 'Copy',
    copiedLabel: 'Copied'
  },
  render: (args) => ({
    components: { AppCopyField },
    setup: () => ({ args }),
    template: '<div class="w-96 bg-panel p-6"><AppCopyField v-bind="args" /></div>'
  })
} satisfies Meta<CopyFieldArgs>

export default meta
type Story = StoryObj<typeof meta>

export const Command: Story = {}
/** An address inside a settings row, without the command's block. */
export const Plain: Story = { args: { look: 'plain', value: 'http://127.0.0.1:7600/mcp' } }
