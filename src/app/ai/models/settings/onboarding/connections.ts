import { tryOnScopeDispose } from '@vueuse/core'
import { reactive } from 'vue'

import {
  testProviderConnection,
  type ProviderConnectionTestFailureReason,
  type ProviderConnectionTestResult
} from '@/app/ai/chat/connection-test'
import {
  aiModelSettings,
  modelConnectionCredentialStatus,
  resolveModelConnectionAPIKey,
  type AIModelConnection
} from '@/app/ai/models'
import type { OpenRouterAccount } from '@/app/ai/providers/openrouter/api'
import type { CredentialStatus } from '@/app/settings/credentials/types'

import {
  isOnboardingAgent,
  ONBOARDING_SERVER_PROVIDER,
  type OnboardingAccess,
  type PlannedModel
} from './plan'

/** What the person types to connect. */
interface ConnectionEntry {
  /** Held only until it is stored or setup goes away. */
  apiKey: string
  customBaseURL: string
  customModelID: string
}
export type OnboardingConnectionPatch = Partial<ConnectionEntry>

export type ConnectionTestStatus = 'idle' | 'testing' | 'success' | 'error'

export interface OnboardingConnectionState extends ConnectionEntry {
  test: ConnectionTestStatus
  reason: ProviderConnectionTestFailureReason | null
  /** Whose key it is, when it came from signing in rather than from pasting. */
  account: OpenRouterAccount | null
}

/** The servers people run on their own computer, at the address each one uses. */
export const ONBOARDING_SERVER_PRESETS = [
  { id: 'ollama', name: 'Ollama', baseURL: 'http://localhost:11434/v1' },
  { id: 'lmstudio', name: 'LM Studio', baseURL: 'http://localhost:1234/v1' }
] as const

export type OnboardingServerPreset = (typeof ONBOARDING_SERVER_PRESETS)[number]['id'] | 'custom'

/** Tells which of those servers an address belongs to. */
export function serverPresetFor(address: string): OnboardingServerPreset {
  const typed = address.trim()
  return ONBOARDING_SERVER_PRESETS.find(({ baseURL }) => baseURL === typed)?.id ?? 'custom'
}

/**
 * The connection in the settings that setup would use again. A server is told apart by its
 * address, any one doing while none is given; a vendor reached through a proxy is not the vendor.
 */
export function existingOnboardingConnection(
  providerID: OnboardingAccess,
  address?: string
): AIModelConnection | null {
  const isServer = providerID === ONBOARDING_SERVER_PROVIDER
  const wanted = address?.trim()
  const found = aiModelSettings.value.connections
    .filter((entry) => entry.providerID === providerID)
    .find(({ customBaseURL }) => {
      if (!isServer) return !customBaseURL
      return customBaseURL !== '' && (wanted === undefined || customBaseURL === wanted)
    })
  return found ?? null
}

interface OnboardingConnectionsOptions {
  plannedModel: (providerID: OnboardingAccess) => PlannedModel | null
}

/** What is typed, saved and tested for each provider being connected. */
export function useOnboardingConnections({ plannedModel }: OnboardingConnectionsOptions) {
  const states = reactive(new Map<OnboardingAccess, OnboardingConnectionState>())
  const savedKeys = reactive(new Map<string, CredentialStatus>())
  /** The test under way for each provider. A test taken out of here no longer reports. */
  const tests = new Map<OnboardingAccess, symbol>()

  tryOnScopeDispose(() => {
    tests.clear()
    for (const state of states.values()) state.apiKey = ''
  })

  /** Starts from the connection in the settings, if there is one. */
  function initialState(providerID: OnboardingAccess): OnboardingConnectionState {
    const saved = existingOnboardingConnection(providerID)
    const model =
      providerID === ONBOARDING_SERVER_PROVIDER && saved
        ? aiModelSettings.value.models.find(({ connectionId }) => connectionId === saved.id)
        : undefined
    return {
      apiKey: '',
      customBaseURL: saved?.customBaseURL ?? '',
      customModelID: model?.customModelID ?? '',
      test: 'idle',
      reason: null,
      account: null
    }
  }

  function connection(providerID: OnboardingAccess): OnboardingConnectionState {
    const known = states.get(providerID)
    if (known) return known
    const state = reactive(initialState(providerID))
    states.set(providerID, state)
    return state
  }

  /** The connection in the settings that what is typed now amounts to. */
  function savedConnection(providerID: OnboardingAccess): AIModelConnection | null {
    if (isOnboardingAgent(providerID)) return null
    return existingOnboardingConnection(providerID, connection(providerID).customBaseURL)
  }

  /** Whether a key is stored. The first time it is asked, the answer is no until it is known. */
  function hasSavedKey(providerID: OnboardingAccess): boolean {
    const id = savedConnection(providerID)?.id
    if (!id) return false
    if (!savedKeys.has(id)) {
      savedKeys.set(id, 'missing')
      void modelConnectionCredentialStatus(id)
        .catch(() => 'unavailable' as const)
        .then((status) => savedKeys.set(id, status))
    }
    return savedKeys.get(id) === 'configured'
  }

  function ready(providerID: OnboardingAccess): boolean {
    if (isOnboardingAgent(providerID)) return true
    const { test, account, apiKey } = connection(providerID)
    if (account || test === 'success') return true
    // A stored key is trusted as it is; a server has an address and a model to try as well.
    if (providerID === ONBOARDING_SERVER_PROVIDER || apiKey.trim()) return false
    return hasSavedKey(providerID)
  }

  function resetTest(providerID: OnboardingAccess): void {
    tests.delete(providerID)
    Object.assign(connection(providerID), { test: 'idle', reason: null })
  }

  function updateConnection(providerID: OnboardingAccess, patch: OnboardingConnectionPatch): void {
    Object.assign(connection(providerID), patch)
    resetTest(providerID)
  }

  async function testConnection(providerID: OnboardingAccess): Promise<void> {
    const state = connection(providerID)
    const run = Symbol(providerID)
    const outdated = () => tests.get(providerID) !== run
    tests.set(providerID, run)
    Object.assign(state, { test: 'testing', reason: null })

    async function attempt(): Promise<ProviderConnectionTestResult | null> {
      const saved = savedConnection(providerID)
      const typedKey = state.apiKey.trim()
      const apiKey = typedKey || (saved && (await resolveModelConnectionAPIKey(saved.id))) || ''
      if (outdated()) return null
      return testProviderConnection({
        providerID,
        apiKey,
        modelID: plannedModel(providerID)?.modelID ?? '',
        customModelID: state.customModelID.trim(),
        customBaseURL: state.customBaseURL.trim(),
        customAPIType: saved?.customAPIType ?? 'completions'
      })
    }

    const result = await attempt().catch(() => ({ ok: false, reason: 'unknown' }) as const)
    if (!result || outdated()) return
    state.test = result.ok ? 'success' : 'error'
    state.reason = result.ok ? null : result.reason
  }

  return {
    connection,
    hasSavedKey,
    ready,
    resetTest,
    updateConnection,
    testConnection,
    /** Setup just stored a key there, which no one needs to look up. */
    markKeySaved: (connectionId: string) => savedKeys.set(connectionId, 'configured')
  }
}
