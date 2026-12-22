import type {
  NewSessionResponse,
  SessionConfigOption,
  SessionConfigSelectOptions
} from '@agentclientprotocol/sdk'

/** What a coding agent lets a person choose: its model, and how hard that model thinks. */

/** One value of a setting, in the agent's own words. */
export interface AgentOption {
  value: string
  name: string
  /** A few words about it, such as what the model is good at. */
  about?: string
  /** How much the model reads at once, `1M`, when the agent names it. */
  context?: string
}

/** A setting of the agent's session, as it stands. */
interface AgentSetting {
  /** The setting's name for the agent; null for a model set through `session/set_model`. */
  configId: string | null
  current: string
  options: AgentOption[]
}

/** The settings an agent offers. One that offers neither decides for itself. */
export interface AgentOffer {
  model?: AgentSetting
  effort?: AgentSetting
}

export type AgentSettingName = keyof AgentOffer

/** What the person chose, by the values the agent gave. */
export type AgentChoice = Partial<Record<AgentSettingName, string>>

/** The value agents give the choice of not choosing. */
export const AGENT_DEFAULT = 'default'

/** `Opus 5.6 (1M context)`, as Claude Code names the versions of a model that read more. */
const CONTEXT_SUFFIX = /\s*\((\d+(?:\.\d+)?[km])\s+context\)$/i

/** What the description adds to the name: agents repeat the name first, then list prices. */
function aboutOption(name: string, description: string | null | undefined): string | undefined {
  return description
    ?.split(' · ')
    .map((part) => part.trim().replace(CONTEXT_SUFFIX, ''))
    .find((part) => part && part !== name)
}

function option(value: string, title: string, description?: string | null): AgentOption {
  const context = CONTEXT_SUFFIX.exec(title)?.[1]?.toUpperCase()
  const name = title.replace(CONTEXT_SUFFIX, '')
  const about = aboutOption(name, description)
  return { value, name, ...(about && { about }), ...(context && { context }) }
}

function flatOptions(options: SessionConfigSelectOptions): AgentOption[] {
  return options
    .flatMap((entry) => ('options' in entry ? entry.options : [entry]))
    .map(({ value, name, description }) => option(value, name, description))
}

function configSetting(
  options: readonly SessionConfigOption[],
  category: string
): AgentSetting | undefined {
  const found = options.find((entry) => entry.category === category && 'options' in entry)
  if (!found || found.options.length === 0) return undefined
  return {
    configId: found.id,
    current: found.currentValue,
    options: flatOptions(found.options)
  }
}

/** What a session offers, from its settings or, in agents without them, its list of models. */
export function sessionOffer({
  configOptions,
  models
}: Pick<NewSessionResponse, 'configOptions' | 'models'>): AgentOffer {
  const model = configSetting(configOptions ?? [], 'model')
  const effort = configSetting(configOptions ?? [], 'thought_level')
  const listed = models?.availableModels.length
    ? {
        configId: null,
        current: models.currentModelId,
        options: models.availableModels.map(({ modelId, name, description }) =>
          option(modelId, name, description)
        )
      }
    : undefined
  const chosen = model ?? listed
  return { ...(chosen && { model: chosen }), ...(effort && { effort }) }
}

/** The option a setting stands on: the person's choice while the agent has it, or the agent's. */
export function chosenOption(
  setting: AgentSetting | undefined,
  choice: string | undefined
): AgentOption | undefined {
  const find = (value: string | undefined) =>
    setting?.options.find((entry) => entry.value === value)
  return find(choice) ?? find(setting?.current)
}

/** What the model is called; the agent's default goes by the model it stands for. */
export function agentModelName(offer: AgentOffer | undefined): string | undefined {
  const model = chosenOption(offer?.model, undefined)
  return model?.value === AGENT_DEFAULT ? (model.about ?? model.name) : model?.name
}
