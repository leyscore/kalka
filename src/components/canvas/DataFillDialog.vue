<script setup lang="ts">
import { refDebounced, useFileDialog } from '@vueuse/core'
import { computed, ref, shallowRef, watch } from 'vue'

import {
  dataTarget,
  matchDataColumns,
  MAX_DATA_ROWS,
  parseDataTable,
  type DataField
} from '@kalka/core/editor'
import { useCommonMessages, usePrototypeMessages } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import {
  dataFillDialog,
  fillWithData,
  loadDataFromURL,
  readDataFile
} from '@/app/editor/sample-data/data'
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

/** A field the data leaves alone; Reka's select takes no empty value. */
const KEEP = ' keep'

const store = useEditorStore()
const m = usePrototypeMessages()
const common = useCommonMessages()
const { open, ids } = dataFillDialog

const source = ref('')
const address = ref('')
const authorization = ref('')
const loading = ref(false)
const loadError = ref('')
/** The column each field shows, by the field's text layer; changed by hand after a match. */
const chosen = shallowRef(new Map<string, string | null>())

const settled = refDebounced(source, 150)
const table = computed(() => parseDataTable(settled.value))
const target = computed(() => (open.value ? dataTarget(store.graph, ids.value) : null))

watch([table, target], ([next, where]) => {
  chosen.value = next && where ? matchDataColumns(where, next) : new Map()
})

watch(open, (opened) => {
  if (!opened) return
  loadError.value = ''
})

const columnOptions = computed(() => [
  { value: KEEP, label: m.value.dataKeep },
  ...(table.value?.columns ?? []).map((column) => ({ value: column, label: column }))
])

const summary = computed(() =>
  table.value
    ? m.value.dataSummary({
        rows: String(table.value.rows.length),
        columns: String(table.value.columns.length)
      })
    : ''
)

/** What filling does to the list beyond its texts: items added or hidden. */
const itemNote = computed(() => {
  const rows = Math.min(table.value?.rows.length ?? 0, MAX_DATA_ROWS)
  const items = target.value?.items.length ?? 0
  if (!table.value || !target.value) return ''
  const parent = target.value.parentId
  if (parent && rows === items + 1) return m.value.dataAddsOne
  if (parent && rows > items) return m.value.dataAdds({ count: String(rows - items) })
  if (rows === items - 1) return m.value.dataHidesOne
  if (rows < items) return m.value.dataHides({ count: String(items - rows) })
  return ''
})
const capped = computed(() => (table.value?.rows.length ?? 0) > MAX_DATA_ROWS)
const unreadable = computed(() => settled.value.trim() !== '' && !table.value)
const anyColumn = computed(() => [...chosen.value.values()].some(Boolean))

function columnOf(field: DataField): string {
  return chosen.value.get(field.nodeId) ?? KEEP
}

function choose(field: DataField, column: string) {
  const next = new Map(chosen.value)
  next.set(field.nodeId, column === KEEP ? null : column)
  chosen.value = next
}

/** Names a text layer gets by default, which say nothing about what it holds. */
const DEFAULT_NAME = /^(text|texte|text layer)( \d+)?$/i

/** What a field shows now, which is how someone recognises it in the list. */
function fieldLabel(field: DataField): string {
  return field.text || field.name
}

/** The layer's own name under it, when someone named it. */
function fieldName(field: DataField): string {
  const name = field.name.trim()
  return name && name !== field.text && !DEFAULT_NAME.test(name) ? name : ''
}

const { open: pickFile, onChange } = useFileDialog({
  accept: '.csv,.tsv,.json,.txt,text/csv,application/json',
  multiple: false,
  reset: true
})

onChange(async (files) => {
  const file = files?.[0]
  if (!file) return
  loadError.value = ''
  try {
    source.value = await readDataFile(file)
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : String(error)
  }
})

async function load() {
  if (!address.value.trim() || loading.value) return
  loading.value = true
  loadError.value = ''
  try {
    source.value = await loadDataFromURL(address.value, authorization.value)
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : String(error)
  } finally {
    loading.value = false
  }
}

function loadOnEnter(event: KeyboardEvent) {
  event.preventDefault()
  event.stopPropagation()
  void load()
}

function submit() {
  if (!table.value || !anyColumn.value) return
  open.value = false
  fillWithData(store, ids.value, table.value, chosen.value)
  authorization.value = ''
}
</script>

<template>
  <AppDialogRoot v-model:open="open" size="md">
    <AppDialogHeader :heading="m.dataHeading" :close-label="common.close" />
    <AppDialogBody class="flex flex-col gap-3">
      <p class="text-xs text-muted">{{ m.dataHint }}</p>
      <AppTextarea
        v-model="source"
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
          :disabled="!address.trim() || loading"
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
      <AppAlert v-if="loadError" tone="error" :heading="m.dataLoadFailed({ reason: loadError })" />
      <AppAlert v-else-if="unreadable" tone="warning" :heading="m.dataUnreadable" />

      <template v-if="table && target">
        <div class="flex items-baseline justify-between gap-2">
          <h3 class="text-xs font-medium text-surface">{{ m.dataFields }}</h3>
          <span class="text-xs text-muted" data-test-id="data-fill-summary">{{ summary }}</span>
        </div>
        <ul class="flex max-h-56 flex-col gap-1 overflow-y-auto" data-test-id="data-fill-fields">
          <li
            v-for="field in target.fields"
            :key="field.nodeId"
            class="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-3"
          >
            <span class="flex min-w-0 flex-col">
              <span class="truncate text-xs text-surface">{{ fieldLabel(field) }}</span>
              <span v-if="fieldName(field)" class="truncate text-xs text-muted">
                {{ fieldName(field) }}
              </span>
            </span>
            <AppSelect
              :model-value="columnOf(field)"
              :options="columnOptions"
              :data-field="fieldLabel(field)"
              @update:model-value="choose(field, $event)"
            />
          </li>
        </ul>
        <p v-if="itemNote || capped" class="text-xs text-muted">
          {{ itemNote }}
          <template v-if="capped">{{ m.dataCapped({ max: String(MAX_DATA_ROWS) }) }}</template>
        </p>
      </template>
    </AppDialogBody>
    <AppDialogFooter>
      <AppButton size="md" variant="soft" @click="open = false">{{ common.cancel }}</AppButton>
      <AppButton
        size="md"
        color="primary"
        variant="solid"
        :disabled="!table || !anyColumn"
        data-test-id="data-fill-apply"
        @click="submit"
      >
        {{ m.dataFill }}
      </AppButton>
    </AppDialogFooter>
  </AppDialogRoot>
</template>
