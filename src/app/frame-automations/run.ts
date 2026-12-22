import { briefMessages } from '@kalka/vue'

import { queueChatPrompt } from '@/app/ai/chat/queued-prompt'
import { isConfigured } from '@/app/ai/chat/storage'
import {
  namedAgentTask,
  sharesConversation,
  startAutomaticAgents
} from '@/app/automatic-agents/run'
import { agentsFor, type AutomaticAgent } from '@/app/automatic-agents/settings'
import type { EditorStore } from '@/app/editor/active-store'
import { useLeftPanel } from '@/app/shell/left-panel/use'
import { toast } from '@/app/shell/ui'

import AUTOMATION_INSTRUCTIONS from './automations.md?raw'
import {
  activeAutomations,
  AD_SIZES,
  readFrameAutomations,
  type FrameAutomations
} from './settings'

/** A language's name in English, which the model reads best: "Spanish" for `es`. */
function languageName(tag: string): string {
  return new Intl.DisplayNames(['en'], { type: 'language' }).of(tag) ?? tag
}

/** The tasks to run, as the model reads them; empty when none is on. */
export function automationTasks(settings: FrameAutomations): string[] {
  const active = activeAutomations(settings)
  const tasks: string[] = []
  if (active.adSizes) {
    const sizes = AD_SIZES.filter((size) => settings.adSizes.sizes.includes(size.id))
      .map((size) => `${size.width}×${size.height}`)
      .join(', ')
    tasks.push(
      `Ad sizes: make one copy of the frame for each of these sizes: ${sizes}. Lay each one out again for its size, as a designer would: reorder, rescale and drop what does not fit, keep the message and the call to action readable. Never just stretch or crop the frame.`
    )
  }
  if (active.translate) {
    const languages = settings.translate.languages.map(languageName).join(', ')
    tasks.push(
      `Translation: make one copy of the frame for each of these languages: ${languages}. Translate every piece of text naturally for that market, keep brand and product names as they are, and fix layouts that break when the text gets longer.`
    )
  }
  if (active.brandCheck) {
    tasks.push(
      'Brand check: compare the frame with the document’s design system (its variables, styles and components) and the project’s rules. For each thing that strays from them, such as a colour, type size, spacing or radius outside the system, leave a short comment pinned on that layer saying what is off and what the system value is. Change nothing.'
    )
  }
  if (active.custom) {
    tasks.push(
      `The team’s own instruction (do it on a copy, never on the frame): ${JSON.stringify(settings.custom.text.trim())}`
    )
  }
  return tasks
}

/** What the conversation shows for the run: the frame and its tasks in a few words. */
function runSummary(
  settings: FrameAutomations,
  frameName: string,
  agents: readonly AutomaticAgent[]
): string {
  const messages = briefMessages.get()
  const active = activeAutomations(settings)
  const parts: string[] = []
  if (active.adSizes) parts.push(messages.taskAdSizes(settings.adSizes.sizes.length))
  if (active.translate) {
    const names = new Intl.DisplayNames([navigator.language || 'en'], { type: 'language' })
    const languages = settings.translate.languages.map((tag) => names.of(tag) ?? tag)
    parts.push(messages.taskTranslate({ languages: languages.join(', ') }))
  }
  if (active.brandCheck) parts.push(messages.taskBrandCheck)
  if (active.custom) parts.push(messages.taskCustom)
  parts.push(...agents.map(({ name }) => name))
  return `${messages.runningTitle({ name: frameName })}: ${parts.join(', ')}`
}

/**
 * Hands the frame to the document's agent with the automations that are on; nothing happens when
 * none is. Without an AI provider no agent can run them: the chat opens on connecting one and a
 * notice says how to run them after, rather than promising drafts that never come. Returns
 * whether a run was queued. `agents` are automatic agents that share the document's conversation.
 */
export function runFrameAutomations(
  store: EditorStore,
  frameId: string,
  settings: FrameAutomations = readFrameAutomations(store),
  agents: readonly AutomaticAgent[] = []
): boolean {
  const frame = store.graph.getNode(frameId)
  const tasks = [
    ...automationTasks(settings),
    ...agents.map((agent) => namedAgentTask(store, agent))
  ]
  if (!frame || tasks.length === 0) return false
  if (!isConfigured.value) {
    useLeftPanel().show('ai')
    toast.info(briefMessages.get().needsAgent)
    return false
  }
  const subject = JSON.stringify({ id: frame.id, type: frame.type, name: frame.name })
  const prompt = `${AUTOMATION_INSTRUCTIONS.trim()}\n\nThe ready frame: ${subject}\n\n${tasks
    .map((task, index) => `${index + 1}. ${task}`)
    .join('\n\n')}`
  queueChatPrompt(store, prompt, {
    displayText: runSummary(settings, frame.name, agents),
    nodes: [{ id: frame.id, name: frame.name, type: frame.type }]
  })
  useLeftPanel().show('ai')
  const messages = briefMessages.get()
  toast.info(messages.runningMessage)
  return true
}

/**
 * A frame was just marked ready: the document's automations and the person's own agents start on
 * it. When both answer in one conversation, they go there as one request.
 */
export function frameBecameReady(store: EditorStore, frameId: string): void {
  const agents = agentsFor('ready')
  if (sharesConversation()) {
    runFrameAutomations(store, frameId, readFrameAutomations(store), agents)
    return
  }
  runFrameAutomations(store, frameId)
  startAutomaticAgents(store, agents, frameId)
}
