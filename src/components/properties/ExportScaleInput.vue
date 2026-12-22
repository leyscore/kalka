<script setup lang="ts">
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuRoot,
  DropdownMenuTrigger
} from 'reka-ui'
import { tv } from 'tailwind-variants'
import { onDeactivated, ref, useTemplateRef, watch } from 'vue'

import { normalizeDecimalComma, useRetainedPopup } from '@kalka/vue'

import { menuItem, useMenuUI } from '@/components/ui/menu/menu'
import Tip from '@/components/ui/overlay/Tip.vue'
import { exportScale } from '@/theme/export'
import inputTheme from '@/theme/input/input'

/** An export scale such as 2x, typed freely or picked among the usual ones. */
defineOptions({ inheritAttrs: false })
const { presets, clamp, label } = defineProps<{
  presets: readonly number[]
  /** Holds a typed scale to what an export can draw. */
  clamp: (scale: number) => number
  label?: string
}>()
const scale = defineModel<number>({ required: true })

const ui = exportScale()
const inputClass = tv(inputTheme)({ size: 'sm', class: ui.input() })
const menu = useMenuUI({ content: ui.menu() })
const itemClass = menuItem({ justify: 'between' })

const { open, portalActive } = useRetainedPopup()
const input = useTemplateRef('input')

/** What the field reads: the scale until something is typed, which Enter or leaving it settles. */
const text = ref('')
const showScale = () => {
  text.value = `${scale.value}x`
}
watch(scale, showScale, { immediate: true })
onDeactivated(showScale)

function commit() {
  const typed = Number.parseFloat(normalizeDecimalComma(text.value).replace(/[^\d.]/g, ''))
  // Leaving the field because its panel closes is not an edit.
  if (typed > 0 && Number.isFinite(typed) && portalActive.value) scale.value = clamp(typed)
  showScale()
}

function revert() {
  showScale()
  input.value?.blur()
}

function pick(preset: number) {
  scale.value = preset
  open.value = false
}
</script>

<template>
  <Tip :label :disabled="!label">
    <div :class="ui.root()">
      <input
        ref="input"
        v-model="text"
        v-bind="$attrs"
        type="text"
        autocomplete="off"
        autocorrect="off"
        autocapitalize="off"
        spellcheck="false"
        :aria-label="label"
        :class="inputClass"
        @focus="input?.select()"
        @blur="commit"
        @keydown.enter.prevent="input?.blur()"
        @keydown.escape.prevent="revert"
      />
      <DropdownMenuRoot v-model:open="open">
        <DropdownMenuTrigger as-child>
          <button type="button" :aria-label="label" :class="ui.trigger()">
            <icon-hugeicons-chevron-down class="size-3 text-muted" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuPortal v-if="portalActive">
          <DropdownMenuContent side="bottom" align="end" :side-offset="4" :class="menu.content">
            <DropdownMenuItem
              v-for="preset in presets"
              :key="preset"
              :class="itemClass"
              @select="pick(preset)"
            >
              <span>{{ preset }}x</span>
              <icon-hugeicons-check
                v-if="Math.abs(scale - preset) < 1e-9"
                class="size-3 text-primary"
              />
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenuPortal>
      </DropdownMenuRoot>
    </div>
  </Tip>
</template>
