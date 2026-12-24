import type {
  AIModelAssignments,
  AIModelConnection,
  AIModelProfile,
  AIModelSettings
} from '@/app/ai/models'

/** A connection named after its provider: `openai` is reached by `connection-openai`. */
export function connectionTo(
  providerID: AIModelConnection['providerID'],
  server: Partial<AIModelConnection> = {}
): AIModelConnection {
  const id = `connection-${providerID}`
  return {
    id,
    providerID,
    credentialProfileId: id,
    customBaseURL: '',
    customAPIType: 'completions',
    ...server
  }
}

/** A model under a short name, which reads images unless told otherwise. */
export function savedModel(
  name: string,
  providerID: AIModelConnection['providerID'],
  fields: Partial<AIModelProfile> = {}
): AIModelProfile {
  return {
    id: `model-${name}`,
    name,
    connectionId: `connection-${providerID}`,
    modelID: name,
    customModelID: '',
    capabilities: ['tools', 'vision'],
    thinkingLevel: 'default',
    maxOutputTokens: 16_384,
    ...fields
  }
}

/** Settings that design with the first model and leave the tasks empty. */
export function modelSettings(
  connections: AIModelConnection[],
  models: AIModelProfile[],
  roles: Partial<AIModelAssignments> = {}
): AIModelSettings {
  const design = models[0].id
  const assignments: AIModelAssignments = {
    design,
    team: 'design',
    review: null,
    fast: null,
    vision: null,
    ...roles
  }
  return { version: 1, connections, models, assignments }
}

/** What Kalka starts with: one model that leads nowhere. */
export function freshInstall(): AIModelSettings {
  const empty = savedModel('default', 'openai-compatible', { modelID: '', capabilities: ['tools'] })
  return modelSettings([connectionTo('openai-compatible')], [empty], {
    review: 'design',
    fast: 'design'
  })
}
