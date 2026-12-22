import type { AgentSetupState, PiSetupState, useAgentSetup } from '@/app/ai/agents/setup'

import type {
  OnboardingConnectionPatch,
  OnboardingConnectionState,
  useOnboardingConnections
} from './connections'
import type { OnboardingAccess } from './plan'
import type { OnboardingSignInStatus, useOnboardingSignIn } from './sign-in'

/** Getting a key by signing in, in a window of the provider's own. */
export interface OnboardingSignIn {
  readonly status: OnboardingSignInStatus
  start(): void
  /** Brings the window back when it was lost or closed. */
  reopen(): void
  cancel(): void
  /** Forgets who signed in, to do it again or paste a key. */
  leave(): void
}

/** One agent, provider or server being connected: how far that is, and what can be done next. */
export interface OnboardingWay {
  readonly id: OnboardingAccess
  /** What was typed for it, and what came of trying that. */
  readonly state: OnboardingConnectionState
  /** There is a key already for what is typed. */
  readonly keySaved: boolean
  readonly signIn: OnboardingSignIn
  /** What was found on this computer, of a coding agent or of Pi. */
  readonly found: { agent?: AgentSetupState; pi?: PiSetupState }
  type(entry: OnboardingConnectionPatch): void
  test(): void
  /** Looks again at what is installed, or installs the agent's part or Kalka's server. */
  look(): void
  install(part: 'agent' | 'mcp'): void
}

type WaySources = ReturnType<typeof useOnboardingConnections> &
  ReturnType<typeof useOnboardingSignIn> &
  ReturnType<typeof useAgentSetup>

/** Gathers what setup knows of one way. Its fields are read live, so it can be kept. */
export function onboardingWay(id: OnboardingAccess, sources: WaySources): OnboardingWay {
  return {
    id,
    get state() {
      return sources.connection(id)
    },
    get keySaved() {
      return sources.hasSavedKey(id)
    },
    signIn: {
      get status() {
        return sources.signInStatus(id)
      },
      start: () => sources.signIn(id),
      reopen: () => sources.reopenSignIn(id),
      cancel: () => sources.cancelSignIn(id),
      leave: () => sources.signOut(id)
    },
    get found() {
      return { agent: sources.agentSetup(id), pi: sources.piSetup(id) }
    },
    type: (entry) => sources.updateConnection(id, entry),
    test: () => void sources.testConnection(id),
    look: () => void sources.refreshAgents(),
    install: (part) => void (part === 'mcp' ? sources.installMCP() : sources.installAgent(id))
  }
}
