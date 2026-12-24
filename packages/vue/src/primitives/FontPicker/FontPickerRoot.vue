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
import FontPickerEmpty from '#vue/primitives/FontPicker/FontPickerEmpty.vue'
import type { FontPickerUI } from '#vue/primitives/FontPicker/types'
import { useFamilyHighlight } from '#vue/primitives/FontPicker/useFamilyHighlight'
import {
  useFontPicker,
  type FontAccessController,
  type FontFamilyOption
} from '#vue/primitives/FontPicker/useFontPicker'

const ROW_HEIGHT = 36

/** The picker's own words. */
interface FontPickerWords {
  /** Said when a search finds nothing. */
  emptySearchText?: string
  /** Said when there is no font at all, with a hint on what to do about it. */
  emptyFontsText?: string
  emptyFontsHint?: string
  searchPlaceholder?: string
}

interface FontPickerProps extends FontPickerWords {
  /** Gives the families, by name alone or with where each comes from. */
  listFamilies(): Promise<string[] | FontFamilyOption[]>
  /** Lists the families again when it changes, such as after a font is added. */
  refreshKey?: unknown
  /** Asks the browser for the fonts of the computer. */
  localFontAccess?: FontAccessController
  ui?: FontPickerUI
}

const {
  listFamilies,
  refreshKey,
  localFontAccess,
  ui,
  emptySearchText = 'No fonts found',
  emptyFontsText = 'No local fonts found.',
  emptyFontsHint,
  searchPlaceholder = 'Search fonts…'
} = defineProps<FontPickerProps>()
const modelValue = defineModel<string>({ required: true })
const emit = defineEmits<{
  select: [family: string]
  /** The family under the pointer or keys while the list is open, and `null` once it closes. */
  highlight: [family: string | null]
}>()

const { searchTerm, open, filtered, loading, accessState, requestAccess, select, refresh } =
  useFontPicker({
    onSelect: (family) => emit('select', family),
    localFontAccess,
    listFamilies,
    modelValue
  })
const { openedOn, navigate, highlight } = useFamilyHighlight(
  { open, searchTerm, chosen: modelValue },
  (family) => emit('highlight', family)
)
watch(
  () => refreshKey,
  () => void refresh()
)

const { portalActive } = useRetainedPopup(open)

/** Only the rows in view are drawn: a computer can have thousands of families. */
const rows = computed(() => ({
  options: filtered.value,
  estimateSize: ROW_HEIGHT,
  textContent: (option: FontFamilyOption) => option.family
}))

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
        <slot name="trigger" v-bind="{ open, value: modelValue }">
          <button type="button" :class="ui?.trigger">
            <span class="truncate" v-text="modelValue" />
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
            :placeholder="searchPlaceholder"
            autocomplete="off"
            autocapitalize="off"
            autocorrect="off"
            spellcheck="false"
            :display-value="() => ''"
            :class="ui?.search"
          />
        </slot>

        <ComboboxViewport :class="ui?.viewport ?? 'max-h-72 overflow-y-auto'">
          <ComboboxVirtualizer v-slot="{ option: { family, source } }" v-bind="rows">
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

          <FontPickerEmpty
            v-if="filtered.length === 0"
            :access="accessState"
            :is-searching="searchTerm !== ''"
            :loading
            :search-text="emptySearchText"
            :fonts-text="emptyFontsText"
            :hint="emptyFontsHint"
            :ui
            @allow="requestAccess"
          />
        </ComboboxViewport>
        <slot name="footer" v-bind="{ searchTerm, close }" />
      </ComboboxContent>
    </ComboboxPortal>
  </ComboboxRoot>
</template>
