import { difference, union } from 'es-toolkit/array'
import { computed, ref, watch, type Ref } from 'vue'

import type { ToolAccessEntry } from '../types'

type Effect = ToolAccessEntry['effect']
const EFFECTS = ['read', 'write'] as const satisfies readonly Effect[]
const allOpen = (): Record<Effect, boolean> => ({ read: true, write: true })

/**
 * Which tools an agent may use. Only the names switched off are kept, so a tool added later is on;
 * names the catalog no longer has stay off for the day they come back.
 */
export function useToolAccess(tools: Readonly<Ref<ToolAccessEntry[]>>, disabled: Ref<string[]>) {
  const search = ref('')
  const expanded = ref(allOpen())
  // A search must not hide what it finds in a folded group.
  watch(search, () => {
    expanded.value = allOpen()
  })

  const off = computed(() => new Set(disabled.value))
  const isEnabled = (tool: ToolAccessEntry): boolean => !off.value.has(tool.name)
  const visibleTools = computed(() => {
    const wanted = search.value.trim().toLowerCase()
    return tools.value.filter(({ name, description }) =>
      [name, description].some((text) => text.toLowerCase().includes(wanted))
    )
  })

  function allow(names: string[], enabled: boolean): void {
    disabled.value = enabled ? difference(disabled.value, names) : union(disabled.value, names)
  }

  /** A whole group: on while any of its tools is, whatever the search shows of it. */
  function group(effect: Effect) {
    const members = computed(() => tools.value.filter((tool) => tool.effect === effect))
    const on = computed(() => members.value.filter(isEnabled).length)
    return {
      enabled: computed({
        get: () => on.value > 0,
        set(enabled: boolean) {
          allow(
            members.value.map(({ name }) => name),
            enabled
          )
        }
      }),
      state: computed(() =>
        on.value > 0 && on.value < members.value.length ? ('mixed' as const) : ('idle' as const)
      )
    }
  }
  const access = { read: group('read'), write: group('write') }

  return {
    search,
    expanded,
    visibleTools,
    enabledCount: computed(() => tools.value.filter(isEnabled).length),
    groups: computed(() =>
      EFFECTS.map((effect) => ({
        effect,
        enabled: access[effect].enabled.value,
        state: access[effect].state.value,
        tools: visibleTools.value.filter((tool) => tool.effect === effect)
      }))
    ),
    inspectionEnabled: access.read.enabled,
    inspectionState: access.read.state,
    modificationEnabled: access.write.enabled,
    modificationState: access.write.state,
    isEnabled,
    setGroupEnabled(effect: Effect, enabled: boolean): void {
      access[effect].enabled.value = enabled
    },
    setToolEnabled: (name: string, enabled: boolean) => allow([name], enabled)
  }
}
