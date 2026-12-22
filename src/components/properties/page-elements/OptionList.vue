<script setup lang="ts">
import type { PageField, PageFieldEdit } from '@kalka/core/editor'
import { useI18n } from '@kalka/vue'

import DraftField from '@/components/properties/fields/DraftField.vue'
import ReorderList from '@/components/properties/item-list/ReorderList.vue'
import IconButton from '@/components/ui/button/IconButton.vue'

/** The choices of a drop-down, in their order: which shows, what each says, and one more. */
const { field } = defineProps<{ field: PageField }>()
const emit = defineEmits<{ edit: [edit: PageFieldEdit] }>()
const { panels } = useI18n()

function rename(option: number, was: string, entry: string) {
  const label = entry.trim()
  if (!label || label === was) return false
  emit('edit', { kind: 'renameOption', option, label })
  return true
}

/** The empty last field empties again once its option is in. */
function add(entry: string) {
  const label = entry.trim()
  if (label) emit('edit', { kind: 'addOption', label })
  return false
}

const rows = () => field.options.map((option) => ({ ...option, id: String(option.id) }))
</script>

<template>
  <div class="flex flex-col gap-1" data-test-id="field-options">
    <ReorderList
      v-slot="{ item: { id, isChosen, label } }"
      spaced
      row-class="group/option"
      :items="rows()"
      @move="(id, to) => emit('edit', { kind: 'moveOption', option: Number(id), to })"
    >
      <div class="flex items-center gap-1">
        <icon-hugeicons-grip-vertical
          aria-hidden="true"
          class="size-3.5 shrink-0 cursor-grab text-muted opacity-0 group-hover/option:opacity-100"
        />
        <DraftField
          :value="label"
          :label="`${panels.fieldOption}: ${label}`"
          :accept="(entry) => rename(Number(id), label, entry)"
        />
        <IconButton
          :active="isChosen"
          :label="panels.fieldChooseOption"
          @click="emit('edit', { kind: 'choose', option: Number(id) })"
        >
          <icon-hugeicons-tick-02 :class="['size-3.5', !isChosen && 'opacity-40']" />
        </IconButton>
        <IconButton
          :label="panels.fieldRemoveOption"
          @click="emit('edit', { kind: 'removeOption', option: Number(id) })"
        >
          <icon-hugeicons-minus class="size-3.5" />
        </IconButton>
      </div>
    </ReorderList>
    <!-- As wide as the fields above, between a grip and two buttons. -->
    <div class="flex pr-14 pl-[18px]">
      <DraftField
        value=""
        :accept="add"
        :label="panels.fieldAddOption"
        :placeholder="panels.fieldAddOption"
      />
    </div>
  </div>
</template>
