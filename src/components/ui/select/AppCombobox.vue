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
import theme from '@/theme/select/combobox'

import { groupInOrder, type AppComboboxOption } from './options'

/** Names and codes are searched as typed, without the browser's help. */
const AS_TYPED = {
  spellcheck: 'false',
  autocapitalize: 'off',
  autocorrect: 'off',
  autocomplete: 'off'
} as const

/**
 * A select with a search field at the top of its list, for long lists such as models. The query
 * matches labels, values, descriptions and notes loosely, and clears when the list closes.
 */
defineOptions({ inheritAttrs: false })
const {
  align = 'start',
  emptyLabel = 'No results',
  resultLimit = 100,
  options,
  ui
} = defineProps<{
  /** Names the field. */
  label?: string
  options: AppComboboxOption[]
  /** The most options listed at once; the query narrows the rest. */
  resultLimit?: number
  disabled?: boolean
  placeholder?: string
  emptyLabel?: string
  searchPlaceholder?: string
  /** How the list lines up with the trigger; `end` for a trigger at the end of a field. */
  align?: 'start' | 'center' | 'end'
  ui?: ThemeUI<typeof theme>
}>()
const value = defineModel<string>({ required: true })

const classes = useSlotClasses(tv(theme), () => ui)
const open = ref(false)
const query = ref('')
const { portalActive } = useRetainedPopup(open, () => setOpen(false))

const chosen = computed(() => options.find((option) => option.value === value.value))
const groups = computed(() => {
  const term = query.value.trim()
  const found = term
    ? fuzzySearch(options, ['label', 'value', 'description', 'meta'], term)
    : options
  return groupInOrder(found.slice(0, resultLimit))
})

function secondLine({ description, label, value: id }: AppComboboxOption) {
  return description || (id === label ? undefined : id)
}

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
    ignore-filter
    :disabled="disabled"
    :open="open"
    :model-value="value"
    @update:open="setOpen"
    @update:model-value="choose"
  >
    <ComboboxAnchor as-child>
      <ComboboxTrigger v-bind="$attrs" :aria-label="label" :class="classes.trigger">
        <slot name="value" :option="chosen">
          <span :class="classes.value">{{ chosen?.label ?? (value || placeholder) }}</span>
        </slot>
        <icon-hugeicons-chevron-down :class="classes.chevron" />
      </ComboboxTrigger>
    </ComboboxAnchor>

    <ComboboxPortal v-if="portalActive">
      <ComboboxContent position="popper" :side-offset="2" :align="align" :class="classes.content">
        <div :class="classes.search">
          <icon-hugeicons-search-01 :class="classes.searchIcon" />
          <ComboboxInput
            v-bind="AS_TYPED"
            v-model="query"
            :class="classes.input"
            :placeholder="searchPlaceholder"
            :aria-label="searchPlaceholder ?? label"
            :display-value="() => ''"
          />
        </div>

        <ComboboxViewport :class="classes.viewport">
          <ComboboxEmpty :class="classes.empty">
            <slot name="empty" :query="query">{{ emptyLabel }}</slot>
          </ComboboxEmpty>
          <ComboboxGroup v-for="([group, members], index) in groups" :key="group || index">
            <ComboboxLabel v-if="group" :class="classes.groupLabel">
              <slot name="group-label" :group="group">{{ group }}</slot>
            </ComboboxLabel>
            <ComboboxItem
              v-for="option in members"
              v-bind="{ value: option.value, disabled: option.disabled }"
              :key="option.value"
              :class="classes.item"
            >
              <ComboboxItemIndicator :class="classes.indicator">
                <icon-hugeicons-check class="size-3 text-primary" />
              </ComboboxItemIndicator>
              <slot name="option" :option="option">
                <div class="min-w-0 flex-1">
                  <div class="truncate text-surface">{{ option.label }}</div>
                  <div v-if="secondLine(option)" :class="classes.description">
                    {{ secondLine(option) }}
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
