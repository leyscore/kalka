import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, within } from 'storybook/test'

import { planOnboarding, roleOptions } from '@/app/ai/models/settings/onboarding/plan'
import type { AIModelRole } from '@/app/ai/models/types'

import AISetupRoles from './AISetupRoles.vue'

interface Args {
  isRecommended: boolean
}

const USE_RECOMMENDED = { name: 'Use recommended setup' }

/** The last step of setup, for someone who has only an OpenRouter account. */
const meta = {
  title: 'App/Settings/AI Setup/Roles',
  args: { isRecommended: true },
  render: (args) => ({
    components: { AISetupRoles },
    setup: () => {
      const plan = planOnboarding(
        { access: ['openrouter'], goals: ['design', 'vision'], spending: 'existing' },
        { agentsAvailable: false }
      )
      return { args, plan, options: (role: AIModelRole) => roleOptions(role, plan, []) }
    },
    template: `
      <div class="flex w-[34rem] max-w-full flex-col gap-3">
        <AISetupRoles :plan="plan" :options="options" :is-recommended="args.isRecommended" />
      </div>`
  })
} satisfies Meta<Args>

export default meta
type Story = StoryObj<typeof meta>

/** Fast tasks get a cheaper model than design does. */
export const RecommendedOpenRouter: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const fast = canvas.getByRole('combobox', { name: 'Fast tasks' })
    await expect(fast).not.toHaveTextContent('Same as Design')
    await expect(canvas.queryByRole('button', USE_RECOMMENDED)).toBeNull()
  }
}
export const ChangedFromRecommended: Story = {
  args: { isRecommended: false },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('button', USE_RECOMMENDED)).toBeVisible()
  }
}
