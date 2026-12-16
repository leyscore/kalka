import { setVisibleMessageText } from '@/app/ai/chat/presentation'
import {
  isChatWorking,
  joinTeam,
  leaveTeam,
  MAX_TEAM,
  teamOf,
  workingTeamAgents
} from '@/app/ai/chat/team'
import type { EditorStore } from '@/app/editor/active-store'

/** Names given to the agents that join to write versions, when no named agent is free. */
const HELPER_NAMES = ['Bravo', 'Charlie', 'Delta']

/**
 * The named agents free to write versions beside the main chat: those already in the document
 * that have finished, then new ones up to the limit. None when the Design model is an agent such
 * as Claude Code or Codex, which named agents cannot be; the main chat then writes every version.
 */
export async function freeHelpers(store: EditorStore, wanted: number): Promise<string[]> {
  if (wanted <= 0) return []
  const { createAIModelRuntime } = await import('@/app/ai/models')
  const runtime = await createAIModelRuntime('design').catch(() => null)
  if (runtime?.kind !== 'direct') return []
  const team = teamOf(store).value
  const idle = team.filter((agent) => !isChatWorking(agent.chat.status)).map((agent) => agent.name)
  const taken = new Set(team.map((agent) => agent.name.toLowerCase()))
  const fresh = HELPER_NAMES.filter((name) => !taken.has(name.toLowerCase())).slice(
    0,
    Math.max(0, MAX_TEAM - team.length)
  )
  // The main chat counts as one of the agents at work, and is about to be.
  const room = MAX_TEAM - workingTeamAgents(store)
  return [...idle, ...fresh].slice(0, Math.min(wanted, room))
}

/** Hands a named agent its versions, adding it to the document if it is new. */
export async function sendToHelper(
  store: EditorStore,
  name: string,
  text: string,
  displayText: string
): Promise<boolean> {
  const isNew = !teamOf(store).value.some((agent) => agent.name === name)
  const joined = await joinTeam(store, name, { onError: () => undefined })
  if ('error' in joined) return false
  const chat = joined.agent.chat
  if (isChatWorking(chat.status)) return false
  const before = new Set(chat.messages.map((message) => message.id))
  const sent = chat.sendMessage({ text })
  const shown = chat.messages.find((message) => message.role === 'user' && !before.has(message.id))
  if (shown) setVisibleMessageText(shown.id, displayText)
  await sent.catch(() => undefined)
  // A reply that failed wrote nothing to count on: its versions go back to the main chat, and an
  // agent that joined only for them leaves again rather than stay with an error.
  if (chat.status !== 'error') return true
  // Not awaited: stopping a chat that already failed may never settle.
  if (isNew) void leaveTeam(store, name)
  return false
}
