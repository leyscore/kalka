<script setup lang="ts">
import { FocusScope } from 'reka-ui'
import { tv } from 'tailwind-variants'
import { ref } from 'vue'

import AppButton from '@/components/ui/button/AppButton.vue'
import { useSlotClasses, type ThemeUI } from '@/components/ui/styles'
import { drillInTransition } from '@/theme/motion/styles'
import theme from '@/theme/panel/drill-in'

/**
 * A list whose detail view slides in over it, with a back button that names the list it returns
 * to ("‹ Models"). Opening moves focus into the detail, to the back button unless the owner
 * prevents `openAutoFocus` to focus a field, and closing returns it to what opened the detail.
 */
const props = defineProps<{
  open: boolean
  /** The back button's verb for assistive technology, "Back". */
  back: string
  /** The list the button returns to, shown on it: "Models". */
  parent: string
  ui?: ThemeUI<typeof theme>
}>()
const emit = defineEmits<{ back: []; openAutoFocus: [event: Event] }>()
const classes = useSlotClasses(tv(theme), () => props.ui)

/**
 * The list stays drawn under the detail while it slides in, and hides once covered. It is inert
 * as soon as the detail opens, and the closing detail turns inert as it slides away, so the
 * two are never in the tab order together.
 */
const covered = ref(false)
function detailLeaving(element: Element) {
  if (element instanceof HTMLElement) element.inert = true
  covered.value = false
}
</script>

<template>
  <div :class="classes.root">
    <Transition
      v-bind="drillInTransition"
      @after-enter="covered = true"
      @before-leave="detailLeaving"
    >
      <FocusScope
        v-if="props.open"
        data-slot="detail"
        :class="classes.detail"
        @mount-auto-focus="emit('openAutoFocus', $event)"
      >
        <div data-slot="header" :class="classes.header">
          <AppButton variant="ghost" size="sm" data-slot="back" @click="emit('back')">
            <template #leading><icon-hugeicons-chevron-left class="size-4" /></template>
            <span class="sr-only">{{ props.back }}:</span>
            {{ props.parent }}
          </AppButton>
          <span class="flex-1" />
          <slot name="actions" />
        </div>
        <div data-slot="body" :class="classes.body"><slot name="detail" /></div>
      </FocusScope>
    </Transition>
    <div v-show="!covered" :inert="props.open" data-slot="base" :class="classes.base">
      <slot />
    </div>
  </div>
</template>
