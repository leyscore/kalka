import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, userEvent, within } from 'storybook/test'
import { ref } from 'vue'

import AppCombobox from './AppCombobox.vue'

interface ModelOption {
  value: string
  label: string
  meta?: string
  group?: string
}

interface ComboboxArgs {
  options: ModelOption[]
  label: string
  placeholder: string
  searchPlaceholder: string
  emptyLabel: string
  disabled: boolean
  resultLimit: number
}

function model(value: string, label: string, group: string, tag?: string): ModelOption {
  return tag ? { value, label, meta: tag, group } : { value, label, group }
}

const MODELS: ModelOption[] = [
  model('anthropic/claude-sonnet-5.5', 'Claude Sonnet 5.5', 'Recommended', 'Recommended'),
  model('openai/gpt-6.1-sol', 'GPT-6.1 Sol', 'Latest', 'Latest'),
  model('google/gemini-3.8-flash', 'Gemini 3.8 Flash', 'Latest', 'Latest'),
  model('deepseek/deepseek-v4-pro', 'DeepSeek V4 Pro', 'All models'),
  model('z-ai/glm-5.3-flash', 'GLM-5.3 Flash', 'All models')
]

const LONG_MODEL = model(
  'provider/an-unusually-long-model-identifier-for-testing-overflow',
  'An unusually long model name for testing overflow behavior',
  'All models'
)

const meta = {
  title: 'Design System/Selection/Combobox',
  component: AppCombobox,
  parameters: { layout: 'centered' },
  args: {
    options: MODELS,
    label: 'Model',
    placeholder: 'Select a model',
    searchPlaceholder: 'Search models…',
    emptyLabel: 'No matching models',
    resultLimit: 100
  },
  render: (args) => ({
    components: { AppCombobox },
    setup: () => ({ args, value: ref(MODELS[0].value) }),
    template: `
      <div class="w-80 bg-app p-6 text-surface">
        <AppCombobox v-model="value" v-bind="args" />
        <p class="mt-3 font-mono text-[10px] text-muted">{{ value }}</p>
      </div>
    `
  })
} satisfies Meta<ComboboxArgs>

export default meta
type Story = StoryObj<ComboboxArgs>

export const Default: Story = {}

export const KeyboardSelection: Story = {
  play: async ({ canvasElement }) => {
    const story = within(canvasElement)
    const page = within(document.body)
    await userEvent.click(story.getByRole('button', { name: 'Model' }))
    await userEvent.type(page.getByRole('combobox', { name: 'Search models…' }), 'gemni')
    await expect(page.getByRole('option', { name: /Gemini 3\.8 Flash/ })).toBeVisible()
    await expect(page.queryByRole('option', { name: /Claude Sonnet 5/ })).not.toBeInTheDocument()
    await userEvent.keyboard('{ArrowDown}{Enter}')
    await expect(story.getByText('google/gemini-3.8-flash')).toBeVisible()
  }
}

export const Disabled: Story = { args: { disabled: true } }

export const Empty: Story = { args: { options: [] } }

export const LongLabels: Story = { args: { options: [...MODELS, LONG_MODEL] } }
