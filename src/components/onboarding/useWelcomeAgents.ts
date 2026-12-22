import { computed, type Component } from 'vue'
import IconClaudeCode from '~icons/ai/claudecode-color'
import IconCodex from '~icons/ai/codex-color'
import IconGeminiCLI from '~icons/ai/geminicli-color'

import { ACP_AGENTS } from '@kalka/core/constants'
import { useI18n } from '@kalka/vue'

import { agentDiscovery } from '@/app/ai/agents/discovery'
import { aiModelSettings } from '@/app/ai/models/store'

/** Each agent's own logo, in its colours, before its name. */
const AGENT_LOGOS: Record<string, Component> = {
  'claude-code': IconClaudeCode,
  codex: IconCodex,
  'gemini-cli': IconGeminiCLI
}
type AgentState = 'connected' | 'ready' | 'setup' | 'missing' | 'looking' | 'desktop'

/** The coding agents Kalka works with, and where each one stands on this computer. */
export function useWelcomeAgents() {
  const { welcome } = useI18n()

  /** What the welcome knows of each agent this computer could run. */
  const agents = computed(() => {
    const w = welcome.value
    const found = new Map(agentDiscovery.agents.value.map((agent) => [agent.definition.id, agent]))
    const linked = new Set(aiModelSettings.value.connections.map((item) => item.providerID))
    return ACP_AGENTS.map((definition) => {
      let state: AgentState = 'desktop'
      if (linked.has(`acp:${definition.id}`)) state = 'connected'
      else if (agentDiscovery.supported) {
        const agent = found.get(definition.id)
        if (!agentDiscovery.checked.value || !agent) state = 'looking'
        else if (agent.status === 'available') state = 'ready'
        else if (agent.status === 'needs-adapter') state = 'setup'
        else state = 'missing'
      }
      const status = {
        connected: w.agentReady,
        looking: w.agentLooking,
        ready: w.agentReady,
        setup: w.agentSetup,
        missing: w.agentMissing,
        desktop: w.agentDesktop
      }[state]
      return {
        id: definition.id,
        label: definition.name,
        status,
        state,
        logo: AGENT_LOGOS[definition.id] ?? null
      }
    })
  })
  const connected = computed(() => agents.value.filter((agent) => agent.state === 'connected'))
  /** Whether this computer has at least one of them. */
  const found = computed(() =>
    agents.value.some(({ state }) => ['connected', 'ready', 'setup'].includes(state))
  )

  return { agents, connected, found }
}
