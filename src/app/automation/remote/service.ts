import { useLocalStorage } from '@vueuse/core'
import { fromUint8Array } from 'js-base64'
import { reactive, ref, watch } from 'vue'

import { IS_TAURI, MCP_REMOTE_HEADER } from '@kalka/core/constants'

import { getAutomationAuthToken, getMCPServerURL } from '@/app/automation/mcp/spawn'
import { followMCPWindowTarget } from '@/app/automation/mcp/window-target'
import { serverAccount, withServerSession } from '@/app/collab/server/account'
import { ServerRequestError } from '@/app/collab/server/api'

import { recordRemoteRequest } from './activity'
import { relaySocketURL, remoteAgentsAPI, type RemoteAgents } from './api'
import {
  rewriteAssetLinks,
  withoutServerRequests,
  type RelayRequest,
  type RelayResponse
} from './protocol'
import { createRemoteRelay, RelaySignedOutError, type RemoteRelayStatus } from './relay'
import { isSignIn, type SignedInAs } from './sign-in'

/**
 * Remote agents: AI agents that run elsewhere (a cloud VM, a hosted assistant) use this Kalka
 * through the Kalka server it is signed in to. Signing in to a server turns them on; the person
 * can turn them off in Settings, and that choice holds until the next sign-in. The desktop app
 * only, since the local MCP server runs there.
 */

const ENABLED_STORAGE_KEY = 'kalka:mcp:remote-agents'
/** The headers the local MCP server answers with that an agent reads. */
const ANSWER_HEADERS = ['content-type', 'mcp-session-id', 'mcp-protocol-version']

export const remoteAgentsEnabled = useLocalStorage(ENABLED_STORAGE_KEY, false)
export const remoteAgentsAvailable = IS_TAURI || import.meta.env.DEV
export const remoteRelayStatus = ref<RemoteRelayStatus>('off')

function localOrigin(): string {
  return new URL(getMCPServerURL()).origin
}

/** Replays one agent request on the local MCP server, as a client on this computer would. */
export async function forwardToLocalMCP(request: RelayRequest): Promise<RelayResponse> {
  const token = await getAutomationAuthToken()
  // Marked as remote so the local server lists only the tools meant for agents elsewhere.
  const headers: Record<string, string> = { ...request.headers, [MCP_REMOTE_HEADER]: '1' }
  if (token) headers.authorization = `Bearer ${token}`
  const response = await fetch(`${localOrigin()}${request.path}`, {
    method: request.method,
    headers,
    body: request.method === 'POST' ? withoutServerRequests(request.body) : undefined
  })
  const answer: Record<string, string> = {}
  for (const name of ANSWER_HEADERS) {
    const value = response.headers.get(name)
    if (value) answer[name] = value
  }
  if (request.path.startsWith('/assets/')) {
    return {
      status: response.status,
      headers: answer,
      body: fromUint8Array(new Uint8Array(await response.arrayBuffer())),
      base64: true
    }
  }
  const account = serverAccount.value
  const text = await response.text()
  return {
    status: response.status,
    headers: answer,
    body: account ? rewriteAssetLinks(text, account.url, account.user.id) : text,
    base64: false
  }
}

const relay = createRemoteRelay({
  open: async () => {
    try {
      return await withServerSession(async (url, token) => {
        const { ticket } = await remoteAgentsAPI.ticket(url, token)
        return new WebSocket(relaySocketURL(url, ticket))
      })
    } catch (error) {
      if (error instanceof ServerRequestError && (error.status === 401 || error.status === 404)) {
        throw new RelaySignedOutError(error.message)
      }
      throw error
    }
  },
  forward: async (request) => {
    try {
      const response = await forwardToLocalMCP(request)
      recordRemoteRequest(request, response)
      return response
    } catch (error) {
      recordRemoteRequest(request, null)
      throw error
    }
  },
  onStatus: (status) => {
    remoteRelayStatus.value = status
  }
})

let started = false

/** Keeps the relay connected while remote agents are on, an account is signed in, and this window leads. */
export function startRemoteAgents(): void {
  if (started || !remoteAgentsAvailable) return
  started = true
  // The web app has one editor per tab; the desktop app answers from the window in front.
  const isTarget = ref(!IS_TAURI)
  followMCPWindowTarget((target) => {
    isTarget.value = target
  })
  // Not immediate: the account already stored at startup keeps the choice made before.
  watch(
    (): SignedInAs | null => {
      const account = serverAccount.value
      return account ? { url: account.url, userId: account.user.id } : null
    },
    (next, previous) => {
      if (isSignIn(previous, next)) remoteAgentsEnabled.value = true
    }
  )
  watch(
    () =>
      [
        remoteAgentsEnabled.value,
        serverAccount.value?.url,
        serverAccount.value?.user.id,
        isTarget.value
      ] as const,
    ([enabled, url, _user, target], previous) => {
      const changedAccount =
        previous !== undefined && (previous[1] !== url || previous[2] !== _user)
      if (!enabled || !url) {
        relay.stop()
        return
      }
      if (changedAccount) relay.stop()
      // A window that stops leading keeps its socket; the next one to lead takes the relay over.
      if (target || changedAccount) relay.start()
    },
    { immediate: true }
  )
}

/** The agents allowed on the signed-in account, for Settings. */
export const remoteAgents = reactive<{
  loading: boolean
  data: RemoteAgents | null
  unsupported: boolean
  failed: boolean
}>({
  loading: false,
  data: null,
  unsupported: false,
  failed: false
})

export async function refreshRemoteAgents(): Promise<void> {
  if (!serverAccount.value) {
    remoteAgents.data = null
    return
  }
  remoteAgents.loading = true
  try {
    remoteAgents.data = await withServerSession((url, token) => remoteAgentsAPI.list(url, token))
    remoteAgents.unsupported = false
    remoteAgents.failed = false
  } catch (error) {
    remoteAgents.data = null
    // A server older than remote agents, or one that turned them off, has no such route.
    remoteAgents.unsupported = error instanceof ServerRequestError && error.status === 404
    remoteAgents.failed = !remoteAgents.unsupported
  } finally {
    remoteAgents.loading = false
  }
}

export async function revokeRemoteAgent(id: string): Promise<boolean> {
  try {
    await withServerSession((url, token) => remoteAgentsAPI.revoke(url, token, id))
    await refreshRemoteAgents()
    return true
  } catch {
    return false
  }
}
