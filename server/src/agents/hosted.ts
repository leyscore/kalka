import type { DocumentInfo, Env, User } from '../env'
import { documentRole, readOnly, setting } from '../env'
import { directoryOf, editorOf, tenantOf } from '../http'
import { directoryName, roomName } from '../names'
import loadEngine from './hosted/module'
import type { HostedDocumentInfo, ToolResult } from './hosted/types'
import catalog from './offline-catalog.json'
import type { RelayAgent } from './relay'

/**
 * Whether agents can work on this server's documents while the member's app is closed: the
 * server was built with the hosted engine, deployed with the agent editor, and not turned off
 * with `KALKA_HOSTED_AGENTS=false`.
 */
export function hostedAgentsEnabled(env: Env): boolean {
  return loadEngine !== null && env.AGENT_EDITORS !== undefined && setting(env, 'KALKA_HOSTED_AGENTS') !== 'false'
}

function failure(text: string): ToolResult {
  return { content: [{ type: 'text', text }], isError: true }
}

function infoOf(env: Env, user: User, document: DocumentInfo): HostedDocumentInfo {
  return {
    id: document.id,
    name: document.name,
    updatedAt: document.updatedAt,
    canEdit: !readOnly(env) && documentRole(user, document) !== 'viewer'
  }
}

/**
 * Answers an agent's MCP request without the member's app: the member's documents, and Kalka's
 * tools run on them by each document's agent editor, whose edits reach open tabs live.
 */
export async function hostedAnswer(
  env: Env,
  user: User,
  agent: RelayAgent,
  url: string,
  headers: Record<string, string>,
  body: string
): Promise<Response> {
  if (!loadEngine) throw new Error('Hosted agents are not built into this server')
  const engine = await loadEngine()
  const directory = directoryOf(env)
  const tenant = tenantOf(env)
  const mayCreate = !readOnly(env) && user.role !== 'viewer'
  const run = async (documentId: string, tool: string, args: Record<string, unknown>, pageId?: string) => {
    const document = await directory.getDocument(documentId)
    const editor = editorOf(env, documentId)
    if (!document || !editor) return failure(`No document "${documentId}". Call list_documents.`)
    return editor.run({
      room: roomName(tenant, documentId),
      where: { document: documentId, directory: directoryName(tenant) },
      peerId: `agent:${agent.id}`,
      canEdit: infoOf(env, user, document).canEdit,
      tool,
      args,
      pageId
    })
  }
  const mcp = engine.createHostedMCP({
    name: catalog.serverInfo.name,
    version: catalog.serverInfo.version,
    instructions: catalog.instructions,
    listDocuments: async () => (await directory.listDocuments()).map((document) => infoOf(env, user, document)),
    createDocument: mayCreate
      ? async (name) => {
          const document = await directory.createDocument(name, user.id)
          // The editor writes the new document's first state into its room.
          await run(document.id, 'list_pages', {})
          return infoOf(env, user, document)
        }
      : undefined,
    runTool: run
  })
  return mcp.handle(new Request(url, { method: 'POST', headers, body }))
}
