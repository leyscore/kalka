<script setup lang="ts">
import { computed } from 'vue'

import { useI18n } from '@kalka/vue'

import { welcomeFound } from '@/theme/onboarding'

/** Four screens an agent found, as small drawings: a calendar, a photo, a list, a confirmation. */
const { chosen } = defineProps<{
  /** Whether the person has picked one yet. */
  chosen: boolean
}>()
const { locale } = useI18n()
const ui = welcomeFound()
const DAYS = 28
const PICKED_DAY = 18
const SLOTS = ['oak', 'sage'] as const

/** The booked slot, as the person's language writes a day and an hour. */
const booked = computed(() => {
  const slot = new Date(2026, 0, 3, 14)
  const say = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale.value, options).format(slot)
  return { day: say({ weekday: 'long' }), hour: say({ hour: 'numeric' }) }
})
</script>

<template>
  <div :class="ui.root()" aria-hidden="true">
    <span :class="ui.screen({ class: ui.calendar() })">
      <span :class="ui.clock()">9:41</span>
      <span :class="ui.bar()" />
      <span :class="ui.days()">
        <span v-for="day in DAYS" :key="day" :class="ui.day()" :data-picked="day === PICKED_DAY" />
      </span>
    </span>
    <span :class="ui.screen({ class: ui.photo() })" :data-chosen="chosen">
      <span :class="ui.clock()">9:41</span>
      <span :class="ui.picture()" />
      <span :class="ui.bar({ class: ui.light() })" />
    </span>
    <span :class="ui.screen({ class: ui.list() })">
      <span :class="ui.clock()">9:41</span>
      <span v-for="slot in SLOTS" :key="slot" :class="ui.row()">
        <span :class="ui.thumb()" :data-ink="slot" />
        <span :class="ui.lines()">
          <span :class="ui.bar()" /><span :class="ui.bar({ class: ui.short() })" />
        </span>
      </span>
    </span>
    <span :class="ui.screen({ class: ui.done() })">
      <span :class="ui.clock()">9:41</span>
      <span :class="ui.booked()">{{ booked.day }}<br />{{ booked.hour }}</span>
      <span :class="ui.bar({ class: ui.green() })" />
    </span>
  </div>
</template>
