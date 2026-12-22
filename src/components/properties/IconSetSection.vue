<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import { useIconSet, usePanelMessages } from '@kalka/vue'

import { formatNumber } from '@/app/i18n/number'
import { toast } from '@/app/shell/ui'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'
import AppCombobox from '@/components/ui/select/AppCombobox.vue'
import type { AppComboboxOption } from '@/components/ui/select/options'

/** Sets most designs use, offered first; the rest follow by Iconify category. */
const SUGGESTED_SETS = [
  'lucide',
  'tabler',
  'ph',
  'heroicons',
  'hugeicons',
  'material-symbols',
  'mdi',
  'ri',
  'solar',
  'iconoir'
]

const panels = usePanelMessages()
const { icons, prefixes, wholePage, loneIcon, sets, setsLoading, loadSets, swapping, swap } =
  useIconSet()

const shown = computed(() => icons.value.length > 0 && !loneIcon.value)
// The sets come from the Internet, so nothing is asked for until there are icons to change.
watch(shown, (isShown) => isShown && void loadSets(), { immediate: true })

/** The set every icon comes from, or none when they mix sets. */
const MIXED = ''
const current = computed(() => {
  const used = Object.keys(prefixes.value)
  return used.length === 1 ? used[0] : MIXED
})

const options = computed<AppComboboxOption[]>(() => {
  const suggested = SUGGESTED_SETS.flatMap((prefix) => {
    const info = sets.value.find((set) => set.prefix === prefix)
    return info ? [{ info, group: panels.value.suggestedIconSets }] : []
  })
  const rest = sets.value
    .filter((info) => !SUGGESTED_SETS.includes(info.prefix))
    .map((info) => ({ info, group: info.category ?? panels.value.otherIconSets }))
  const used = Object.keys(prefixes.value)
  return [...suggested, ...rest].map(({ info, group }) => ({
    value: info.prefix,
    label: info.name,
    meta: used.includes(info.prefix)
      ? panels.value.iconsInScope(prefixes.value[info.prefix])
      : formatNumber(info.total),
    group
  }))
})

/** The set shown while a swap runs, so the field does not jump back before it lands. */
const pending = ref<string | null>(null)
const chosen = computed({
  get: () => pending.value ?? current.value,
  set: (prefix: string) => {
    if (!prefix || prefix === current.value) return
    void change(prefix)
  }
})

async function change(prefix: string) {
  pending.value = prefix
  try {
    const result = await swap(prefix)
    if (!result) return
    if (result.swapped === 0) toast.warning(panels.value.iconSetNoMatch)
    else if (result.missing.length > 0)
      toast.info(
        `${panels.value.iconSetSwapped(result.swapped)} ${panels.value.iconSetMissing(result.missing.length)}`
      )
    else toast.info(panels.value.iconSetSwapped(result.swapped))
  } catch (error) {
    console.warn('The icon set could not be changed', error)
    toast.error(panels.value.iconSetFailed)
  } finally {
    pending.value = null
  }
}
</script>

<template>
  <PanelSection v-if="shown" :label="panels.iconsSection" data-test-id="icon-set-section">
    <template #actions>
      <span class="mr-1 text-2xs whitespace-nowrap text-muted tabular-nums">
        {{ panels.iconsInScope(icons.length) }}
      </span>
    </template>
    <PanelFieldGroup :label="panels.iconSet">
      <AppCombobox
        v-model="chosen"
        :options="options"
        :label="panels.changeIconSet"
        :placeholder="swapping ? panels.changingIconSet : panels.iconSetMixed"
        :search-placeholder="panels.searchIconSets"
        :empty-label="setsLoading ? panels.loadingIconSets : panels.noIconSetsFound"
        :result-limit="options.length"
        :disabled="swapping"
        data-property="icon-set"
        :ui="{ content: 'w-64' }"
      >
        <template #option="{ option }">
          <span class="min-w-0 flex-1 truncate">{{ option.label }}</span>
          <span class="shrink-0 text-muted tabular-nums">{{ option.meta }}</span>
        </template>
      </AppCombobox>
    </PanelFieldGroup>
    <p class="mt-1 text-2xs text-muted">
      {{
        swapping
          ? panels.changingIconSet
          : wholePage
            ? panels.iconSetHintPage
            : panels.iconSetHintSelection
      }}
    </p>
  </PanelSection>
</template>
