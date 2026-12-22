import { StorageSerializers, useLocalStorage } from '@vueuse/core'
import { computed, ref, watch } from 'vue'

import { createTaskQueue } from '@/app/runtime/mutex'

import { isReservedMCPConnectionName } from './built-in'
import { draftTransport } from './draft'
import {
  isMCPConnectionID,
  MCP_CONNECTION_NAME_MAX_LENGTH,
  parseMCPConnectionSettings
} from './saved'
import { clearMCPConnectionCredentials, mcpAuthentication } from './secrets'
import type { MCPConnection, MCPConnectionDraft, MCPConnectionID } from './types'

const saved = useLocalStorage<unknown>('kalka:mcp-connections', null, {
  serializer: StorageSerializers.object,
  writeDefaults: false
})

export const mcpConnectionSettings = ref(parseMCPConnectionSettings(saved.value))

// What was saved stays as it was, unusable connections included, until the person changes one.
watch(mcpConnectionSettings, (settings) => (saved.value = settings), { deep: true })

export const enabledMCPConnections = computed(() =>
  mcpConnectionSettings.value.connections.filter(({ enabled }) => enabled)
)

/** Agents call a server's tools by its name, so no two connections may share one. */
export function isMCPConnectionNameTaken(name: string, own: MCPConnectionID | null): boolean {
  const wanted = name.toLowerCase()
  return mcpConnectionSettings.value.connections.some(
    (other) => other.id !== own && other.name.toLowerCase() === wanted
  )
}

function checkedName(draft: MCPConnectionDraft): string {
  const name = draft.name.trim()
  if (!name) throw new Error('Connection name is required')
  if (name.length > MCP_CONNECTION_NAME_MAX_LENGTH) throw new Error('Connection name is too long')
  if (isReservedMCPConnectionName(name)) throw new Error(`The ${name} name is reserved`)
  if (isMCPConnectionNameTaken(name, draft.id)) throw new Error('Connection names must be unique')
  return name
}

/** Saves what the form describes as a new connection, or over the one it was opened from. */
export function saveMCPConnectionDraft(draft: MCPConnectionDraft): MCPConnection {
  const name = checkedName(draft)
  const transport = draftTransport(draft)
  const id = draft.id ?? (`mcp-${crypto.randomUUID()}` as const)
  if (!isMCPConnectionID(id)) throw new Error('Connection ID is invalid')

  const connection: MCPConnection = {
    id,
    name,
    enabled: draft.enabled,
    transport,
    authentication: mcpAuthentication(id, transport.type, draft.authenticationType)
  }
  const { connections } = mcpConnectionSettings.value
  const known = connections.findIndex((other) => other.id === id)
  connections.splice(known === -1 ? connections.length : known, 1, connection)
  return connection
}

/** Forgets a connection; its secrets first, so none is left behind if that fails. */
export async function removeMCPConnection(id: MCPConnectionID): Promise<void> {
  await clearMCPConnectionCredentials(id)
  const settings = mcpConnectionSettings.value
  settings.connections = settings.connections.filter((connection) => connection.id !== id)
}

const queues = new Map<MCPConnectionID, ReturnType<typeof createTaskQueue>>()

/**
 * Runs a change to a connection and its secret after the ones already asked for on the same
 * connection. The order holds across editors: closing Settings does not stop a save under way.
 */
export function changeMCPConnection<T>(id: MCPConnectionID, change: () => Promise<T>): Promise<T> {
  const enqueue = queues.get(id) ?? createTaskQueue()
  queues.set(id, enqueue)
  return enqueue(change)
}
