/**
 * Durable Object names. A server holds one tenant unless a host that wraps it (such as a hosted
 * service with many workspaces) sets KALKA_TENANT per request; each tenant then has its own
 * directory and rooms, and nothing one tenant does reaches another's objects.
 */
export function directoryName(tenant: string | undefined): string {
  return tenant ? `${tenant}:directory` : 'directory'
}

export function roomName(tenant: string | undefined, documentId: string): string {
  return tenant ? `${tenant}:${documentId}` : documentId
}

/** Each member's relay to their Kalka app, for agents that connect through the server. */
export function relayName(tenant: string | undefined, userId: string): string {
  return tenant ? `${tenant}:relay:${userId}` : `relay:${userId}`
}

/** A document as remote agents edit it, beside its room. */
export function editorName(tenant: string | undefined, documentId: string): string {
  return `${roomName(tenant, documentId)}:agents`
}
