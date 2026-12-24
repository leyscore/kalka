import { useLocalStorage } from '@vueuse/core'
import * as v from 'valibot'
import { shallowRef } from 'vue'

/**
 * Agents the person set up once for work that comes back, such as reading over or translating.
 * They belong to the person, on this computer, and work in any document. They are never read from
 * a document: a file someone else made must not start work on this person's AI provider.
 */

/** What starts an agent: a frame marked ready, the person, or the first document of the day. */
export const AGENT_MOMENTS = ['ready', 'request', 'morning'] as const
export type AgentMoment = (typeof AGENT_MOMENTS)[number]

/** `look` pins remarks on the design and changes nothing; `draw` works in frames of its own. */
export const AGENT_ACCESS = ['look', 'draw'] as const
export type AgentAccess = (typeof AGENT_ACCESS)[number]

/** Whether it goes online, when it does not follow the chat. */
export const AGENT_WEB = ['off', 'on'] as const
export type AgentWeb = (typeof AGENT_WEB)[number]

export const MAX_NAME_LENGTH = 24
export const MAX_TASK_LENGTH = 2000

const automaticAgentSchema = v.object({
  id: v.pipe(v.string(), v.minLength(1)),
  /** Written as an @mention, so without spaces. */
  name: v.pipe(v.string(), v.regex(/^\p{L}[\p{L}\p{N}_-]*$/u), v.maxLength(MAX_NAME_LENGTH)),
  when: v.picklist(AGENT_MOMENTS),
  access: v.picklist(AGENT_ACCESS),
  /** The model picked for it; the one Settings gives such work otherwise. */
  modelId: v.optional(v.string()),
  web: v.optional(v.picklist(AGENT_WEB)),
  task: v.pipe(v.string(), v.minLength(1), v.maxLength(MAX_TASK_LENGTH))
})
export type AutomaticAgent = v.InferOutput<typeof automaticAgentSchema>

/** The agents in stored text; one that cannot be read never costs the person the others. */
export function parseAutomaticAgents(text: string): AutomaticAgent[] {
  const list = v.safeParse(v.pipe(v.string(), v.parseJson(), v.array(v.unknown())), text)
  if (!list.success) return []
  return list.output.filter((entry): entry is AutomaticAgent => v.is(automaticAgentSchema, entry))
}

export const automaticAgents = useLocalStorage<AutomaticAgent[]>('kalka:automatic-agents', [], {
  serializer: { read: parseAutomaticAgents, write: (agents) => JSON.stringify(agents) }
})

/** The agents a moment starts. */
export function agentsFor(moment: AgentMoment): AutomaticAgent[] {
  return automaticAgents.value.filter((agent) => agent.when === moment)
}

/** A name as an @mention takes it: "Text checker!" becomes "Text-checker". Empty when none is left. */
export function agentNameOf(text: string): string {
  return text
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^\p{L}\p{N}_-]/gu, '')
    .replace(/^[^\p{L}]+/u, '')
    .slice(0, MAX_NAME_LENGTH)
}

/** Whether another agent already goes by this name, whatever its case. */
export function isNameTaken(name: string, exceptId?: string): boolean {
  const wanted = name.toLowerCase()
  return automaticAgents.value.some(
    (agent) => agent.id !== exceptId && agent.name.toLowerCase() === wanted
  )
}

/** Adds an agent, or replaces the one with its id in place. */
export function saveAutomaticAgent(agent: AutomaticAgent): void {
  const agents = automaticAgents.value
  automaticAgents.value = agents.some(({ id }) => id === agent.id)
    ? agents.map((known) => (known.id === agent.id ? agent : known))
    : [...agents, agent]
}

export function removeAutomaticAgent(id: string): void {
  automaticAgents.value = automaticAgents.value.filter((agent) => agent.id !== id)
}

/** The card that makes an agent or changes one; null inside for a new one. */
export const automaticAgentCard = shallowRef<{ agent: AutomaticAgent | null } | null>(null)

export function openAutomaticAgentCard(agent: AutomaticAgent | null = null): void {
  automaticAgentCard.value = { agent }
}
