<script setup lang="ts">
import { CollapsibleContent, CollapsibleRoot, CollapsibleTrigger } from 'reka-ui'
import { computed, type Component } from 'vue'
import IconError from '~icons/hugeicons/alert-circle'
import IconInfo from '~icons/hugeicons/info'
import IconWarning from '~icons/hugeicons/triangle-alert'

import type { DiagnosticEventSummary } from '@/app/diagnostics'
import { eventList } from '@/theme/settings/diagnostics'

/** One recorded event: what happened and when, unfolding to its facts and stack. */
const { event } = defineProps<{ event: DiagnosticEventSummary }>()

const MARKS: Record<string, { level: 'warning' | 'error'; icon: Component }> = {
  warning: { level: 'warning', icon: IconWarning },
  error: { level: 'error', icon: IconError }
}
const mark = computed(() => MARKS[event.level])
const ui = computed(() => eventList({ level: mark.value?.level ?? 'info' }))
const time = computed(() => new Date(event.timestamp).toLocaleTimeString())
</script>

<template>
  <CollapsibleRoot data-slot="diagnostics-event">
    <CollapsibleTrigger :class="ui.line()">
      <span :class="ui.summary()">
        <component :is="mark?.icon ?? IconInfo" :class="ui.mark()" />
        <span class="min-w-0">
          <span :class="ui.title()">{{ event.label }}</span>
          <span v-if="event.detail" :class="ui.subtitle()">{{ event.detail }}</span>
        </span>
      </span>
      <span :class="ui.time()">{{ time }}</span>
    </CollapsibleTrigger>
    <CollapsibleContent :class="ui.content()">
      <div :class="ui.details()">
        <dl :class="ui.facts()">
          <template v-for="[fact, value] in event.fields" :key="fact">
            <dt>{{ fact }}</dt>
            <dd :class="ui.fact()">{{ value }}</dd>
          </template>
        </dl>
        <pre v-if="event.stack" :class="ui.stack()">{{ event.stack }}</pre>
      </div>
    </CollapsibleContent>
  </CollapsibleRoot>
</template>
