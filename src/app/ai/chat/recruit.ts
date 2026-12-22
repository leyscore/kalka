import { resolveAIModelRole, aiModelSettings, resolveTeamModel } from '@/app/ai/models/store'
import { leadAgentName } from '@/app/ai/tools/run'
import type { EditorStore } from '@/app/editor/active-store'
import { pickCallsign } from '@/app/presence/callsigns'
import { flyToNextCreation } from '@/app/presence/fly-to-work'
import { presenceOf } from '@/app/presence/registry'
import type { AgentAccess, WebAccess } from '@/app/settings/preferences/choices'

import { agentAccess, webAccess } from './preferences'
import { sendShowing } from './presentation'
import { joinTeam, shownAgent, teamOf, type JoinTeamResult } from './team'
import { tellTeammateStopped } from './teammate-stopped'

/** What the person asks of an agent as they add it. */
export interface AgentRequest {
  name: string
  task: string
  modelId: string
  access: AgentAccess
  web: WebAccess
}

/** A name no agent of the document goes by. */
export function freeAgentName(store: EditorStore): string {
  const taken = [...teamOf(store).value, ...presenceOf(store).agents.value].map(({ name }) => name)
  return pickCallsign(new Set([leadAgentName(store), ...taken]))
}

/** The models an added agent can draw with. */
export const teamModels = () =>
  aiModelSettings.value.models.filter(({ id }) => resolveTeamModel(id) !== null)

/** The one it starts with: the added agents' own, else the Design model, else any that can draw. */
export function defaultTeamModel(): string | undefined {
  const ids = teamModels().map(({ id }) => id)
  const preferred = [resolveAIModelRole('team'), resolveAIModelRole('design')]
    .map((role) => role?.profile.id)
    .find((id) => id !== undefined && ids.includes(id))
  return preferred ?? ids[0]
}

/** Rights left as the chat's follow the chat's from then on. */
const ownChoice = <Value>(chosen: Value, shared: Value) => (chosen === shared ? undefined : chosen)

/**
 * An agent joins the document, comes on screen and starts its task. Resolves once it has joined,
 * not when it is done.
 */
export async function recruitAgent(
  store: EditorStore,
  { access, modelId, name, task, web }: AgentRequest
): Promise<JoinTeamResult> {
  const joined = await joinTeam(store, name, {
    role: 'team',
    modelId,
    access: ownChoice(access, agentAccess.value),
    web: ownChoice(web, webAccess.value),
    onError: () => tellTeammateStopped(store, name)
  })
  if ('error' in joined) return joined
  shownAgent(store).value = name
  flyToNextCreation(store)
  sendShowing(joined.agent.chat, task, task).catch(() => undefined)
  return joined
}
