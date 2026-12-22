import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, within } from 'storybook/test'

import type { AgentSetupState, PiSetupState } from '@/app/ai/agents/setup'
import type { OnboardingAccess } from '@/app/ai/models/settings/onboarding/plan'
import type { OnboardingSignInStatus } from '@/app/ai/models/settings/onboarding/sign-in'

import AISetupConnection from './AISetupConnection.vue'
import { foundAgent, foundPi, INSTALLED } from './found'

interface Args {
  providerID: OnboardingAccess
  recommended: boolean
  hasSavedKey: boolean
  signInStatus: OnboardingSignInStatus
  signedIn?: { label: string; freeTier: boolean }
  agentSetup?: AgentSetupState
  piSetup?: PiSetupState
}

/** One thing to connect: OpenRouter to sign in to, a provider's key, a server, or an agent. */
const meta = {
  title: 'App/Settings/AI Setup/Connection',
  args: { providerID: 'openrouter', recommended: true, hasSavedKey: false, signInStatus: 'idle' },
  render: ({ signedIn = null, ...props }) => ({
    components: { AISetupConnection },
    setup: () => ({
      props,
      state: {
        account: signedIn,
        apiKey: signedIn ? 'sk-or-story' : '',
        customBaseURL: '',
        customModelID: '',
        reason: null,
        test: 'idle'
      }
    }),
    template: `
      <div class="w-[30rem] max-w-full">
        <AISetupConnection v-bind="props" :state="state" />
      </div>`
  })
} satisfies Meta<Args>

export default meta
type Story = StoryObj<typeof meta>

/** Says which buttons and texts a story has to show, and which it must not. */
function shows(present: (string | RegExp)[], absent: (string | RegExp)[] = []): Story['play'] {
  return async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    for (const text of present) await expect(canvas.getAllByText(text)[0]).toBeVisible()
    for (const text of absent) await expect(canvas.queryByText(text)).toBeNull()
  }
}

export const OpenRouterSignIn: Story = { play: shows(['Sign in to OpenRouter', 'API Key']) }
export const OpenRouterWaiting: Story = {
  args: { signInStatus: 'waiting' },
  play: shows(['Cancel', 'API Key'], ['Sign in to OpenRouter'])
}
export const OpenRouterVerifying: Story = {
  args: { signInStatus: 'verifying' },
  play: shows(['Cancel'], ['Sign in to OpenRouter'])
}
export const OpenRouterPopupBlocked: Story = { args: { signInStatus: 'blocked' } }
export const OpenRouterFailed: Story = { args: { signInStatus: 'failed' } }
export const OpenRouterExpired: Story = { args: { signInStatus: 'expired' } }
/** The key came with the account: there is nothing to paste or to test. */
export const OpenRouterSignedIn: Story = {
  args: { signedIn: { label: 'Kalka', freeTier: false } },
  play: shows([/^You are signed in to OpenRouter/], ['API Key', 'Test connection'])
}
export const OpenRouterSignedInWithoutCredits: Story = {
  args: { signedIn: { label: 'Kalka', freeTier: true } }
}

export const SavedAPIKey: Story = {
  args: { providerID: 'anthropic', recommended: false, hasSavedKey: true }
}
export const LocalServer: Story = {
  args: { providerID: 'openai-compatible', recommended: false },
  play: shows(['Ollama', 'LM Studio', 'Base URL', 'Test connection'])
}

function agent(id: 'claude-code' | 'codex', agentSetup: AgentSetupState): Args {
  return {
    agentSetup,
    providerID: `acp:${id}`,
    recommended: false,
    hasSavedKey: false,
    signInStatus: 'idle'
  }
}

/** A browser cannot look at the computer, so it only says what to run there. */
export const CodingAgentInBrowser: Story = {
  args: agent(
    'claude-code',
    foundAgent('claude-code', 'not-installed', { supported: false, detected: null })
  )
}
export const CodingAgentChecking: Story = {
  args: agent(
    'codex',
    foundAgent('codex', 'not-installed', { checked: false, scanning: true, detected: null })
  )
}
export const CodingAgentInstalled: Story = {
  args: agent('claude-code', foundAgent('claude-code', 'available', { mcp: INSTALLED })),
  play: shows(['Check again'], ['Install adapter', /npm i -g/])
}
export const CodingAgentNeedsAdapter: Story = {
  args: agent('codex', foundAgent('codex', 'needs-adapter')),
  play: async (context) => {
    await shows(['Install adapter', 'Install MCP server'])?.(context)
    const guide = within(context.canvasElement).getByRole('link', { name: /Setup guide/ })
    await expect(guide).toHaveAttribute(
      'href',
      expect.stringMatching(/\/programmable\/coding-agents\.md#codex$/)
    )
  }
}
export const CodingAgentNeedsNpm: Story = {
  args: agent('claude-code', foundAgent('claude-code', 'needs-adapter', { npm: false })),
  play: shows(
    ['npm i -g @agentclientprotocol/claude-agent-acp', /npm i -g @kalka\/mcp@/],
    ['Install adapter']
  )
}

function pi(piSetup: PiSetupState): Args {
  return {
    piSetup,
    providerID: 'harness:pi',
    recommended: false,
    hasSavedKey: false,
    signInStatus: 'idle'
  }
}
const MODEL = 'openai-codex/gpt-5.6'

export const PiNeedsCompanion: Story = {
  args: pi(foundPi({ defaultModel: MODEL })),
  play: shows(['Install companion', new RegExp(MODEL)], ['API Key'])
}
export const PiReady: Story = {
  args: pi(foundPi({ defaultModel: MODEL, harness: INSTALLED, mcp: INSTALLED })),
  play: shows([new RegExp(MODEL)], ['Install companion', /npm i -g/])
}
export const PiNeedsNpm: Story = {
  args: pi(foundPi({ npm: false })),
  play: shows([/npm i -g @kalka\/harness@/])
}
/** The update failed, so its command is there to run by hand, for the tool it was installed with. */
export const PiOutdatedMCPFromBun: Story = {
  args: pi(
    foundPi({
      defaultModel: MODEL,
      harness: INSTALLED,
      mcp: { ...INSTALLED, outdated: true, command: 'bun add -g @kalka/mcp@0.15.1' },
      failure: { step: 'install', target: 'mcp' }
    })
  ),
  play: shows([
    /Kalka MCP server · update needed/,
    'Update MCP server',
    'bun add -g @kalka/mcp@0.15.1'
  ])
}
