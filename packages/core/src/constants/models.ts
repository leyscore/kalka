import type { ACPAgentID } from './agents'

export const HARNESS_PROVIDER_ID = 'harness:pi' as const
/** Kalka Cloud's hosted AI, offered only in the app a Cloud serves. */
export const KALKA_AI_PROVIDER_ID = 'kalka' as const

type VendorID = 'openrouter' | 'anthropic' | 'openai' | 'google' | 'deepseek' | 'zai' | 'minimax'

export type AIProviderID =
  | VendorID
  | `${'openai' | 'anthropic'}-compatible`
  | typeof KALKA_AI_PROVIDER_ID
  | typeof HARNESS_PROVIDER_ID
  | `acp:${ACPAgentID}`

export interface ModelOption {
  id: string
  name: string
  /** What sets it apart in the list, such as Fast. */
  tag?: string
  capabilities?: readonly ('tools' | 'vision')[]
  status?: 'active' | 'beta' | 'deprecated'
  releaseDate?: string
  recommendedMaxOutputTokens?: number
}

export interface AIProviderDef {
  id: AIProviderID
  name: string
  /** What the key field shows while it is empty, and the page where the user gets a key. */
  keyPlaceholder: string
  keyURL: string
  defaultModel: string
  models: ModelOption[]
  /** Servers on your own machine or network, such as LM Studio or llama.cpp, often need no key. */
  optionalAPIKey?: boolean
  supportsCustomModel?: boolean
  supportsCustomBaseURL?: boolean
}

/** A model that calls tools and sees images. */
function sees(id: string, name: string, tag?: string): ModelOption {
  return { ...plain(id, name, tag), capabilities: ['tools', 'vision'] }
}

/** A model that calls tools but sees no images. */
function textOnly(id: string, name: string, tag?: string): ModelOption {
  return { ...plain(id, name, tag), capabilities: ['tools'] }
}

/** A model whose provider's catalogue says what it can do. */
function plain(id: string, name: string, tag?: string): ModelOption {
  return tag ? { id, name, tag } : { id, name }
}

/** Anthropic writes its version numbers with dashes, and OpenRouter with dots. */
function claude(family: 'Sonnet' | 'Opus' | 'Fable' | 'Haiku', version: string, tag: string) {
  const name = `Claude ${family} ${version}`
  const id = `claude-${family.toLowerCase()}-${version}`
  return {
    direct: sees(id.replace('.', '-'), name, tag),
    viaOpenRouter: sees(`anthropic/${id}`, name, tag)
  }
}

const SONNET = claude('Sonnet', '5.6', 'Best for design')
const OPUS = claude('Opus', '5.6', 'Deep reasoning')
const FABLE = claude('Fable', '5.2', 'Most capable')
const HAIKU = claude('Haiku', '5.5', 'Fast')

/** A provider that takes its own key and starts with the first of its models. */
function vendor(
  id: VendorID,
  name: string,
  key: Pick<AIProviderDef, 'keyPlaceholder' | 'keyURL'>,
  models: [ModelOption, ...ModelOption[]]
): AIProviderDef {
  return { id, name, ...key, defaultModel: models[0].id, models }
}

/** A provider whose models the user names. */
function ownModels(id: AIProviderID, name: string, keyPlaceholder: string): AIProviderDef {
  const unknown = { keyURL: '', defaultModel: '', models: [] }
  return { id, name, keyPlaceholder, ...unknown, supportsCustomModel: true }
}

/** A server of the user's choice that speaks a vendor's API. */
function compatibleWith(id: 'openai' | 'anthropic', vendorName: string): AIProviderDef {
  return {
    ...ownModels(`${id}-compatible`, `${vendorName}-compatible`, 'API key'),
    supportsCustomBaseURL: true,
    optionalAPIKey: true
  }
}

const OPENROUTER = vendor(
  'openrouter',
  'OpenRouter',
  { keyPlaceholder: 'sk-or-…', keyURL: 'https://openrouter.ai/keys' },
  [
    SONNET.viaOpenRouter,
    OPUS.viaOpenRouter,
    FABLE.viaOpenRouter,
    sees('openai/gpt-6.1-sol', 'GPT-6.1 Sol', 'Latest OpenAI'),
    sees('google/gemini-3.8-flash', 'Gemini 3.8 Flash', 'Fast'),
    textOnly('z-ai/glm-5.3', 'GLM-5.3'),
    textOnly('deepseek/deepseek-v4-pro', 'DeepSeek V4 Pro', 'Reasoning'),
    sees('moonshotai/kimi-k3', 'Kimi K3', 'Vision + code'),
    sees('qwen/qwen3.8-27b:free', 'Qwen3.8 27B', 'Free'),
    sees('google/gemma-4-31b-it:free', 'Gemma 4 31B', 'Free')
  ]
)

export const AI_PROVIDERS: AIProviderDef[] = [
  ownModels(HARNESS_PROVIDER_ID, 'Pi', 'AI Gateway key (optional)'),
  {
    // Kalka Cloud's own AI: the workspace pays with its AI credits, so there is no key to enter.
    id: KALKA_AI_PROVIDER_ID,
    name: 'Kalka AI',
    keyPlaceholder: '',
    keyURL: '',
    optionalAPIKey: true,
    defaultModel: SONNET.viaOpenRouter.id,
    models: [SONNET.viaOpenRouter, OPUS.viaOpenRouter, HAIKU.viaOpenRouter]
  },
  { ...OPENROUTER, supportsCustomModel: true },
  vendor(
    'anthropic',
    'Anthropic',
    { keyPlaceholder: 'sk-ant-…', keyURL: 'https://console.anthropic.com/settings/keys' },
    [SONNET.direct, OPUS.direct, FABLE.direct]
  ),
  vendor(
    'openai',
    'OpenAI',
    { keyPlaceholder: 'sk-…', keyURL: 'https://platform.openai.com/api-keys' },
    [
      sees('gpt-6.1-sol', 'GPT-6.1 Sol', 'Best'),
      sees('gpt-6-astra', 'GPT-6 Astra', 'Smartest'),
      sees('gpt-6-luna', 'GPT-6 Luna', 'Fast')
    ]
  ),
  vendor(
    'google',
    'Google AI',
    { keyPlaceholder: 'AIza…', keyURL: 'https://aistudio.google.com/apikey' },
    [
      sees('gemini-3.8-flash', 'Gemini 3.8 Flash', 'Latest'),
      sees('gemini-3.7-flash', 'Gemini 3.7 Flash'),
      sees('gemini-flash-latest', 'Gemini Flash Latest', 'Alias'),
      sees('gemini-3.1-pro-preview', 'Gemini 3.1 Pro', 'Pro')
    ]
  ),
  vendor(
    'deepseek',
    'DeepSeek',
    { keyPlaceholder: 'sk-…', keyURL: 'https://platform.deepseek.com/api_keys' },
    [
      plain('deepseek-v4-flash', 'DeepSeek V4 Flash', 'Fast'),
      plain('deepseek-v4-pro', 'DeepSeek V4 Pro', 'Reasoning')
    ]
  ),
  vendor(
    'zai',
    'Z.ai',
    { keyPlaceholder: 'API key', keyURL: 'https://docs.z.ai/devpack/quick-start' },
    [
      plain('glm-5.3', 'GLM-5.3', 'Best'),
      plain('glm-5.3-flash', 'GLM-5.3-Flash', 'Fast'),
      plain('glm-5.2', 'GLM-5.2'),
      sees('glm-5v-turbo', 'GLM-5V-Turbo', 'Vision'),
      plain('glm-5.1', 'GLM-5.1'),
      plain('glm-5', 'GLM-5'),
      plain('glm-5-code', 'GLM-5-Code'),
      plain('glm-4.7', 'GLM-4.7'),
      plain('glm-4.7-flashx', 'GLM-4.7-FlashX'),
      plain('glm-4.6', 'GLM-4.6'),
      plain('glm-4.5', 'GLM-4.5'),
      plain('glm-4.5-x', 'GLM-4.5-X'),
      plain('glm-4.5-air', 'GLM-4.5-Air'),
      plain('glm-4.5-airx', 'GLM-4.5-AirX'),
      plain('glm-4-32b-0414-128k', 'GLM-4-32B-0414-128K'),
      plain('glm-4.7-flash', 'GLM-4.7-Flash', 'Free'),
      plain('glm-4.5-flash', 'GLM-4.5-Flash', 'Free')
    ]
  ),
  vendor(
    'minimax',
    'MiniMax',
    {
      keyPlaceholder: 'API key',
      keyURL: 'https://platform.minimax.io/user-center/basic-information/interface-key'
    },
    [
      plain('MiniMax-M3', 'MiniMax-M3', 'Best'),
      plain('MiniMax-M2.7', 'MiniMax-M2.7'),
      plain('MiniMax-M2.7-highspeed', 'MiniMax-M2.7-highspeed', 'Fast'),
      plain('MiniMax-M2.5', 'MiniMax-M2.5'),
      plain('MiniMax-M2.5-highspeed', 'MiniMax-M2.5 Highspeed', 'Fast'),
      plain('MiniMax-M2.1', 'MiniMax-M2.1'),
      plain('MiniMax-M2.1-highspeed', 'MiniMax-M2.1 Highspeed', 'Fast'),
      plain('MiniMax-M2', 'MiniMax-M2')
    ]
  ),
  compatibleWith('openai', 'OpenAI'),
  compatibleWith('anthropic', 'Anthropic')
]

/** What a new profile starts with: a server the user points to, with no model chosen for them. */
export const DEFAULT_AI_PROVIDER: AIProviderID = 'openai-compatible'
export const DEFAULT_AI_MODEL = ''

/** Whether a provider can be used without an API key. */
export function isAPIKeyOptional(providerID: AIProviderID): boolean {
  return AI_PROVIDERS.some(({ id, optionalAPIKey }) => optionalAPIKey && id === providerID)
}
