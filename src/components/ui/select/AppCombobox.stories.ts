import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, userEvent, within } from 'storybook/test'
import { ref } from 'vue'

import { stage } from '@/components/ui/story'

import AppCombobox from './AppCombobox.vue'
import type { AppComboboxOption } from './options'

/** Models by the group they are listed in; the first two groups repeat their name as a note. */
const CATALOG: Record<string, [id: string, name: string][]> = {
  Recommended: [['anthropic/claude-sonnet-5.5', 'Claude Sonnet 5.5']],
  Latest: [
    ['openai/gpt-6.1-sol', 'GPT-6.1 Sol'],
    ['google/gemini-3.8-flash', 'Gemini 3.8 Flash']
  ],
  'All models': [
    ['deepseek/deepseek-v4-pro', 'DeepSeek V4 Pro'],
    ['z-ai/glm-5.3-flash', 'GLM-5.3 Flash']
  ]
}

const MODELS: AppComboboxOption[] = Object.entries(CATALOG).flatMap(([group, models]) =>
  models.map(([value, label]) => ({
    value,
    label,
    group,
    meta: group === 'All models' ? undefined : group
  }))
)

/** The model picker over `options`, with the chosen id under it. */
const modelPicker = (options = MODELS, disabled = false): StoryObj => ({
  parameters: { layout: 'centered' },
  render: stage(
    { AppCombobox },
    `<div class="w-80 bg-app p-6 text-surface">
      <AppCombobox v-model="chosen" v-bind="picker" />
      <p class="mt-3 font-mono text-[10px] text-muted">{{ chosen }}</p>
    </div>`,
    () => ({
      chosen: ref(MODELS[0].value),
      picker: {
        options,
        disabled,
        label: 'Model',
        placeholder: 'Select a model',
        searchPlaceholder: 'Search models…',
        emptyLabel: 'No matching models'
      }
    })
  )
})

export default { title: 'Design System/Selection/Combobox' } satisfies Meta

export const Default = modelPicker()

export const KeyboardSelection: StoryObj = {
  ...modelPicker(),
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

export const Disabled = modelPicker(MODELS, true)

export const Empty = modelPicker([])

export const LongLabels = modelPicker([
  ...MODELS,
  {
    value: 'provider/an-unusually-long-model-identifier-for-testing-overflow',
    label: 'An unusually long model name for testing overflow behavior',
    group: 'All models'
  }
])
