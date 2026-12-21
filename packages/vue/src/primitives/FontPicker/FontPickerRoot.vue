<script setup lang="ts">
import { templateRef, unrefElement } from '@vueuse/core'
import {
  ComboboxAnchor,
  ComboboxContent,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemIndicator,
  ComboboxPortal,
  ComboboxRoot,
  ComboboxTrigger,
  ComboboxViewport,
  ComboboxVirtualizer
} from 'reka-ui'
import { computed, nextTick, watch } from 'vue'

import { useRetainedPopup } from '#vue/lifecycle/retention/popup'
import type { FontPickerUI } from '#vue/primitives/FontPicker/types'
import { useFamilyHighlight } from '#vue/primitives/FontPicker/useFamilyHighlight'
import {
  useFontPicker,
  type FontAccessController,
  type FontAccessState,
  type FontFamilyOption
} from '#vue/primitives/FontPicker/useFontPicker'

const {
  listFamilies,
  localFontAccess,
  ui,
  emptySearchText = 'No fonts found',
  emptyFontsText = 'No local fonts available.',
  emptyFontsHint,
  refreshKey
} = defineProps<{
  listFamilies: () => Promise<string[] | FontFamilyOption[]>
  localFontAccess?: FontAccessController
  ui?: FontPickerUI
  emptySearchText?: string
  emptyFontsText?: string
  emptyFontsHint?: string
  /** Lists the families again when it changes, such as after a font is added. */
  refreshKey?: unknown
}>()
const modelValue = defineModel<string>({ required: true })
const emit = defineEmits<{
  select: [family: string]
  /** The family under the pointer or keys while the list is open, and `null` once it closes. */
  highlight: [family: string | null]
}>()

const { searchTerm, open, filtered, loading, accessState, requestAccess, select, refresh } =
  useFontPicker({
    modelValue,
    listFamilies,
    localFontAccess,
    onSelect: (family) => emit('select', family)
  })
const { portalActive } = useRetainedPopup(open)
const { openedOn, navigate, highlight } = useFamilyHighlight(
  { open, searchTerm, chosen: modelValue },
  (family) => emit('highlight', family)
)
watch(
  () => refreshKey,
  () => void refresh()
)

/** The family the list checks. */
const current = computed(() => openedOn.value ?? modelValue.value)

function choose(value: unknown) {
  if (typeof value === 'string') select(value)
}

function close() {
  open.value = false
}

const contentRef = templateRef<HTMLElement>('contentRef')

/** The search is a slot, so its field is found in the list rather than held. */
async function focusSearch() {
  await nextTick()
  const content = unrefElement(contentRef)
  if (content instanceof HTMLElement) content.querySelector('input')?.focus()
}

const ACCESS_HELP: Partial<Record<FontAccessState, string>> = {
  prompt: 'Allow local font access to browse installed fonts.',
  denied: 'Local font access is blocked for this site.',
  unsupported: 'Local fonts are not available in this browser.'
}
</script>

<template>
  <ComboboxRoot
    v-model:open="open"
    ignore-filter
    :model-value="current"
    @highlight="highlight"
    @update:model-value="choose"
  >
    <ComboboxAnchor as-child>
      <ComboboxTrigger as-child>
        <slot name="trigger" :value="modelValue" :open="open">
          <button :class="ui?.trigger">
            <span class="truncate">{{ modelValue }}</span>
          </button>
        </slot>
      </ComboboxTrigger>
    </ComboboxAnchor>

    <ComboboxPortal v-if="portalActive">
      <ComboboxContent
        ref="contentRef"
        position="popper"
        align="start"
        :side-offset="2"
        :class="ui?.content"
        @vue:mounted="focusSearch"
        @open-auto-focus.prevent
        @pointermove.capture="navigate"
        @keydown.capture="navigate"
      >
        <slot name="search" :search-term="searchTerm">
          <ComboboxInput
            v-model="searchTerm"
            placeholder="Search fonts…"
            autocomplete="off"
            autocapitalize="off"
            autocorrect="off"
            spellcheck="false"
            :display-value="() => ''"
            :class="ui?.search"
          />
        </slot>

        <ComboboxViewport :class="ui?.viewport ?? 'max-h-72 overflow-y-auto'">
          <ComboboxVirtualizer
            v-slot="{ option: { family, source } }"
            :options="filtered"
            :text-content="(option: FontFamilyOption) => option.family"
            :estimate-size="36"
          >
            <ComboboxItem
              :value="family"
              :class="ui?.item"
              :style="{ fontFamily: `'${family}', sans-serif` }"
            >
              <slot name="item" v-bind="{ family, source, selected: family === current }">
                <ComboboxItemIndicator>
                  <slot name="indicator" :selected="family === current" />
                </ComboboxItemIndicator>
                <span class="truncate">{{ family }}</span>
              </slot>
            </ComboboxItem>
          </ComboboxVirtualizer>

          <template v-if="filtered.length === 0">
            <div v-if="searchTerm" :class="ui?.empty">{{ emptySearchText }}</div>
            <div v-else :class="ui?.empty">
              <div>
                <p>{{ ACCESS_HELP[accessState] ?? emptyFontsText }}</p>
                <p v-if="emptyFontsHint" class="mt-1">{{ emptyFontsHint }}</p>
                <button
                  v-if="accessState === 'prompt'"
                  type="button"
                  :class="ui?.emptyAction"
                  :disabled="loading"
                  @click="requestAccess"
                >
                  {{ loading ? 'Loading…' : 'Allow local fonts' }}
                </button>
              </div>
            </div>
          </template>
        </ComboboxViewport>
        <slot name="footer" :search-term="searchTerm" :close="close" />
      </ComboboxContent>
    </ComboboxPortal>
  </ComboboxRoot>
</template>
