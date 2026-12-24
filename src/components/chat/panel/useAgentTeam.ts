import type { Chat } from '@ai-sdk/vue'
import type { UIMessage } from 'ai'
import { computed, type Ref } from 'vue'

import { useAIMessages } from '@kalka/vue'

import { sendShowing, visibleUserMessageText } from '@/app/ai/chat/presentation'
import type { ChatSubmission } from '@/app/ai/chat/submission/types'
import {
  findTeamAgent,
  idleTeamAgent,
  isChatWorking,
  joinTeam,
  leadingMention,
  leaveTeam,
  maxAgents,
  maxTeam,
  namesLeadAgent,
  shownAgent,
  teamOf,
  workingTeamAgents
} from '@/app/ai/chat/team'
import { tellTeammateStopped } from '@/app/ai/chat/teammate-stopped'
import { runAgentName } from '@/app/ai/tools/run'
import { getActiveEditorStore } from '@/app/editor/active-store'
import { flyToNextCreation } from '@/app/presence/fly-to-work'
import { presenceOf } from '@/app/presence/registry'
import { toast } from '@/app/shell/ui'
import { activeTab } from '@/app/tabs'
import { releaseImages } from '@/components/chat/input/useImageDrafts'
import type { AgentFaceState } from '@/components/presence/faces'
import { agentFacesOf } from '@/components/presence/useAgentFaces'

/** One agent in the chat's list of them: the main chat, or one the person named with @Name. */
export interface AgentTab {
  /** Null for the main chat. */
  name: string | null
  label: string
  /** Its color, as a CSS color. */
  color: string
  state: AgentFaceState
  /** What it says it is doing, else what it was last asked; empty before its first task. */
  note: string
}

/** Where a message ended up: with a named agent, nowhere, or left for the main chat. */
export type MessageRoute = 'agent' | 'refused' | 'main'

/** What the person last asked, in their words. */
function lastRequest(messages: readonly UIMessage[]): string {
  const asked = messages.findLast(({ role }) => role === 'user')
  if (!asked) return ''
  const text = asked.parts.map((part) => (part.type === 'text' ? part.text : '')).join(' ')
  return visibleUserMessageText(asked.id, text).trim()
}

/** The document of the open tab; Home has none. */
export function openDocumentStore() {
  const tab = activeTab.value
  return tab && tab.kind !== 'home' ? tab.store : null
}

/**
 * The agents named with @Name, each in a conversation of its own beside the main chat, and which
 * of them is on screen: none means the main chat.
 */
export function useAgentTeam(chat: Readonly<Ref<Chat<UIMessage> | null>>) {
  const t = useAIMessages()
  const mainWorking = () => isChatWorking(chat.value?.status ?? '')

  const team = computed(() => {
    const store = openDocumentStore()
    return store ? teamOf(store).value : []
  })
  const current = computed(() => {
    const store = openDocumentStore()
    return store ? team.value.find(({ name }) => name === shownAgent(store).value) : undefined
  })
  function show(name: string | null) {
    const store = openDocumentStore()
    if (store) shownAgent(store).value = name
  }

  /** The list of agents, which a document without named agents does without. */
  const tabs = computed<AgentTab[]>(() => {
    const store = openDocumentStore()
    if (!store || !team.value.length) return []
    const present = presenceOf(store).agents.value
    return agentFacesOf(store).flatMap(({ color, conversation, name, state }) => {
      if (!conversation) return []
      const said = present.find((agent) => agent.name === name)?.note
      const own = conversation.agent ? findTeamAgent(store, conversation.agent)?.chat : chat.value
      const note = said ?? lastRequest(own?.messages ?? [])
      return [{ name: conversation.agent, label: name, color, state, note }]
    })
  })

  /**
   * Who takes a task meant for `name`. Agents are few: with no place left, one that has finished
   * takes over, and with everybody at work, nobody does.
   */
  function assign(name: string): string | null {
    const store = getActiveEditorStore()
    if (findTeamAgent(store, name)) return name
    const hasPlace = team.value.length < maxTeam()
    const free = hasPlace ? undefined : idleTeamAgent(store)
    if (free) {
      toast.info(t.value.agentTakesOver({ agent: free.name }))
      return free.name
    }
    const atWork = workingTeamAgents(store) + Number(mainWorking())
    if (hasPlace && atWork < maxAgents()) return name
    toast.info(t.value.agentsBusy({ max: maxAgents() }))
    return null
  }

  async function sendTo(name: string, message: ChatSubmission): Promise<MessageRoute> {
    const assignee = assign(name)
    if (!assignee) return 'refused'
    const store = getActiveEditorStore()
    const joined = await joinTeam(store, assignee, {
      role: 'team',
      onError: () => tellTeammateStopped(store, assignee)
    })
    if ('error' in joined) {
      const full = joined.error === 'full'
      toast.error(
        full ? t.value.agentsFull({ max: maxAgents(), name }) : t.value.agentsNeedDirectModel
      )
      return 'refused'
    }
    show(joined.agent.name)
    flyToNextCreation(store)
    const reply = sendShowing(joined.agent.chat, message.modelText, message.displayText)
    releaseImages(message.images)
    await reply.catch(() => undefined)
    return 'agent'
  }

  /**
   * A message that starts with @Name goes to that agent, who joins the first time; one that names
   * nobody goes to the agent on screen. The rest is for the main chat, which comes on screen.
   */
  async function route(message: ChatSubmission): Promise<MessageRoute> {
    const store = getActiveEditorStore()
    const mention = leadingMention(message.displayText)
    if (!mention && current.value) return sendTo(current.value.name, message)
    if (mention && !namesLeadAgent(mention, runAgentName(store))) {
      return sendTo(findTeamAgent(store, mention)?.name ?? mention, message)
    }
    show(null)
    return 'main'
  }

  return {
    team,
    tabs,
    current,
    mainWorking,
    route,
    show,
    async close(name: string) {
      if (current.value?.name === name) show(null)
      await leaveTeam(getActiveEditorStore(), name)
    }
  }
}
