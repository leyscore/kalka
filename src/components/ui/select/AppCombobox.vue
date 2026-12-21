<script setup lang="ts">
import {
  ComboboxAnchor,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxGroup,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemIndicator,
  ComboboxLabel,
  ComboboxPortal,
  ComboboxRoot,
  ComboboxTrigger,
  ComboboxViewport,
  type AcceptableValue
} from 'reka-ui'
import { tv } from 'tailwind-variants'
import { computed, ref } from 'vue'

import { fuzzySearch, useRetainedPopup } from '@kalka/vue'

import { useSlotClasses, type ThemeUI } from '@/components/ui/styles'
import theme, { type AppComboboxTheme } from '@/theme/select/combobox'

import { groupInOrder } from './options'

export type AppComboboxOption = {
  value: string
  label: string
  /** A second line under the label; the value is shown there when it differs from the label. */
  description?: string
  /** A short note on the trailing edge, such as a size or a provider. */
  meta?: string
  group?: string
  disabled?: boolean
}

/**
 * A select with a search field at the top of its list, for long lists such as models. The query
 * matches labels, values, descriptions and notes loosely, and clears when the list closes.
 */
defineOptions({ inheritAttrs: false })
const props = withDefaults(
  defineProps<{
    options: AppComboboxOption[]
    label?: string
    placeholder?: string
    searchPlaceholder?: string
    emptyLabel?: string
    disabled?: boolean
    /** The most options listed at once; the query narrows the rest. */
    resultLimit?: number
    /** How the list lines up with the trigger; `end` for a trigger at the end of a field. */
    align?: 'start' | 'center' | 'end'
    ui?: ThemeUI<AppComboboxTheme>
  }>(),
  { emptyLabel: 'No results', disabled: false, resultLimit: 100, align: 'start' }
)
const value = defineModel<string>({ required: true })

const classes = useSlotClasses(tv(theme), () => props.ui)
const open = ref(false)
const query = ref('')
const { portalActive } = useRetainedPopup(open, () => setOpen(false))

const chosen = computed(() => props.options.find((option) => option.value === value.value))
const groups = computed(() => {
  const term = query.value.trim()
  const found = term
    ? fuzzySearch(props.options, ['label', 'value', 'description', 'meta'], term)
    : props.options
  return groupInOrder(found.slice(0, props.resultLimit))
})

function setOpen(opening: boolean) {
  open.value = opening
  if (!opening) query.value = ''
}

function choose(picked: AcceptableValue) {
  if (typeof picked === 'string') value.value = picked
}
</script>

<template>
  <ComboboxRoot
    :model-value="value"
    :open="open"
    :disabled="props.disabled"
    ignore-filter
    @update:model-value="choose"
    @update:open="setOpen"
  >
    <ComboboxAnchor as-child>
      <ComboboxTrigger v-bind="$attrs" :aria-label="props.label" :class="classes.trigger">
        <slot name="value" :option="chosen">
          <span :class="classes.value">{{ chosen?.label ?? (value || props.placeholder) }}</span>
        </slot>
        <icon-hugeicons-chevron-down :class="classes.chevron" />
      </ComboboxTrigger>
    </ComboboxAnchor>

    <ComboboxPortal v-if="portalActive">
      <ComboboxContent
        position="popper"
        :align="props.align"
        :side-offset="2"
        :class="classes.content"
      >
        <div :class="classes.search">
          <icon-hugeicons-search-01 :class="classes.searchIcon" />
          <ComboboxInput
            v-model="query"
            :aria-label="props.searchPlaceholder ?? props.label"
            :placeholder="props.searchPlaceholder"
            :display-value="() => ''"
            autocomplete="off"
            autocorrect="off"
            autocapitalize="off"
            spellcheck="false"
            :class="classes.input"
          />
        </div>

        <ComboboxViewport :class="classes.viewport">
          <ComboboxEmpty :class="classes.empty">
            <slot name="empty" :query="query">{{ props.emptyLabel }}</slot>
          </ComboboxEmpty>
          <ComboboxGroup v-for="([group, entries], index) in groups" :key="group || index">
            <ComboboxLabel v-if="group" :class="classes.groupLabel">
              <slot name="group-label" :group="group">{{ group }}</slot>
            </ComboboxLabel>
            <ComboboxItem
              v-for="option in entries"
              :key="option.value"
              :value="option.value"
              :disabled="option.disabled"
              :class="classes.item"
            >
              <ComboboxItemIndicator :class="classes.indicator">
                <icon-hugeicons-check class="size-3 text-primary" />
              </ComboboxItemIndicator>
              <slot name="option" :option="option">
                <div class="min-w-0 flex-1">
                  <div class="truncate text-surface">{{ option.label }}</div>
                  <div
                    v-if="option.description || option.value !== option.label"
                    :class="classes.description"
                  >
                    {{ option.description ?? option.value }}
                  </div>
                </div>
                <span v-if="option.meta" :class="classes.meta">{{ option.meta }}</span>
              </slot>
            </ComboboxItem>
          </ComboboxGroup>
        </ComboboxViewport>
      </ComboboxContent>
    </ComboboxPortal>
  </ComboboxRoot>
</template>
