import { uniq } from 'es-toolkit'
import { computed, onMounted, ref, shallowRef, watch } from 'vue'

import type { AIProviderID } from '@kalka/core/constants'

import { createConversationStore } from '@/app/ai/chat/history/idb'
import { resolveModelPrice } from '@/app/ai/models/catalog'
import { providerDefinition } from '@/app/ai/models/provider'
import { diagnostics } from '@/app/diagnostics'
import { useDiagnosticsSettings } from '@/app/diagnostics/settings'
import { lastDays } from '@/app/usage/days'
import { countEarlierUsage, usageRows, type UsageRow } from '@/app/usage/ledger'
import {
  groupUsage,
  onSubscription,
  totalUsage,
  usageByDay,
  type ModelPrice,
  type PriceOf
} from '@/app/usage/summarize'

export const USAGE_PERIODS = ['1', '7', '30'] as const
export type UsagePeriod = (typeof USAGE_PERIODS)[number]

/**
 * The choice of every model, or every file. A list refuses an empty value, and the line break
 * keeps it apart from the name of any document.
 */
export const ALL_USED = '\nall'

const modelKey = ({ provider, model }: Pick<UsageRow, 'provider' | 'model'>) =>
  `${provider}\n${model}`

/** Written only by `modelKey`. */
function splitModelKey(key: string): { provider: string; model: string } {
  const end = key.indexOf('\n')
  return { provider: key.slice(0, end), model: key.slice(end + 1) }
}

/** What AI has used on this device over a period, for every model and file or only some. */
export function useUsageSettings() {
  const { usageEnabled } = useDiagnosticsSettings()
  const period = ref<UsagePeriod>('30')
  /** A model's key, or a document's name, or `ALL_USED`. */
  const model = ref(ALL_USED)
  const file = ref(ALL_USED)

  const prices = shallowRef(new Map<string, ModelPrice | null>())
  const priceOf: PriceOf = (row) => prices.value.get(modelKey(row)) ?? null

  /** Each saved conversation's name and document, by id. */
  const conversations = shallowRef(new Map<string, { title: string; file: string }>())

  const days = computed(() => lastDays(Number(period.value), Date.now()))
  const recent = computed(() => {
    const [first] = days.value
    return usageEnabled.value && first ? usageRows.value.filter(({ day }) => day >= first) : []
  })
  const fileOf = ({ conversation }: UsageRow) =>
    (conversation && conversations.value.get(conversation)?.file) || null

  const rows = computed(() =>
    recent.value.filter(
      (row) =>
        (model.value === ALL_USED || modelKey(row) === model.value) &&
        (file.value === ALL_USED || fileOf(row) === file.value)
    )
  )

  const totals = computed(() => totalUsage(rows.value, priceOf))
  /** What was billed to the person's API keys, out of the whole estimate. */
  const paid = computed(
    () =>
      totalUsage(
        rows.value.filter((row) => !onSubscription(row)),
        priceOf
      ).cost
  )
  const byDay = computed(() => usageByDay(rows.value, days.value))
  const byModel = computed(() =>
    groupUsage(rows.value, modelKey, priceOf).map((group) => {
      const { provider, model: name } = splitModelKey(group.key)
      return {
        ...group,
        name,
        provider: providerDefinition(provider as AIProviderID)?.name ?? provider,
        subscription: onSubscription({ provider })
      }
    })
  )
  const byConversation = computed(() =>
    groupUsage(rows.value, ({ conversation }) => conversation, priceOf).map((group) => ({
      ...group,
      /** Absent once the conversation was deleted. */
      title: conversations.value.get(group.key)?.title ?? null,
      file: conversations.value.get(group.key)?.file ?? null
    }))
  )

  /** What the filters offer: only what was used in the period. */
  const models = computed(() => groupUsage(recent.value, modelKey, priceOf).map(({ key }) => key))
  const files = computed(() =>
    uniq(recent.value.map(fileOf).filter((name) => name !== null)).toSorted((a, b) =>
      a.localeCompare(b)
    )
  )
  // A choice the period no longer offers would leave the page empty without a reason.
  watch(models, (offered) => {
    if (!offered.includes(model.value)) model.value = ALL_USED
  })
  watch(files, (offered) => {
    if (!offered.includes(file.value)) file.value = ALL_USED
  })

  watch(
    models,
    async (keys) => {
      const missing = keys.filter((key) => !prices.value.has(key))
      if (missing.length === 0) return
      const found = await Promise.all(
        missing.map(async (key) => {
          const { provider, model: id } = splitModelKey(key)
          const price = onSubscription({ provider })
            ? null
            : await resolveModelPrice(provider as AIProviderID, id).catch(() => null)
          return [key, price] as const
        })
      )
      prices.value = new Map([...prices.value, ...found])
    },
    { immediate: true }
  )

  onMounted(async () => {
    const [events, saved] = await Promise.all([
      diagnostics.list(),
      createConversationStore()
        .list()
        .catch(() => [])
    ])
    countEarlierUsage(events)
    conversations.value = new Map(
      saved.map(({ id, title, documentName }) => [id, { title, file: documentName }])
    )
  })

  return {
    enabled: usageEnabled,
    period,
    model,
    file,
    models: computed(() =>
      models.value.map((key) => ({ value: key, label: splitModelKey(key).model }))
    ),
    files: computed(() => files.value.map((name) => ({ value: name, label: name }))),
    totals,
    paid,
    byDay,
    byModel,
    byConversation
  }
}
