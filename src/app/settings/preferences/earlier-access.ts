import * as v from 'valibot'

const record = v.record(v.string(), v.unknown())
const Preferences = v.object({ chat: v.object({ access: v.unknown() }) })
const Models = v.object({
  connections: v.array(record),
  models: v.array(record),
  assignments: v.optional(record)
})

/**
 * Whether the person had set the built-in agent to look only, before one setting said what every
 * agent may do. Versions up to 0.2 kept it with the model, where the next save of the models drops
 * it, so it is read before anything else is stored. Nothing is left to carry over once the person,
 * or this, has chosen the access.
 */
export function onlyLookedBefore(preferences: unknown, savedModels: unknown): boolean {
  if (v.is(Preferences, preferences)) return false
  const settings = v.safeParse(Models, savedModels)
  if (!settings.success) return false
  const { connections, models, assignments } = settings.output
  const design = models.find(({ id }) => id === assignments?.design) ?? models.at(0)
  const connection = connections.find(({ id }) => id === design?.connectionId)
  return connection?.providerID === 'harness:pi' && design?.harnessPermissionMode === 'allow-reads'
}
