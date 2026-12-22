<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed, nextTick, reactive, useTemplateRef, watch } from 'vue'

import { useI18n } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import AppButton from '@/components/ui/button/AppButton.vue'
import {
  AppDialogBody,
  AppDialogFooter,
  AppDialogHeader,
  AppDialogRoot
} from '@/components/ui/dialog'
import inputTheme from '@/theme/input/input'

/** Renames every selected layer by a pattern, with the names it gives shown as it is typed. */
const store = useEditorStore()
const { rename, common } = useI18n()

const EMPTY = { match: '', replacement: '', startNumber: 1 }
const pattern = reactive({ ...EMPTY })
const matchField = useTemplateRef<HTMLInputElement>('match')
const replacementField = useTemplateRef<HTMLInputElement>('replacement')

const preview = computed(() => store.previewRenameSelected(pattern))
const isEmpty = computed(() => !pattern.match && !pattern.replacement)
const canRename = computed(() => !isEmpty.value && preview.value.error === null)
const layers = computed(() =>
  store.selectedNodes.value.map(({ id, name }) => ({
    id,
    name: isEmpty.value ? name : (preview.value.names.get(id) ?? name)
  }))
)
const tokens = computed(() => [
  { token: '$&', label: rename.value.currentName },
  { token: '$n', label: rename.value.numberAscending },
  { token: '$N', label: rename.value.numberDescending }
])
/** Asks for the first number once the pattern counts; `$N` counts down to it. */
const numberLabel = computed(() => {
  if (/\$N/.test(pattern.replacement)) return rename.value.stopDescendingAt
  return /\$n/.test(pattern.replacement) ? rename.value.startAscendingFrom : null
})

const field = tv(inputTheme)({ size: 'sm' })

watch(
  () => store.state.renameSelectionOpen,
  async (isOpen) => {
    if (!isOpen) return
    Object.assign(pattern, EMPTY)
    await nextTick()
    matchField.value?.focus()
  }
)

/** Puts a token where the caret is, over what is selected. */
function insert(token: string) {
  const input = replacementField.value
  if (!input) return
  input.setRangeText(token, input.selectionStart ?? 0, input.selectionEnd ?? 0, 'end')
  pattern.replacement = input.value
  input.focus()
}

function submit() {
  if (!canRename.value) return
  store.renameSelected({ ...pattern })
  store.state.renameSelectionOpen = false
}
</script>

<template>
  <AppDialogRoot v-model:open="store.state.renameSelectionOpen" size="sm">
    <AppDialogHeader
      :heading="rename.layers({ count: String(layers.length) })"
      :close-label="common.close"
    />
    <AppDialogBody>
      <div class="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-4">
        <div class="min-w-0">
          <div class="mb-1.5 text-xs text-muted">{{ rename.preview }}</div>
          <ul class="max-h-36 space-y-1 overflow-auto text-xs" :aria-label="rename.preview">
            <li v-for="{ id, name } in layers" :key="id" class="truncate text-surface">
              {{ name }}
            </li>
          </ul>
        </div>
        <div class="flex min-w-0 flex-col gap-2">
          <label class="flex flex-col gap-1 text-xs text-muted">
            {{ rename.match }}
            <input
              ref="match"
              v-model="pattern.match"
              :class="field"
              @keydown.enter.prevent="submit"
            />
          </label>
          <label class="flex flex-col gap-1 text-xs text-muted">
            {{ rename.to }}
            <input
              ref="replacement"
              v-model="pattern.replacement"
              :class="field"
              @keydown.enter.prevent="submit"
            />
          </label>
          <div class="flex flex-wrap gap-1">
            <AppButton
              v-for="{ token, label } in tokens"
              :key="token"
              size="xs"
              variant="outline"
              @click="insert(token)"
            >
              {{ label }}
            </AppButton>
          </div>
          <label v-if="numberLabel" class="flex items-center gap-2 text-xs text-muted">
            <span class="flex-1">{{ numberLabel }}</span>
            <input
              v-model.number="pattern.startNumber"
              type="number"
              :class="[field, 'max-w-16']"
              @keydown.enter.prevent="submit"
            />
          </label>
          <p v-if="preview.error" role="alert" class="text-xs text-error">
            {{ rename.invalidPattern }}
          </p>
        </div>
      </div>
    </AppDialogBody>
    <AppDialogFooter>
      <AppButton size="md" @click="store.state.renameSelectionOpen = false">
        {{ common.cancel }}
      </AppButton>
      <AppButton size="md" color="primary" variant="solid" :disabled="!canRename" @click="submit">
        {{ rename.title }}
      </AppButton>
    </AppDialogFooter>
  </AppDialogRoot>
</template>
