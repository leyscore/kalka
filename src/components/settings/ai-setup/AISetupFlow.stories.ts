import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, userEvent, within } from 'storybook/test'

import {
  aiModelSettings,
  modelSettingsSnapshot,
  replaceAIModelSettings,
  type AIModelSettings
} from '@/app/ai/models'
import { AppDialogRoot } from '@/components/ui/dialog'

import AISetupFlow from './AISetupFlow.vue'

interface Args {
  entry: 'welcome' | 'guided'
  agentsAvailable: boolean
}

/** One model that leads nowhere, which setup replaces with a real one. */
const FRESH_INSTALL: AIModelSettings = {
  version: 1,
  assignments: {
    design: 'model-default',
    team: 'design',
    vision: null,
    review: 'design',
    fast: 'design'
  },
  models: [
    {
      id: 'model-default',
      connectionId: 'connection-default',
      name: 'Design model',
      modelID: '',
      customModelID: '',
      thinkingLevel: 'default',
      maxOutputTokens: 16_384,
      capabilities: ['tools']
    }
  ],
  connections: [
    {
      id: 'connection-default',
      providerID: 'openai-compatible',
      credentialProfileId: 'default',
      customAPIType: 'completions',
      customBaseURL: ''
    }
  ]
}

/**
 * Setup as someone new to Kalka goes through it. It writes to the settings that Settings › Models
 * shows, so each story begins with those of a fresh install, and puts back the ones it found.
 */
const meta = {
  title: 'App/Settings/AI Setup/Guided Setup',
  args: { entry: 'guided', agentsAvailable: false },
  beforeEach: () => {
    const found = modelSettingsSnapshot()
    replaceAIModelSettings(FRESH_INSTALL)
    return () => replaceAIModelSettings(found)
  },
  render: (args) => ({
    components: { AppDialogRoot, AISetupFlow },
    setup: () => ({ args }),
    template: `
      <AppDialogRoot open size="md">
        <AISetupFlow v-bind="args" />
      </AppDialogRoot>`
  })
} satisfies Meta<Args>

export default meta
type Story = StoryObj<typeof meta>

/** The dialog is drawn over the page, out of the story's own element. */
const dialog = () => within(document.body)
const button = (name: string) => dialog().getByRole('button', { name })
const card = (name: string | RegExp) => dialog().queryByRole('checkbox', { name })
const ADD_OPENROUTER = 'Add OpenRouter, billed by use'

async function press(...names: string[]) {
  for (const name of names) await userEvent.click(button(name))
}
async function tick(name: string | RegExp) {
  await userEvent.click(dialog().getByRole('checkbox', { name }))
}

export const Welcome: Story = {
  args: { entry: 'welcome' },
  play: async () => {
    await press('Set up AI')
    await expect(button('Continue')).toBeEnabled()
    await press('Back')
    await expect(button('Set up AI')).toBeVisible()
  }
}
export const Goals: Story = {}
export const AccessInBrowser: Story = {
  play: async () => {
    await press('Continue')
    await expect(card('OpenRouter')).toBeVisible()
    await expect(card('Claude Code')).toBeNull()
  }
}
export const AccessOnDesktop: Story = {
  args: { agentsAvailable: true },
  play: async () => {
    await press('Continue')
    await expect(card('Claude Code')).toBeVisible()
  }
}

/** Nothing to design with: setup goes no further, and offers a way to pay by use. */
export const NothingCovered: Story = {
  play: async () => {
    await press('Continue', 'Continue')
    await expect(button('Continue')).toBeDisabled()
    await expect(button(ADD_OPENROUTER)).toBeVisible()
  }
}
export const RecommendOpenRouter: Story = {
  play: async () => {
    await tick(/Review designs visually/)
    await press('Continue', 'Continue', ADD_OPENROUTER)
    await expect(button('Sign in to OpenRouter')).toBeVisible()
    await expect(button('Continue')).toBeDisabled()
  }
}
/** Whether a server can see decides whether it needs OpenRouter beside it. */
export const ServerWithoutVision: Story = {
  play: async () => {
    await tick(/Review designs visually/)
    await press('Continue')
    await tick('A model on your computer or your company’s server')
    await press('Continue')
    await expect(button(ADD_OPENROUTER)).toBeVisible()
    await tick('The model understands images')
    await expect(dialog().queryByRole('button', { name: ADD_OPENROUTER })).toBeNull()
  }
}
/** An agent is enough to design with, so nobody is asked to pay for anything. */
export const ConnectAgentAndFinish: Story = {
  args: { agentsAvailable: true },
  play: async () => {
    await press('Continue')
    await tick('Codex')
    await press('Continue')
    await expect(dialog().getByRole('heading', { name: 'Connect your AI' })).toBeVisible()
    await expect(dialog().getByText('npm i -g @agentclientprotocol/codex-acp')).toBeVisible()
    await press('Continue')
    await expect(dialog().getByText('Codex · The agent picks its model')).toBeVisible()
    await press('Finish setup')
    await expect(dialog().getByRole('heading', { name: 'AI is ready' })).toBeVisible()
    await expect(aiModelSettings.value.models.map(({ name }) => name)).toEqual(['Codex'])
  }
}
