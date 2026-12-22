import { useLocalStorage } from '@vueuse/core'
import { computed, ref } from 'vue'

import { appPreferences } from '@/app/settings/preferences/store'

import { enqueueMCPConnectionMutation } from './mutations'
import { isOAuthConnection, isSignedIn, signInMCPConnection } from './oauth'
import {
  createMCPConnectionDraft,
  enabledMCPConnections,
  mcpConnectionSettings,
  saveMCPConnectionDraft
} from './store'
import {
  SUGGESTED_MCP_CONNECTIONS,
  suggestedMCPConnectionDraft,
  suggestedMCPConnectionOf,
  type SuggestedMCPConnection
} from './suggested'
import type { MCPConnectionID } from './types'

/** `off` is a library that would work at once if it were switched back on. */
export type ReferenceLibraryState = 'available' | 'connecting' | 'connected' | 'off'

/** A design-reference library as the chat offers it: the suggestion and where it stands. */
export interface ReferenceLibrary extends SuggestedMCPConnection {
  state: ReferenceLibraryState
  /** The connection the person saved for it. */
  connection?: MCPConnectionID
  /** Why the last attempt to connect failed, or empty. */
  error: string
}

/** Whether the person turned the offer down; they can still connect a library in Settings. */
export const referenceLibrariesDismissed = useLocalStorage(
  'kalka:reference-libraries-dismissed',
  false
)

/** Whether each saved library's account is signed in, the same wherever libraries are shown. */
const signedIn = ref<Partial<Record<MCPConnectionID, boolean>>>({})

const signInServices = { signIn: signInMCPConnection, signedIn: isSignedIn }

/**
 * The design-reference libraries for the chat's offer: which are connected, and connecting one in
 * a click. Connecting saves the suggestion as an ordinary MCP connection, then signs in where the
 * library asks for an account; a library counts as connected once the agent can call it.
 */
export function useReferenceLibraries(services = signInServices) {
  type Key = SuggestedMCPConnection['key']
  const connecting = ref<Key[]>([])
  const errors = ref<Partial<Record<Key, string>>>({})

  const saved = (suggestion: SuggestedMCPConnection) =>
    suggestedMCPConnectionOf(mcpConnectionSettings.value.connections, suggestion)

  async function refresh(): Promise<void> {
    for (const suggestion of SUGGESTED_MCP_CONNECTIONS) {
      const connection = saved(suggestion)
      if (!connection || !isOAuthConnection(connection)) continue
      signedIn.value[connection.id] = await services.signedIn(connection).catch(() => false)
    }
  }

  const libraries = computed<ReferenceLibrary[]>(() =>
    SUGGESTED_MCP_CONNECTIONS.map((suggestion) => {
      const connection = saved(suggestion)
      const usable =
        connection !== undefined &&
        (!isOAuthConnection(connection) || signedIn.value[connection.id] === true)
      let state: ReferenceLibraryState = 'available'
      if (usable) state = connection.enabled ? 'connected' : 'off'
      if (connecting.value.includes(suggestion.key)) state = 'connecting'
      return {
        ...suggestion,
        state,
        connection: connection?.id,
        error: errors.value[suggestion.key] ?? ''
      }
    })
  )
  const connected = computed(() => libraries.value.some(({ state }) => state === 'connected'))

  async function connect(suggestion: SuggestedMCPConnection): Promise<void> {
    if (connecting.value.includes(suggestion.key)) return
    connecting.value = [...connecting.value, suggestion.key]
    errors.value[suggestion.key] = ''
    const id: MCPConnectionID = saved(suggestion)?.id ?? `mcp-${crypto.randomUUID()}`
    try {
      const connection = await enqueueMCPConnectionMutation(id, async () =>
        saveMCPConnectionDraft({ ...suggestedMCPConnectionDraft(suggestion), id })
      )
      if (isOAuthConnection(connection)) {
        await services.signIn(connection)
        signedIn.value[connection.id] = await services.signedIn(connection)
      }
    } catch (cause) {
      errors.value[suggestion.key] = cause instanceof Error ? cause.message : String(cause)
    } finally {
      connecting.value = connecting.value.filter((key) => key !== suggestion.key)
    }
  }

  /** Has the agent use a connected library or leave it alone, keeping its sign-in. */
  async function turn(suggestion: SuggestedMCPConnection, enabled: boolean): Promise<void> {
    const connection = saved(suggestion)
    if (!connection) return
    await enqueueMCPConnectionMutation(connection.id, async () =>
      saveMCPConnectionDraft({ ...createMCPConnectionDraft(connection), enabled })
    )
  }

  void refresh()

  return { libraries, connected, connect, turn, refresh }
}

/**
 * Where the agent looks for references, told with a conversation's first request: the libraries
 * switched on, the person's favourite first. Empty without any, or with the Internet blocked.
 */
export function referenceLibrariesNote(): string {
  const { firstLibrary, web } = appPreferences.value.chat
  if (web === 'off') return ''
  const names = SUGGESTED_MCP_CONNECTIONS.filter((library) =>
    suggestedMCPConnectionOf(enabledMCPConnections.value, library)
  )
    .sort((a, b) => Number(b.key === firstLibrary) - Number(a.key === firstLibrary))
    .map(({ name }) => name)
  const [first, ...others] = names
  if (!first) return ''
  const next = others.length > 0 ? `, then in ${others.join(' and ')}` : ''
  return `The person connected design-reference libraries. For references, look in ${first} first${next}, before the open web. Skip one whose tools you do not have.`
}
