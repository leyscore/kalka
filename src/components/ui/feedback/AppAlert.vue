<script lang="ts">
import type { ThemeUI } from '@/components/ui/styles'
import type alertTheme from '@/theme/feedback/alert'

export interface AlertProps {
  heading: string
  /** Plain text under the heading; the default slot replaces it with richer content. */
  description?: string
  tone?: keyof (typeof alertTheme)['variants']['tone']
  ui?: ThemeUI<typeof alertTheme>
}
</script>

<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed, useId } from 'vue'

import { useSlotClasses } from '@/components/ui/styles'
import theme from '@/theme/feedback/alert'

const props = withDefaults(defineProps<AlertProps>(), { tone: 'info' })
const alert = tv(theme)
const classes = useSlotClasses(() => alert({ tone: props.tone }), () => props.ui)
const headingId = `${useId()}-heading`
/** Errors and warnings interrupt a screen reader; information waits its turn. */
const urgent = computed(() => props.tone === 'error' || props.tone === 'warning')
</script>

<template>
  <div
    data-slot="alert"
    :data-tone="props.tone"
    :role="urgent ? 'alert' : 'status'"
    :aria-labelledby="headingId"
    aria-atomic="true"
    :class="classes.root"
  >
    <icon-hugeicons-alert-circle
      v-if="props.tone === 'error'"
      aria-hidden="true"
      :class="classes.icon"
    />
    <icon-hugeicons-triangle-alert
      v-else-if="props.tone === 'warning'"
      aria-hidden="true"
      :class="classes.icon"
    />
    <icon-hugeicons-circle-check
      v-else-if="props.tone === 'success'"
      aria-hidden="true"
      :class="classes.icon"
    />
    <icon-hugeicons-info v-else aria-hidden="true" :class="classes.icon" />
    <div :class="classes.content">
      <p :id="headingId" data-slot="alert-heading" :class="classes.heading">
        {{ props.heading }}
      </p>
      <div
        v-if="props.description || $slots.default"
        data-slot="alert-description"
        :class="classes.description"
      >
        <slot>{{ props.description }}</slot>
      </div>
      <div v-if="$slots.details" data-slot="alert-details" :class="classes.details">
        <slot name="details" />
      </div>
      <div v-if="$slots.actions" data-slot="alert-actions" :class="classes.actions">
        <slot name="actions" />
      </div>
    </div>
  </div>
</template>
