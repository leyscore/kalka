<script setup lang="ts">
import type { Component } from 'vue'
import AlertCircle from '~icons/hugeicons/alert-circle'
import Lightbulb from '~icons/hugeicons/lightbulb'
import TriangleAlert from '~icons/hugeicons/triangle-alert'

import type { DesignIssueSeverity } from '@kalka/core/canvas'

import { severityIcon } from '@/theme/feedback/severity'

/** A problem's icon in its severity's colour: a circle for errors, a triangle, a bulb for tips. */
const props = defineProps<{ severity: DesignIssueSeverity; class?: string }>()

const ICONS: Record<DesignIssueSeverity, Component> = {
  error: AlertCircle,
  warning: TriangleAlert,
  info: Lightbulb
}
</script>

<template>
  <component
    :is="ICONS[props.severity]"
    aria-hidden="true"
    :class="severityIcon({ severity: props.severity, class: props.class })"
  />
</template>
