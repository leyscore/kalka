<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue'

import { dataTarget, matchDataColumns, MAX_DATA_ROWS, type DataField } from '@kalka/core/editor'
import { useCommonMessages, usePrototypeMessages } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { dataFillDialog, fillWithData } from '@/app/editor/sample-data/data'
import { useDataSource } from '@/app/editor/sample-data/use-source'
import AppButton from '@/components/ui/button/AppButton.vue'
import {
  AppDialogBody,
  AppDialogFooter,
  AppDialogHeader,
  AppDialogRoot
} from '@/components/ui/dialog'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import AppTextarea from '@/components/ui/input/AppTextarea.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

/** Fills the texts of a list with rows of the person's own data, a column for each text. */
const store = useEditorStore()
const m = usePrototypeMessages()
const common = useCommonMessages()
const { open: isOpen, ids } = dataFillDialog
const { text, address, authorization, isLoading, error, table, isUnreadable, load, pickFile } =
  useDataSource()

/** The option of a field the data leaves alone; Reka's select takes no empty value. */
const KEEP = ' keep'
/** Names a text layer gets by default, which say nothing about what it holds. */
const DEFAULT_NAME = /^(text|texte|text layer)( \d+)?$/i

const target = computed(() => (isOpen.value ? dataTarget(store.graph, ids.value) : null))
/** The column each text layer shows: the matching one, until the person picks another. */
const columnOf = shallowRef<ReadonlyMap<string, string | null>>(new Map())
watch([table, target], ([rows, list]) => {
  columnOf.value = rows && list ? matchDataColumns(list, rows) : new Map()
})
watch(isOpen, (opened) => {
  if (opened) error.value = ''
})

const options = computed(() => [
  { value: KEEP, label: m.value.dataKeep },
  ...(table.value?.columns ?? []).map((column) => ({ value: column, label: column }))
])

/** Each field as the list shows it: by its text, and by its name when someone gave it one. */
const fields = computed(() =>
  (target.value?.fields ?? []).map(({ nodeId, text: shown, name }: DataField) => {
    const given = name.trim()
    const isNamed = given && given !== shown && !DEFAULT_NAME.test(given)
    return {
      id: nodeId,
      label: shown || name,
      name: isNamed ? given : '',
      column: columnOf.value.get(nodeId) ?? KEEP
    }
  })
)

const rowCount = computed(() => table.value?.rows.length ?? 0)
const summary = computed(() =>
  m.value.dataSummary({
    rows: String(rowCount.value),
    columns: String(table.value?.columns.length ?? 0)
  })
)
/** What filling does to the list beyond its texts: items added or hidden. */
const itemNote = computed(() => {
  if (!target.value) return ''
  const missing = Math.min(rowCount.value, MAX_DATA_ROWS) - target.value.items.length
  if (missing < 0) {
    return missing === -1 ? m.value.dataHidesOne : m.value.dataHides({ count: String(-missing) })
  }
  // Only a list, whose items share a parent, can take more of them.
  if (missing === 0 || !target.value.parentId) return ''
  return missing === 1 ? m.value.dataAddsOne : m.value.dataAdds({ count: String(missing) })
})
const isCapped = computed(() => rowCount.value > MAX_DATA_ROWS)
const canFill = computed(() => table.value !== null && [...columnOf.value.values()].some(Boolean))

function choose(id: string, column: string) {
  columnOf.value = new Map(columnOf.value).set(id, column === KEEP ? null : column)
}

function loadOnEnter(event: KeyboardEvent) {
  event.preventDefault()
  event.stopPropagation()
  void load()
}

function fill() {
  if (!table.value || !canFill.value) return
  isOpen.value = false
  fillWithData(store, ids.value, table.value, columnOf.value)
  authorization.value = ''
}
</script>

<template>
  <AppDialogRoot v-model:open="isOpen" size="md">
    <AppDialogHeader :heading="m.dataHeading" :close-label="common.close" />
    <AppDialogBody class="flex flex-col gap-3">
      <p class="text-xs text-muted">{{ m.dataHint }}</p>
      <AppTextarea
        v-model="text"
        :rows="6"
        class="font-mono text-xs"
        placeholder="name,price&#10;Desk lamp,49"
        data-test-id="data-fill-source"
        :aria-label="m.dataPaste"
      />
      <div class="flex flex-wrap items-center gap-2">
        <AppButton size="md" variant="soft" data-test-id="data-fill-file" @click="pickFile()">
          <icon-hugeicons-file-01 aria-hidden="true" />
          {{ m.dataOpenFile }}
        </AppButton>
        <AppInput
          v-model="address"
          type="url"
          class="min-w-40 flex-1"
          placeholder="https://api.example.com/products"
          data-test-id="data-fill-url"
          :aria-label="m.dataURL"
          @enter="loadOnEnter"
        />
        <AppButton
          size="md"
          variant="soft"
          :disabled="!address.trim() || isLoading"
          data-test-id="data-fill-load"
          @click="load"
        >
          {{ m.dataLoad }}
        </AppButton>
      </div>
      <AppInput
        v-if="address.trim()"
        v-model="authorization"
        type="password"
        placeholder="Bearer …"
        :aria-label="m.dataToken"
        data-test-id="data-fill-token"
      />
      <AppAlert v-if="error" tone="error" :heading="m.dataLoadFailed({ reason: error })" />
      <AppAlert v-else-if="isUnreadable" tone="warning" :heading="m.dataUnreadable" />

      <template v-if="table && target">
        <div class="flex items-baseline justify-between gap-2">
          <h3 class="text-xs font-medium text-surface">{{ m.dataFields }}</h3>
          <span class="text-xs text-muted" data-test-id="data-fill-summary">{{ summary }}</span>
        </div>
        <ul class="flex max-h-56 flex-col gap-1 overflow-y-auto" data-test-id="data-fill-fields">
          <li
            v-for="field in fields"
            :key="field.id"
            class="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-3"
          >
            <span class="flex min-w-0 flex-col">
              <span class="truncate text-xs text-surface">{{ field.label }}</span>
              <span v-if="field.name" class="truncate text-xs text-muted">
                {{ field.name }}
              </span>
            </span>
            <AppSelect
              :model-value="field.column"
              :options="options"
              :data-field="field.label"
              @update:model-value="choose(field.id, $event)"
            />
          </li>
        </ul>
        <p v-if="itemNote || isCapped" class="text-xs text-muted">
          {{ itemNote }}
          <template v-if="isCapped">{{ m.dataCapped({ max: String(MAX_DATA_ROWS) }) }}</template>
        </p>
      </template>
    </AppDialogBody>
    <AppDialogFooter>
      <AppButton size="md" variant="soft" @click="isOpen = false">{{ common.cancel }}</AppButton>
      <AppButton
        size="md"
        color="primary"
        variant="solid"
        :disabled="!canFill"
        data-test-id="data-fill-apply"
        @click="fill"
      >
        {{ m.dataFill }}
      </AppButton>
    </AppDialogFooter>
  </AppDialogRoot>
</template>
