<script setup lang="ts">
import {
  DropdownMenuContent,
  DropdownMenuItemIndicator,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuRoot,
  DropdownMenuTrigger
} from 'reka-ui'
import { computed } from 'vue'

import { menuItem, useMenuUI } from '@/components/ui/menu/menu'
import { tweakPicker } from '@/theme/tweaks'

/**
 * A tweak picked from a short list, such as the font pairing: the bar shows the current choice in
 * its own look, and opens the list, each option drawn the way it will look.
 */
const { kind, label, options, modelValue } = defineProps<{
  kind: string
  label: string
  /** Each option's name and the font its name is drawn in; the first is the design's own. */
  options: { name: string; font?: string }[]
  modelValue: number
}>()
const emit = defineEmits<{ 'update:modelValue': [value: number] }>()

const ui = computed(() => tweakPicker({ changed: modelValue !== 0 }))
const menuCls = useMenuUI({ content: 'min-w-52' })
const itemCls = menuItem({ justify: 'start', class: 'relative pl-7' })
const current = computed(() => options[modelValue] ?? options[0])
const picked = computed({
  get: () => String(modelValue),
  set: (next: string) => emit('update:modelValue', Number(next))
})
</script>

<template>
  <DropdownMenuRoot :modal="false">
    <DropdownMenuTrigger as-child>
      <button
        type="button"
        :class="
          ui.root({
            class: 'cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-panel-focus'
          })
        "
        :data-tweak="kind"
      >
        <span :class="ui.label()">{{ label }}</span>
        <span :class="ui.choice()" :style="{ fontFamily: current?.font }">
          <span class="truncate">{{ current?.name }}</span>
          <icon-hugeicons-chevron-down class="size-3 shrink-0" />
        </span>
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent side="bottom" align="end" :side-offset="4" :class="menuCls.content">
        <DropdownMenuRadioGroup v-model="picked">
          <DropdownMenuRadioItem
            v-for="(option, index) in options"
            :key="index"
            :value="String(index)"
            :class="itemCls"
          >
            <DropdownMenuItemIndicator class="absolute left-2">
              <icon-hugeicons-check class="size-3.5" />
            </DropdownMenuItemIndicator>
            <span :class="ui.option()" :style="{ fontFamily: option.font }">{{ option.name }}</span>
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
