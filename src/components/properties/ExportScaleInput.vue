<script setup lang="ts">
import { DropdownMenuItem } from 'reka-ui'
import { tv } from 'tailwind-variants'
import { onDeactivated, ref, useTemplateRef, watch } from 'vue'

import { normalizeDecimalComma, useRetainedPopup } from '@kalka/vue'

import { AS_TYPED } from '@/components/ui/input/as-typed'
import ButtonMenu from '@/components/ui/menu/ButtonMenu.vue'
import { menuItem } from '@/components/ui/menu/menu'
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

/** Scales are worked out, so two that read the same may differ by a rounding. */
const isPicked = (preset: number) => Math.abs(scale.value - preset) < 1e-9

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
        v-bind="{ ...$attrs, ...AS_TYPED }"
        type="text"
        :aria-label="label"
        :class="inputClass"
        @focus="input?.select()"
        @blur="commit"
        @keydown.enter.prevent="input?.blur()"
        @keydown.escape.prevent="revert"
      />
      <ButtonMenu v-model:open="open" :present="portalActive" :ui="{ content: ui.menu() }">
        <template #trigger>
          <button type="button" :aria-label="label" :class="ui.trigger()">
            <icon-hugeicons-chevron-down class="size-3 text-muted" />
          </button>
        </template>
        <DropdownMenuItem
          v-for="preset in presets"
          :key="preset"
          :class="itemClass"
          @select="pick(preset)"
        >
          <span>{{ preset }}x</span>
          <icon-hugeicons-check v-if="isPicked(preset)" class="size-3 text-primary" />
        </DropdownMenuItem>
      </ButtonMenu>
    </div>
  </Tip>
</template>
