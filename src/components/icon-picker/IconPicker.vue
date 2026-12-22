<script setup lang="ts">
import { useCommonMessages } from '@kalka/vue'

import { rememberIcon } from '@/app/editor/icon-picker/history'
import IconPreview from '@/components/icon-picker/IconPreview.vue'
import IconSetSelect from '@/components/icon-picker/IconSetSelect.vue'
import { useIconPicker } from '@/components/icon-picker/useIconPicker'
import AppPicker, { type AppPickerProps } from '@/components/ui/select/AppPicker.vue'

/** Picks an icon from the open icon sets, by sight or by name. The `trigger` slot opens it. */
const {
  set: askedSet,
  side = 'left',
  align = 'start',
  ...labels
} = defineProps<
  Pick<AppPickerProps, 'heading' | 'selected' | 'tooltip' | 'side' | 'align'> & {
    /** The set to open on, by prefix, such as a swapped icon's own; else the last one chosen. */
    set?: string
  }
>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ select: [name: string] }>()

const common = useCommonMessages()
const { search, grid, status, origin, choose } = useIconPicker(open, () => askedSet)
const { query, set, sets, setsLoading, previews } = search

function pick(name: string) {
  rememberIcon(name)
  emit('select', name)
}
</script>

<template>
  <AppPicker
    v-bind="{ ...labels, ...grid, side, align }"
    v-model:open="open"
    v-model:query="query"
    layout="grid"
    search="remote"
    :close-label="common.close"
    @load-more="search.loadMore"
    @select="pick"
  >
    <template #trigger><slot name="trigger" /></template>
    <template #search-trailing>
      <IconSetSelect
        :model-value="set"
        :sets="sets"
        :loading="setsLoading"
        @update:model-value="choose"
      />
    </template>
    <template #leading="{ item }">
      <IconPreview :svg="previews.get(item.value)" class="size-5 text-surface" />
    </template>
    <template v-if="grid.items.length > 0" #footer="{ highlighted }">
      <p class="flex h-5 items-center gap-1.5 truncate px-1 text-[11px] text-muted">
        <span v-if="!highlighted" class="truncate">{{ status }}</span>
        <template v-else>
          <span class="truncate text-surface">{{ highlighted.label }}</span>
          <span class="truncate">{{ origin(highlighted.value) }}</span>
        </template>
      </p>
    </template>
  </AppPicker>
</template>
